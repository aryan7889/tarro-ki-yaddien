import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { api, messageOf, type Story } from '../api';

/** What was heard, sentence by sentence. Only its speaker sees and corrects it here; the voice never changes. */
export function StoryWords({ recordingId, onChanged }: { recordingId: string; onChanged(): Promise<unknown> }) {
  const [story, setStory] = useState<Story>();
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem('');
    try { await work(); } catch (e) { setProblem(messageOf(e)); }
    setBusy(false);
  };
  const load = () => api.story(recordingId).then((s) => { setStory(s); setChanged(s.edited); });
  const save = () => run(async () => { await api.correctSentence(editing!.id, editing!.text); await load(); setEditing(null); });

  return (
    <details className="words" onToggle={(e) => { if (e.currentTarget.open && !story) void run(load); }}>
      <summary>Read and correct what we heard</summary>
      {story && (
        <ol>
          {story.sentences.map((s) => (
            <li key={s.id}>
              {editing?.id === s.id ? (
                <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
                  <label className="field">Write it as you said it
                    <input dir="auto" autoFocus maxLength={1000} value={editing.text} onChange={(e) => setEditing({ id: s.id, text: e.target.value })} />
                  </label>
                  <button type="submit" className="btn small primary" disabled={busy || !editing.text.trim()}>Save</button>
                  <button type="button" className="btn small" onClick={() => setEditing(null)}>Cancel</button>
                </form>
              ) : (
                <><span dir="auto">{s.text}</span><button type="button" className="btn small icon" aria-label={`Correct: ${s.text}`} onClick={() => setEditing({ id: s.id, text: s.text })}><Pencil size={16} aria-hidden="true" /></button></>
              )}
            </li>
          ))}
        </ol>
      )}
      {changed && (
        <div className="words-update">
          <p>Your corrections are saved. Update the postcard to use them. It also gets a new design.</p>
          <button type="button" className="btn small primary" disabled={busy} onClick={() => void run(async () => { await api.retryRecording(recordingId); await onChanged(); })}>Update my postcard</button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </details>
  );
}
