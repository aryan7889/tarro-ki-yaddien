import type { Participant } from '../state/types';

/** The pixel scene draws people in the same colours. */
export const LOOKS = [
  { bg: 'var(--moss)', skin: '#d79a72', hair: '#2a1410', top: 'var(--amber)', long: true },
  { bg: 'var(--sage)', skin: '#b87a52', hair: '#17100e', top: 'var(--ember)', long: false },
  { bg: 'var(--ember-deep)', skin: '#e2ab85', hair: '#4a2415', top: 'var(--ivory)', long: true },
  { bg: 'var(--forest)', skin: '#a56a45', hair: '#0f0b0a', top: 'var(--sage)', long: false },
  { bg: 'var(--leaf)', skin: '#c98a62', hair: '#6d3a1c', top: 'var(--ember)', long: false },
  { bg: 'var(--amber-deep)', skin: '#8f5a3b', hair: '#1a0f0c', top: 'var(--forest)', long: true },
];

export const PORTRAIT_COUNT = LOOKS.length;

export function Portrait({ person }: { person: Pick<Participant, 'portrait' | 'photoUrl'> }) {
  if (person.photoUrl) return <img className="portrait" src={person.photoUrl} alt="" />;
  const l = LOOKS[person.portrait % LOOKS.length]!;
  return (
    <svg className="portrait" viewBox="0 0 80 80" aria-hidden="true">
      <rect width="80" height="80" fill={l.bg} />
      <circle cx="54" cy="24" r="36" fill="#fff" opacity=".07" />
      {l.long && <path d="M19 38C17 12 63 12 61 38c0 12 5 20 3 30H16c-2-10 3-18 3-30Z" fill={l.hair} />}
      <path d="M12 84c0-19 12-25 28-25s28 6 28 25Z" fill={l.top} />
      <path d="M32 48h16v12c0 9-16 9-16 0Z" fill={l.skin} />
      <path d="M32 54c5 5 11 5 16 0v3c-5 5-11 5-16 0Z" fill="#000" opacity=".16" />
      <ellipse cx="40" cy="38" rx="15.5" ry="18" fill={l.skin} />
      {l.long
        ? <path d="M23 40c-1-24 12-27 19-26 12 0 17 10 15 26-3-8-8-13-14-15-5 6-13 9-20 15Z" fill={l.hair} />
        : <path d="M23 36c-3-18 8-26 20-24 12 0 17 12 14 24-1-6-3-9-5-11-9 1-18 0-24-3-3 4-4 8-5 14Z" fill={l.hair} />}
      <g fill="#24110c"><circle cx="34" cy="39" r="1.7" /><circle cx="46" cy="39" r="1.7" /></g>
      <path d="M35 47c3 3.200 7 3.200 10 0" fill="none" stroke="#24110c" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
