import { lazy, Suspense, useState } from 'react';
import { api } from '../api.js';
import CollectionSelect from '../components/CollectionSelect.jsx';
import Icon from '../components/Icon.jsx';

const SourceViewer = lazy(() => import('../components/SourceViewer.jsx'));

export default function SearchPage() {
  const [query, setQuery] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState(null);

  async function search(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSource(null);
    try {
      const data = await api('/search', { method: 'POST', body: { query: query.trim(), collectionId: collectionId || null } });
      setResults(data.results);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <div className="flex h-full">
      <div className="min-w-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-2xl flex-col gap-3 sm:pt-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Search your documents</h1>
            <p className="text-sm text-slate-500">Find passages by meaning, not just exact words. No AI answer, just the source text.</p>
          </div>
          <form onSubmit={search} className="flex flex-wrap gap-2">
            <CollectionSelect value={collectionId} onChange={setCollectionId} />
            <input className="input min-w-40 flex-1" aria-label="Search" placeholder="Search by meaning…" value={query} maxLength={500} onChange={(e) => setQuery(e.target.value)} />
            <button className="btn" disabled={busy || query.trim().length < 2}><Icon name="search" />{busy ? 'Searching…' : 'Search'}</button>
          </form>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          {results?.length === 0 && <p className="card p-8 text-center text-sm text-slate-500">No matching passages. Try different words.</p>}
          {results?.map((r) => (
            <button key={r.n} type="button" onClick={() => setSource(r)} className="card cursor-pointer p-4 text-left transition hover:border-indigo-300 hover:shadow-md">
              <p className="mb-1 flex justify-between gap-2 text-xs text-slate-500">
                <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-700">
                  <Icon name="file" className="size-3.5 text-indigo-500" />
                  <span className="truncate">{r.title} · page {r.page}</span>
                </span>
                <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">{Math.round(r.score * 100)}% match</span>
              </p>
              <p className="line-clamp-4 text-sm whitespace-pre-wrap">{r.text}</p>
            </button>
          ))}
        </div>
      </div>
      {source && (
        <Suspense fallback={<aside className="p-4 text-sm text-slate-500">Loading viewer…</aside>}>
          <SourceViewer source={source} onClose={() => setSource(null)} />
        </Suspense>
      )}
    </div>
  );
}
