// PDF text layers split a passage into many items with differing whitespace,
// so match on the text with all whitespace removed.
const squash = (text) => text.toLowerCase().replace(/[\s­]+/g, '');

/** Indices of the text-layer items that overlap any of the passages. */
export function findHighlightedItems(items, passages) {
  const ranges = [];
  let page = '';
  for (const item of items) {
    const start = page.length;
    page += squash(item.str ?? '');
    ranges.push([start, page.length]);
  }

  const hits = new Set();
  for (const passage of passages) {
    const needle = squash(passage);
    const at = needle ? page.indexOf(needle) : -1;
    if (at === -1) continue;
    const end = at + needle.length;
    ranges.forEach(([start, stop], i) => {
      if (start < end && stop > at && stop > start) hits.add(i);
    });
  }
  return hits;
}

export const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
