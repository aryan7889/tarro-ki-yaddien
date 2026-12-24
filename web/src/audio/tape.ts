/** One stretch of sound. Muting and pausing close the microphone, so a recording can have several. */
export interface Clip {
  /** Where it sits in the recording. */
  startMs: number;
  durationMs: number;
  audio: HTMLAudioElement;
  bytes: number;
}
export interface TapeState {
  /** off: nothing is kept. empty: the recording ended without any sound. */
  status: 'off' | 'recording' | 'saving' | 'ready' | 'empty' | 'failed';
  clips: Clip[];
  /** Stretches saved so far, out of `total`. Real counts, only meaningful while saving. */
  saved: number;
  total: number;
}
/** What the speech engine needs: it hands over the microphone it has already opened. */
export interface TapeInput {
  attach(stream: MediaStream, atMs: number): void;
  detach(): void;
}
export interface Tape extends TapeInput {
  /** Called at the start of a conversation. Keeps nothing unless `keep` is true. */
  begin(keep: boolean): void;
  finish(): void;
  clear(): void;
  get(): TapeState;
  subscribe(listener: () => void): () => void;
}

const BLANK: TapeState = { status: 'off', clips: [], saved: 0, total: 0 };
const FORMATS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

/** Keeps a conversation's sound in this tab's memory. Nothing is uploaded or written to disk. */
export function createTape(): Tape {
  const listeners = new Set<() => void>();
  let state = BLANK;
  let keep = false;
  let session = 0;
  let recorder: MediaRecorder | null = null;
  let pieces: Promise<{ startMs: number; blob: Blob }>[] = [];
  const set = (next: Partial<TapeState>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

  function detach() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
  }

  function clear() {
    session++;
    keep = false;
    detach();
    pieces = [];
    state.clips.forEach((c) => { c.audio.pause(); URL.revokeObjectURL(c.audio.src); });
    set(BLANK);
  }

  return {
    begin(wanted) {
      clear();
      keep = wanted;
      if (keep) set({ status: 'recording' });
    },
    attach(stream, atMs) {
      if (!keep) return;
      detach();
      try {
        const mimeType = FORMATS.find((f) => MediaRecorder.isTypeSupported(f));
        const r = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 });
        const chunks: Blob[] = [], asked = performance.now();
        let startMs = atMs;
        r.onstart = () => { startMs = atMs + performance.now() - asked; };
        r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        pieces.push(new Promise((done) => { r.onstop = () => done({ startMs, blob: new Blob(chunks, { type: r.mimeType }) }); }));
        r.start();
        recorder = r;
      } catch (error) {
        // The transcript does not depend on this, so the conversation goes on.
        console.error('The audio could not be kept.', error);
        keep = false;
        set({ status: 'failed' });
      }
    },
    detach,
    async finish() {
      detach();
      if (!keep) return;
      const mine = session;
      set({ status: 'saving', total: pieces.length, saved: 0 });
      let failed = false;
      for (const piece of pieces) {
        const { startMs, blob } = await piece;
        const clip = blob.size ? await load(blob, startMs).catch(() => { failed = true; return null; }) : null;
        if (mine !== session) { if (clip) URL.revokeObjectURL(clip.audio.src); return; }
        set({ saved: state.saved + 1, clips: clip ? [...state.clips, clip] : state.clips });
      }
      set({ status: state.clips.length ? 'ready' : failed ? 'failed' : 'empty' });
    },
    clear,
    get: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

/** Recorded files do not carry their length, and cannot be searched until the browser has read to the end. */
function load(blob: Blob, startMs: number): Promise<Clip> {
  const audio = new Audio();
  return new Promise<Clip>((resolve, reject) => {
    const measured = () => {
      if (!Number.isFinite(audio.duration)) return;
      audio.ondurationchange = null;
      audio.currentTime = 0;
      resolve({ startMs, durationMs: audio.duration * 1000, audio, bytes: blob.size });
    };
    audio.onerror = () => { URL.revokeObjectURL(audio.src); reject(new Error('The browser could not read its own recording.')); };
    audio.ondurationchange = measured;
    audio.onloadedmetadata = () => { if (!Number.isFinite(audio.duration)) audio.currentTime = 1e7; };
    audio.preload = 'auto';
    audio.src = URL.createObjectURL(blob);
  });
}
