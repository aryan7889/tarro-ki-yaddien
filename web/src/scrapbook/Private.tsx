import { useMemo } from 'react';
import type { PrivateCard } from '../api';
import { Portrait } from '../components/Portrait';
import { face } from '../pages/people';
import { PixelSticker } from '../postcard-library/Scene';
import type { StickerName } from '../postcard-library/stickers.ts';
import { seedOf, titledPages, type NotesPage } from './pages.ts';
import { BookFrame } from './Scrapbook';
import { dateOf, DesignScene, Doodle, Note, paperOf, readDesign, tilt } from './Spread';

type PrivatePage = { kind: 'cover'; title: string } | ({ kind: 'letter' } & NotesPage);

/** The speaker's picture as a postage stamp. */
const Stamp = ({ card, large = false }: { card: PrivateCard; large?: boolean }) => (
  <span className="sb-stamp" data-large={large}><span><Portrait person={face(card.sender)} /></span><b>{card.sender.name}</b></span>
);

/** What one person got from one note, drawn like every postcard. Lines said to everyone come last, on pages of their own. */
export function PrivateScrapbook({ card }: { card: PrivateCard }) {
  const { sender, receiver } = card, openui = card.design?.openui ?? null;
  const design = useMemo(() => readDesign(openui), [openui]);
  const seed = seedOf(card.id + (openui ?? ''));
  const drawings = [...new Set((design.scene?.props.stickers ?? []).map((s) => s.props.name as StickerName))];
  // Notes show who said them; the voice buttons read it too.
  const said = { member: { id: sender.id, person: sender, joined: true, status: 'ready' as const, recording: null } };
  const pages = (wide: boolean): PrivatePage[] => {
    const notes = (all: boolean) => card.lines.filter((l) => l.to_everyone === all).map((l) => ({ ref: l.id, text: l.text, clip_url: l.clip_url }));
    return [{ kind: 'cover', title: 'Cover' }, ...titledPages([[`For ${receiver.name}`, notes(false)], ['Said to others too', notes(true)]], wide).map((p) => ({ kind: 'letter' as const, ...p }))];
  };

  const draw = (page: PrivatePage, index: number, wide: boolean, mini: boolean) => {
    const n = seed % 97 + index * 7;
    if (page.kind === 'cover') {
      return (
        <div className="sb-spread" data-paper={paperOf(seed, index)} data-kind="cover">
          <div className="sb-half" data-side="left">
            <div className="sb-cover">
              <div className="sb-cover-top"><span className="sb-label">For {receiver.name}</span>{!wide && design.scene && <Stamp card={card} />}</div>
              <h3 dir="auto">{design.title || `Something from ${sender.name}`}</h3>
              <p className="sb-by"><span>From <b>{sender.name}</b></span></p>
              <p className="sb-date">{dateOf(card.at, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
            </div>
          </div>
          <div className="sb-half" data-side="right">
            {wide && design.scene && <div className="sb-stamp-place"><Stamp card={card} /></div>}
            <div className="sb-cover-picture"><DesignScene text={openui} otherwise={<div className="sb-keep"><Stamp card={card} large /></div>} /></div>
          </div>
        </div>
      );
    }
    const half = (side: 'left' | 'right', points: NotesPage['left'], at: number) => (
      <div className="sb-half" data-side={side}>
        <header>{side === 'left' ? <><span className="sb-number">{String(index + 1).padStart(2, '0')}</span><h3>{page.title}</h3></> : <span className="sb-month">{dateOf(card.at, { month: 'long', year: 'numeric' })}</span>}</header>
        <Doodle n={at} />
        <div className="sb-board" data-notes={points.length} data-keep={!points.length}>
          {points.length > 0 ? <ul className="sb-notes">{points.map((p, i) => <Note key={p.ref} point={p} n={at + i} book={said} mini={mini} />)}</ul>
            : <div className="sb-keep">{drawings.length ? drawings.slice(0, 3).map((d, i) => <span key={d} className="sb-cut" style={tilt(at + i * 5, 9)}><PixelSticker name={d} /></span>) : <Stamp card={card} large />}</div>}
        </div>
      </div>
    );
    return <div className="sb-spread" data-paper={paperOf(seed, index)} data-kind="letter">{half('left', page.left, n)}{half('right', page.right, n + 3)}</div>;
  };
  return (
    <BookFrame title={design.title || card.title} name={`From ${sender.name} to ${receiver.name}`} face={<span className="sb-face"><Portrait person={face(sender)} /></span>} pages={pages} draw={draw} />
  );
}
