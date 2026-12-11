// About 4 characters per token: ~600 tokens per chunk with ~12% overlap.
const SIZE = 2400;
const OVERLAP = 300;
const SEPARATORS = ['\n\n', '\n', '. ', ' '];

/** Recursively splits text, using finer separators only for pieces that are still too big. */
function split(text, size, level = 0) {
  if (text.length <= size) return [text];
  const sep = SEPARATORS[level];
  if (sep === undefined) {
    const parts = [];
    for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
    return parts;
  }
  const pieces = text.split(sep);
  return pieces.flatMap((piece, i) => split(i < pieces.length - 1 ? piece + sep : piece, size, level + 1));
}

function overlapTail(text, overlap) {
  if (text.length <= overlap) return text;
  const tail = text.slice(-overlap);
  const space = tail.search(/\s/);
  return space === -1 ? tail : tail.slice(space + 1);
}

export function chunkText(text, size = SIZE, overlap = OVERLAP) {
  const clean = text.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return [];
  const chunks = [];
  let current = '';
  let fresh = false; // does `current` hold more than the carried-over overlap?
  // Pieces are at most size - overlap, so overlap + piece always fits.
  for (const piece of split(clean, size - overlap)) {
    if (fresh && current.length + piece.length > size) {
      chunks.push(current.trim());
      current = overlapTail(current, overlap);
      fresh = false;
    }
    current += piece;
    fresh = true;
  }
  if (fresh) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

/** Chunks never cross a page boundary, so every chunk has an exact page number. */
export function chunkPages(pages) {
  let index = 0;
  return pages.flatMap(({ page, text }) => chunkText(text).map((t) => ({ page, text: t, index: index++ })));
}
