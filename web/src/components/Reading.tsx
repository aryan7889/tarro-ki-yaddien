import { Languages } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, messageOf, type Conversation, type Translation } from '../api';
import { READING_LANGUAGES } from '../data/languages';

const KEY = 'yaadein-reading';
/** Private browsing can refuse storage. Then the choice only lasts until the page closes. */
const saved = () => { try { const code = localStorage.getItem(KEY); return READING_LANGUAGES.some(([c]) => c === code) ? code! : ''; } catch { return ''; } };

export interface Reading {
  language: string; original: boolean; held: number; state: Translation['state'] | ''; problem: string;
  choose(language: string): void; toggle(): void;
  /** These words in the chosen language, or as they were said when there is no translation (yet). */
  say(text: string): string;
}

/** The language this person reads the family's words in. Only the words on the screen change, never a voice. */
export function useReading(room: Conversation): Reading {
  const [language, setLanguage] = useState(saved);
  const [original, setOriginal] = useState(false);
  const [found, setFound] = useState<{ language: string } & Translation>();
  const [problem, setProblem] = useState('');
  useEffect(() => { // the room refreshes every few seconds, so new lines appear by themselves
    if (!language) return;
    let here = true;
    api.words(room.id, language).then((t) => {
      if (!here) return;
      setFound((old) => (JSON.stringify(old) === JSON.stringify({ language, ...t }) ? old : { language, ...t }));
      setProblem('');
    }, (e: unknown) => { if (here) setProblem(messageOf(e)); });
    return () => { here = false; };
  }, [room, language]);
  const mine = found?.language === language ? found : undefined;
  const words = original || !language ? undefined : mine?.words;
  return {
    language, original, problem, held: mine?.held ?? 0, state: language ? mine?.state ?? 'working' : '',
    choose: (next) => { setLanguage(next); setOriginal(false); setProblem(''); try { localStorage.setItem(KEY, next); } catch { /* see saved */ } },
    toggle: () => setOriginal((o) => !o),
    say: (text) => (words && Object.hasOwn(words, text) ? words[text]! : text),
  };
}

export function ReadIn({ reading }: { reading: Reading }) {
  const { language, original, held, state, problem } = reading;
  return (
    <div className="read-in">
      <label>
        <span><Languages size={20} aria-hidden="true" /> Read in</span>
        <select value={language} onChange={(e) => reading.choose(e.target.value)}>
          <option value="">As it was spoken</option>
          {READING_LANGUAGES.map(([code, name, own]) => <option key={code} value={code}>{own ? `${name} · ${own}` : name}</option>)}
        </select>
      </label>
      {language && <button type="button" className="btn" onClick={reading.toggle}>{original ? 'Show translation' : 'Show original words'}</button>}
      {language && (
        <p role="status">
          {problem || (state === 'working' ? 'Translating. The words change as they are ready.'
            : state === 'failed' ? 'Some words could not be translated, so they are shown as they were spoken. We will try again soon.'
              : original ? 'These are the original words.' : `Translated by Sarvam, so a word can differ. The voice is always the original.${held ? ' Where we were not sure of a translation, you see the words as they were spoken.' : ''}`)}
        </p>
      )}
    </div>
  );
}
