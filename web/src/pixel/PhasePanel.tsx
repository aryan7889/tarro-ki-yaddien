import { Check, Minus, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { TapeState } from '../audio/tape';
import { PostcardOutline } from '../components/PostcardOutline';
import { formatDuration } from '../state/format';
import { ASSISTANT_ID, type ConversationState } from '../state/types';
import type { Phase } from './phases';

interface Props { phase: Phase; state: ConversationState; tape: TapeState; simulated: boolean; durationMs: number }

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** What a phase knows. Every figure is counted from the conversation; nothing here is generated. */
export function PhasePanel({ phase, state, tape, simulated, durationMs }: Props) {
  const { segments, participants, status } = state;
  const ended = status === 'ended', words = segments.reduce((n, s) => n + wordsIn(s.text), 0);
  const here = participants.filter((p) => p.connected).length;
  const kept = tape.clips.reduce((n, c) => n + c.bytes, 0);

  const bodies: Record<Exclude<Phase['id'], 'recording'>, ReactNode> = {
    preparation: (
      <>
        <h2>{status === 'ready' ? 'Ready when you are' : 'Before the recording'}</h2>
        <ul className="px-facts">
          <Fact ok={here > 0} title={`${here} of ${participants.length} in the room`}>{participants.map((p) => p.name).join(', ')}</Fact>
          <Fact ok title={simulated ? 'Demo script' : 'Your microphone'}>{simulated ? 'A written conversation plays. Your microphone stays off.' : 'Your browser asks for it when you start, and may send audio to its speech service to turn it into text.'}</Fact>
          {simulated
            ? <Fact title="No audio in the demo">There is nothing to play back afterwards.</Fact>
            : status === 'ready' || tape.status !== 'off'
              ? <Fact ok title="Audio kept for playback">It stays in this tab and is gone when you close it.</Fact>
              : <Fact title="Audio not kept">This conversation started in the classic interface.</Fact>}
        </ul>
      </>
    ),
    processing: !ended ? (
      <><h2>After you stop</h2><p>Your audio is saved for playback here. The words are already written down while you speak.</p></>
    ) : (
      <>
        <h2>{tape.status === 'saving' ? 'Saving your audio' : 'What was kept'}</h2>
        <ul className="px-facts">
          <Fact ok={segments.length > 0} title={`${count(segments.length, 'line')}, ${count(words, 'word')}`}>{simulated ? 'From the demo script.' : 'Written while you spoke.'}</Fact>
          {tape.status === 'saving' && <Fact title={`Audio, ${tape.saved} of ${tape.total} saved`}>This takes a moment.</Fact>}
          {tape.status === 'ready' && <Fact ok title={`Audio, ${formatDuration(tape.clips.reduce((n, c) => n + c.durationMs, 0))}`}>{kept < 1_048_576 ? `${Math.ceil(kept / 1024)} KB` : `${(kept / 1_048_576).toFixed(1)} MB`} in this tab{tape.clips.length > 1 && `, in ${tape.clips.length} parts around the pauses`}.</Fact>}
          {tape.status === 'failed' && <Fact bad title="Audio could not be kept">Your browser stopped it. The transcript is not affected.</Fact>}
          {tape.status === 'empty' && <Fact title="No audio">The microphone was never open.</Fact>}
          {tape.status === 'off' && <Fact title="No audio">{simulated ? 'The demo has no sound.' : 'This conversation started in the classic interface, which keeps none.'}</Fact>}
        </ul>
      </>
    ),
    understanding: (
      <>
        <h2>{phase.state === 'off' ? 'Not connected yet' : phase.note}</h2>
        <p>This step will find each person’s ideas. No AI is connected to the app, so nothing runs here. Below is only a count.</p>
        {segments.length > 0 && (
          <ul className="px-shares">
            {[...participants, { id: ASSISTANT_ID, name: 'AI host' }].map((p) => {
              const n = segments.filter((s) => s.speakerId === p.id).reduce((sum, s) => sum + wordsIn(s.text), 0);
              return n > 0 && <li key={p.id}><span>{p.name}</span><b><i style={{ width: `${(n / words) * 100}%` }} /></b><span>{count(n, 'word')}</span></li>;
            })}
          </ul>
        )}
      </>
    ),
    postcards: (
      <>
        <h2>{phase.state === 'off' ? 'Not connected yet' : phase.note}</h2>
        <p>Writing a postcard for each person needs the AI step before it.{ended && ' This outline holds the facts so far.'}</p>
        {ended && <PostcardOutline state={state} durationMs={durationMs} />}
      </>
    ),
    completed: (
      <>
        <h2>{phase.state === 'done' ? 'Everything is ready' : 'Not complete yet'}</h2>
        <p>{phase.state === 'done' ? 'The conversation and its postcards are ready.' : ended ? 'Your recording is ready to read and check. Understanding and postcards are not connected yet.' : 'A conversation is complete once every phase before this one is done.'}</p>
      </>
    ),
  };
  return <section className="px-panel-body" aria-label={phase.label}>{phase.id !== 'recording' && bodies[phase.id]}</section>;
}

function Fact({ ok = false, bad = false, title, children }: { ok?: boolean; bad?: boolean; title: string; children: ReactNode }) {
  const Icon = ok ? Check : bad ? X : Minus;
  return <li data-ok={ok} data-bad={bad}><Icon size={18} strokeWidth={3.5} aria-hidden="true" /><div><strong>{title}</strong><p>{children}</p></div></li>;
}
