import { Mic, MicOff, Pause, Play, RotateCcw, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDuration } from '../state/format';
import type { SessionStatus } from '../state/types';
import { Modal } from './Modal';

interface Props {
  status: SessionStatus;
  muted: boolean;
  getElapsed(): number;
  onStart(): void;
  onPause(): void;
  onResume(): void;
  onToggleMute(): void;
  onEnd(): void;
  onReset(): void;
}

export function ConversationControls(p: Props) {
  const [confirming, setConfirming] = useState(false);
  const { status, muted } = p;
  const running = status === 'live' || status === 'paused';
  return (
    <div className="controls" role="group" aria-label="Recording controls" data-status={status}>
      <Timer status={status} getElapsed={p.getElapsed} />
      {status !== 'ended' && (
        <button type="button" className="ctl" aria-pressed={muted} onClick={p.onToggleMute}>
          {muted ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
          <span>{muted ? 'Unmute' : 'Mute'}</span>
        </button>
      )}
      {status === 'ready' && (
        <button type="button" className="ctl main" onClick={p.onStart}><Play size={20} aria-hidden="true" /><span>Start conversation</span></button>
      )}
      {status === 'live' && (
        <button type="button" className="ctl main" onClick={p.onPause}><Pause size={20} aria-hidden="true" /><span>Pause</span></button>
      )}
      {status === 'paused' && (
        <button type="button" className="ctl main" onClick={p.onResume}><Play size={20} aria-hidden="true" /><span>Resume</span></button>
      )}
      {running && (
        <button type="button" className="ctl end" onClick={() => setConfirming(true)}><Square size={18} aria-hidden="true" /><span>End</span></button>
      )}
      {status === 'ended' && (
        <button type="button" className="ctl main" onClick={p.onReset}><RotateCcw size={19} aria-hidden="true" /><span>New conversation</span></button>
      )}
      {confirming && (
        <Modal label="End this conversation?" className="narrow" onClose={() => setConfirming(false)}>
          <h2>End this conversation?</h2>
          <p>Recording stops for everyone and can’t be resumed. The transcript and shared media stay here.</p>
          <div className="modal-actions">
            <button type="button" className="btn" autoFocus onClick={() => setConfirming(false)}>Keep talking</button>
            <button type="button" className="btn danger" onClick={() => { setConfirming(false); p.onEnd(); }}>End conversation</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Timer({ status, getElapsed }: { status: SessionStatus; getElapsed(): number }) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const read = () => setMs(getElapsed());
    read();
    if (status !== 'live') return;
    const id = setInterval(read, 250);
    return () => clearInterval(id);
  }, [status, getElapsed]);
  return (
    <div className="timer" role="timer" aria-label="Recording duration">
      <span className="rec-dot" aria-hidden="true" />
      {formatDuration(ms)}
    </div>
  );
}
