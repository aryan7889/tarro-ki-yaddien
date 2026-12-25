import { createLibrary, defineComponent, type Library } from '@openuidev/react-lang';
import { createContext, useContext, type ReactNode } from 'react';
import type { Photo } from '../api';
import { Portrait } from '../components/Portrait';
import { VoiceButton } from '../components/VoiceButton';
import type { Participant } from '../state/types';
import { forgotten } from './arrange.ts';
import { SceneView, type Canvas } from './Scene';
import { build, type HighlightProps, type Part, type PhotoFrameProps, type PostcardProps, type SceneProps, type VoicePointsProps, type PATTERNS } from './schema.ts';
import { VoicePatternView } from './VoicePattern';

/** The real content. The AI only ever gave IDs; the words, voices and pictures come from here. */
export interface CardData {
  owner: Participant; title: string; fullUrl: string; levels: number[]; photos: Photo[];
  points: { ref: string; text: string; clip_url: string }[];
}
export const CardContext = createContext<CardData | null>(null);
const LayoutContext = createContext<PostcardProps['layout']>('tall');
const useCard = () => useContext(CardContext)!;
/** A short name for a photo that stays the same as long as the photo exists. The server uses it too. */
export const photoRef = (p: Photo) => `photo-${p.id.slice(0, 8)}`;

function Who() {
  const { owner } = useCard();
  return <span className="pc-who"><span className="pc-face"><Portrait person={owner} /></span>{owner.name}</span>;
}

export function PointsView({ pointIds, look }: VoicePointsProps) {
  const { points, owner } = useCard();
  const mine = pointIds.map((id) => points.find((p) => p.ref === id)).filter((p) => p !== undefined);
  if (!mine.length) return null;
  return (
    <ol className="pc-points" data-look={look}>
      {mine.map((p) => <li key={p.ref}><VoiceButton src={p.clip_url} label={`${owner.name}, ${p.text}`} /><div><p dir="auto">{p.text}</p><Who /></div></li>)}
    </ol>
  );
}

function HighlightView({ pointId, look }: HighlightProps) {
  const { points, owner } = useCard();
  const point = points.find((p) => p.ref === pointId);
  if (!point) return null;
  return (
    <figure className="pc-highlight" data-look={look}>
      <blockquote dir="auto">{point.text}</blockquote>
      <figcaption><VoiceButton src={point.clip_url} label={`${owner.name}, ${point.text}`} /><Who /></figcaption>
    </figure>
  );
}

function PhotoView({ photoId, frame }: PhotoFrameProps) {
  const photo = useCard().photos.find((p) => photoRef(p) === photoId);
  if (!photo) return null; // it was removed after the card was designed
  return <figure className="pc-photo" data-frame={frame}><img src={photo.small_url} alt={photo.caption || 'A family photo'} width={photo.width} height={photo.height} />{photo.caption && <figcaption dir="auto">{photo.caption}</figcaption>}</figure>;
}

const CANVAS: Partial<Record<PostcardProps['layout'], Canvas>> = { wide: 'column', diary: 'slim', ribbon: 'ribbon', window: 'arch' };
function SceneInLayout({ time, ground, stickers }: SceneProps) {
  return <SceneView time={time} ground={ground} stickers={stickers.map((s) => s.props)} canvas={CANVAS[useContext(LayoutContext)] ?? 'normal'} />;
}

/** The frame of every card. Code always adds the speaker's name, picture and stamp. */
export function CardShell({ layout, colours, children }: Pick<PostcardProps, 'layout' | 'colours'> & { children: ReactNode }) {
  const { owner, fullUrl } = useCard();
  return (
    <article className="pc" data-layout={layout} data-colours={colours} aria-label={`${owner.name}'s postcard`}>
      <LayoutContext value={layout}><div className="pc-parts">{children}</div></LayoutContext>
      <footer className="pc-foot">
        <span className="pc-stamp"><Portrait person={owner} /></span>
        <span className="pc-from"><small>Told by</small><strong>{owner.name}</strong></span>
        <VoiceButton src={fullUrl} label={`${owner.name}'s full story`} text={['Play full story', 'Pause story']} />
      </footer>
    </article>
  );
}
export const PartBox = ({ name, children }: { name: string; children: ReactNode }) => <div className="pc-part" data-part={name}>{children}</div>;
export const TitleView = ({ words }: { words: string }) => <h2 className="pc-title" dir="auto">{words}</h2>;

function PostcardView({ layout, colours, parts, render }: PostcardProps & { render(part: Part): ReactNode }) {
  const lost = forgotten(parts, useCard().points.map((p) => p.ref));
  return (
    <CardShell layout={layout} colours={colours}>
      {parts.map((p, i) => <PartBox key={i} name={p.typeName}>{render(p)}</PartBox>)}
      {lost.length > 0 && <PartBox name="VoicePoints"><PointsView pointIds={lost} look="lines" /></PartBox>}
    </CardShell>
  );
}
function PatternView({ pattern }: { pattern: (typeof PATTERNS)[number] }) {
  return <VoicePatternView pattern={pattern} levels={useCard().levels} />;
}

interface Drawn<P> { props: P; renderNode(node: unknown): ReactNode }
export const postcardLibrary = build(defineComponent, createLibrary as (library: unknown) => Library, {
  Postcard: ({ props, renderNode }: Drawn<PostcardProps>) => <PostcardView {...props} render={renderNode} />,
  Scene: ({ props }: Drawn<SceneProps>) => <SceneInLayout {...props} />,
  Sticker: () => null, // Scene draws its stickers itself, because they share one place
  CardTitle: ({ props }: Drawn<{ words: string }>) => <TitleView {...props} />,
  Highlight: ({ props }: Drawn<HighlightProps>) => <HighlightView {...props} />,
  VoicePoints: ({ props }: Drawn<VoicePointsProps>) => <PointsView {...props} />,
  PhotoFrame: ({ props }: Drawn<PhotoFrameProps>) => <PhotoView {...props} />,
  VoicePattern: ({ props }: Drawn<{ pattern: (typeof PATTERNS)[number] }>) => <PatternView {...props} />,
});
