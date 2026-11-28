import { fileURLToPath } from 'node:url';

const EVENT_NAME = 'paper-item';

const cleanText = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

function tagText(block, tag) {
  const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? cleanText(m[1]) : '';
}

export function buildArxivQuery({ searchQuery, categories, keywords }) {
  const parts = [];
  const rawQ = String(searchQuery || '').trim();
  if (rawQ) parts.push(`(${rawQ})`);
  const cats = (Array.isArray(categories) ? categories : []).map((c) => String(c).trim()).filter(Boolean);
  if (cats.length) parts.push('(' + cats.map((c) => `cat:${c}`).join(' OR ') + ')');
  const kws = (Array.isArray(keywords) ? keywords : []).map((k) => String(k).trim()).filter(Boolean);
  if (kws.length) parts.push('(' + kws.map((k) => `all:"${k.replace(/"/g, '')}"`).join(' OR ') + ')');
  return parts.length ? parts.join(' AND ') : 'cat:cs.AI';
}

export function buildBibtex({ arxivId, title, authors, published, primaryCategory }) {
  const year = String(published || '').slice(0, 4) || '2026';
  const safeId = arxivId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const authorStr = (authors && authors.length ? authors : ['Unknown']).join(' and ');
  return `@article{arxiv:${safeId},\n  title={${title}},\n  author={${authorStr}},\n  year={${year}},\n  eprint={${arxivId}},\n  archivePrefix={arXiv},\n  primaryClass={${primaryCategory || 'cs.AI'}}\n}`;
}

export function parseArxivAtom(xml) {
  const papers = [];
  for (const m of String(xml || '').matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)) {
    const b = m[1];
    const absUrl = tagText(b, 'id');
    const arxivId = absUrl.replace(/^https?:\/\/arxiv\.org\/abs\//i, '').replace(/v\d+$/i, '').trim() || absUrl;
    const title = tagText(b, 'title');
    const summary = tagText(b, 'summary');
    const published = tagText(b, 'published');
    const updated = tagText(b, 'updated');
    const authors = [...b.matchAll(/<author\b[^>]*>[\s\S]*?<name\b[^>]*>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi)]
      .map((a) => cleanText(a[1]))
      .filter(Boolean);
    const categories = [...b.matchAll(/<category\b[^>]+term=["']([^"']+)["']/gi)].map((c) => c[1].trim());
    const primMatch = b.match(/<arxiv:primary_category\b[^>]+term=["']([^"']+)["']/i);
    const primaryCategory = primMatch ? primMatch[1].trim() : (categories[0] || '');
    const pdfMatch = b.match(/<link\b[^>]+title=["']pdf["'][^>]+href=["']([^"']+)["']|<link\b[^>]+href=["']([^"']+)["'][^>]+title=["']pdf["']/i);
    const pdfUrl = pdfMatch ? (pdfMatch[1] || pdfMatch[2]).trim() : (arxivId ? `https://arxiv.org/pdf/${arxivId}` : '');

    if (!title && !arxivId) continue;
    papers.push({
      arxivId,
      title,
      authors,
      primaryCategory,
      categories,
      published,
      updated,
      summary,
      absUrl,
      pdfUrl,
      bibtex: buildBibtex({ arxivId, title, authors, published, primaryCategory }),
    });
  }
  return papers;
}

async function defaultFetchXml(url) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'ArxivPaperMonitor/1.0 (+https://apify.com/mosaicked_muscari)' },
    signal: AbortSignal.timeout(20000),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

export async function runArxivMonitor(rawInput, deps = {}) {
  const src = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const maxResults = Math.max(1, Math.min(200, Number(src.maxResults) || 25));
  const sortBy = ['submittedDate', 'lastUpdatedDate', 'relevance'].includes(src.sortBy)
    ? src.sortBy
    : 'submittedDate';
  const query = buildArxivQuery({
    searchQuery: src.searchQuery,
    categories: src.categories,
    keywords: src.keywords,
  });

  const apiUrl = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&start=0&max_results=${maxResults}&sortBy=${sortBy}&sortOrder=descending`;
  const fetchXml = deps.fetchXml || defaultFetchXml;
  const pushData = deps.pushData || (async () => ({ chargedCount: 1, eventChargeLimitReached: false }));
  const setValue = deps.setValue || (async () => {});

  const fr = await fetchXml(apiUrl);
  if (!fr.ok) throw new Error(`arXiv API returned HTTP ${fr.status}`);

  const parsed = parseArxivAtom(fr.text).slice(0, maxResults);
  const pushed = [];
  const nowIso = new Date().toISOString();

  for (const p of parsed) {
    const item = { ...p, fetchedAt: nowIso };
    const cr = await pushData(item, EVENT_NAME);
    const chargeLimitHit = Boolean(
      cr && (
        cr.eventChargeLimitReached === true ||
        (!('eventChargeLimitReached' in cr) && 'chargedCount' in cr && cr.chargedCount === 0)
      )
    );
    if (chargeLimitHit) break;
    pushed.push(item);
  }

  const output = { query, fetchedCount: parsed.length, pushedCount: pushed.length };
  await setValue('OUTPUT', output);
  console.log(JSON.stringify(output));
  return { output, pushed };
}

async function runCli() {
  const { Actor } = await import('apify');
  await Actor.init();
  try {
    const input = await Actor.getInput();
    const res = await runArxivMonitor(input, {
      pushData: (item, ev) => Actor.pushData(item, ev),
      setValue: (k, v) => Actor.setValue(k, v),
    });
    Actor.log.info('Run summary', res.output);
    await Actor.exit();
  } catch (err) {
    Actor.log.error('Actor failed', { error: err?.message || String(err) });
    await Actor.fail(err?.message || String(err));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runCli().catch((e) => { console.error(e); process.exitCode = 1; });
}
