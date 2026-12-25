import { Check, HelpCircle, Trash2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { BoardNote } from '../api';
import { Modal } from '../components/Modal';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import { asParticipant } from '../pages/people';
import { readerOf } from './layout';
import { Between, heading, KindLabel, speakerOf, speakers, type Reader } from './Note';
import { Pin } from './Pin';
import { certainty, clock } from './words';

const MARKS = [['remembered', 'I remember this now', Check], ['unclear', 'Needs clarification', HelpCircle], ['dismissed', 'Not right or not useful', Trash2]] as const;
const CLOSING = 170; // milliseconds, as in board.css

/** One note, taken off the board to look at closely: whose words they are, their real voice, and the sentences around them. */
export function Detail({ note, reader, onMark, onClose }: { note: BoardNote; reader: Reader; onMark(mark: BoardNote['mark']): Promise<string>; onClose(): void }) {
  const { room, owner, mine } = reader, say = readerOf(note, reader.say);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const going = useRef(false);
  const close = () => {
    if (going.current) return;
    going.current = true;
    setClosing(true);
    setTimeout(onClose, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : CLOSING);
  };
  const mark = async (next: BoardNote['mark']) => {
    setBusy(true);
    const wrong = await onMark(next);
    setBusy(false);
    setProblem(wrong);
    if (!wrong && next === 'dismissed') close();
  };
  const translated = note.points.some((p) => say(p.text) !== p.text);
  return (
    <Modal label={heading(note, mine)} className={`mb-modal${closing ? ' closing' : ''}`} onClose={close}>
      <div className="mb-open" data-kind={note.kind}>
        <Pin tint={0} />
        <button type="button" className="mb-close" onClick={close} aria-label="Close" data-autofocus><X size={22} aria-hidden="true" /></button>
        <KindLabel note={note} />
        <h2>{heading(note, mine)}</h2>
        {note.between && <Between note={note} say={say} />}
        <ul className="mb-voices">
          {note.points.map((p) => {
            const who = speakerOf(room, p.member_id);
            return who && (
              <li key={p.id}>
                <VoiceButton src={p.clip_url} label={`${who.person.name}, ${say(p.text)}`} />
                <div>
                  <p className="mb-said" dir="auto">{say(p.text)}</p>
                  <span className="mb-who"><span className="mb-faces"><span><Portrait person={asParticipant(who)} /></span></span>{who.person.name}, {clock(p.start_sec)} into the story</span>
                  {p.excerpt.length > 0 && (
                    <blockquote><b>{translated ? 'The original words' : 'In their words'}</b><span dir="auto">{p.excerpt.map((s, i) => <span key={i}>{s.said ? <mark>{s.text}</mark> : s.text} </span>)}</span></blockquote>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mb-sure">{certainty(note, mine ? 'your' : `${owner.person.name}’s`, speakers(note, room).map((m) => m.person.name), note.points.some((p) => p.member_id === owner.id))}</p>
        {mine ? (
          <div className="mb-marks">
            {MARKS.map(([id, label, Icon]) => (
              <button key={id} type="button" className="mb-mark" data-mark={id} aria-pressed={note.mark === id} disabled={busy} onClick={() => void mark(note.mark === id ? null : id)}>
                <Icon size={18} aria-hidden="true" /> {note.mark === 'dismissed' && id === 'dismissed' ? 'Put it back' : label}
              </button>
            ))}
          </div>
        ) : <p className="mb-sure">Only {owner.person.name} can mark the notes on this board.</p>}
        {problem && <p role="alert">{problem}</p>}
      </div>
    </Modal>
  );
}
