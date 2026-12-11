import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';

const BADGE = {
  processing: ['bg-amber-50 text-amber-700', 'bg-amber-500 animate-pulse'],
  ready: ['bg-emerald-50 text-emerald-700', 'bg-emerald-500'],
  failed: ['bg-red-50 text-red-700', 'bg-red-500'],
};

const FILE_COLOR = { pdf: 'bg-rose-50 text-rose-600', txt: 'bg-sky-50 text-sky-600', md: 'bg-violet-50 text-violet-600' };

const formatSize = (bytes) => (bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`);

const pill = (active) =>
  `max-w-full cursor-pointer truncate rounded-full border px-3 py-1 text-sm transition pointer-coarse:py-2 ${active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300'}`;

export default function Dashboard() {
  const [docs, setDocs] = useState(null);
  const [collections, setCollections] = useState([]);
  const [stats, setStats] = useState(null);
  const [filter, setFilter] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState('');
  const input = useRef(null);

  const load = useCallback(async () => {
    try {
      const [d, c, s] = await Promise.all([api('/documents'), api('/collections'), api('/stats')]);
      setDocs(d);
      setCollections(c);
      setStats(s);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Poll while something is still being processed.
  useEffect(() => {
    if (!docs?.some((d) => d.status === 'processing')) return undefined;
    const timer = setTimeout(load, 1500);
    return () => clearTimeout(timer);
  }, [docs, load]);

  const run = async (action) => {
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    }
    await load();
  };

  async function upload(files) {
    setError('');
    const problems = [];
    setUploading(files.length);
    for (const file of files) {
      const body = new FormData();
      body.append('file', file);
      if (filter) body.append('collectionId', filter);
      try {
        await api('/documents', { method: 'POST', body });
      } catch (err) {
        problems.push(`${file.name}: ${err.message}`);
      }
      setUploading((n) => n - 1);
    }
    setError(problems.join('. '));
    await load();
  }

  function newCollection(event) {
    event.preventDefault();
    const form = event.target;
    const name = new FormData(form).get('name').trim();
    if (!name) return;
    run(async () => {
      await api('/collections', { method: 'POST', body: { name } });
      form.reset();
    });
  }

  const shown = docs?.filter((d) => !filter || d.collectionId === filter);
  const current = collections.find((c) => c._id === filter);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Your library</h1>
            <p className="text-sm text-slate-500">Upload documents, then ask questions about them.</p>
          </div>
          {docs?.some((d) => d.status === 'ready') && (
            <Link to="/chat" className="btn"><Icon name="sparkle" />Ask a question</Link>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          {[['Documents', stats?.documents, 'file'], ['Chunks', stats?.chunks, 'layers'], ['Queries', stats?.queries, 'chat']].map(([label, value, icon]) => (
            <div key={label} className="card flex items-center gap-3 p-3 sm:p-4">
              <span className="hidden rounded-xl bg-indigo-50 p-3 text-indigo-600 sm:block"><Icon name={icon} className="size-5" /></span>
              <div>
                <p className="text-2xl leading-tight font-semibold">{value ?? '–'}</p>
                <p className="text-xs text-slate-500 sm:text-sm">{label}</p>
              </div>
            </div>
          ))}
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            upload([...e.dataTransfer.files]);
          }}
          className={`flex flex-col items-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition ${dragging ? 'scale-[1.01] border-indigo-500 bg-indigo-50' : 'border-slate-300 bg-white'}`}
        >
          <span className="mb-3 rounded-full bg-indigo-50 p-3 text-indigo-600"><Icon name="upload" className="size-6" /></span>
          <p className="font-medium pointer-coarse:hidden">Drag and drop your files here</p>
          <p className="hidden font-medium pointer-coarse:block">Add your documents</p>
          <p className="mb-4 text-sm text-slate-500">PDF, TXT or MD{current ? ` · added to “${current.name}”` : ''}</p>
          <input
            ref={input}
            type="file"
            multiple
            accept=".pdf,.txt,.md"
            className="hidden"
            onChange={(e) => {
              upload([...e.target.files]);
              e.target.value = '';
            }}
          />
          <button type="button" className="btn" disabled={uploading > 0} onClick={() => input.current.click()}>
            {uploading > 0 ? `Uploading ${uploading}…` : 'Choose files'}
          </button>
        </div>

        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={!filter} className={pill(!filter)} onClick={() => setFilter('')}>All documents</button>
          {collections.map((c) => (
            <button key={c._id} type="button" aria-pressed={filter === c._id} className={pill(filter === c._id)} onClick={() => setFilter(c._id)}>
              {c.name}
            </button>
          ))}
          {filter && (
            <button
              type="button"
              className="icon-btn hover:text-red-600"
              aria-label="Delete collection"
              title="Delete collection"
              onClick={() => {
                if (!window.confirm('Delete this collection? Its documents are kept.')) return;
                setFilter('');
                run(() => api(`/collections/${filter}`, { method: 'DELETE' }));
              }}
            >
              <Icon name="trash" />
            </button>
          )}
          <form onSubmit={newCollection} className="flex w-full gap-2 sm:ml-auto sm:w-auto">
            <input className="input min-w-0 flex-1 sm:w-40 sm:flex-none" name="name" aria-label="New collection" placeholder="New collection" maxLength={80} />
            <button className="btn"><Icon name="plus" />Add</button>
          </form>
        </div>

        {!docs && <div className="card h-20 animate-pulse" />}
        {shown?.length === 0 && (
          <div className="card p-10 text-center text-slate-500">
            <Icon name="file" className="mx-auto mb-2 size-8 text-slate-300" />
            <p className="text-sm">No documents yet.</p>
          </div>
        )}
        <ul className="flex flex-col gap-2">
          {shown?.map((doc) => (
            <li key={doc._id} className="card flex flex-wrap items-center gap-3 p-3 transition hover:border-indigo-200">
              <span className={`flex size-10 items-center justify-center rounded-xl ${FILE_COLOR[doc.type]}`}><Icon name="file" className="size-5" /></span>
              <div className="min-w-0 flex-1 basis-40">
                <p className="line-clamp-2 font-medium break-all sm:line-clamp-1" title={doc.title}>{doc.title}</p>
                <p className={`text-xs ${doc.status === 'failed' ? 'text-red-600' : 'text-slate-500'}`}>
                  {formatSize(doc.size)}
                  {doc.status === 'ready' && ` · ${doc.pageCount} page${doc.pageCount === 1 ? '' : 's'} · ${doc.chunkCount} chunks`}
                  {doc.status === 'failed' && ` · ${doc.error}`}
                  {doc.status === 'processing' && ' · Large files can take several minutes'}
                </p>
              </div>
              <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${BADGE[doc.status][0]}`}>
                <span className={`size-1.5 rounded-full ${BADGE[doc.status][1]}`} />
                {doc.status}
              </span>
              {doc.status === 'failed' && (
                <button type="button" className="btn" onClick={() => run(() => api(`/documents/${doc._id}/retry`, { method: 'POST' }))}>
                  Retry
                </button>
              )}
              <select
                aria-label={`Collection for ${doc.title}`}
                className="input min-w-0 flex-1 sm:flex-none"
                value={doc.collectionId ?? ''}
                onChange={(e) =>
                  run(() => api(`/documents/${doc._id}`, { method: 'PATCH', body: { collectionId: e.target.value || null } }))
                }
              >
                <option value="">No collection</option>
                {collections.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
              </select>
              <button
                type="button"
                className="icon-btn hover:bg-red-50 hover:text-red-600"
                aria-label={`Delete ${doc.title}`}
                title="Delete"
                onClick={() => window.confirm(`Delete ${doc.title}?`) && run(() => api(`/documents/${doc._id}`, { method: 'DELETE' }))}
              >
                <Icon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
