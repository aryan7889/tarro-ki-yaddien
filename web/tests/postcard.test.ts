import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { check, prompt, PROMPT_FILE } from '../scripts/postcard.ts';
import { forgotten } from '../src/postcard-library/arrange.ts';
import { ground } from '../src/postcard-library/grounds.ts';
import { standing } from '../src/postcard-library/places.ts';
import { COLOURS, GROUNDS } from '../src/postcard-library/schema.ts';
import { PIXELS, STICKERS } from '../src/postcard-library/stickers.ts';

const good = `root = Postcard("tall", "rainy-night", [scene, title, top, rest, voice])
scene = Scene("night", "railway", [train, tea])
train = Sticker("train", "left", "large")
tea = Sticker("tea glass", "right", "small")
title = CardTitle("Tea in the rain")
top = Highlight("p3", "quote")
rest = VoicePoints(["p1", "p2"], "lines")
voice = VoicePattern("rangoli")`;
const run = (program: string, more = {}) => check({ program, points: { p1: 'The train stopped', p2: 'Papa bought tea', p3: 'She laughed' }, photos: [], things: ['train', 'tea glass', 'sun', 'house'], avoid: [], ...more });
const refused = (from: string, to: string, why: RegExp, more = {}) => {
  assert.ok(good.includes(from), from);
  assert.match(run(good.replace(from, to), more).problems.join('\n'), why);
};

test('a good card passes and tells its look', () => {
  assert.deepEqual(run(good), { problems: [], look: { layout: 'tall', colours: 'rainy-night' }, version: '1' });
});

test('a card that is broken, untrue or a copy is refused', () => {
  refused('Highlight("p3", "quote")', 'Highlight("p9", "quote")', /no point p9/);
  refused('["p1", "p2"]', '["p1", "p2", "p3"]', /used twice: p3/);
  refused('"tea glass"', '"moon"', /moon" was not mentioned/);
  refused('"tea glass", "right"', '"sun", "sky"', /the sun cannot/);
  refused('Tea in the rain', 'बारिश में चाय', /language and script/);
  refused('[train, tea]', '[train]', /1 stickers/);
  assert.deepEqual(run(good.replace('[train, tea]', '[]'), { things: [] }).problems, []);
  refused('Tea in the rain', 'One two three four five six seven', /at most 6/);
  refused('"train", "left"', '"spaceship", "left"', /./);
  refused('voice = VoicePattern("rangoli")', 'voice = PhotoFrame("photo-1", "arch")', /no photo/);
  refused('voice = VoicePattern("rangoli")', '', /never defined/);
  refused('"tall"', '"tall"', /was used by a recent card/, { avoid: [{ layout: 'tall', colours: 'snow-day' }] });
  assert.ok(run('Here is your card').problems.length);
});

test('a card holds no state, questions to a server or actions', () => {
  for (const extra of ['$x = 1', 'q = Query("points", {}, [])', 'a = Mutation("remove", {})', 'b = @Run(a)']) assert.ok(run(`${good}\n${extra}`).problems.length, extra);
  assert.deepEqual(run(good.replace('Tea in the rain', 'Tea @ $5')).problems, []);
});

test('a forgotten point is still shown', () => {
  assert.deepEqual(run(good.replace('["p1", "p2"]', '["p1"]')).problems, []);
  assert.deepEqual(forgotten([{ typeName: 'Highlight', props: { pointId: 'p2' } }], ['p1', 'p2', 'p3']), ['p1', 'p3']);
});

test('the AI reads the instructions of these exact parts', () => {
  assert.equal(readFileSync(PROMPT_FILE, 'utf8').replaceAll('\r\n', '\n'), prompt(), 'run: node scripts/postcard.ts prompt');
});

test('every sticker is a 12 by 12 drawing in known colours', () => {
  for (const [name, drawing] of Object.entries(STICKERS)) {
    const rows = drawing.split('|');
    assert.ok(rows.length === 12 && rows.every((r) => r.length === 12 && [...r].every((c) => c === '.' || PIXELS[c])), name);
  }
});

test('every colour set is easy to read', () => {
  const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number]; return (x + 0.05) / (y + 0.05); };
  for (const name of COLOURS) {
    const line = css.split('\n').find((l) => l.startsWith(`[data-colours='${name}']`));
    assert.ok(line, name);
    const c = Object.fromEntries([...line.matchAll(/--c-([\w-]+): (#\w{6})/g)].map((m) => [m[1], m[2]])) as Record<string, string>;
    for (const [a, b] of [['ink', 'ground'], ['ink', 'panel'], ['soft', 'ground'], ['soft', 'panel'], ['on-accent', 'accent']] as const) {
      assert.ok(contrast(c[a]!, c[b]!) >= 4.5, `${name}: ${a} on ${b} is ${contrast(c[a]!, c[b]!).toFixed(2)}`);
    }
  }
});

test('things in a scene never hide each other', () => {
  for (const width of [80, 120, 156]) for (let n = 1; n <= 5; n++) {
    const row = standing(Array.from({ length: n }, (_, i) => ({ name: 'house' as const, place: (['center', 'left', 'right'] as const)[i % 3]!, size: 'large' as const })), width, 3);
    row.forEach((s, i) => assert.ok(s.x >= 0 && s.x + s.scale * 12 <= width && (!i || s.x >= row[i - 1]!.x + row[i - 1]!.scale * 12), `${n} in ${width}`));
  }
});

test('every ground is made of whole boxes', () => {
  for (const kind of GROUNDS) for (const [w, h, y] of [[120, 68, 54], [80, 190, 176], [56, 190, 176], [156, 42, 34], [72, 76, 62]] as const) for (const box of ground(kind, w, h, y)) {
    assert.ok(box.length >= 5 && box.slice(0, 4).every((n) => Number.isFinite(n)) && box[2] > 0 && box[3] > 0 && String(box[4]).startsWith('var('), kind);
  }
});
