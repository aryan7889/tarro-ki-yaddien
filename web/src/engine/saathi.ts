/** When Saathi asks. It waits until the person has told something and then stays quiet, and it never talks over them. */
export type Mood = 'listening' | 'processing' | 'speaking';

const QUIET_MS = 4000;
/** Quieter than this is the room, not a voice. */
const VOICE = 0.2;
const FIRST_WORDS = 12;
/** So many new words before the next question, and a question goes away once they have said a few. */
const NEW_WORDS = 10;
const ANSWER_WORDS = 5;
const MOST = 6;

interface Options {
  ask(said: string, asked: string[]): Promise<string | null>;
  show(mood: Mood, question: string | null): void;
}

export function createSaathi({ ask, show }: Options, now = () => performance.now()) {
  let text = '';
  let quietSince = now();
  let mood: Mood = 'listening';
  let question: string | null = null;
  let needed = FIRST_WORDS;
  let answeredAt = 0;
  const asked: string[] = [];
  /** Bumped when they speak again, so an answer that comes too late is dropped. */
  let turn = 0;
  const set = (next: Mood, words = question) => {
    if (next === mood && words === question) return;
    mood = next;
    question = words;
    show(mood, question);
  };

  return {
    /** Call a few times a second. on: recording, not paused and not muted. */
    tick(on: boolean, level: number, said: string) {
      const words = said.split(/\s+/).filter(Boolean).length;
      if (!on || level > VOICE || said !== text) {
        text = said;
        quietSince = now();
        turn++;
        set('listening', question && words >= answeredAt ? null : question);
        return;
      }
      if (mood !== 'listening' || asked.length >= MOST || words < needed || now() - quietSince < QUIET_MS) return;
      const mine = turn;
      needed = words + NEW_WORDS;
      set('processing', null);
      ask(said, asked).catch(() => null).then((answer) => {
        if (mine !== turn) return;
        if (!answer) { set('listening'); return; }
        asked.push(answer);
        answeredAt = words + ANSWER_WORDS;
        set('speaking', answer);
      });
    },
    reset() {
      turn++;
      text = '';
      needed = FIRST_WORDS;
      asked.length = 0;
      quietSince = now();
      set('listening', null);
    },
  };
}
