/** node scripts/postcard.ts prompt   writes the AI's instructions, made by OpenUI from the postcard parts
 *  node scripts/postcard.ts choices  prints the layouts, colour sets and stickers
 *  node scripts/postcard.ts check    reads {program, points: {id: text}, photos, things, avoid} as JSON and answers {problems, look} */
import { createLibrary, createParser, defineComponent } from '@openuidev/lang-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { repeated, unknown } from '../src/postcard-library/arrange.ts';
import { build, COLOURS, LAYOUTS, LIBRARY_VERSION, STICKER_NAMES, type Part, type PhotoFrameProps, type PostcardProps, type SceneProps } from '../src/postcard-library/schema.ts';

interface Library { prompt(options?: object): string; toJSONSchema(): object; root?: string }
export interface Job { program: string; points: Record<string, string>; photos: string[]; things: string[]; avoid: { layout: string; colours: string }[] }

const library = build(defineComponent, createLibrary as (library: unknown) => Library);
export const PROMPT_FILE = new URL('../src/postcard-library/prompt.txt', import.meta.url);
/** OpenUI's advice about tables, charts and forms does not fit a postcard. Our own rules follow in engine/prompts.py. */
export const prompt = () => `${library.prompt({ toolCalls: false, bindings: false }).replace(/## Important Rules\n(- .*\n)+/, '').trim()}\n`;

const SCRIPTS = ['Latin', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Arabic', 'Ol_Chiki', 'Meetei_Mayek']
  .map((name) => new RegExp(`\\p{Script=${name}}`, 'u'));
const words = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** Everything that would make a card broken, untrue or a copy. Never a judgement of taste. */
export function check({ program, points, photos, things, avoid }: Job) {
  // The language can also hold state, queries and actions. A postcard needs none of them.
  if (/[@$]|\b(Query|Mutation|Action)\s*\(/.test(program.replace(/"(\\.|[^"\\])*"/g, '""'))) return { problems: ['use only the listed components'] };
  const { root, meta } = createParser(library.toJSONSchema() as never, library.root).parse(program);
  const problems = meta.errors.map((e) => `${e.component ?? ''} ${e.path ?? ''}: ${e.message}`.trim());
  if (meta.unresolved.length) problems.push(`used but never defined: ${meta.unresolved.join(', ')}`);
  if (!problems.length && (meta.incomplete || root?.typeName !== 'Postcard')) problems.push('the program is not complete; it must define root = Postcard(...)');
  if (problems.length) return { problems };

  const card = root!.props as unknown as PostcardProps;
  const all = <P,>(name: string) => (card.parts as Part[]).filter((p) => p.typeName === name) as unknown as Part<P>[];
  for (const [name, least, most] of [['Scene', 1, 1], ['CardTitle', 1, 1], ['Highlight', 1, 1], ['VoicePoints', 0, 1], ['PhotoFrame', 0, 1], ['VoicePattern', 0, 1]] as const) {
    const count = all(name).length;
    if (count < least) problems.push(`${name} is missing from the parts of Postcard`);
    if (count > most) problems.push(`use ${name} only once`);
  }
  const title = all<{ words: string }>('CardTitle')[0]?.props.words ?? '';
  if (title && (words(title) > 6 || title.length > 60)) problems.push('the title must have at most 6 words');
  if (!title.trim() && all('CardTitle').length) problems.push('the title is empty');
  const ids = Object.keys(points), told = Object.values(points).join(' ');
  if (SCRIPTS.some((s) => s.test(title) && !s.test(told))) problems.push('write the title in the language and script of the points');
  // A forgotten point is no problem: Postcard adds it at the end.
  const extra = unknown(card.parts, ids), twice = repeated(card.parts);
  if (extra.length) problems.push(`there is no point ${extra.join(', ')}; the points are ${ids.join(', ')}`);
  if (twice.length) problems.push(`these points are used twice: ${twice.join(', ')}`);
  const stickers = all<SceneProps>('Scene')[0]?.props.stickers ?? [];
  // Only things the person named may be drawn. A story that names nothing we can draw gets a quiet scene.
  const least = Math.min(2, things.length);
  if (all('Scene').length && (stickers.length < least || stickers.length > 5)) problems.push(`the scene has ${stickers.length} stickers; use ${least} to 5`);
  for (const { props } of stickers) if (!things.includes(props.name)) problems.push(`"${props.name}" was not mentioned; you may only draw: ${things.join(', ') || 'nothing'}`);
  const drawn = new Set(stickers.map((s) => s.props.name)), time = all<SceneProps>('Scene')[0]?.props.time;
  if (drawn.has('sun') && (time === 'night' || drawn.has('moon') || drawn.has('stars'))) problems.push('the sun cannot be in the same sky as the night, the moon or the stars');
  for (const { props } of all<PhotoFrameProps>('PhotoFrame')) if (!photos.includes(props.photoId)) problems.push(`there is no photo ${props.photoId}; leave PhotoFrame out`);
  if (avoid.some((a) => a.layout === card.layout)) problems.push(`the layout "${card.layout}" was used by a recent card; choose another`);
  if (avoid.some((a) => a.colours === card.colours)) problems.push(`the colours "${card.colours}" were used by a recent card; choose others`);
  return { problems, look: { layout: card.layout, colours: card.colours }, version: LIBRARY_VERSION };
}

if (process.argv[2] === 'prompt') writeFileSync(PROMPT_FILE, prompt());
if (process.argv[2] === 'choices') console.log(JSON.stringify({ layouts: LAYOUTS, colours: COLOURS, stickers: STICKER_NAMES }));
if (process.argv[2] === 'check') console.log(JSON.stringify(check(JSON.parse(readFileSync(0, 'utf8')) as Job)));
