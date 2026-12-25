import type { PATTERNS } from './schema.ts';

/** Drawn from the loud and soft moments of the real recording, so no two are the same. levels run from 0 to 1. */
export function VoicePatternView({ pattern, levels }: { pattern: (typeof PATTERNS)[number]; levels: number[] }) {
  const n = levels.length;
  if (!n) return null;
  if (pattern === 'rangoli') {
    return (
      <svg className="pc-pattern" data-pattern="rangoli" viewBox="-100 -100 200 200" aria-hidden="true">
        {[1, 0.55].map((ring, r) => levels.map((level, i) => {
          const reach = (26 + level * 62) * ring;
          return (
            <g key={`${r}-${i}`} transform={`rotate(${(i + r / 2) * 360 / n})`}>
              <path d={`M0 ${-10 * ring} Q${3.4 * ring} ${-reach / 2} 0 ${-reach} Q${-3.4 * ring} ${-reach / 2} 0 ${-10 * ring}Z`} fill={r ? 'var(--c-ink)' : 'var(--c-accent)'} opacity={r ? 0.85 : 1} />
              {!r && level > 0.45 && <circle cy={-reach - 5} r={1.8} fill="var(--c-ink)" />}
            </g>
          );
        }))}
        <circle r={6} fill="var(--c-accent)" />
      </svg>
    );
  }
  const w = 240 / n;
  return (
    <svg className="pc-pattern" data-pattern={pattern} viewBox="0 0 240 48" preserveAspectRatio="none" aria-hidden="true">
      {levels.map((level, i) => {
        const h = Math.max(2, Math.round(level * 46));
        return <rect key={i} x={i * w} y={pattern === 'wave' ? 24 - h / 2 : 48 - h} width={pattern === 'wave' ? w * 0.6 : w - 0.4} height={h}
          rx={pattern === 'wave' ? w * 0.3 : 0} fill="var(--c-accent)" opacity={pattern === 'skyline' ? 0.55 + (i % 3) * 0.2 : 1} />;
      })}
    </svg>
  );
}
