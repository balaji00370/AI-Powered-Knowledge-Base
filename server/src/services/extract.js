import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const MAX_PAGES = 1000;

/** Returns [{ page, text }]. TXT and MD files count as a single page. */
export async function extractPages(buffer, type) {
  if (type !== 'pdf') return [{ page: 1, text: buffer.toString('utf8') }];

  const task = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, verbosity: 0 });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error(`PDF has more than ${MAX_PAGES} pages`);
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { items } = await page.getTextContent();
      const text = items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : '')).join('');
      pages.push({ page: n, text });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
