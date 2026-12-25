import { Renderer } from '@openuidev/react-lang';
import { Component, useState, type ReactNode } from 'react';
import { CardContext, CardShell, PartBox, PointsView, postcardLibrary, TitleView, type CardData } from './library';
import './postcard.css';

/** The same points and voices without a design. A family never sees a broken card. */
function SimpleCard({ data }: { data: CardData }) {
  return (
    <CardShell layout="tall" colours="paper-letter">
      <PartBox name="CardTitle"><TitleView words={data.title || `${data.owner.name}'s story`} /></PartBox>
      <PartBox name="VoicePoints"><PointsView pointIds={data.points.map((p) => p.ref)} look="lines" /></PartBox>
    </CardShell>
  );
}

class Safe extends Component<{ instead: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() { return this.state.broken ? this.props.instead : this.props.children; }
}

/** Shows a saved card. openui is null while it is being designed, or when designing it failed. */
export function CardRenderer({ openui, data }: { openui: string | null; data: CardData }) {
  const [failed, setFailed] = useState<string | null>(null);
  const simple = <SimpleCard data={data} />;
  return (
    <CardContext value={data}>
      {openui && failed !== openui
        ? <Safe key={openui} instead={simple}><Renderer response={openui} library={postcardLibrary} isStreaming={false} onError={(errors) => { if (errors.length) setFailed(openui); }} /></Safe>
        : simple}
    </CardContext>
  );
}
