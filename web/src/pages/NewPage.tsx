import { useEffect, useState, type FormEvent } from 'react';
import { api, messageOf, type ConversationType, type SavedPerson } from '../api';
import { FacePicker } from '../components/AddPersonDialog';
import { PasswordField, SHORTEST_PASSWORD } from '../components/LoginForm';
import { navigate, roomPath } from '../router';
import { ListLink, Message, Page } from './Page';
import { PeoplePicker } from './PeoplePicker';
import { rememberLink, TYPES } from './people';

/** Choose people: type, title, question and who is in it. Creating makes one private link per person. */
export function NewPage({ board }: { board: boolean }) {
  const [ready, setReady] = useState(false);
  const [known, setKnown] = useState(false);
  const [myName, setMyName] = useState('');
  const [myPhoto, setMyPhoto] = useState<{ file: File; url: string }>();
  const [type, setType] = useState<ConversationType>(board ? 'family' : 'memory');
  const [work, setWork] = useState<'new' | 'password' | 'open'>('new');
  const [password, setPassword] = useState('');
  const [title, setTitle] = useState('');
  const [question, setQuestion] = useState('');
  const [people, setPeople] = useState<SavedPerson[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [otherNames, setOtherNames] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    setProblem('');
    api.me().then(async ({ person, suggested_name, work: login }) => {
      setWork(login);
      if (person) setPeople(await api.people());
      setKnown(!!person);
      setMyName(person?.name ?? suggested_name);
      setReady(true);
    }).catch((e: unknown) => setProblem(messageOf(e)));
  };
  useEffect(load, []);

  if (!ready) {
    return problem
      ? <Message title="This page could not be loaded"><p>{problem}</p><button type="button" className="btn primary" onClick={load}>Try again</button></Message>
      : <Page><main /></Page>;
  }

  const saveMe = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await api.saveMe({ name: myName.trim(), portrait: 4, photo: myPhoto?.file });
      setPeople(await api.people());
      setKnown(true);
    } catch (error) { setProblem(messageOf(error)); }
    setBusy(false);
  };
  const trouble = problem && <p className="form-problem" role="alert">{problem}</p>;

  if (!known) {
    return (
      <Page action={<ListLink />}>
        <main className="form-page">
          <form key="me" className="form-narrow" onSubmit={saveMe}>
            <h2>First, who are you?</h2>
            <p>The people you invite see this name and picture.</p>
            <div className="add-row">
              <FacePicker portrait={4} photoUrl={myPhoto?.url} onPhoto={(file) => setMyPhoto({ file, url: URL.createObjectURL(file) })} />
              <label className="field">Your name<input value={myName} onChange={(e) => setMyName(e.target.value)} maxLength={40} required autoFocus autoComplete="given-name" /></label>
            </div>
            {trouble}
            <button type="submit" className="btn primary" disabled={!myName.trim() || busy}>Continue</button>
          </form>
        </main>
      </Page>
    );
  }

  const isBoard = type !== 'memory';
  const namesOf = (p: SavedPerson) => otherNames[p.id] ?? p.other_names.join(', ');
  const asksPassword = type === 'work' && work !== 'open';
  const chosen = people.filter((p) => selected.includes(p.id));
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      const { id, links } = await api.create({
        type, title: title.trim(), question: question.trim(),
        ...(asksPassword && { password }), people: chosen.map((p) => ({ id: p.id, ...(isBoard && { other_names: namesOf(p).split(',') }) })),
      });
      links.forEach(rememberLink);
      navigate(roomPath(id), true);
    } catch (error) { setProblem(messageOf(error)); setBusy(false); }
  };

  return (
    <Page action={<ListLink />}>
      <main className="form-page">
        <form key="create" onSubmit={create}>
          <h2>{isBoard ? 'New board' : 'New conversation'}</h2>
          <fieldset>
            <legend>What are you making?</legend>
            <div className="types">
              {TYPES.map((t) => (
                <button key={t.id} type="button" aria-pressed={type === t.id} onClick={() => setType(t.id)}>
                  <strong>{t.label}</strong><span>{t.about}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="form-fields">
            <label className="field">Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required placeholder={type === 'work' ? 'June feedback' : isBoard ? 'Our family' : 'Our Shimla trip'} /></label>
            <label className="field">A question to help people start (optional)<input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={160} placeholder="What do you remember most?" /></label>
          </div>
          <fieldset>
            <legend>Who is in it, besides you?</legend>
            <PeoplePicker people={people} selectedIds={selected} onChange={setSelected}
              onSaved={(p) => { setPeople((all) => [...all, p]); setSelected((ids) => [...ids, p.id]); }} />
          </fieldset>
          {isBoard && chosen.length > 0 && (
            <fieldset>
              <legend>What else might the speaker call them?</legend>
              <p className="form-hint">Separate names with commas, for example: Rajesh, son. They help each line reach the right person.</p>
              <div className="form-fields">
                {chosen.map((p) => (
                  <label key={p.id} className="field">{p.name}<input value={namesOf(p)} onChange={(e) => setOtherNames((all) => ({ ...all, [p.id]: e.target.value }))} autoComplete="off" /></label>
                ))}
              </div>
            </fieldset>
          )}
          {asksPassword && (
            <fieldset>
              <legend>Your login</legend>
              <p className="form-hint">A work board holds private feedback, so everyone on it logs in with their own password. {work === 'new' ? 'This one is yours.' : ''}</p>
              <div className="form-fields"><PasswordField fresh={work === 'new'} value={password} onChange={setPassword} /></div>
            </fieldset>
          )}
          {trouble}
          <div className="form-end">
            <button type="submit" className="btn primary" disabled={!title.trim() || !chosen.length || busy || (asksPassword && password.length < (work === 'new' ? SHORTEST_PASSWORD : 1))}>Create</button>
            <p>{chosen.length ? 'Everyone gets their own private link to join.' : 'Choose at least one person.'}</p>
          </div>
        </form>
      </main>
    </Page>
  );
}
