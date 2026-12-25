import { useLayoutEffect, useRef, useState } from 'react';

/** Red thread between the pins of notes about the same words. It hangs behind the papers, so it never covers any. */
export function Threads({ links, plan }: { links: [string, string][]; plan: string }) {
  const [paths, setPaths] = useState<string[]>([]);
  const last = useRef(''), svg = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const board = svg.current!.parentElement!; // the cork
    const draw = () => {
      const from = board.getBoundingClientRect(), zoom = from.width / board.offsetWidth || 1;
      const pin = (key: string) => {
        const box = board.querySelector(`[data-note="${key}"] .mb-pin`)?.getBoundingClientRect();
        return box && [(box.left + box.width / 2 - from.left) / zoom, (box.top + box.height * 0.45 - from.top) / zoom] as const;
      };
      const next = links.flatMap(([a, b]) => {
        const [p, q] = [pin(a), pin(b)];
        if (!p || !q) return [];
        const sag = Math.min(60, 14 + Math.abs(p[0] - q[0]) * 0.09);
        return [`M${p[0].toFixed(0)} ${p[1].toFixed(0)}Q${((p[0] + q[0]) / 2).toFixed(0)} ${(Math.max(p[1], q[1]) * 0.35 + Math.min(p[1], q[1]) * 0.65 + sag).toFixed(0)} ${q[0].toFixed(0)} ${q[1].toFixed(0)}`];
      });
      if (next.join() !== last.current) { last.current = next.join(); setPaths(next); }
    };
    draw();
    const watch = new ResizeObserver(draw); // photos and fonts change the height when they arrive
    watch.observe(board);
    return () => watch.disconnect();
  }, [plan]);
  return <svg ref={svg} className="mb-threads" aria-hidden="true">{paths.map((d) => <g key={d}><path d={d} /><path d={d} /></g>)}</svg>;
}
