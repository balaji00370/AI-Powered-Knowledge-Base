import { useCallback, useEffect, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import { fetchFile } from '../api.js';
import { escapeHtml, findHighlightedItems } from '../highlight.js';
import Icon from './Icon.jsx';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

/** Shows the cited page with the cited passage highlighted. */
export default function SourceViewer({ source, onClose }) {
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState(0);
  const [hits, setHits] = useState(new Set());
  const box = useRef(null);
  const isPdf = source.type === 'pdf';
  const passages = source.cited?.length ? source.cited : [source.text];

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setFile(null);
    setError('');
    if (!isPdf) return undefined;
    const abort = new AbortController();
    fetchFile(source.docId, abort.signal)
      .then(setFile)
      .catch((err) => !abort.signal.aborted && setError(err.message));
    return () => abort.abort();
  }, [source.docId, isPdf]);

  useEffect(() => setHits(new Set()), [source]);

  const renderText = useCallback(
    ({ str, itemIndex }) => (hits.has(itemIndex) ? `<mark>${escapeHtml(str)}</mark>` : escapeHtml(str)),
    [hits],
  );

  return (
    <aside className="fixed inset-0 z-20 flex flex-col border-l border-slate-200 bg-white lg:static lg:w-[30rem] lg:shrink-0">
      <header className="flex items-center gap-2 border-b border-slate-200 p-3">
        <p className="flex min-w-0 flex-1 gap-1 text-sm font-medium">
          <span className="truncate">{source.title}</span>
          <span className="shrink-0">· page {source.page}</span>
        </p>
        <button type="button" onClick={onClose} className="icon-btn" aria-label="Close" title="Close"><Icon name="close" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
        <div ref={box}>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {!isPdf && (
            <p className="whitespace-pre-wrap rounded-lg bg-yellow-50 p-3 text-sm leading-relaxed">{source.text}</p>
          )}
          {isPdf && file && width > 0 && (
            <Document file={file} suspense={false} loading="Loading PDF…" error="Could not display this PDF.">
              <Page
                pageNumber={source.page}
                width={width}
                renderAnnotationLayer={false}
                customTextRenderer={renderText}
                onGetTextSuccess={({ items }) => setHits(findHighlightedItems(items, passages))}
                onRenderTextLayerSuccess={() => box.current?.querySelector('mark')?.scrollIntoView({ block: 'center' })}
              />
            </Document>
          )}
        </div>
      </div>
    </aside>
  );
}
