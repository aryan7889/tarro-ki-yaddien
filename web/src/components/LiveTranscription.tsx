import { ArrowDown, Check, Mic, MicOff, Pause, Pencil, X } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { formatDuration } from '../state/format';
import { ASSISTANT_ID, type ConversationState, type MediaItem, type Participant, type TranscriptSegment } from '../state/types';
import { AudioWaveform } from './AudioWaveform';
import { CapturedSoFar } from './CapturedSoFar';
import { Portrait } from './Portrait';

interface Props {
  state: Pick<ConversationState, 'status' | 'muted' | 'segments' | 'live' | 'participants' | 'media' | 'activeSpeakerId' | 'problem'>;
  simulated: boolean;
  getLevel(): number;
  /** Left out where corrections would be lost. */
  onEdit?(id: string, text: string): void;
  onOpenMedia(id: string): void;
  /** Saathi's question, in text. */
  question?: string | null;
  /** Replaces the text shown before the recording starts. */
  welcome?: ReactNode;
  /** Shown after the last line once the recording has ended. */
  epilogue?: ReactNode;
}

export function LiveTranscription({ state, simulated, getLevel, onEdit, onOpenMedia, question, welcome, epilogue }: Props) {
  const { status, muted, segments, live, participants, media } = state;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [away, setAway] = useState(false);
  const [editing, setEditing] = useState<{ id: string; word?: string } | null>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && status !== 'ready' && pinned.current && !editing) el.scrollTop = el.scrollHeight;
  }, [segments, live, status, editing]);

  // The stage changes height when the deck below it does. Before the start its text is read from the top.
  useEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => { if (pinned.current && status !== 'ready') el.scrollTop = el.scrollHeight; });
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  const onScroll = () => {
    const el = scroller.current!;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    setAway(!pinned.current);
  };
  const jump = () => {
    pinned.current = true;
    setAway(false);
    scroller.current!.scrollTo({ top: scroller.current!.scrollHeight, behavior: 'smooth' });
  };

  const hearing = status === 'live' && !muted;
  const label =
    status === 'ready' ? 'Microphone ready'
    : status === 'paused' ? 'Recording paused'
    : status === 'ended' ? 'Recording ended'
    : muted ? 'Microphone muted'
    : 'Listening';
  const Icon = muted ? MicOff : status === 'paused' ? Pause : Mic;

  return (
    <section className="transcript" aria-label="Live transcription">
      <div className="listening" data-on={hearing}>
        <span className="mic-badge"><Icon size={16} aria-hidden="true" /></span>
        <span role="status">{label}</span>
        <AudioWaveform getLevel={getLevel} active={hearing} bars={30} />
      </div>

      {state.problem && <p className="problem" role="alert">{state.problem}</p>}
      <div role="status">{question && <p className="saathi-asks"><span>Saathi asks</span><strong dir="auto">{question}</strong></p>}</div>
      {status === 'paused' && <CapturedSoFar segments={segments} nameOf={(id) => nameOf(id, participants)} />}

      <div className="transcript-scroll" ref={scroller} onScroll={onScroll} tabIndex={0} role="log" aria-label="Transcript">
        {status === 'ready' ? welcome ?? (
          <div className="welcome">
            <h2>Talk it through. Every word lands here.</h2>
            <p>
              Your host listens and keeps track of who said what, ready to become a postcard when you finish.
              {simulated
                ? ' This demo plays a written conversation, so your microphone stays off.'
                : ' Your browser may send audio to its speech service to turn it into text.'}
            </p>
          </div>
        ) : (
          <ol className="lines">
            {segments.map((s) => (
              <Line
                key={s.id}
                segment={s}
                speaker={participants.find((p) => p.id === s.speakerId)}
                media={media.filter((m) => m.segmentId === s.id)}
                editing={editing?.id === s.id ? editing : null}
                onStartEdit={onEdit && ((word) => setEditing({ id: s.id, word }))}
                onSave={(text) => { onEdit?.(s.id, text); setEditing(null); }}
                onCancel={() => setEditing(null)}
                onOpenMedia={onOpenMedia}
              />
            ))}
            {live && (
              <li className="line is-live" aria-live="off">
                <SpeakerMark speakerId={live.speakerId} speaker={participants.find((p) => p.id === live.speakerId)} />
                <div className="line-main">
                  <Meta name={nameOf(live.speakerId, participants)} startMs={live.startMs}>
                    <span className="hearing-tag">{live.speakerId === ASSISTANT_ID ? 'Speaking' : 'Hearing now'}</span>
                  </Meta>
                  <p className="line-text">
                    {live.stable} <span className="tentative">{live.tentative}</span>
                    <span className="caret" aria-hidden="true" />
                  </p>
                </div>
              </li>
            )}
            {!live && status === 'live' && segments.length === 0 && (
              <li className="nothing-yet">{muted ? 'Unmute to start transcribing.' : 'Listening for the first words.'}</li>
            )}
            {epilogue && <li className="epilogue">{epilogue}</li>}
          </ol>
        )}
      </div>

      {away && status === 'live' && (
        <button type="button" className="jump" onClick={jump}>
          <ArrowDown size={15} aria-hidden="true" /> Back to live
        </button>
      )}
    </section>
  );
}

const nameOf = (id: string, people: Participant[]) =>
  id === ASSISTANT_ID ? 'AI host' : (people.find((p) => p.id === id)?.name ?? 'Unknown speaker');

function SpeakerMark({ speakerId, speaker }: { speakerId: string; speaker?: Participant }) {
  return (
    <span className="speaker-mark" data-ai={speakerId === ASSISTANT_ID}>
      {speaker ? <Portrait person={speaker} /> : (
        <svg viewBox="0 0 28 28" aria-hidden="true"><path d="M7 12v4M12 9v10M17 7v14M22 11v6" /></svg>
      )}
    </span>
  );
}

function Meta({ name, startMs, children }: { name: string; startMs: number; children?: ReactNode }) {
  return (
    <div className="line-meta">
      <strong>{name}</strong>
      <time>{formatDuration(startMs)}</time>
      {children}
    </div>
  );
}

interface LineProps {
  segment: TranscriptSegment;
  speaker?: Participant;
  media: MediaItem[];
  editing: { word?: string } | null;
  onStartEdit?(word?: string): void;
  onSave(text: string): void;
  onCancel(): void;
  onOpenMedia(id: string): void;
}

function Line({ segment, speaker, media, editing, onStartEdit, onSave, onCancel, onOpenMedia }: LineProps) {
  const name = nameOf(segment.speakerId, speaker ? [speaker] : []);
  return (
    <li className="line" id={`segment-${segment.id}`} data-ai={segment.speakerId === ASSISTANT_ID}>
      <SpeakerMark speakerId={segment.speakerId} speaker={speaker} />
      <div className="line-main">
        <Meta name={name} startMs={segment.startMs}>
          {segment.originalText && <span className="edited" title={`Heard as: ${segment.originalText}`}>Corrected</span>}
          {!editing && onStartEdit && (
            <button type="button" className="edit" onClick={() => onStartEdit()} aria-label={`Correct ${name}'s line at ${formatDuration(segment.startMs)}`}>
              <Pencil size={14} aria-hidden="true" /> Correct
            </button>
          )}
        </Meta>
        {editing ? (
          <Editor segment={segment} word={editing.word} onSave={onSave} onCancel={onCancel} />
        ) : (
          <p className="line-text"><WithUncertain segment={segment} onPick={(word) => onStartEdit?.(word)} /></p>
        )}
        {media.length > 0 && (
          <div className="line-media">
            {media.map((m) => (
              <button key={m.id} type="button" onClick={() => onOpenMedia(m.id)}>
                <img src={m.url} alt="" /> {m.description ?? m.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

function WithUncertain({ segment, onPick }: { segment: TranscriptSegment; onPick(word: string): void }) {
  if (!segment.uncertain?.length) return segment.text;
  return segment.text.split(' ').map((w, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      {segment.uncertain!.includes(w)
        ? <button type="button" className="unsure" title="Not sure about this word. Select to correct it." onClick={() => onPick(w)}>{w}</button>
        : w}
    </Fragment>
  ));
}

function Editor({ segment, word, onSave, onCancel }: { segment: TranscriptSegment; word?: string; onSave(t: string): void; onCancel(): void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(segment.text);
  useEffect(() => {
    const el = ref.current!;
    el.focus();
    const at = word ? segment.text.indexOf(word) : -1;
    if (at >= 0) el.setSelectionRange(at, at + word!.length);
    else el.setSelectionRange(el.value.length, el.value.length);
  }, [segment.text, word]);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) onSave(text); }
    if (e.key === 'Escape') onCancel();
  };
  return (
    <div className="editor">
      <textarea ref={ref} value={text} rows={2} aria-label="Corrected text" onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
      <div className="editor-actions">
        <button type="button" className="btn small primary" disabled={!text.trim()} onClick={() => onSave(text)}><Check size={15} aria-hidden="true" /> Save</button>
        <button type="button" className="btn small" onClick={onCancel}><X size={15} aria-hidden="true" /> Cancel</button>
      </div>
    </div>
  );
}
