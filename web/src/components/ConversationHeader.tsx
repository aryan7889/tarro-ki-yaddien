import { FlaskConical, Mic } from 'lucide-react';
import type { AssistantState } from '../state/types';
import { Brand } from './Brand';

export type Source = 'mic' | 'demo';
export type View = 'classic' | 'pixel';

interface Props {
  title: string;
  source: Source;
  micSupported: boolean;
  /** Switching starts a new conversation, so it waits until recording is over. */
  canSwitch: boolean;
  onSource(source: Source): void;
  language: string;
  languages: readonly (readonly [tag: string, label: string])[];
  onLanguage(tag: string): void;
  previewState: AssistantState | null;
  onPreviewState(state: AssistantState | null): void;
  view: View;
  onView(view: View): void;
  /** This conversation's sound is being kept for playback. */
  keepsAudio: boolean;
}

const STATES: (AssistantState | null)[] = [null, 'idle', 'listening', 'processing', 'speaking'];

export function ConversationHeader(p: Props) {
  const demo = p.source === 'demo';
  return (
    <header className="header">
      <Brand />
      <h1>{p.title}</h1>
      <button type="button" className="demo-chip" popoverTarget="source-panel">
        {demo ? <FlaskConical size={15} aria-hidden="true" /> : <Mic size={15} aria-hidden="true" />}
        {demo ? 'Demo speech' : 'Microphone'}
      </button>
      {p.view === 'pixel' && <button type="button" className="demo-chip px-exit" onClick={() => p.onView('classic')}>Classic view</button>}
      <div id="source-panel" popover="auto" className="demo-panel">
        <h2>{demo ? 'This session is simulated' : 'Listening to your microphone'}</h2>
        <p>
          {demo
            ? 'The conversation is a written script. Your microphone is off and nothing is recorded or sent.'
            : 'Your browser turns speech into text. Chrome and Edge usually send the audio to Google or Microsoft to do that. '}
          {!demo && (p.keepsAudio ? 'This conversation’s audio is kept in this tab so you can play it back, and is gone when you close it.' : p.view === 'pixel' ? 'The pixel interface keeps the audio in this tab for playback, until you close it.' : 'This app saves no audio.')}
        </p>
        <fieldset disabled={!p.canSwitch}>
          <legend>Speech comes from</legend>
          <div className="segmented">
            <button type="button" aria-pressed={!demo} disabled={!p.micSupported} onClick={() => p.onSource('mic')}>Microphone</button>
            <button type="button" aria-pressed={demo} onClick={() => p.onSource('demo')}>Demo script</button>
          </div>
        </fieldset>
        {!p.micSupported && <p className="panel-note">This browser has no speech recognition. Open the page in Chrome or Edge to use your microphone.</p>}
        {!p.canSwitch && <p className="panel-note">End this conversation to switch.</p>}
        {!demo && (
          <label className="field">
            Spoken language
            <select value={p.language} onChange={(e) => p.onLanguage(e.target.value)}>
              {p.languages.map(([tag, label]) => <option key={tag} value={tag}>{label}</option>)}
            </select>
          </label>
        )}
        <fieldset>
          <legend>Preview the host</legend>
          <div className="segmented">
            {STATES.map((s) => (
              <button key={s ?? 'auto'} type="button" aria-pressed={p.previewState === s} popoverTarget="source-panel" popoverTargetAction="hide" onClick={() => p.onPreviewState(s)}>
                {s ? s[0]!.toUpperCase() + s.slice(1) : 'Follow session'}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Interface</legend>
          <div className="segmented">
            <button type="button" aria-pressed={p.view === 'classic'} onClick={() => p.onView('classic')}>Classic</button>
            <button type="button" aria-pressed={p.view === 'pixel'} onClick={() => p.onView('pixel')}>Pixel (experiment)</button>
          </div>
        </fieldset>
      </div>
    </header>
  );
}
