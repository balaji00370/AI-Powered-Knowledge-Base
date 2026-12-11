import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, askStream } from '../api.js';
import CollectionSelect from '../components/CollectionSelect.jsx';
import Icon, { Logo } from '../components/Icon.jsx';

// The PDF viewer is large, so load it only when a source is opened.
const SourceViewer = lazy(() => import('../components/SourceViewer.jsx'));

/** Turns [n] markers into clickable references. */
function Answer({ message, onOpen }) {
  // "[1, 2]" is written out as "[1][2]" so each number gets its own button.
  const content = message.content.replace(/\[\d+(?:\s*,\s*\d+)+\]/g, (list) => list.match(/\d+/g).map((n) => `[${n}]`).join(''));
  return content.split(/(\[\d+\])/).map((part, i) => {
    const source = message.sources?.find((s) => `[${s.n}]` === part);
    if (!source) return part;
    return (
      <button
        // biome-ignore lint: the split parts never reorder
        key={i}
        type="button"
        onClick={() => onOpen(source)}
        title={`${source.title}, page ${source.page}`}
        className="mx-0.5 cursor-pointer rounded bg-indigo-100 px-1 align-super text-xs font-semibold text-indigo-700 pointer-coarse:px-2.5 pointer-coarse:py-1"
      >
        {source.n}
      </button>
    );
  });
}

function Sources({ message, onOpen }) {
  if (!message.sources?.length) return null;
  const cited = message.sources.filter((s) => s.cited?.length);
  const others = message.sources.filter((s) => !s.cited?.length);
  const chip = (s, strong) => (
    <button
      key={s.n}
      type="button"
      onClick={() => onOpen(s)}
      className={`flex max-w-full cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs pointer-coarse:py-2 ${strong ? 'border-indigo-300 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-500'}`}
    >
      <span className="truncate">{s.n}. {s.title}</span>
      <span className="shrink-0">· p.{s.page}</span>
    </button>
  );
  return (
    <div className="mt-3 flex min-w-0 flex-wrap items-center gap-1.5">
      {cited.map((s) => chip(s, true))}
      {others.length > 0 && (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer pointer-coarse:py-2">{others.length} other passage{others.length === 1 ? '' : 's'} searched</summary>
          <div className="mt-1.5 flex flex-wrap gap-1.5">{others.map((s) => chip(s, false))}</div>
        </details>
      )}
    </div>
  );
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label="Copy answer"
      title={copied ? 'Copied' : 'Copy answer'}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} />
    </button>
  );
}

export default function ChatPage() {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const [chats, setChats] = useState([]);
  const [messages, setMessages] = useState([]);
  const [collectionId, setCollectionId] = useState('');
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const created = useRef(null);
  const abort = useRef(null);
  const bottom = useRef(null);

  const loadChats = useCallback(() => api('/chats').then(setChats).catch((err) => setError(err.message)), []);

  useEffect(() => {
    loadChats();
    return () => abort.current?.abort();
  }, [loadChats]);

  // Opening another chat closes the history drawer on phones.
  useEffect(() => setHistoryOpen(false), [chatId]);

  useEffect(() => {
    // The chat we just created is already on screen.
    if (chatId && chatId === created.current) return undefined;
    created.current = null;
    abort.current?.abort();
    setMessages([]);
    setSource(null);
    setError('');
    setBusy(false);
    if (!chatId) return undefined;
    let current = true;
    api(`/chats/${chatId}`)
      .then((chat) => {
        if (!current) return;
        setMessages(chat.messages);
        setCollectionId(chat.collectionId ?? '');
      })
      .catch((err) => current && setError(err.message));
    return () => {
      current = false;
    };
  }, [chatId]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  async function ask(text) {
    const asked = text.trim();
    if (asked.length < 2 || busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError('');
    setQuestion('');
    setMessages((m) => [...m, { role: 'user', content: asked }, { role: 'assistant', content: '', sources: [] }]);

    const update = (change) => setMessages((m) => [...m.slice(0, -1), { ...m.at(-1), ...change(m.at(-1)) }]);
    const fail = (message) => {
      setMessages((m) => m.slice(0, -2));
      setQuestion(asked);
      setError(message);
    };

    try {
      await askStream(
        { question: asked, chatId: chatId ?? null, collectionId: collectionId || null },
        {
          sources: ({ sources }) => update(() => ({ sources })),
          token: ({ text: token }) => update((last) => ({ content: last.content + token })),
          citation: ({ n, text: cited }) =>
            update((last) => ({
              sources: last.sources.map((s) => (s.n === n ? { ...s, cited: [...new Set([...(s.cited ?? []), cited])] } : s)),
            })),
          suggestions: ({ suggestions }) => update(() => ({ suggestions })),
          done: ({ chatId: id }) => {
            if (id !== chatId) {
              created.current = id;
              navigate(`/chat/${id}`, { replace: true });
            }
            loadChats();
          },
          error: ({ error: message }) => fail(message),
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) fail(err.message);
    }
    if (abort.current === controller) setBusy(false);
  }

  async function remove(id) {
    if (!window.confirm('Delete this chat?')) return;
    try {
      await api(`/chats/${id}`, { method: 'DELETE' });
      if (id === chatId) navigate('/chat');
      await loadChats();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="flex h-full">
      {historyOpen && <div className="fixed inset-0 z-20 bg-slate-900/40 md:hidden" onClick={() => setHistoryOpen(false)} />}
      <nav
        aria-label="Chat history"
        className={`${historyOpen ? 'fixed inset-y-0 left-0 z-30 flex w-72 max-w-[85%] shadow-xl' : 'hidden'} flex-col gap-1 overflow-y-auto border-r border-slate-200 bg-white p-3 md:static md:z-auto md:flex md:w-64 md:max-w-none md:shrink-0 md:shadow-none`}
      >
        <button
          type="button"
          className="btn mb-3"
          onClick={() => {
            setHistoryOpen(false);
            navigate('/chat');
          }}
        ><Icon name="plus" />New chat</button>
        {chats.length > 0 && <p className="px-2 pb-1 text-xs font-semibold tracking-wide text-slate-400 uppercase">Recent</p>}
        {chats.map((c) => (
          <div key={c._id} className={`group flex items-center rounded-lg ${c._id === chatId ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:bg-slate-100'}`}>
            <button
              type="button"
              onClick={() => {
                setHistoryOpen(false);
                navigate(`/chat/${c._id}`);
              }}
              className="min-w-0 flex-1 cursor-pointer truncate px-2 py-2 text-left text-sm pointer-coarse:py-3"
            >
              {c.title}
            </button>
            <button
              type="button"
              aria-label={`Delete chat ${c.title}`}
              onClick={() => remove(c._id)}
              className="icon-btn mr-1 opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100"
            >
              <Icon name="trash" className="size-3.5" />
            </button>
          </div>
        ))}
      </nav>

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-2 py-1 md:hidden">
          <button type="button" className="icon-btn" aria-label="Chat history" title="Chat history" onClick={() => setHistoryOpen(true)}>
            <Icon name="history" className="size-5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-slate-600">{chats.find((c) => c._id === chatId)?.title ?? 'New chat'}</p>
        </div>
        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          <div className="mx-auto flex max-w-2xl flex-col gap-4">
            {messages.length === 0 && !chatId && (
              <div className="mt-[12vh] flex flex-col items-center text-center">
                <Logo className="mb-4 size-14" />
                <h1 className="text-2xl font-semibold tracking-tight">What would you like to know?</h1>
                <p className="mt-1 max-w-sm text-sm text-slate-500">Ask about anything in your documents. Click a citation to see the page it came from.</p>
              </div>
            )}
            {messages.map((message, i) =>
              message.role === 'user' ? (
                // biome-ignore lint: messages are append-only
                <p key={i} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-indigo-600 px-4 py-2.5 wrap-break-word whitespace-pre-wrap text-white shadow-xs">{message.content}</p>
              ) : (
                // biome-ignore lint: messages are append-only
                <article key={i} className="flex gap-3">
                  <Logo className="mt-1 size-8 max-sm:hidden" />
                  <div className="card min-w-0 flex-1 rounded-tl-md p-4">
                  <div className="leading-relaxed wrap-break-word whitespace-pre-wrap">
                    {message.content ? <Answer message={message} onOpen={setSource} /> : <span className="animate-pulse text-slate-400">Reading your documents…</span>}
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="min-w-0 flex-1"><Sources message={message} onOpen={setSource} /></div>
                    {message.content && <CopyButton text={message.content} />}
                  </div>
                  {i === messages.length - 1 && message.suggestions?.length > 0 && (
                    <div className="mt-3 flex flex-col items-start gap-2 border-t border-slate-100 pt-3">
                      {message.suggestions.map((s) => (
                        <button key={s} type="button" disabled={busy} onClick={() => ask(s)} className="flex max-w-full cursor-pointer items-center gap-2 wrap-anywhere rounded-xl pointer-coarse:py-2.5 border border-slate-200 px-3 py-1.5 text-left text-sm text-slate-600 transition hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 disabled:opacity-50">
                          <Icon name="sparkle" className="size-3.5 text-indigo-500" />{s}
                        </button>
                      ))}
                    </div>
                  )}
                  </div>
                </article>
              ),
            )}
            <div ref={bottom} />
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          className="p-2 pt-0 sm:p-3 sm:pt-0"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-2">
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="card p-2 shadow-md focus-within:border-indigo-300">
              <textarea
                className="field-sizing-content max-h-40 w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-slate-400"
                rows={1}
                aria-label="Question"
                placeholder="Ask about your documents…"
                value={question}
                maxLength={2000}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  // Enter sends, Shift+Enter adds a line.
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    ask(question);
                  }
                }}
              />
              <div className="mt-1 flex items-center justify-between gap-2">
                {/* A chat keeps the collection it started with. */}
                <CollectionSelect value={collectionId} onChange={setCollectionId} disabled={Boolean(chatId)} />
                <button className="btn size-9 p-0 pointer-coarse:size-11" aria-label="Ask" title="Ask (Enter)" disabled={busy || question.trim().length < 2}>
                  <Icon name="send" />
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      {source && (
        <Suspense fallback={<aside className="p-4 text-sm text-slate-500">Loading viewer…</aside>}>
          <SourceViewer source={source} onClose={() => setSource(null)} />
        </Suspense>
      )}
    </div>
  );
}
