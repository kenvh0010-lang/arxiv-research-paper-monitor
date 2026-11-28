# arXiv Research Paper Monitor (MCP & RAG Ready)

Zero-proxy Apify Store & MCP Actor querying the official public **arXiv Atom API** (`export.arxiv.org`) by category and keyword to extract structured research paper metadata, abstracts, direct PDF links, and clean BibTeX citations.

## Designed for AI Agents & Research Pipelines

Use this Actor when an AI agent or RAG workflow needs:
- *"Fetch the 20 newest cs.AI and cs.CL papers on tool use with PDF links and BibTeX."*
- *"Monitor newly submitted arXiv preprints matching specific research keywords."*

## Input Example

```json
{
  "searchQuery": "cat:cs.AI",
  "categories": ["cs.CL"],
  "keywords": ["agent"],
  "maxResults": 10,
  "sortBy": "submittedDate"
}
```

## Local Tests

```bash
node --test test/actor.test.mjs
```
