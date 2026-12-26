import { useState, type FormEvent } from 'react';
import { messageOf } from '../api';

export const SHORTEST_PASSWORD = 8;

export const PasswordField = ({ fresh, value, onChange, label }: { fresh: boolean; value: string; onChange(value: string): void; label?: string }) => (
  <label className="field">{label ?? (fresh ? 'Choose a password' : 'Your password')}
    <input type="password" value={value} onChange={(e) => onChange(e.target.value)} required minLength={fresh ? SHORTEST_PASSWORD : undefined} maxLength={200}
      autoComplete={fresh ? 'new-password' : 'current-password'} />
    {fresh && <span className="form-hint">At least {SHORTEST_PASSWORD} characters. You need it each time you log in, so remember it.</span>}
  </label>
);

/** The login of a work board. fresh: this person has no password yet and chooses one. */
export function LoginForm({ title, name, fresh, onLogin }: { title: string; name?: string; fresh: boolean; onLogin(password: string): Promise<unknown> }) {
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    try { await onLogin(password); } catch (error) { setProblem(messageOf(error)); setPassword(''); setBusy(false); }
  };
  return (
    <main className="form-page">
      <form className="form-narrow" onSubmit={submit}>
        <h2>{title}</h2>
        <p>{fresh ? `Hello ${name}. This board holds private feedback, so it opens only with your own password.` : `${name ? `Hello ${name}. ` : ''}Log in to open this work board.`}</p>
        <div className="form-fields"><PasswordField fresh={fresh} value={password} onChange={setPassword} /></div>
        {!window.isSecureContext && <p className="form-hint">This address is not encrypted. Do not use a password that you use somewhere else.</p>}
        {problem && <p className="form-problem" role="alert">{problem}</p>}
        <button type="submit" className="btn primary" disabled={!password || busy}>{fresh ? 'Save and open' : 'Log in'}</button>
        {!fresh && <p className="form-hint">Forgot it? Ask the person who made this board to reset it and send you a new link.</p>}
      </form>
    </main>
  );
}
