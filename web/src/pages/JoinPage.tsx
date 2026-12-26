import { useEffect, useState } from 'react';
import { api, ApiError, messageOf } from '../api';
import { LoginForm } from '../components/LoginForm';
import { navigate, roomPath } from '../router';
import { Message, Page } from './Page';

/** Opens a private link and goes straight in. The link does not stay in the history. */
export function JoinPage({ token }: { token: string }) {
  const [problem, setProblem] = useState<unknown>(null);
  const [login, setLogin] = useState<{ name: string; title: string; new: boolean }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let left = false;
    // Waiting one tick means a screen that is mounted twice in development still joins once.
    const id = setTimeout(() => {
      api.join(token).then(
        (joined) => { if (!left) { if (joined.login) setLogin(joined.login); else navigate(roomPath(joined.conversation_id), true); } },
        (e: unknown) => { if (!left) setProblem(e); },
      );
    });
    return () => { left = true; clearTimeout(id); };
  }, [token, attempt]);

  if (login) {
    return (
      <Page>
        <LoginForm title={login.title} name={login.name} fresh={login.new}
          onLogin={(password) => api.joinWithPassword(token, password).then(({ conversation_id }) => navigate(roomPath(conversation_id), true))} />
      </Page>
    );
  }
  if (!problem) return <Page><main /></Page>;
  if (problem instanceof ApiError && problem.status === 404) {
    return <Message title="This link does not work"><p>It may have been replaced by a newer one. Ask the person who sent it for a new link.</p></Message>;
  }
  return <Message title="You could not join yet"><p>{messageOf(problem)}</p><button type="button" className="btn primary" onClick={() => { setProblem(null); setAttempt((n) => n + 1); }}>Try again</button></Message>;
}
