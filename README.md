# AI-Powered Knowledge Base

Upload PDF, TXT and Markdown files, ask questions, and get answers that cite the source page. Click a citation to see the passage highlighted in the PDF.

**Stack:** React (Vite), Tailwind CSS, react-pdf · Node.js, Express · MongoDB Atlas (data, files and Vector Search) · Voyage AI embeddings · Claude API (`claude-opus-5-5`) or Google Gemini

![Demo](docs/demo.gif)

*Screens show a fictional sample document, answered with Gemini and Voyage AI.*

## Features

- Email and password accounts (bcrypt, JWT); every query is scoped to the signed-in user
- Drag and drop upload with `processing → ready → failed` status
- Streaming answers with Claude's built-in citations, source chips and a highlighted PDF viewer
- "I couldn't find this in your documents" when nothing relevant is retrieved
- Semantic search without an LLM call
- Collections, with questions limited to one collection
- Follow-up question suggestions, saved chat history, usage stats
- Input validation (zod), rate limiting, upload size and type limits

## Architecture

```mermaid
flowchart LR
  UI[React app] -->|REST + SSE| API[Express API]
  API -->|upload| FS[(GridFS)]
  API -->|extract pages, chunk| V[Voyage AI]
  V -->|vectors| DB[(Atlas: chunks + vector index)]
  API -->|embed question| V
  API -->|$vectorSearch, filtered by user| DB
  API -->|passages as citable documents| C[Claude API]
  C -->|streamed answer + citations| API
```

- Chunks are about 600 tokens with 12% overlap and never cross a page boundary, so page numbers are exact.
- Each retrieved chunk is sent as a `document` block with citations enabled, so Claude returns the exact text it relied on.
- Original files are stored in GridFS, because free hosts have no persistent disk.

## Try it without any accounts

Needs Node.js 22.13+.

```bash
cd server && npm install && npm run demo     # terminal 1
cd client && npm install && npm run dev      # terminal 2, then open http://localhost:5173
```

Demo mode uses an in-memory MongoDB (downloaded on first run), word-overlap "embeddings" and no LLM. Data is lost on restart.

## Run it for real

1. Create a free **M0 cluster** on [MongoDB Atlas](https://www.mongodb.com/atlas). Add a database user, allow your IP address, and copy the connection string.
2. Get an **Anthropic API key** (console.anthropic.com) and a **Voyage AI key** (voyageai.com).
3. Configure and start:

```bash
cd server
cp .env.example .env     # fill in the four values
npm install
npm run create-index     # once; Atlas needs a minute or two to build the index
npm run dev
```

```bash
cd client && npm install && npm run dev
```

If connecting fails with `querySrv ECONNREFUSED`, Node cannot do the DNS lookup through your local resolver. Set `DNS_SERVERS=8.8.8.8,1.1.1.1` in `.env`.

**No Anthropic credit?** Set `LLM_PROVIDER=gemini` and `GEMINI_API_KEY` (free key from [Google AI Studio](https://aistudio.google.com/apikey)). Passages are then numbered in the prompt, and clicking a citation highlights the whole passage. On the free tier Google uses your content to improve its products, so don't upload private documents.

`VECTOR_SEARCH=local` computes similarity in Node instead, for a local MongoDB with a small amount of data.

`MIN_SCORE` is the cosine similarity below which a passage is ignored. `0.25` is a starting point: check the match percentages on the Search page with your own documents and adjust.

## Tests

```bash
cd server && npm test    # API, chunking and Claude request handling (no keys needed)
cd client && npm test    # citation highlighting
```

The tests use stand-ins for Voyage, Claude and Atlas, so also try one real upload and question after configuring keys.

## Deploy on Render

One free web service runs the API and serves the website, as described in [render.yaml](render.yaml).

1. In Render choose **New → Blueprint** and select this repository.
2. Enter `MONGODB_URI`, `VOYAGE_API_KEY` and `GEMINI_API_KEY`. For Claude, change `LLM_PROVIDER` to `anthropic` and add `ANTHROPIC_API_KEY`.
3. In Atlas **Network Access**, allow the outbound IP addresses Render lists for the service.
4. Run `npm run create-index` once against the production database.

Anyone who can reach a deployed app can register and use your API quota. Free services sleep when idle, so the first visit afterwards is slow.

## Limits

- Without a payment method, Voyage allows 3 requests and 10K tokens per minute, so large files take several minutes and questions may fail while one is processing.

- Scanned PDFs have no text layer and need OCR first.
- Documents are processed one at a time inside the API process. For several instances or large volumes, use a job queue such as BullMQ.
- Highlighting can miss passages whose text order differs in the PDF layout; the page is still correct.
