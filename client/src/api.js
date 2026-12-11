const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api`;

export const getToken = () => localStorage.getItem('token');
export const setToken = (token) => (token ? localStorage.setItem('token', token) : localStorage.removeItem('token'));

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

async function send(path, { body, headers, ...options } = {}) {
  const isForm = body instanceof FormData;
  const token = getToken();
  const res = await fetch(BASE + path, {
    ...options,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && !isForm && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return res;
}

export async function api(path, options) {
  const res = await send(path, options);
  return res.status === 204 ? null : res.json();
}

export const fetchFile = async (id, signal) => (await send(`/documents/${id}/file`, { signal })).blob();

/** POSTs a question and calls handlers[event](data) for each Server-Sent Event. */
export async function askStream(body, handlers, signal) {
  const res = await send('/ask', { method: 'POST', body, signal });
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop();
    for (const block of blocks) {
      const event = block.match(/^event: (.*)$/m)?.[1];
      const data = block.match(/^data: (.*)$/m)?.[1];
      if (!event || !data) continue;
      if (event === 'done' || event === 'error') finished = true;
      handlers[event]?.(JSON.parse(data));
    }
  }
  if (!finished) handlers.error?.({ error: 'The connection was interrupted.' });
}
