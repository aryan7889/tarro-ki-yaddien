import { Check, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDuration } from '../state/format';
import type { SessionStatus } from '../state/types';
import { scaleFor, type Phase, type PhaseId } from './phases';

interface Props {
  phases: Phase[];
  shown: PhaseId;
  onShow(id: PhaseId): void;
  status: SessionStatus;
  getElapsed(): number;
}

const SPOKEN = { done: 'done', active: 'in progress', upcoming: 'not reached', off: 'not connected', failed: 'had a problem' } as const;

/** The life of a conversation, left to right. Each phase opens its own panel. It never moves through audio. */
export function PhaseTimeline({ phases, shown, onShow, status, getElapsed }: Props) {
  return (
    <nav className="px-phases" aria-label="Conversation phases">
      <ol>
        {phases.map((p) => (
          <li key={p.id} data-state={p.state} data-phase={p.id}>
            <button type="button" aria-pressed={p.id === shown} aria-label={`${p.label}, ${SPOKEN[p.state]}. ${p.note}`} onClick={() => onShow(p.id)}>
              <span className="px-bar" aria-hidden="true">
                {p.id === 'recording' && p.state === 'active'
                  ? <LiveFill status={status} getElapsed={getElapsed} />
                  : p.progress !== undefined && <i style={{ width: `${p.progress * 100}%` }} />}
              </span>
              <span className="px-phase-name">
                {p.state === 'done' && <Check size={14} strokeWidth={3.5} aria-hidden="true" />}
                {p.state === 'failed' && <X size={14} strokeWidth={3.5} aria-hidden="true" />}
                {p.label}
              </span>
              <span className="px-phase-note">
                {p.id === 'recording' && status !== 'ready' ? <Clock status={status} getElapsed={getElapsed} note={p.note} /> : p.note}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function useElapsed(status: SessionStatus, getElapsed: () => number) {
  const [ms, setMs] = useState(getElapsed);
  useEffect(() => {
    setMs(getElapsed());
    if (status !== 'live') return;
    const id = setInterval(() => setMs(getElapsed()), 250);
    return () => clearInterval(id);
  }, [status, getElapsed]);
  return ms;
}

function LiveFill({ status, getElapsed }: Pick<Props, 'status' | 'getElapsed'>) {
  const ms = useElapsed(status, getElapsed), scale = scaleFor(ms);
  return <><i style={{ width: `${(ms / scale) * 100}%` }} /><em>{formatDuration(scale)}</em></>;
}

function Clock({ status, getElapsed, note }: Pick<Props, 'status' | 'getElapsed'> & { note: string }) {
  return <>{note}, {formatDuration(useElapsed(status, getElapsed))}</>;
}
