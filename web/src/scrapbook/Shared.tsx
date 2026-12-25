import { useMemo } from 'react';
import type { Conversation, Postcard, SharedCard } from '../api';
import type { StickerName } from '../postcard-library/stickers.ts';
import { readerOf } from '../board/layout';
import { fullness, momentsPages, roomOf, type Slip } from './moments.ts';
import { seedOf } from './pages.ts';
import { BookFrame } from './Scrapbook';
import { SharedSpread, type SharedBook, type SharedPage } from './SharedPages';
import { paperOf, type Keepsake } from './Spread';

function plan(book: SharedBook, moments: SharedCard['moments'], wide: boolean, height: number): SharedPage[] {
  const room = roomOf(wide, height);
  const photos = [...book.room.photos], cover = photos.shift() ?? null, used = new Set<StickerName>();
  // The pages are planned from the words that are shown, so a longer translation gets its room.
  const shown = moments.map((m) => { const say = readerOf({ kind: m.different ? 'different' : 'missed', points: m.points }, book.say); return { ...m, points: m.points.map((p) => ({ ...p, text: say(p.text) })) }; });
  const keep = (half: Slip[], beside: Slip[]): Keepsake | null => {
    if (fullness(half, room) > 0.6) return null;
    const mine = photos.splice(0, 1);
    const drawings = [...new Set([...half, ...beside].filter((s) => !s.different).flatMap((s) => s.points.flatMap((p) => book.drawings.get(p.clip_url) ?? [])))].filter((d) => !used.has(d)).slice(0, mine.length ? 1 : 3);
    drawings.forEach((d) => used.add(d));
    return mine.length || drawings.length ? { photos: mine, drawings } : null;
  };
  return [{ kind: 'cover', title: 'Cover', photo: cover }, ...momentsPages(shown, wide, room).map((page): SharedPage =>
    ({ kind: 'moments', title: 'What we remember', ...page, leftKeep: keep(page.left, []), rightKeep: wide ? keep(page.right, page.left) : null }))];
}

/** Everyone's postcard: every moment of the conversation once, in the voices of all who told it. */
export function SharedScrapbook({ room, shared, cards, say }: { room: Conversation; shared: SharedCard; cards: Postcard[]; say(text: string): string }) {
  const drawings = useMemo(() => new Map(cards.flatMap((c) => c.points.map((p) => [p.clip_url, c.scrapbook?.[p.ref]?.drawings ?? []] as const))), [cards]);
  const openui = shared.design?.openui ?? null;
  // The words are already in the reader's language here, so nothing is translated twice.
  const book: SharedBook = { room, seed: seedOf(room.id + (openui ?? '')), stories: shared.stories, openui, say, drawings };
  return (
    <BookFrame title={room.title} name="Everyone’s postcard" face={null} pages={(wide, height) => plan(book, shared.moments, wide, height)}
      draw={(page, i, wide, mini) => <SharedSpread page={page} index={i} book={{ ...book, say: (t) => t }} wide={wide} paper={paperOf(book.seed, i)} mini={mini} />} />
  );
}
