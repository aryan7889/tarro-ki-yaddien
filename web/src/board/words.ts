import type { BoardNote } from '../api';
import type { Kind } from './layout';

/** The fixed words of the board. The AI writes none of them. */
export const KINDS: Record<Kind, { label: string; mine: string[]; others: string[] }> = {
  missed: { label: 'Not in the story', mine: ['Wait, I missed this!', 'I left this out', 'This was there too'], others: ['Others told this', 'This was there too'] },
  detail: { label: 'Small detail', mine: ['A small detail', 'Easy to miss'], others: ['A small detail', 'Easy to miss'] },
  gap: { label: 'Timeline', mine: ['What came in between?'], others: ['What came in between?'] },
  different: { label: 'Told differently', mine: ['Different memory', 'Two ways to tell it'], others: ['Different memory', 'Two ways to tell it'] },
  open: { label: 'Unanswered', mine: [], others: [] },
};
/** The server chooses one of these (ASKS in engine/notes.py). */
export const ASKS = { next: 'What happened after this?', why: 'Why did this happen?', who: 'Who did this?' };

/** How sure this note is. Shown when it is opened. */
export function certainty(note: BoardNote, whose: string, names: string[], owner: boolean) {
  const people = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!;
  switch (note.kind) {
    case 'different': return `${people} each said this in their own story. The versions differ, and the app does not decide between them.${owner ? '' : ` We did not find any of them in ${whose} story.`}`;
    case 'open': return `${people} said this. We did not find the rest in anyone’s story. The question is from the app, not from a person.`;
    case 'gap': return `${people} said this. We did not find it in ${whose} story. The order is how it was told, which may not be how it happened.`;
    default: return `${people} said this. We did not find it in ${whose} story, so it may be missing there, or it may only be remembered differently.`;
  }
}
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
