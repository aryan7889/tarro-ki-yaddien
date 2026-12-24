import { useEffect, useState } from 'react';
import { Brand } from '../components/Brand';
import { ParticipantCard } from '../components/ParticipantCard';
import { Portrait } from '../components/Portrait';
import { StartLink } from '../components/StartLink';
import { initialConversation, mockScript } from '../data/mockConversation';
import houseboat from '../data/media/houseboat.svg';
import station from '../data/media/station.svg';
import teaHills from '../data/media/tea-hills.svg';
import { speechLevel } from '../engine/mockEngine';
import { formatDuration } from '../state/format';
import { CrowdHero } from './CrowdHero';
import './landing.css';

const PEOPLE = initialConversation.participants.map((p) => ({ ...p, connected: true }));
const ROOM = PEOPLE.slice(0, 4);
const SPEAKERS = PEOPLE.slice(0, 3);
const LINES = mockScript.filter((l) => ['l1', 'l2', 'l4', 'l6', 'l7'].includes(l.id)).map((l, i) => ({ ...l, at: [0, 9_000, 24_000, 41_000, 52_000][i]! }));

/** Example postcards. Each one is written from what that person says in the sample conversation. */
const POSTCARDS = [
  { to: 'Meera', portrait: 0, image: houseboat, text: 'You asked everyone to slow down, and they did. One night on the houseboat, like the one your parents stayed on.' },
  { to: 'Kabir', portrait: 1, image: teaHills, text: 'Two nights up in the tea hills were your idea. So was ending at Fort Kochi, by the sea, eating too much.' },
  { to: 'Ananya', portrait: 2, image: station, text: 'You found the early train, with a little help from your aunt. The whole trip starts on your platform.' },
];
const MEMORIES = [
  { title: 'Kerala trip, first plan', about: '4 people, 12 minutes', image: teaHills },
  { title: 'Sunday lunch at Nani’s', about: '6 people, 48 minutes', image: houseboat },
  { title: 'The night train story', about: '3 people, 21 minutes', image: station },
];

const level = () => speechLevel(performance.now());

export function LandingPage() {
  const [speaker, setSpeaker] = useState(0);
  const [focus, setFocus] = useState<string | null>('meera');
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = setInterval(() => setSpeaker((n) => (n + 1) % ROOM.length), 2600);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="landing">
      <header className="lp-nav">
        <Brand />
        <nav aria-label="On this page">
          <a href="#together">How it works</a>
          <a href="#postcards">Postcards</a>
          <a href="#memories">Memories</a>
        </nav>
        <StartLink plain />
      </header>
      <main>
        <CrowdHero />

        <section className="lp-band lp-split" id="together">
          <div className="lp-text">
            <h2>Bring everyone together</h2>
            <p>Family around a table, friends planning a trip, a team saying goodbye. Add the people in the room, press start, and talk as you normally would.</p>
          </div>
          <div className="lp-panel" aria-hidden="true">
            <h3>In the room <span className="count">{ROOM.length}</span></h3>
            <ul className="lp-room">
              {ROOM.map((p, i) => <ParticipantCard key={p.id} person={p} speaking={i === speaker} sessionLive getLevel={level} />)}
            </ul>
          </div>
        </section>

        <section className="lp-band lp-split lp-flip" id="perspectives">
          <div className="lp-text">
            <h2>Capture every perspective</h2>
            <p>The same conversation is different for each person in it. Every line keeps the name of whoever said it, so nobody’s part gets lost.</p>
            <div className="segmented lp-pick" role="group" aria-label="Show what one person said">
              {SPEAKERS.map((p) => (
                <button key={p.id} type="button" aria-pressed={focus === p.id} onClick={() => setFocus(focus === p.id ? null : p.id)}>
                  <span><Portrait person={p} /></span>{p.name}
                </button>
              ))}
            </div>
          </div>
          <div className="lp-panel">
            <ol className="lp-lines">
              {LINES.map((l) => {
                const who = PEOPLE.find((p) => p.id === l.speakerId)!;
                return (
                  <li key={l.id} className="line" data-dim={focus !== null && focus !== l.speakerId}>
                    <span className="speaker-mark"><Portrait person={who} /></span>
                    <div className="line-main">
                      <div className="line-meta"><strong>{who.name}</strong><time>{formatDuration(l.at)}</time></div>
                      <p>{l.text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>

        <section className="lp-band lp-cards" id="postcards">
          <div className="lp-text">
            <h2>One conversation, a postcard for each person</h2>
            <p>Everyone gets their own, written from what they said and matched with a photo you shared.</p>
          </div>
          <ul>
            {POSTCARDS.map((c) => (
              <li key={c.to} className="lp-postcard">
                <img src={c.image} alt="" />
                <div>
                  <p>{c.text}</p>
                  <footer><span><Portrait person={{ portrait: c.portrait }} /></span>For {c.to}</footer>
                </div>
              </li>
            ))}
          </ul>
          <p className="lp-note">Example postcards from the demo conversation.</p>
        </section>

        <section className="lp-band lp-shelf" id="memories">
          <div className="lp-text">
            <h2>Come back to it whenever you like</h2>
            <p>Months later, the plans and jokes are still there, in the words people used.</p>
          </div>
          <ul>
            {MEMORIES.map((m) => (
              <li key={m.title}><img src={m.image} alt="" /><h3>{m.title}</h3><p>{m.about}</p></li>
            ))}
          </ul>
          <p className="lp-note">Example conversations.</p>
        </section>

        <section className="lp-band lp-end">
          <h2>Who do you want to remember talking to?</h2>
          <StartLink />
        </section>
      </main>
      <footer className="lp-foot">
        <Brand />
        <a href="#together">How it works</a><a href="#postcards">Postcards</a><a href="#memories">Memories</a>
      </footer>
    </div>
  );
}
