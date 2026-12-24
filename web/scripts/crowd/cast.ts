/** Who is in the crowd. Units are head heights; `side 0` is screen left, `side 1` screen right. */
export interface Look {
  id: string;
  /** Overall size, 1 for a grown man. */
  k: number;
  skin: string;
  /** Shoulder, waist and hip half widths. */
  body: [number, number, number];
  /** Body length below the neck, 1 for a grown-up. */
  tall?: number;
  neck?: number;
  arm?: number;
  /** Angle of each arm above horizontal when sculpted, close to where it spends its time. */
  bind: [number, number];
  jaw?: number;
  nose?: number;
  hair: { style: 'quiff' | 'afro' | 'curls' | 'crop' | 'bob' | 'long' | 'mop' | 'fringe'; color: string };
  hat?: { style: 'cap' | 'bucket' | 'beanie' | 'straw' | 'band' | 'knit'; color: string; trim?: string };
  beard?: string;
  glasses?: { color: string; square?: boolean };
  lips?: string;
  /** Mouth half width and how far it opens. */
  smile: [number, number];
  brow?: number;
  top: { color: string; pattern?: Pattern; sleeve: 'long' | 'short' | 'puff' | 'none'; sleeveColor?: string; hem?: number; collar?: string };
  /** Open jacket or cardigan over the top. */
  jacket?: { color: string; pattern?: Pattern; hem?: number };
  bib?: string;
  bottom: { kind: 'trousers' | 'shorts' | 'skirt'; color: string; pattern?: Pattern; length?: number; flare?: number; waist?: number };
}
export type Pattern = 'plaid' | 'check' | 'stripes' | 'denim' | 'rib' | 'split';

const man: [number, number, number] = [0.6, 0.43, 0.42];
const woman: [number, number, number] = [0.47, 0.31, 0.42];
const kid: [number, number, number] = [0.42, 0.37, 0.37];

export const CAST: Look[] = [
  { id: 'plaid', k: 1, skin: '#d48658', body: man, bind: [45, -55], jaw: 1.02, nose: 1.15, hair: { style: 'quiff', color: '#5a2417' }, glasses: { color: '#2a1512', square: true }, smile: [0.17, 0.17],
    top: { color: '#13806a', sleeve: 'none' }, jacket: { color: '#a5685a', pattern: 'plaid' }, bottom: { kind: 'trousers', color: '#2f6089', pattern: 'denim' } },
  { id: 'afro', k: 0.98, skin: '#d98e5c', body: woman, bind: [50, 50], arm: 1.08, hair: { style: 'afro', color: '#cf6f12' }, glasses: { color: '#b98a35' }, lips: '#c9434a', smile: [0.18, 0.17],
    top: { color: '#dd3f62', sleeve: 'puff', sleeveColor: '#f3e2cc', hem: -1.75 }, bottom: { kind: 'skirt', color: '#dd3f62', length: -3.75, flare: 0.95, waist: -1.6 } },
  { id: 'dungarees', k: 0.95, skin: '#c98254', body: [0.52, 0.42, 0.44], bind: [50, -55], arm: 1.05, hair: { style: 'fringe', color: '#4a2617' }, hat: { style: 'bucket', color: '#f1e6d4', trim: '#d9c7ab' }, smile: [0.18, 0.2],
    top: { color: '#ecd3a6', sleeve: 'long' }, bib: '#54759c', bottom: { kind: 'trousers', color: '#54759c', pattern: 'denim' } },
  { id: 'bluehat', k: 0.92, skin: '#96542f', body: woman, bind: [50, 30], arm: 1.1, hair: { style: 'bob', color: '#17131a' }, hat: { style: 'straw', color: '#3d6f95', trim: '#8fc0dd' }, lips: '#b3363c', smile: [0.18, 0.15],
    top: { color: '#ee6420', sleeve: 'short', collar: '#a6dcc8' }, bottom: { kind: 'skirt', color: '#5f93c4', pattern: 'denim', length: -4.1, flare: 0.62 } },
  { id: 'turban', k: 1, skin: '#9a5a35', body: [0.6, 0.46, 0.44], bind: [50, 50], arm: 1.06, nose: 1.1, hair: { style: 'fringe', color: '#1c1210' }, hat: { style: 'knit', color: '#8b4a35', trim: '#e3c9a4' }, beard: '#1f1411', smile: [0.18, 0.13],
    top: { color: '#c3d0e4', sleeve: 'long' }, bottom: { kind: 'trousers', color: '#5d93ab', pattern: 'denim' } },
  { id: 'greycap', k: 0.95, skin: '#d08a5e', body: [0.55, 0.43, 0.42], bind: [-55, 45], hair: { style: 'fringe', color: '#33201a' }, hat: { style: 'cap', color: '#8d9b8c', trim: '#707e72' }, smile: [0.19, 0.17],
    top: { color: '#d7d3da', sleeve: 'none' }, jacket: { color: '#6063ac' }, bottom: { kind: 'trousers', color: '#40506e' } },
  { id: 'curls', k: 0.95, skin: '#d18a5b', body: [0.54, 0.44, 0.44], bind: [-40, 50], hair: { style: 'curls', color: '#48201a' }, smile: [0.18, 0.21],
    top: { color: '#db4f23', sleeve: 'long' }, bottom: { kind: 'trousers', color: '#7b4a33' } },
  { id: 'tall', k: 1.04, skin: '#d98f62', body: [0.71, 0.58, 0.55], neck: 0.23, bind: [48, 48], arm: 1.02, jaw: 1.2, nose: 1.35, hair: { style: 'crop', color: '#1d1a21' }, smile: [0.17, 0.055], brow: 1.35,
    top: { color: '#7b9a33', pattern: 'check', sleeve: 'short' }, bottom: { kind: 'trousers', color: '#58457c' } },
  { id: 'auburn', k: 0.9, skin: '#e0986c', body: [0.44, 0.31, 0.42], bind: [-56, -56], hair: { style: 'long', color: '#99431d' }, lips: '#d05655', smile: [0.18, 0.15],
    top: { color: '#ece5e6', sleeve: 'short', hem: -1.72 }, bottom: { kind: 'trousers', color: '#5fa0d6', pattern: 'denim' } },
  { id: 'red', k: 0.97, skin: '#cc8156', body: man, bind: [45, 45], nose: 1.1, hair: { style: 'quiff', color: '#542618' }, glasses: { color: '#2b1613', square: true }, smile: [0.17, 0.16],
    top: { color: '#e23d1c', sleeve: 'long' }, bottom: { kind: 'trousers', color: '#3a4664' } },
  { id: 'cardigan', k: 0.94, skin: '#d08657', body: woman, bind: [-55, 50], arm: 1.05, hair: { style: 'mop', color: '#9a4a24' }, lips: '#c24a48', smile: [0.17, 0.19],
    top: { color: '#f0e4d8', sleeve: 'none' }, jacket: { color: '#f2a51c', hem: -2.0 }, bottom: { kind: 'skirt', color: '#eda01b', length: -3.35, flare: 0.62 } },
  { id: 'greenplaid', k: 1, skin: '#d18757', body: man, bind: [48, 45], hair: { style: 'fringe', color: '#6b3417' }, hat: { style: 'cap', color: '#f6c012', trim: '#dba40a' }, glasses: { color: '#b98a35' }, smile: [0.19, 0.17],
    top: { color: '#aeb9c4', sleeve: 'none' }, jacket: { color: '#2c5d38', pattern: 'plaid', hem: -2.5 }, bottom: { kind: 'trousers', color: '#36405a' } },
  { id: 'bluedress', k: 0.94, skin: '#dc9468', body: [0.46, 0.33, 0.42], bind: [52, 50], arm: 1.08, hair: { style: 'bob', color: '#231719' }, hat: { style: 'band', color: '#e0465c' }, lips: '#c9404a', smile: [0.17, 0.15],
    top: { color: '#79c3c8', pattern: 'split', sleeve: 'long', hem: -1.75 }, bottom: { kind: 'skirt', color: '#79c3c8', pattern: 'split', length: -4.05, flare: 0.74, waist: -1.6 } },
  { id: 'kidpink', k: 0.92, skin: '#d78d5f', body: kid, tall: 0.66, bind: [30, 30], arm: 0.82, hair: { style: 'curls', color: '#8c3a18' }, glasses: { color: '#a8762c' }, smile: [0.19, 0.2],
    top: { color: '#ea6d9d', sleeve: 'short' }, bottom: { kind: 'trousers', color: '#e2659a' } },
  { id: 'kidteal', k: 0.86, skin: '#d99266', body: kid, tall: 0.75, bind: [15, -45], arm: 0.8, hair: { style: 'mop', color: '#4c2718' }, smile: [0.19, 0.17],
    top: { color: '#1fa28c', sleeve: 'short' }, bottom: { kind: 'trousers', color: '#13705f' } },
  { id: 'kidyellow', k: 0.86, skin: '#cb8152', body: [0.45, 0.43, 0.41], tall: 0.74, bind: [35, 35], arm: 0.78, hair: { style: 'fringe', color: '#30201c' }, hat: { style: 'cap', color: '#6a6d78', trim: '#d8743a' }, smile: [0.21, 0.11],
    top: { color: '#f3b014', sleeve: 'short' }, bottom: { kind: 'trousers', color: '#9b2430' } },
  { id: 'greybeard', k: 0.98, skin: '#ab663d', body: [0.46, 0.43, 0.42], tall: 0.72, bind: [10, 10], arm: 0.78, nose: 1.15, hair: { style: 'fringe', color: '#241815' }, hat: { style: 'beanie', color: '#84979b', trim: '#99abae' }, beard: '#271915', smile: [0.17, 0.09],
    top: { color: '#efe7e2', sleeve: 'short', sleeveColor: '#e2502d' }, bottom: { kind: 'shorts', color: '#b98a4e' } },
  { id: 'strawhat', k: 0.84, skin: '#a5633d', body: [0.38, 0.34, 0.35], tall: 0.66, bind: [35, 35], arm: 0.8, hair: { style: 'bob', color: '#1d1516' }, hat: { style: 'straw', color: '#edcb83', trim: '#d9ae5c' }, smile: [0.2, 0.17],
    top: { color: '#4a4149', pattern: 'stripes', sleeve: 'none' }, bottom: { kind: 'skirt', color: '#4a4149', pattern: 'stripes', length: -3.4, flare: 0.5 } },
];
