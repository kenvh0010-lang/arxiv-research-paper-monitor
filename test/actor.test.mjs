import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArxivQuery, parseArxivAtom, runArxivMonitor } from '../src/main.js';

const MOCK_ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2611.01234v1</id>
    <updated>2026-11-28T00:00:00Z</updated>
    <published>2026-11-27T12:00:00Z</published>
    <title>Autonomous Multi-Agent Tool Use</title>
    <summary>We study multi-agent coordination.</summary>
    <author><name>Alice Researcher</name></author>
    <author><name>Bob Scientist</name></author>
    <arxiv:primary_category term="cs.AI" />
    <category term="cs.AI" />
    <category term="cs.MA" />
    <link title="pdf" href="http://arxiv.org/pdf/2611.01234v1" rel="related" type="application/pdf" />
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2611.05678v1</id>
    <updated>2026-11-28T00:00:00Z</updated>
    <published>2026-11-27T11:00:00Z</published>
    <title>Efficient Verification Loops</title>
    <summary>Fast static verification for agents.</summary>
    <author><name>Carol Dev</name></author>
    <arxiv:primary_category term="cs.SE" />
    <category term="cs.SE" />
  </entry>
</feed>`;

test('builds query, parses Atom XML with BibTeX, and respects eventChargeLimitReached', async () => {
  const q = buildArxivQuery({ searchQuery: 'cat:cs.AI', categories: ['cs.CL'], keywords: ['agent'] });
  assert.match(q, /cat:cs\.AI/);
  assert.match(q, /cat:cs\.CL/);
  assert.match(q, /all:"agent"/);

  const parsed = parseArxivAtom(MOCK_ATOM);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].arxivId, '2611.01234');
  assert.equal(parsed[0].authors.length, 2);
  assert.match(parsed[0].bibtex, /@article\{arxiv:2611\.01234/);
  assert.equal(parsed[1].pdfUrl, 'https://arxiv.org/pdf/2611.05678');

  const r1 = await runArxivMonitor(
    { searchQuery: 'cat:cs.AI', maxResults: 5 },
    {
      fetchXml: async () => ({ ok: true, status: 200, text: MOCK_ATOM }),
      pushData: async () => ({ chargedCount: 0, eventChargeLimitReached: false }),
    }
  );
  assert.equal(r1.pushed.length, 2);

  let c = 0;
  const r2 = await runArxivMonitor(
    { searchQuery: 'cat:cs.AI', maxResults: 5 },
    {
      fetchXml: async () => ({ ok: true, status: 200, text: MOCK_ATOM }),
      pushData: async () => (++c > 1 ? { chargedCount: 0, eventChargeLimitReached: true } : { chargedCount: 1, eventChargeLimitReached: false }),
    }
  );
  assert.equal(r2.pushed.length, 1);
});
