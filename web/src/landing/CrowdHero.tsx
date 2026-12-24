import { AudioLines, Heart, Images, Lightbulb, Mail, MessagesSquare } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Portrait } from '../components/Portrait';
import { StartLink } from '../components/StartLink';
import houseboat from '../data/media/houseboat.svg';
import { along, below, FRAME, growth, LABELS, RISE, TOTAL } from './crowd/choreography';
import type { CrowdScene } from './crowd/createCrowdScene';

const ICONS = [MessagesSquare, Lightbulb, Heart, Images];

/** Size of the clip's frame on this screen. Phones crop into the middle of the group instead of shrinking it. */
const unitFor = (w: number, h: number) => (w / h > 1.3 ? h : Math.min(h * 0.92, Math.max(w / 1.6, Math.min(w * 1.3, 760))));

export function CrowdHero() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!, labels = [...labelsRef.current!.children] as HTMLElement[];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stop = new AbortController();
    let scene: CrowdScene | undefined;
    let frame = 0, now = still ? TOTAL : 0, last = 0, visible = true, slow = 0;
    let w = 1, h = 1, unit = 1, widths: number[] = [];

    const draw = () => {
      scene!.renderAt(now);
      const t = Math.max(0, now - RISE), g = growth(t), px = unit / FRAME.height;
      labels.forEach((el, i) => {
        const { at, tilt } = LABELS[i]!, [x, y] = along(at, t);
        const bob = still ? 0 : 3 * Math.sin(now * 1.4 + i * 1.9), half = widths[i]! / 2 + 10;
        const left = Math.min(w - half, Math.max(half, w / 2 + (x - FRAME.width / 2) * px));
        const top = h - (FRAME.height - y - below(i * 4 + 2, 0, now)) * px + bob;
        el.style.transform = `translate(${left}px, ${top}px) translate(-50%, -50%) rotate(${tilt}deg) scale(${(g / 1.187).toFixed(4)})`;
        el.style.opacity = String(Math.min(1, now / 0.5));
      });
    };
    const tick = (ms: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (ms - last) / 1000);
      last = ms;
      if (!visible) return;
      now += dt;
      // On a struggling GPU, trade sharpness for smooth motion.
      slow = dt > 0.03 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 24) { scene!.soften(); slow = 0; }
      draw();
    };
    const sizes = new ResizeObserver(() => {
      w = canvas.clientWidth; h = canvas.clientHeight; unit = unitFor(w, h);
      widths = labels.map((l) => l.offsetWidth);
      if (scene && w && h) { scene.resize({ width: w, height: h, unit }); draw(); }
    });
    const seen = new IntersectionObserver((e) => { visible = e.at(-1)!.isIntersecting; });

    Promise.all([import('./crowd/createCrowdScene'), import('./crowd/loadCrowd').then((m) => m.loadCrowd(stop.signal))])
      .then(([{ createCrowdScene }, people]) => {
        if (stop.signal.aborted) return;
        scene = createCrowdScene(canvas, people, still);
        sizes.observe(canvas);
        seen.observe(canvas);
        if (import.meta.env.DEV) Object.assign(window, { crowdAt: (t: number) => { cancelAnimationFrame(frame); now = t; draw(); }, crowdTime: () => now });
        if (!still) frame = requestAnimationFrame((ms) => { last = ms; tick(ms); });
      })
      .catch((error: unknown) => { if (!stop.signal.aborted) console.error('The 3D crowd could not start.', error); });
    return () => { stop.abort(); cancelAnimationFrame(frame); sizes.disconnect(); seen.disconnect(); scene?.dispose(); };
  }, []);

  return (
    <section className="lp-hero" aria-labelledby="lp-title">
      <div className="lp-copy">
        <div className="lp-tokens" aria-hidden="true">
          <span><Portrait person={{ portrait: 0 }} /></span>
          <span><AudioLines /></span>
          <span><img src={houseboat} alt="" /></span>
          <span><Portrait person={{ portrait: 1 }} /></span>
          <span><Mail /></span>
        </div>
        <h1 id="lp-title">Every conversation <br />deserves to be remembered</h1>
        <p>Bring people together, share perspectives, and turn meaningful conversations into memories worth keeping.</p>
        <StartLink />
      </div>
      <canvas ref={canvasRef} className="lp-crowd" role="img" aria-label="A cheerful group of eighteen people and a dog, waving with their arms in the air" />
      <ul className="lp-labels" ref={labelsRef}>
        {LABELS.map(({ text, icon }) => { const Icon = ICONS[icon]!; return <li key={text}><i><Icon aria-hidden="true" /></i>{text}</li>; })}
      </ul>
    </section>
  );
}
