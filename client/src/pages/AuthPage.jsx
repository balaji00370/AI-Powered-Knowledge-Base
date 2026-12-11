import { useState } from 'react';
import { api } from '../api.js';
import Icon, { Logo } from '../components/Icon.jsx';

const POINTS = [
  ['upload', 'Upload PDF, TXT and Markdown files'],
  ['chat', 'Ask questions in plain language'],
  ['check', 'Check every answer against the cited page'],
];

export default function AuthPage({ onAuth }) {
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const body = Object.fromEntries(new FormData(event.target));
    try {
      onAuth(await api(`/auth/${registering ? 'register' : 'login'}`, { method: 'POST', body }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="hidden flex-col justify-center gap-8 bg-gradient-to-br from-indigo-600 to-violet-700 p-16 text-white lg:flex">
        <h2 className="max-w-md text-4xl leading-tight font-semibold tracking-tight">Your documents, ready to answer.</h2>
        <ul className="flex flex-col gap-4">
          {POINTS.map(([icon, text]) => (
            <li key={icon} className="flex items-center gap-3 text-indigo-100">
              <span className="rounded-xl bg-white/15 p-2.5 text-white"><Icon name={icon} /></span>
              {text}
            </li>
          ))}
        </ul>
      </section>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-3">
          <Logo className="size-12" />
          <div className="mb-3">
            <h1 className="text-2xl font-semibold tracking-tight">{registering ? 'Create your account' : 'Welcome back'}</h1>
            <p className="text-sm text-slate-500">Ask your documents. Every answer cites the page.</p>
          </div>
          {registering && <input className="input py-2.5" name="name" aria-label="Name" placeholder="Name" autoComplete="name" required maxLength={80} />}
          <input className="input py-2.5" name="email" type="email" aria-label="Email" placeholder="Email" autoComplete="email" required />
          <input
            className="input py-2.5"
            name="password"
            type="password"
            aria-label="Password"
            placeholder={registering ? 'Password (8+ characters)' : 'Password'}
            autoComplete={registering ? 'new-password' : 'current-password'}
            required
            minLength={registering ? 8 : undefined}
            maxLength={72}
          />
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button className="btn mt-1 py-2.5" disabled={busy}>{registering ? 'Create account' : 'Log in'}</button>
          <button
            type="button"
            className="cursor-pointer py-3 text-sm font-medium text-indigo-600 hover:underline"
            onClick={() => {
              setRegistering(!registering);
              setError('');
            }}
          >
            {registering ? 'I already have an account' : 'Create an account'}
          </button>
        </form>
      </div>
    </div>
  );
}
