import type { Anim, Gaps, Look, MemoryState, ScreenApp } from '../protocol.ts';
import { DEFAULT_LOOK } from '../look.ts';
import type { Shot } from './director.ts';

// ───────── Lienzo de píxeles ─────────
const W = 272, H = 206, OX = 136, OY = 76, ROOM = 122, WALL = 66;
type G = CanvasRenderingContext2D;
type Pt = [number, number];
/** Proyección isométrica 2:1. x baja a la derecha, y baja a la izquierda, z sube. */
const iso = (x: number, y: number, z = 0): Pt => [OX + x - y, OY + (x + y) / 2 - z];

const C = {
  night: '#2a2340', floorA: '#d19a66', floorB: '#c68d59', floorLine: '#a8713f', wallR: '#f0dfc0', wallL: '#dcc6a2',
  trimR: '#4b8f88', trimL: '#3c7872', edge: '#7a5236', wood: '#a5653c', woodD: '#7f4a2c', woodL: '#c27d4d',
  metal: '#8fa3b5', metalD: '#6a7d91', metalL: '#b4c5d3', dark: '#2b2f45', darkL: '#454b69', paper: '#fff8e7', ink: '#3a3350',
  skin: '#f2b48c', skinD: '#d68f6a', hair: '#4a2c3a', hairL: '#6b4150', hoodie: '#e0654a', hoodieD: '#b94a38', hoodieL: '#f08a68',
  jeans: '#3f5488', jeansD: '#2f4070', shoe: '#f5efe3', green: '#6fcf7f', red: '#ef5350', yellow: '#ffd35a', blue: '#6ab7ff', plant: '#4f9d5d', plantD: '#37784a',
};

/** Aclara (k > 0) u oscurece (k < 0) un color. */
const shade = (hex: string, k: number) => '#' + [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0'); }).join('');

function rect(g: G, x: number, y: number, w: number, h: number, c: string) { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }

/** Polígono relleno fila a fila: bordes de píxel duro, sin suavizado. */
function poly(g: G, pts: Pt[], c: string) {
  g.fillStyle = c;
  const ys = pts.map(p => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y < Math.ceil(Math.max(...ys)); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length], m = y + 0.5;
      if ((ay <= m) !== (by <= m)) xs.push(ax + ((m - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) { const l = Math.round(xs[i]), r = Math.round(xs[i + 1]); if (r > l) g.fillRect(l, y, r - l, 1); }
  }
}
/** Caja con sus tres caras visibles: tapa, izquierda (mira a +y) y derecha (mira a +x). */
function box(g: G, x: number, y: number, z: number, w: number, d: number, h: number, top: string, left: string, right: string) {
  poly(g, [iso(x, y + d, z + h), iso(x + w, y + d, z + h), iso(x + w, y + d, z), iso(x, y + d, z)], left);
  poly(g, [iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x + w, y + d, z), iso(x + w, y, z)], right);
  poly(g, [iso(x, y, z + h), iso(x + w, y, z + h), iso(x + w, y + d, z + h), iso(x, y + d, z + h)], top);
}
/** Rectángulo sobre una pared o cara: 'R' = plano y constante, 'L' = plano x constante. */
function face(g: G, side: 'R' | 'L', at: number, a: number, z: number, w: number, h: number, c: string) {
  const p = (s: number, zz: number) => (side === 'R' ? iso(s, at, zz) : iso(at, s, zz));
  poly(g, [p(a, z + h), p(a + w, z + h), p(a + w, z), p(a, z)], c);
}

const ICONS: Record<string, string[]> = {
  bang: ['..##..', '..##..', '..##..', '......', '..##..'],
  ask: ['.###..', '#..##.', '..##..', '......', '..##..'],
  lens: ['.###...', '#...#..', '#...#..', '.###...', '....##.'],
  gear: ['.#.#.#.', '.#####.', '##...##', '.#####.', '.#.#.#.'],
  heart: ['.#.#.', '#####', '#####', '.###.', '..#..'],
  cross: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  check: ['......#', '.....##', '#...##.', '##.##..', '.###...'],
  code: ['..#.#..', '.#...#.', '#.....#', '.#...#.', '..#.#..'],
  note: ['..###', '..#.#', '..#..', '###..', '###..'],
  pad: ['.#####.', '#.###.#', '#######', '##...##'],
  seal: ['....#', '...##', '#.##.', '###..', '.#...'],
  node: ['##...##', '##...##', '..#.#..', '...#...', '..###..', '..###..'],
  globe: ['.###.', '#.#.#', '#####', '#.#.#', '.###.'],
};
function icon(g: G, name: string, x: number, y: number, c: string) { ICONS[name].forEach((r, j) => [...r].forEach((p, i) => p === '#' && rect(g, x + i, y + j, 1, 1, c))); }
function bubble(g: G, x: number, y: number, name: string | number, c = C.ink) {
  x = Math.round(x); y = Math.round(y);
  rect(g, x - 8, y - 14, 17, 11, C.ink); rect(g, x - 7, y - 15, 15, 13, C.ink);
  rect(g, x - 7, y - 14, 15, 11, C.paper); rect(g, x - 3, y - 3, 4, 2, C.paper); rect(g, x - 4, y - 2, 1, 2, C.ink); rect(g, x, y - 2, 1, 2, C.ink); rect(g, x - 3, y - 1, 2, 1, C.ink);
  if (typeof name === 'number') for (let i = 0; i < 3; i++) rect(g, x - 5 + i * 4, y - 9 - (name === i ? 1 : 0), 2, 2, name === i ? C.hoodie : C.ink);
  else icon(g, name, x - Math.floor(ICONS[name][0].length / 2), y - 11, c);
}
function envelope(g: G, x: number, y: number) {
  x = Math.round(x); y = Math.round(y);
  rect(g, x - 7, y - 5, 14, 10, C.ink); rect(g, x - 6, y - 4, 12, 8, C.paper);
  for (let i = 0; i < 6; i++) { rect(g, x - 6 + i, y - 4 + Math.min(i, 4), 1, 1, C.hoodie); rect(g, x + 5 - i, y - 4 + Math.min(i, 4), 1, 1, C.hoodie); }
}

// ───────── Habitación fija ─────────
/** Momento del día: `sun` va de 0 (amanece) a 1 (noche). */
function windowView(g: G, sun: number) {
  const night = sun >= 1, sky = night ? ['#1d2350', '#38407c'] : sun < 0.1 ? ['#9db8f0', '#ffd0b0'] : sun < 0.6 ? ['#8fd3ff', '#c4ebff'] : sun < 0.82 ? ['#8cc4ef', '#ffe3a3'] : ['#8b6bb5', '#ff9f6b'];
  face(g, 'R', 0, 14, 29, 30, 26, sky[0]); face(g, 'R', 0, 14, 29, 30, 13, sky[1]);
  // El sol sube y baja en arco; de noche sale la luna
  const k = night ? 0.72 : sun, a = 15 + k * 24, z = 33 + Math.sin(k * Math.PI) * 16;
  face(g, 'R', 0, a, z, 5, 5, night ? '#fff3c9' : sun > 0.82 ? '#ff7a4d' : C.yellow); if (night) face(g, 'R', 0, a, z + 2, 3, 3, sky[0]);
  for (const [b, w, h] of [[14, 6, 8], [21, 5, 14], [27, 7, 6], [35, 4, 11], [40, 4, 7]]) face(g, 'R', 0, b, 29, w, h, night ? '#262b55' : sun > 0.82 ? '#6b4f86' : '#7ba7c7');
  if (sun > 0.82) for (const [b, y] of [[16, 33], [23, 39], [23, 34], [37, 36], [30, 32]]) face(g, 'R', 0, b, y, 2, 2, C.yellow);
  face(g, 'R', 0, 28, 29, 2, 26, C.woodD); face(g, 'R', 0, 14, 41, 30, 2, C.woodD);
}
const GLYPH: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'], '1': ['.#.', '##.', '.#.', '.#.', '###'], '2': ['###', '..#', '###', '#..', '###'], '3': ['###', '..#', '.##', '..#', '###'], '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'], '6': ['###', '#..', '###', '#.#', '###'], '7': ['###', '..#', '..#', '.#.', '.#.'], '8': ['###', '#.#', '###', '#.#', '###'], '9': ['###', '#.#', '###', '..#', '###'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'], H: ['#.#', '#.#', '###', '#.#', '#.#'], S: ['###', '#..', '###', '..#', '###'], '%': ['#.#', '..#', '.#.', '#..', '#.#'],
};
const heat = (p: number) => (p >= 90 ? C.red : p >= 70 ? C.yellow : C.green);
/** Televisor con el uso del plan: arriba 5 horas, abajo la semana. */
function tv(g: G, five: number | undefined, week: number | undefined, t: number) {
  face(g, 'R', 0, 53, 45, 50, 19, C.dark); face(g, 'R', 0, 54, 46, 48, 17, '#141a2e');
  const word = (s: string, a: number, z: number, c: string) => [...s].forEach((ch, n) => GLYPH[ch]?.forEach((r, j) => [...r].forEach((p, i) => { if (p === '#') face(g, 'R', 0, a + n * 4 + i, z + 4 - j, 1, 1, c); })));
  [[five, '5H', 56], [week, '7D', 48]].forEach(([p, label, z]) => {
    const v = p as number | undefined, y = z as number;
    word(label as string, 56, y, '#9fb0d8'); face(g, 'R', 0, 65, y, 18, 5, '#2c3554');
    if (v === undefined) return face(g, 'R', 0, 65 + (Math.floor(t / 200) % 15), y + 1, 3, 3, '#54618c');
    face(g, 'R', 0, 65, y, Math.max(v > 0 ? 1 : 0, Math.round(v * 0.18)), 5, heat(v)); word(`${Math.round(v)}%`, 85, y, heat(v));
  });
}
function room(g: G, sun: number, tint = C.trimR) {
  const dark = tint === C.trimR ? C.trimL : shade(tint, -0.2);
  rect(g, 0, 0, W, H, C.night);
  poly(g, [iso(0, ROOM, 0), iso(ROOM, ROOM, 0), iso(ROOM, ROOM, -6), iso(0, ROOM, -6)], C.edge);
  poly(g, [iso(ROOM, 0, 0), iso(ROOM, ROOM, 0), iso(ROOM, ROOM, -6), iso(ROOM, 0, -6)], '#5f3f29');
  // Tarima
  for (let x = 0; x < ROOM; x += 10) {
    const w = Math.min(10, ROOM - x);
    poly(g, [iso(x, 0), iso(x + w, 0), iso(x + w, ROOM), iso(x, ROOM)], (x / 10) % 2 ? C.floorA : C.floorB);
    for (let y = (x * 3.7) % 40; y < ROOM; y += 40) poly(g, [iso(x, y), iso(x + w, y), iso(x + w, y + 1), iso(x, y + 1)], C.floorLine);
  }
  // Paredes con zócalo
  face(g, 'L', 0, 0, 0, ROOM, WALL, C.wallL); face(g, 'R', 0, 0, 0, ROOM, WALL, C.wallR);
  face(g, 'L', 0, 0, 0, ROOM, 15, dark); face(g, 'R', 0, 0, 0, ROOM, 15, tint);
  face(g, 'L', 0, 0, 15, ROOM, 2, C.woodD); face(g, 'R', 0, 0, 15, ROOM, 2, C.wood);
  poly(g, [iso(-3, -3, WALL), iso(ROOM, -3, WALL), iso(ROOM, 0, WALL), iso(0, 0, WALL), iso(0, ROOM, WALL), iso(-3, ROOM, WALL)], C.edge);
  // Ventana
  face(g, 'R', 0, 12, 27, 34, 30, C.woodD); windowView(g, sun); face(g, 'R', 0, 10, 25, 38, 2, C.woodL);
  // Cuadro
  face(g, 'R', 0, 106, 40, 13, 17, C.woodD); face(g, 'R', 0, 107, 41, 11, 15, '#f6c48d'); face(g, 'R', 0, 107, 41, 11, 5, C.plant); face(g, 'R', 0, 112, 48, 4, 5, C.hoodie);
  // Pizarra
  face(g, 'L', 0, 64, 23, 38, 32, C.metalD); face(g, 'L', 0, 66, 25, 34, 28, '#fbfdff'); face(g, 'L', 0, 66, 21, 34, 2, C.metal);
  poly(g, [iso(3, 41), iso(15, 41), iso(15, 59), iso(3, 59)], '#8a5cc0'); poly(g, [iso(5, 43), iso(13, 43), iso(13, 57), iso(5, 57)], '#a983d6');
  door(g, false);
  // Alfombra
  poly(g, [iso(44, 52), iso(104, 52), iso(104, 104), iso(44, 104)], dark); poly(g, [iso(47, 55), iso(101, 55), iso(101, 101), iso(47, 101)], '#f0dfc0');
  poly(g, [iso(49, 57), iso(99, 57), iso(99, 99), iso(49, 99)], tint); poly(g, [iso(62, 68), iso(86, 68), iso(86, 88), iso(62, 88)], shade(tint, 0.14));
  // Escritorio
  poly(g, [iso(52, 6), iso(106, 6), iso(106, 32), iso(52, 32)], C.floorLine);
  box(g, 52, 6, 0, 3, 24, 15, C.wood, C.wood, C.woodD); box(g, 88, 6, 0, 16, 24, 15, C.wood, C.wood, C.woodD);
  for (const z of [2, 8]) { face(g, 'R', 30, 90, z, 12, 5, C.woodL); face(g, 'R', 30, 95, z + 2, 2, 1, C.yellow); }
  box(g, 50, 4, 15, 56, 27, 3, C.woodL, C.wood, C.woodD);
  // Monitor (la imagen se dibuja aparte), teclado, papeles, taza y teléfono
  box(g, 76, 9, 18, 8, 6, 1, C.darkL, C.dark, C.dark); box(g, 79, 10, 19, 3, 2, 4, C.darkL, C.dark, C.dark);
  box(g, 64, 9, 22, 32, 3, 22, C.darkL, C.dark, '#1d2033');
  box(g, 70, 20, 18, 18, 6, 1, C.metalL, C.metal, C.metalD);
  box(g, 53, 9, 18, 8, 9, 2, C.paper, '#d8cfba', '#c2b8a1');
  box(g, 98, 9, 18, 4, 4, 5, '#4a2c20', C.blue, '#4a8fd0');
  box(g, 94, 20, 18, 8, 7, 3, '#f5574f', C.hoodieD, '#8d3329');
  // Archivador
  poly(g, [iso(3, 12), iso(24, 12), iso(24, 36), iso(3, 36)], C.floorLine);
  box(g, 2, 12, 0, 16, 22, 36, C.metalL, C.metal, C.metalD);
  for (const z of [2, 13, 24]) { face(g, 'L', 18, 14, z, 18, 10, '#7d91a5'); face(g, 'L', 18, 20, z + 6, 6, 2, C.yellow); }
  box(g, 5, 16, 36, 9, 10, 3, '#5d8fd6', '#3f6fb5', '#345c98'); box(g, 6, 17, 39, 8, 8, 2, C.yellow, '#d9a93a', '#b98b28');
  // Cafetera
  box(g, 109, 3, 0, 12, 16, 15, C.woodL, C.wood, C.woodD); box(g, 111, 5, 15, 8, 9, 12, '#5b6078', C.darkL, C.dark); face(g, 'R', 14, 112, 17, 5, 5, C.hoodieD); face(g, 'R', 14, 113, 24, 2, 1, C.green);
  // Planta
  box(g, 6, 106, 0, 10, 10, 9, '#5b3a26', '#d77b52', '#b15f3e');
  const [px, py] = iso(11, 111, 9);
  for (const [dx, dy, w, c] of [[-9, -12, 6, C.plantD], [4, -14, 6, C.plantD], [-4, -22, 7, C.plant], [-10, -18, 6, C.plant], [3, -20, 6, C.plant], [-3, -12, 7, C.plantD], [-1, -16, 4, '#6fbf78']] as [number, number, number, string][]) rect(g, px + dx, py + dy, w, 7, c);
  rect(g, px - 1, py - 6, 2, 6, C.plantD);
}

/** Puerta por la que entran y salen los turnos. */
function door(g: G, open: boolean) {
  face(g, 'L', 0, 39, 0, 22, 49, C.woodD);
  if (!open) { face(g, 'L', 0, 41, 0, 18, 47, C.woodL); face(g, 'L', 0, 44, 25, 12, 17, C.wood); face(g, 'L', 0, 44, 5, 12, 15, C.wood); face(g, 'L', 0, 42, 22, 2, 2, C.yellow); return; }
  face(g, 'L', 0, 41, 0, 18, 47, '#ffe9b0'); face(g, 'L', 0, 41, 0, 18, 12, '#e3bd78');
  const hinge = (x: number, z: number) => iso(x, 41, z); // La hoja abierta, vista de canto
  poly(g, [hinge(0, 47), hinge(13, 47), hinge(13, 0), hinge(0, 0)], C.wood); poly(g, [hinge(3, 42), hinge(10, 42), hinge(10, 25), hinge(3, 25)], C.woodD);
}

/** Lo que se ve, en miniatura, en el monitor del escritorio. */
function monitor(g: G, app: ScreenApp, t: number, mood: Anim) {
  const s = (a: number, z: number, w: number, h: number, c: string) => face(g, 'R', 12, 66 + a, 24 + z, w, h, c);
  const beat = Math.floor(t / 180);
  if (mood === 'fail') { s(0, 0, 28, 18, '#8e2430'); s(12, 7, 4, 8, C.paper); s(12, 3, 4, 2, C.paper); return; }
  if (mood === 'success') { s(0, 0, 28, 18, '#2f8f5b'); for (let i = 0; i < 4; i++) s(8 + i, 8 - i, 2, 2, C.paper); for (let i = 0; i < 8; i++) s(12 + i, 5 + i, 2, 2, C.paper); return; }
  switch (app) {
    case 'mail': s(0, 0, 28, 18, '#dfe9f5'); s(5, 3, 18, 12, C.ink); s(6, 4, 16, 10, C.paper); for (let i = 0; i < 8; i++) { s(6 + i, 13 - Math.min(i, 6), 1, 1, C.hoodie); s(21 - i, 13 - Math.min(i, 6), 1, 1, C.hoodie); } break;
    case 'editor': s(0, 0, 28, 18, '#262b44'); s(0, 0, 4, 18, '#323857'); for (let i = 0; i < 6; i++) { const full = 7 + ((i * 7) % 12); s(6 + (i % 3) * 2, 15 - i * 2.6, i === beat % 6 ? (t / 40) % full : full, 1.4, [C.blue, C.green, C.hoodieL, C.yellow][i % 4]); } break;
    case 'folder': { s(0, 0, 28, 18, '#9fc6ea'); s(3, 3, 13, 10, '#d9a93a'); s(3, 12, 6, 2, '#d9a93a'); s(3, 3, 13, 8, C.yellow); const n = Math.min(1, t / 900); s(22 - n * 2, 4 + (1 - n) * 7, 6, 8, C.paper); s(23 - n * 2, 9 + (1 - n) * 7, 3, 1, C.metal); break; }
    case 'terminal': s(0, 0, 28, 18, '#14181f'); for (let i = 0; i < 5; i++) if (i <= beat % 7) s(2, 14 - i * 3, 5 + ((i * 11 + (beat / 7 | 0) * 5) % 18), 1.4, i ? C.green : C.yellow); break;
    case 'browser': s(0, 0, 28, 18, C.paper); s(0, 14, 28, 4, '#c9d6e4'); s(6, 15, 18, 2, '#fff'); s(8, 3, 11, 9, C.blue); s(10 + (beat % 4), 5, 4, 5, C.green); break;
    case 'game': {
      s(0, 0, 28, 18, '#101433'); for (let i = 0; i < 7; i++) s((i * 9 + 3) % 27, 17 - ((t / 90 + i * 5) % 17), 1, 1, '#8f95c8');
      const ship = 12 + wave(t, 1900, 9); s(ship, 1, 4, 2, C.green); s(ship + 1.5, 3, 1, 1, C.green); s(ship + 1.5, 4 + ((t / 35) % 11), 1, 2, C.yellow);
      for (let i = 0; i < 4; i++) s(3 + i * 6 + wave(t, 2600, 2), 13 - (beat % 8) * 0.3, 3, 2, i % 2 ? C.red : C.hoodieL); break;
    }
    case 'memory': s(0, 0, 28, 18, '#141a2e'); for (const [a, z, c] of NODES.slice(0, 6)) { const x = 12 + a * 0.75, y = (z - 8) * 0.55; s(Math.min(x, 13), y + 0.5, Math.abs(x - 13), 1, '#54618c'); s(x, y, 2, 2, KIND[c]); } s(4 + (beat % 20), 1, 3, 1, C.green); break;
    case 'board': case 'files': case 'phone': case 'book': case 'gear': s(0, 0, 28, 18, '#3a4066'); s(11 + (beat % 3), 7, 4, 4, C.metalL); break;
    default: s(0, 0, 28, 18, '#3c7872'); s(3, 11, 4, 4, C.yellow); s(3, 5, 4, 4, C.paper); s(0, 0, 28, 2, C.dark);
  }
}

// ───────── Personaje ─────────
interface Pose {
  /** Manos respecto al pie: [x, y]. 'near' es la del lado hacia el que mira. */
  near: Pt; far: Pt; bob?: number; lift?: number; eyes?: 'open' | 'closed' | 'happy' | 'sad' | 'up'; mouth?: 'flat' | 'smile' | 'open' | 'sad';
  hold?: 'paper' | 'cup' | 'phone' | 'book' | 'pen' | 'envelope' | 'cig' | 'can' | 'mobile' | 'guitar' | 'pizza' | 'folder' | 'failed' | 'comic' | 'note' | 'ball' | 'cloth' | 'orb';
}
interface Body { back: boolean; flip: boolean; sit: boolean; walk?: number }

function person(g: G, fx: number, fy: number, b: Body, p: Pose, k: Look) {
  const skin = k.skin, skinD = shade(skin, -0.18), hair = k.hair, hairL = shade(hair, 0.22), top = k.top, topD = shade(top, -0.2), topL = shade(top, 0.25), pants = k.pants, pantsD = shade(pants, -0.22), bald = k.style === 'bald';
  fx = Math.round(fx); fy = Math.round(fy - (p.lift ?? 0));
  const R = (x: number, y: number, w: number, h: number, c: string) => rect(g, b.flip ? fx - x - w : fx + x, fy + y, w, h, c);
  const bob = Math.round(p.bob ?? 0);
  // Piernas
  const step = b.walk === undefined ? 0 : [0, 2, 0, -2][Math.floor(b.walk / 110) % 4];
  if (b.sit) { const q = b.back ? 1 : 3; R(-4, -11, 5, 4, pantsD); R(1, -11, 5, 4, pants); R(-4 + q, -8, 4, 6, pantsD); R(1 + q, -8, 4, 6, pants); R(-4 + q, -3, 5, 3, C.shoe); R(1 + q, -3, 5, 3, C.shoe); }
  else { R(-5, -12, 5, 10 - Math.max(0, step), pantsD); R(0, -12, 5, 10 - Math.max(0, -step), pants); R(-5, -3 - Math.max(0, step), 5, 3, C.shoe); R(0, -3 - Math.max(0, -step), 6, 3, C.shoe); }
  const y = bob;
  const arm = (sx: number, [hx, hy]: Pt, c: string) => {
    const n = 7;
    for (let i = 0; i <= n; i++) { const k = i / n, ex = sx + (hx - sx) * k, ey = -21 + (hy + 21) * k + Math.sin(k * Math.PI) * 1.5; R(ex - 1.5, ey + y - 1, 4, 4, i === n ? skin : c); }
  };
  const held = () => {
    if (!p.hold) return;
    const [hx, hy] = p.near, yy = hy + y;
    if (p.hold === 'paper') { R(hx - 2, yy - 8, 9, 10, C.ink); R(hx - 1, yy - 7, 7, 8, C.paper); R(hx, yy - 5, 5, 1, C.metal); R(hx, yy - 3, 4, 1, C.metal); }
    if (p.hold === 'cup') { R(hx - 1, yy - 4, 5, 6, C.blue); R(hx + 4, yy - 3, 1, 3, C.blue); R(hx, yy - 5, 3, 1, '#4a2c20'); }
    if (p.hold === 'phone') { R(hx, yy - 5, 3, 9, '#8d3329'); R(hx - 1, yy - 5, 2, 3, C.red); R(hx - 1, yy + 1, 2, 3, C.red); }
    if (p.hold === 'cig') { R(hx + 1, yy - 2, 4, 1, C.paper); R(hx + 5, yy - 2, 1, 1, C.red); }
    if (p.hold === 'mobile') { R(hx - 2, yy - 6, 5, 8, C.ink); R(hx - 1, yy - 5, 3, 6, C.blue); }
    if (p.hold === 'pizza') { for (let i = 0; i < 4; i++) R(hx - 1 + i, yy - 5 + i, 7 - i * 2, 1, i ? C.yellow : '#b9743a'); R(hx + 1, yy - 4, 1, 1, C.red); R(hx + 3, yy - 3, 1, 1, C.red); }
    if (p.hold === 'can') { R(hx, yy - 3, 8, 7, C.metalD); R(hx + 1, yy - 3, 6, 6, C.green); R(hx + 8, yy - 1, 3, 1, C.metalD); R(hx + 10, yy - 2, 2, 1, C.metalD); R(hx + 2, yy - 5, 4, 1, C.metalD); }
    if (p.hold === 'guitar') { R(-7, -17 + y, 11, 9, C.woodD); R(-6, -16 + y, 9, 7, '#d98b4a'); R(-3, -14 + y, 3, 3, C.ink); for (let i = 0; i < 11; i++) R(3 + i, -14 - Math.floor(i * 0.6) + y, 2, 2, C.woodD); R(13, -22 + y, 4, 3, C.ink); }
    if (p.hold === 'folder' || p.hold === 'failed') folder(R, hx, yy, p.hold === 'failed');
    if (p.hold === 'cloth') { R(hx - 1, yy - 3, 7, 4, C.paper); R(hx + 1, yy + 1, 5, 2, '#d8cfba'); }
    if (p.hold === 'orb') { R(hx - 1, yy - 6, 6, 6, C.ink); R(hx, yy - 5, 4, 4, '#5fe0d0'); R(hx, yy - 5, 2, 2, C.paper); }
    if (p.hold === 'comic') { R(hx - 10, yy - 8, 16, 11, C.ink); R(hx - 9, yy - 7, 7, 9, C.red); R(hx - 1, yy - 7, 6, 9, C.yellow); R(hx - 8, yy - 6, 5, 3, C.paper); R(hx, yy - 5, 4, 4, C.red); R(hx - 7, yy - 2, 3, 3, C.blue); }
    if (p.hold === 'note') { R(hx - 1, yy - 7, 7, 7, C.ink); R(hx, yy - 6, 5, 5, C.yellow); R(hx + 1, yy - 4, 3, 1, C.woodD); }
    if (p.hold === 'ball') { R(hx - 1, yy - 4, 5, 5, C.ink); R(hx, yy - 3, 3, 3, C.paper); R(hx + 1, yy - 2, 1, 1, C.metal); }
    if (p.hold === 'pen') R(hx + 2, yy - 4, 1, 5, C.blue);
    if (p.hold === 'book') { R(hx - 9, yy - 5, 16, 8, C.ink); R(hx - 8, yy - 6, 7, 8, C.paper); R(hx - 1, yy - 6, 7, 8, '#eadfc8'); R(hx - 7, yy - 4, 5, 1, C.metal); R(hx, yy - 4, 5, 1, C.metal); R(hx - 7, yy - 2, 4, 1, C.metal); R(hx, yy - 2, 4, 1, C.metal); }
  };
  if (b.back) { held(); arm(6, p.near, top); arm(-6, p.far, topD); } else arm(-6, p.far, topD);
  // Sudadera
  R(-7, -22 + y, 14, 12 - y, top); R(-6, -23 + y, 12, 1, top); R(-7, -22 + y, 3, 12 - y, topD); R(-7, -12, 14, 2, topD);
  if (b.back) { R(-4, -23 + y, 9, 5, topD); R(-3, -22 + y, 7, 3, topL); } else { R(-2, -14 + y, 8, 3, topD); R(0, -22 + y, 1, 4, C.paper); R(4, -22 + y, 1, 4, C.paper); }
  // Cabeza
  const h = y - 23;
  R(-7, h - 13, 14, 12, C.ink); R(-6, h - 14, 12, 14, C.ink);
  const volume = () => {
    if (k.style === 'curly') { R(-8, h - 15, 16, 7, hair); R(-9, h - 12, 3, 8, hair); R(7, h - 12, 2, 6, hair); R(-5, h - 17, 10, 3, hair); for (const [cx, cy] of [[-6, -14], [-1, -16], [3, -14], [-8, -9]]) R(cx, h + cy, 2, 2, hairL); }
    if (k.style === 'bun') { R(-4, h - 19, 7, 6, C.ink); R(-3, h - 19, 5, 5, hair); R(-2, h - 18, 2, 1, hairL); }
  };
  const accessory = () => {
    if (k.extra === 'headphones') { R(-7, h - 15, 14, 2, C.dark); R(-5, h - 16, 10, 1, C.darkL); for (const hx of b.back ? [-8, 6] : [-6, 6]) { R(hx, h - 9, 3, 6, C.dark); R(hx, h - 8, 2, 4, '#ef7a5e'); } }
    if (k.extra === 'cap') { R(-7, h - 15, 14, 6, C.ink); R(-6, h - 16, 12, 6, topD); R(-4, h - 15, 6, 1, topL); if (b.back) R(-2, h - 11, 5, 2, C.ink); else R(0, h - 10, 11, 2, C.ink), R(1, h - 11, 9, 2, top); }
  };
  if (b.back) {
    R(-6, h - 13, 12, 12, bald ? skin : hair); R(5, h - 6, 2, 4, skin); R(-2, h - 2, 5, 2, skinD);
    if (bald) R(-3, h - 12, 5, 1, shade(skin, 0.3)); else { R(-4, h - 12, 6, 2, hairL); R(-3, h - 15, 5, 2, hair); volume(); }
    if (k.style === 'long') { R(-6, h - 4, 11, 11, hair); R(-7, h - 9, 2, 13, hair); R(-3, h - 2, 1, 7, hairL); R(1, h - 3, 1, 7, hairL); }
    accessory();
  } else {
    R(-6, h - 12, 12, 11, skin);
    if (bald) { R(-6, h - 13, 12, 3, skin); R(0, h - 12, 4, 1, shade(skin, 0.35)); }
    else { R(-6, h - 13, 12, 5, hair); R(-6, h - 9, 4, 6, hair); R(4, h - 9, 2, 2, hair); R(-3, h - 15, 6, 2, hair); R(-2, h - 12, 6, 1, hairL); volume(); }
    if (k.style === 'long') { R(-7, h - 9, 4, 15, hair); R(6, h - 9, 2, 12, hair); R(-6, h - 5, 1, 9, hairL); }
    R(-4, h - 6, 2, 3, skinD);
    const ey = h - 6, e = p.eyes ?? 'open';
    for (const ex of [-1, 4]) {
      if (e === 'open') { R(ex, ey, 2, 3, C.ink); if (parseInt(skin.slice(1, 3), 16) < 0xb0) R(ex, ey, 1, 2, C.paper); }
      else if (e === 'up') { R(ex, ey - 1, 2, 3, C.paper); R(ex, ey - 1, 2, 2, C.ink); }
      else if (e === 'closed') R(ex, ey + 1, 2, 1, C.ink);
      else if (e === 'happy') { R(ex, ey, 2, 1, C.ink); R(ex - 1, ey + 1, 1, 1, C.ink); R(ex + 2, ey + 1, 1, 1, C.ink); }
      else { R(ex, ey + 1, 2, 2, C.ink); R(ex - (ex < 0 ? 1 : 0), ey - 1, 3, 1, bald ? skinD : hair); }
    }
    if (k.extra === 'beard') { const c = bald ? '#4a2c3a' : hair; R(-4, h - 4, 10, 4, c); R(-5, h - 6, 2, 4, c); R(0, h - 3, 5, 2, skin); }
    const m = p.mouth ?? 'flat';
    if (m === 'flat') R(1, h - 2, 3, 1, skinD); if (m === 'smile') { R(0, h - 3, 1, 1, C.hoodieD); R(1, h - 2, 3, 1, C.hoodieD); R(4, h - 3, 1, 1, C.hoodieD); }
    if (m === 'open') R(1, h - 3, 3, 2, '#7a2f2f'); if (m === 'sad') { R(1, h - 3, 3, 1, C.hoodieD); R(0, h - 2, 1, 1, C.hoodieD); R(4, h - 2, 1, 1, C.hoodieD); }
    if (k.extra === 'glasses') for (const gx of [-2, 3]) { R(gx, h - 7, 4, 1, C.ink); R(gx, h - 3, 4, 1, C.ink); R(gx, h - 7, 1, 5, C.ink); R(gx + 3, h - 7, 1, 5, C.ink); R(gx + 1, h - 6, 2, 3, '#d8f0ff'); if (e === 'closed' || e === 'happy') R(gx + 1, h - 5, 2, 1, C.ink); else R(gx + 2, h - (e === 'up' ? 6 : 5), 1, 2, C.ink); }
    accessory();
    arm(6, p.near, topL); held();
  }

}
/** Retrato para pestañas y fichas. */
export function portrait(canvas: HTMLCanvasElement, look: Look) {
  const n = 24, small = document.createElement('canvas'); small.width = small.height = n;
  person(small.getContext('2d')!, 11, 44, { back: false, flip: false, sit: false }, { near: [8, -12], far: [-7, -12], mouth: 'smile' }, look);
  canvas.width = canvas.height = n * 4;
  const g = canvas.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(small, 0, 0, n * 4, n * 4);
}

function chair(g: G, x: number, y: number, part: 'base' | 'back', facing: boolean) {
  if (part === 'base') { const [cx, cy] = iso(x, y); rect(g, cx - 7, cy - 1, 15, 2, C.dark); rect(g, cx - 1, cy - 7, 3, 7, C.darkL); box(g, x - 6, y - 6, 7, 12, 12, 3, '#56608c', '#434c74', '#353d60'); }
  else if (facing) box(g, x - 6, y + 6, 11, 12, 2, 11, '#6b76a8', '#56608c', '#434c74');
  else box(g, x - 7, y - 7, 9, 2, 12, 15, '#6b76a8', '#56608c', '#434c74');
}

// ───────── Animaciones ─────────
type Spot = 'memory' | 'darts' | 'desk' | 'cabinet' | 'board' | 'coffee' | 'rug' | 'window' | 'plant';
const SPOTS: Record<Spot, { x: number; y: number }> = { memory: { x: 94, y: 97 }, darts: { x: 42, y: 98 }, desk: { x: 77, y: 42 }, cabinet: { x: 33, y: 28 }, board: { x: 20, y: 86 }, coffee: { x: 112, y: 33 }, rug: { x: 74, y: 78 }, window: { x: 40, y: 20 }, plant: { x: 36, y: 108 } };
const DOOR = { x: 5, y: 50 };
interface Act {
  at: Spot; back?: boolean; flip?: boolean; app?: ScreenApp;
  /** Pose en el instante t (ms desde que llegó a su sitio). */
  pose: (t: number) => Pose;
  /** Efectos sobre la escena; (x, y) es el punto sobre la cabeza. */
  fx?: (g: G, t: number, x: number, y: number) => void;
  under?: (g: G, t: number) => void;
}
const wave = (t: number, ms: number, a = 1) => Math.sin((t / ms) * Math.PI * 2) * a;
const typing = (t: number, ms = 220): Pose => ({ near: [10, -17 + (Math.floor(t / ms) % 2 ? -2 : 0)], far: [3, -17 + (Math.floor(t / ms) % 2 ? 0 : -2)], bob: Math.floor(t / 440) % 2 ? 0 : 1 });
const gesture = (c: number): Pose | undefined =>
  c > 7000 && c < 9200 ? { near: [5, -24], far: [3, -15], eyes: 'up', mouth: 'flat' } : c > 14000 && c < 17000 ? typing(c, 170)
  : c > 21000 && c < 22600 ? { near: [11, -38], far: [-11, -38], eyes: 'closed', mouth: 'open', lift: 1 } : undefined;
const blink = (t: number) => (t % 3200 < 140 ? 'closed' : 'open') as 'closed' | 'open';

/**
 * REGISTRO DE ANIMACIONES. Para añadir una: suma su nombre a `Anim` (protocol.ts),
 * escribe su entrada aquí y asígnala a la herramienta en `LOOKS` (actions.ts).
 */
export const ACTS: Record<Anim, Act> = {
  // Un rato tranquilo, con algún gesto de vez en cuando para que no parezca parado.
  idle: { at: 'desk', app: 'desktop', pose: t => gesture(t % 27000) ?? ({ near: [9, -12], far: [-7, -12], bob: wave(t, 2600) > 0 ? 0 : 1, eyes: blink(t), mouth: 'smile' }) },
  mail: {
    at: 'desk', app: 'mail', pose: t => ({ near: [9, t > 700 ? -16 : -12], far: [-7, -12], eyes: t > 500 ? 'open' : blink(t), mouth: t > 700 ? 'open' : 'flat', lift: t > 700 && t < 900 ? 2 : 0 }),
    fx: (g, t, x, y) => {
      const k = Math.min(1, t / 750), [ax, ay] = iso(30, 2, 42), [bx, by] = iso(80, 12, 50);
      envelope(g, ax + (bx - ax) * k, ay + (by - ay) * k - Math.sin(k * Math.PI) * 16 + (k === 1 ? wave(t, 400, 2) : 0));
      if (t > 750) bubble(g, x - 6, y, 'bang', C.red);
    },
  },
  readmail: { at: 'desk', app: 'mail', back: true, pose: t => ({ near: [11, -16 + (Math.floor(t / 500) % 2)], far: [-8, -13] }) },
  think: {
    at: 'desk', app: 'mail', pose: t => ({ near: [5, -24], far: [3, -15], eyes: t % 2600 < 1700 ? 'up' : blink(t), bob: wave(t, 2400) > 0 ? 0 : 1 }),
    fx: (g, t, x, y) => bubble(g, x + 8, y, Math.floor(t / 320) % 3),
  },
  search: {
    at: 'cabinet', back: true, flip: true, app: 'files', pose: t => (t % 1500 < 800 ? { near: [11, -18 + wave(t, 260, 2)], far: [4, -18 - wave(t, 260, 2)] } : { near: [9, -22], far: [3, -19], hold: 'paper' }),
    under: (g, t) => { const o = Math.min(9, t / 30); box(g, 18, 15, 24, o, 16, 9, '#5f7186', '#8fa3b5', '#7d91a5'); for (let i = 2; i < o - 1; i += 2) box(g, 18 + i, 17, 32, 1, 12, 3, C.paper, C.paper, i % 4 ? C.yellow : C.hoodieL); face(g, 'L', 18 + o, 20, 30, 6, 2, C.yellow); },
    fx: (g, t, x, y) => bubble(g, x + 2, y, 'lens'),
  },
  edit: { at: 'desk', back: true, app: 'editor', pose: t => typing(t, 110), fx: (g, t, x, y) => bubble(g, x - 10, y, 'code', C.jeans) },
  create: {
    at: 'desk', back: true, app: 'folder', pose: t => (t < 900 ? { near: [12, -18 - Math.min(6, t / 120)], far: [-8, -14] } : typing(t, 180)),
    fx: (g, t, x, y) => { const k = Math.min(1, t / 1000), px = x - 24, py = y + 6; rect(g, px - 10, py - 9, 9, 3, C.ink); rect(g, px - 10, py - 7, 21, 14, C.ink); rect(g, px - 9, py - 8, 7, 3, '#d9a93a'); rect(g, px - 9, py - 6, 19, 5, '#d9a93a');
      const sy = py - 20 + k * 13; rect(g, px - 6, sy, 12, 13, C.ink); rect(g, px - 5, sy + 1, 10, 11, C.paper); rect(g, px - 3, sy + 3, 6, 1, C.metal); rect(g, px - 1, sy + 5, 2, 5, C.green); rect(g, px - 3, sy + 7, 6, 1, C.green);
      rect(g, px - 9, py - 2, 19, 8, C.yellow); },
  },
  terminal: { at: 'desk', back: true, app: 'terminal', pose: t => (t % 1600 < 900 ? typing(t, 140) : { near: [11, -15], far: [-8, -13] }) },
  web: { at: 'desk', back: true, app: 'browser', pose: t => ({ near: [12 + wave(t, 700, 1.5), -17], far: [-8, -13] }), fx: (g, t, x, y) => bubble(g, x - 10, y, 'globe', '#3f6fb5') },
  plan: {
    at: 'board', back: true, flip: true, app: 'board', pose: t => ({ near: [13, -27 + wave(t, 300, 3)], far: [-7, -13], hold: 'pen' }),
    under: (g, t) => { const n = Math.min(4, t / 380); for (let i = 0; i < 4; i++) { if (n <= i) break; const w = Math.min(1, n - i) * (16 + ((i * 7) % 9)), z = 47 - i * 6; face(g, 'L', 0, 94, z - 1, 4, 4, i < 2 ? C.green : C.metal); face(g, 'L', 0, 92 - w, z, w, 2, [C.jeans, C.hoodie, C.jeans, C.plantD][i]); } },
  },
  phone: { at: 'desk', app: 'phone', pose: t => ({ near: [8, -29], far: [-9, -17 + wave(t, 800, 3)], hold: 'phone', eyes: blink(t), mouth: Math.floor(t / 170) % 2 ? 'open' : 'flat' }), fx: (g, t, x, y) => { for (let i = 0; i < 3; i++) if (Math.floor(t / 200) % 4 > i) { rect(g, x + 13 + i * 3, y + 11 - i, 1, 5 + i * 2, C.yellow); } } },
  book: { at: 'desk', app: 'book', pose: t => ({ near: [7, -14], far: [-3, -14], hold: 'book', eyes: t % 1400 < 1200 ? 'closed' : 'open' }) },
  coffee: { at: 'coffee', flip: true, app: 'gear', pose: t => (t % 2200 < 1100 ? { near: [9, -18], far: [-7, -12], hold: 'cup', eyes: blink(t), mouth: 'smile' } : { near: [5, -25], far: [-7, -12], hold: 'cup', eyes: 'closed' }), fx: (g, t, x, y) => { for (let i = 0; i < 2; i++) rect(g, x - 12 + i * 3 + wave(t + i * 300, 900), y + 8 - ((t / 90 + i * 5) % 10), 1, 2, C.paper); } },
  ask: { at: 'desk', app: 'mail', pose: t => ({ near: [9 + wave(t, 500, 2), -42], far: [-7, -12], eyes: blink(t), mouth: 'open', bob: -1 }), fx: (g, t, x, y) => bubble(g, x - 8, y - 2 + wave(t, 700, 1), 'ask', C.hoodieD) },
  success: {
    at: 'rug', app: 'mail', pose: t => { const j = Math.abs(Math.sin(t / 190)); return { near: [11, -38 - j * 3], far: [-11, -38 - j * 3], lift: j * 8, eyes: 'happy', mouth: 'open' }; },
    fx: (g, t, x, y) => { const cs = [C.yellow, C.green, C.blue, C.hoodieL, C.paper]; for (let i = 0; i < 26; i++) { const a = i * 2.4, v = 14 + (i * 13) % 26, s = t / 1000; rect(g, x + Math.cos(a) * v * Math.min(1, s * 2.4), y - 8 + Math.sin(a) * v * Math.min(1, s * 2.4) * 0.6 + s * s * 34, 2, i % 2 ? 2 : 1, cs[i % 5]); } },
  },
  fail: { at: 'desk', app: 'terminal', pose: t => ({ near: [7, -32], far: [-7, -32], eyes: 'sad', mouth: 'sad', bob: Math.floor(t / 140) % 2 }), fx: (g, t, x, y) => { bubble(g, x + 9, y, 'cross', C.red); rect(g, x - 10, y + 6 + ((t / 60) % 9), 2, 3, C.blue); } },
  send: {
    at: 'desk', back: true, app: 'mail', pose: t => (t < 800 ? typing(t, 120) : { near: [13, -26], far: [-8, -13] }),
    fx: (g, t) => { if (t < 800) return; const k = Math.min(1, (t - 800) / 800), [ax, ay] = iso(80, 12, 46), [bx, by] = iso(30, 0, 42); if (k < 1) envelope(g, ax + (bx - ax) * k, ay + (by - ay) * k - Math.sin(k * Math.PI) * 18); },
  },
  // ── Memoria del proyecto ──
  recall: {
    at: 'memory', app: 'memory', pose: t => (t % 2200 < 1000 ? { near: [13, -24 + wave(t, 500, 1.5)], far: [-7, -12], eyes: 'up' } : { near: [9, -19], far: [3, -17], hold: 'paper', eyes: blink(t), mouth: 'smile' }),
    fx: (g, t, x, y) => bubble(g, x - 2, y, 'lens'),
  },
  remember: {
    at: 'memory', app: 'memory', pose: t => (t < 900 ? { near: [9, -19], far: [5, -17], hold: 'orb', mouth: 'smile' } : { near: [13, -26], far: [-7, -12], eyes: t > 1500 ? 'happy' : 'up', mouth: 'smile' }),
    fx: (g, t, x, y) => { bubble(g, x - 2, y, 'node', '#2f8f88'); const k = Math.min(1, (t - 900) / 600); if (k < 0 || k >= 1) return; const [tx, ty] = iso(114, 88, 31), ax = x + 14, ay = y + 14; orb(g, ax + (tx - ax) * k, ay + (ty - ay) * k - Math.sin(k * Math.PI) * 10, '#5fe0d0', 2); },
  },
  tidy: {
    at: 'memory', app: 'memory', pose: t => ({ near: [13 + wave(t, 420, 2), -22 + wave(t, 840, 3)], far: [-7, -12], hold: 'cloth', eyes: blink(t), mouth: 'smile' }),
    fx: (g, t, x, y) => { const [cx, cy] = iso(114, 88, 30); for (let i = 0; i < 3; i++) { const k = Math.floor(t / 260 + i * 2) % 6; if (k > 2) continue; const sx = cx - 12 + ((i * 11 + Math.floor(t / 1560 + i / 3) * 7) % 24), sy = cy - 12 + i * 9; rect(g, sx - k, sy, k * 2 + 1, 1, C.paper); rect(g, sx, sy - k, 1, k * 2 + 1, C.paper); } },
  },
  pile: {
    at: 'memory', app: 'memory', pose: t => ({ near: [t % 1800 < 900 ? 6 : 14, t % 1800 < 900 ? -25 : -17], far: [-7, -12], eyes: blink(t), mouth: t % 1800 < 900 ? 'flat' : 'open' }),
    fx: (g, t, x, y) => bubble(g, x - 2, y, t % 1800 < 900 ? Math.floor(t / 320) % 3 : 'bang', C.red),
  },
  audit: {
    at: 'rug', flip: true, app: 'memory', pose: t => (t < 1700 ? { near: [t < 500 ? 8 : 14, -20], far: [5, -18], hold: 'folder', eyes: blink(t), mouth: Math.floor(t / 190) % 2 ? 'open' : 'smile' } : { near: [9, -12], far: [-7, -12], bob: wave(t, 2600) > 0 ? 0 : 1, eyes: blink(t), mouth: 'smile' }),
    fx: (g, t, x, y) => { if (t < 1700) bubble(g, x + 6, y, 'seal', '#2f8f5b'); else if (t > 3200) bubble(g, x + 6, y, Math.floor(t / 320) % 3); },
  },
  gap: {
    at: 'board', back: true, flip: true, app: 'board', pose: t => (t < 700 ? { near: [9, -21], far: [-7, -13], hold: 'note' } : t < 1000 ? { near: [13, -30], far: [-7, -13], hold: 'note' } : { near: [13, -30 + wave(t, 260, t < 1500 ? 1 : 0)], far: [-7, -13] }),
    fx: (g, t, x, y) => bubble(g, x + 12, y, 'bang', '#d9722e'),
  },
  gapdone: {
    at: 'board', back: true, flip: true, app: 'board', pose: t => (t < 600 ? { near: [13, -30], far: [-7, -13] } : t < 1100 ? { near: [7, -20 + wave(t, 160, 1)], far: [2, -20], hold: 'ball' } : { near: [14, -25], far: [-7, -13], lift: t < 1300 ? 2 : 0 }),
    fx: (g, t, x, y) => { bubble(g, x + 12, y, 'check', '#2f8f5b'); const k = (t - 1100) / 600; if (k <= 0) return; const q = Math.min(1, k), px = x - 14 - q * 14, py = y + 15 + q * 30 - Math.sin(q * Math.PI) * 14; rect(g, px - 1, py - 1, 5, 5, C.ink); rect(g, px, py, 3, 3, C.paper); rect(g, px + 1, py + 1, 1, 1, C.metal); },
  },
  gapcheck: { at: 'board', back: true, flip: true, app: 'board', pose: t => ({ near: [13 + wave(t, 1500, 2), -27 + wave(t, 750, 3)], far: [-7, -13] }), fx: (g, t, x, y) => bubble(g, x + 12, y, 'lens') },
  // ── Descansos ──
  smoke: {
    at: 'window', pose: t => (t % 3600 < 1300 ? { near: [5, -23], far: [-7, -12], hold: 'cig', eyes: 'closed' } : { near: [10, -15], far: [-7, -12], hold: 'cig', eyes: blink(t), mouth: t % 3600 < 2100 ? 'open' : 'flat' }),
    fx: (g, t, x, y) => { const c = t % 3600, out = c > 1300 ? (c - 1300) / 2300 : -1; if (out >= 0) for (let i = 0; i < 5; i++) { const k = out - i * 0.07; if (k > 0 && k < 0.8) { const r = 1 + k * 4; rect(g, x + 7 + k * 22 + i, y + 12 - k * 34 + wave(t + i * 260, 1100, 2), r, r, k > 0.5 ? 'rgba(130,126,156,.4)' : 'rgba(130,126,156,.75)'); } }
      if (c > 1300) for (let i = 0; i < 3; i++) rect(g, x + 15 + wave(t + i * 300, 900, 1), y + 23 - ((t / 110 + i * 4) % 12), 1, 1, '#8a86a4'); },
  },
  game: { at: 'desk', back: true, app: 'game', pose: t => ({ ...typing(t, 90), bob: wave(t, 1500) > 0.6 ? 1 : 0 }), fx: (g, t, x, y) => bubble(g, x - 10, y, 'pad', C.jeans) },
  ball: {
    at: 'rug', pose: t => { const up = Math.abs(Math.sin(t / 420)); return { near: [10, -17 - (1 - up) * 5], far: [-8, -14], eyes: up > 0.6 ? 'up' : 'open', mouth: 'smile' }; },
    fx: (g, t, x, y) => { const by = y + 13 - Math.abs(Math.sin(t / 420)) * 26, bx = x + 12; rect(g, bx - 4, by - 3, 9, 7, C.ink); rect(g, bx - 3, by - 4, 7, 9, C.ink); rect(g, bx - 3, by - 3, 7, 7, '#f08a3c'); rect(g, bx, by - 3, 1, 7, '#a8501f'); rect(g, bx - 3, by, 7, 1, '#a8501f'); rect(g, bx - 2, by - 2, 1, 1, '#ffc48a'); },
  },
  water: {
    at: 'plant', flip: true, pose: t => ({ near: [11, -25 + wave(t, 1400, 1)], far: [-7, -12], hold: 'can', eyes: blink(t), mouth: 'smile' }),
    fx: (g, t, x, y) => { for (let i = 0; i < 5; i++) { const k = (t / 480 + i / 5) % 1; rect(g, x - 23 - k * 4, y + 15 + k * k * 12, 1, 2, C.blue); } },
  },
  nap: {
    at: 'desk', pose: t => ({ near: [6, -13], far: [-5, -13], eyes: 'closed', bob: wave(t, 3200) > 0 ? 1 : 2, mouth: wave(t, 3200) > 0 ? 'open' : 'flat' }),
    fx: (g, t, x, y) => { for (let i = 0; i < 3; i++) { const k = (t / 2600 + i / 3) % 1, s = k > 0.55 ? 2 : 1, zx = x - 10 - k * 15, zy = y + 6 - k * 20; for (const [a, b] of [[0, 0], [1, 0], [2, 0], [1, 1], [0, 2], [1, 2], [2, 2]]) rect(g, zx + a * s, zy + b * s, s, s, C.ink); } },
  },
  scroll: { at: 'desk', pose: t => ({ near: [5 + (t % 900 < 160 ? 1 : 0), -18], far: [-4, -15], hold: 'mobile', eyes: t % 2400 < 1900 ? 'closed' : 'happy', mouth: 'smile' }), fx: (g, t, x, y) => { const k = (t % 1800) / 1800; if (k < 0.7) icon(g, 'heart', x + 8 + Math.round(wave(t, 700, 1)), Math.round(y + 12 - k * 20), C.red); } },
  dance: {
    at: 'rug', pose: t => { const b = Math.floor(t / 300) % 4; return { near: [[11, -34], [12, -22], [9, -14], [12, -26]][b] as Pt, far: [[-9, -14], [-12, -26], [-11, -34], [-12, -22]][b] as Pt, lift: t % 300 < 150 ? 2 : 0, bob: t % 300 < 150 ? 0 : 1, eyes: 'happy', mouth: 'smile' }; },
    fx: (g, t, x, y) => { for (let i = 0; i < 2; i++) { const k = (t / 1700 + i / 2) % 1; icon(g, 'note', Math.round(x + (i ? 12 : -18) + wave(t + i * 400, 800, 2)), Math.round(y + 6 - k * 20), i ? C.jeans : C.hoodieD); } },
  },
  stretch: { at: 'rug', pose: t => { const k = (Math.sin(t / 620) + 1) / 2; return { near: [10 + Math.sin(k * Math.PI) * 5, -12 - k * 28], far: [-10 - Math.sin(k * Math.PI) * 5, -12 - k * 28], eyes: 'closed', mouth: k > 0.7 ? 'open' : 'smile', lift: k > 0.85 ? 1 : 0 }; } },
  guitar: {
    at: 'rug', pose: t => ({ near: [0, -12 + wave(t, 360, 2)], far: [-8, -14], hold: 'guitar', eyes: t % 2600 < 1700 ? 'closed' : 'happy', mouth: Math.floor(t / 420) % 3 ? 'smile' : 'open', bob: Math.floor(t / 360) % 2 }),
    fx: (g, t, x, y) => { const k = (t / 1500) % 1; icon(g, 'note', Math.round(x + 14 + wave(t, 800, 2)), Math.round(y + 10 - k * 20), C.jeans); },
  },
  pizza: { at: 'desk', pose: t => (t % 2400 < 1000 ? { near: [6, -22], far: [-7, -12], hold: 'pizza', eyes: 'happy', mouth: 'open' } : { near: [9, -14], far: [-7, -12], hold: 'pizza', eyes: blink(t), mouth: Math.floor(t / 160) % 2 ? 'flat' : 'smile' }) },
  gaze: {
    at: 'window', back: true, pose: t => ({ near: [7, -12], far: [-7, -12], bob: wave(t, 3000) > 0 ? 0 : 1 }),
    under: (g, t) => { const a = 15 + ((t / 90) % 40), flap = Math.floor(t / 170) % 2; if (a < 42) { face(g, 'R', 0, a, 50, 1, 1, C.ink); face(g, 'R', 0, a - 1, 50 + flap, 1, 1, C.ink); face(g, 'R', 0, a + 1, 50 + flap, 1, 1, C.ink); } },
  },
  comic: { at: 'desk', pose: t => (t % 4600 > 3300 ? { near: [7, -14], far: [-3, -14], hold: 'comic', eyes: 'happy', mouth: 'open', bob: Math.floor(t / 130) % 2 } : { near: [7, -14 - (t % 4600 < 160 ? 2 : 0)], far: [-3, -14], hold: 'comic', eyes: t % 2300 < 2000 ? 'open' : 'closed', mouth: 'smile' }) },
  cube: {
    at: 'desk', pose: t => (t % 9000 > 7600 ? { near: [9, -36], far: [-9, -36], eyes: 'happy', mouth: 'open', lift: t % 400 < 200 ? 1 : 0 } : { near: [7 - (t % 500 < 140 ? 2 : 0), -16], far: [-3 + (t % 900 < 140 ? 2 : 0), -16], eyes: blink(t), mouth: t % 3000 < 700 ? 'flat' : 'smile' }),
    fx: (g, t, x, y) => {
      const done = t % 9000 > 7600, n = Math.floor((t % 9000) / 500), cx = Math.round(x + (done ? 6 : -2)), cy = Math.round(y + (done ? -3 : 18)), all = [C.red, C.yellow, C.green, C.blue, C.paper, '#f08a3c'];
      rect(g, cx - 1, cy - 1, 10, 10, C.ink); for (let i = 0; i < 9; i++) rect(g, cx + (i % 3) * 3, cy + Math.floor(i / 3) * 3, 2, 2, done || i * 2 < n - 3 ? C.green : all[(i * 5 + n * (1 + (i % 3))) % 6]);
    },
  },
  plane: {
    at: 'desk', flip: true, pose: t => { const c = t % 3800; return c < 800 ? { near: [3 + wave(c, 500, 1), -27], far: [-7, -12], eyes: 'open', mouth: 'flat' } : c < 1200 ? { near: [15, -25], far: [-7, -12], mouth: 'open' } : { near: [9, -12], far: [-7, -12], eyes: c > 3200 ? 'happy' : 'open', mouth: 'smile' }; },
    fx: (g, t, x, y) => {
      const c = t % 3800, k = Math.max(0, (c - 850) / 2300), px = Math.round(x - (c < 800 ? 5 : 16) - k * 66), py = Math.round(y + 10 + k * 34 - Math.sin(Math.min(1, k * 1.3) * Math.PI) * 16); if (k > 1) return;
      for (let i = 0; i < 4; i++) rect(g, px + i * 2, py - i, 3, 1 + i, i % 2 ? '#dfe6f2' : C.paper); rect(g, px - 1, py, 9, 1, C.ink); rect(g, px + 2, py + 1, 4, 1, '#b9c4d6');
    },
  },
  music: {
    at: 'desk', pose: t => ({ near: [9, -13 - (t % 520 < 200 ? 2 : 0)], far: [-7, -13], eyes: 'closed', mouth: t % 4200 > 2900 ? 'open' : 'smile', bob: t % 520 < 260 ? 1 : 0 }),
    fx: (g, t, x, y) => { const h = y + 17 + (t % 520 < 260 ? 1 : 0); rect(g, x - 7, h - 15, 14, 2, C.dark); rect(g, x - 5, h - 16, 10, 1, C.darkL); for (const a of [-8, 6]) { rect(g, x + a, h - 9, 3, 6, C.dark); rect(g, x + a, h - 8, 2, 4, C.jeans); }
      for (let i = 0; i < 2; i++) { const k = (t / 2200 + i / 2) % 1; icon(g, 'note', Math.round(x + (i ? 11 : -16) + wave(t + i * 500, 1000, 2)), Math.round(y + 4 - k * 16), i ? C.hoodieD : C.jeans); } },
  },
  yoga: {
    at: 'rug', pose: t => { const k = t % 7200, m = Math.min(1, (k % 3600) / 700); return k < 3600 ? { near: [10 - m, -14 - m * 28], far: [-10 + m, -14 - m * 28], eyes: 'closed', mouth: 'smile', bob: wave(t, 3000) > 0 ? 0 : 1 } : { near: [7 + m * 11, -21], far: [-7 - m * 11, -21], eyes: 'closed', mouth: 'smile', bob: wave(t, 3000) > 0 ? 0 : 1 }; },
    under: g => { poly(g, [iso(58, 72), iso(92, 72), iso(92, 86), iso(58, 86)], '#8a5cc0'); poly(g, [iso(60, 74), iso(90, 74), iso(90, 84), iso(60, 84)], '#b08be0'); },
  },
  darts: {
    at: 'darts', back: true, flip: true, pose: t => { const c = t % 1500; return t % 6000 > 4500 ? { near: [11, -36], far: [-11, -36], lift: t % 360 < 180 ? 2 : 0 } : c < 700 ? { near: [7, -29], far: [-7, -13] } : c < 1000 ? { near: [16, -27], far: [-7, -13] } : { near: [8, -13], far: [-7, -13] }; },
    under: g => { for (const [d, c] of [[0, C.ink], [1, C.red], [3, C.paper], [5, C.red]] as const) face(g, 'L', 0, 105 + d, 36 + d, 13 - d * 2, 13 - d * 2, c); face(g, 'L', 0, 111, 42, 1, 1, C.yellow); },
    fx: (g, t, x, y) => {
      const n = Math.floor((t % 6000) / 1500), c = t % 1500; for (let i = 0; i < 3; i++) {
        const [tx, ty] = iso(0, [110, 113, 112][i], [44, 39, 42][i]), k = i < n ? 1 : i > n ? -1 : (c - 750) / 260; if (k < 0 && i !== n) continue;
        const q = Math.max(0, Math.min(1, k)), hx = x - (c < 700 || i < n ? 9 : 16), hy = y + 12, px = Math.round(hx + (tx - hx) * q), py = Math.round(hy + (ty - hy) * q - Math.sin(q * Math.PI) * 3);
        rect(g, px, py, 4, 1, C.ink); rect(g, px + 3, py - 1, 2, 3, [C.blue, C.green, C.yellow][i]);
      }
    },
  },
  // El gato llega y se va por su cuenta: lo dibuja `Office`.
  cat: { at: 'rug', flip: true, pose: t => (t < 1900 ? { near: [9, -12], far: [-7, -12], mouth: t > 700 ? 'open' : 'flat', lift: t > 700 && t < 900 ? 2 : 0 } : { near: [13 + wave(t, 900, 2), -11], far: [-6, -13], eyes: 'happy', mouth: 'smile', bob: 1 }), fx: (g, t, x, y) => { const k = ((t - 2400) % 2000) / 2000; if (t > 2400 && k < 0.7) icon(g, 'heart', Math.round(x - 21 + wave(t, 700, 1)), Math.round(y + 22 - k * 18), C.red); } },
  // Fuera de la oficina: se dibuja en `park`.
  park: { at: 'rug', pose: () => ({ near: [9, -12], far: [-7, -12] }) },
  generic: { at: 'desk', app: 'gear', pose: t => ({ near: [13, -22 + wave(t, 900, 2)], far: [-13, -22 - wave(t, 900, 2)], eyes: blink(t), mouth: 'flat' }), fx: (g, t, x, y) => bubble(g, x + 8, y, 'gear') },
};

// ───────── Memoria del proyecto ─────────
const KIND: Record<string, string> = { convention: C.blue, decision: '#b58cf0', gotcha: C.red, pattern: C.green, preference: C.hoodieL, reference: '#9fb0d8', feedback: C.yellow, state: C.paper };
/** Dónde flota cada recuerdo sobre su mueble: desplazamiento, altura y color de muestra. */
const NODES: [number, number, string][] = [[-12, 10, 'convention'], [11, 8, 'gotcha'], [-6, 21, 'pattern'], [9, 20, 'decision'], [-14, 17, 'feedback'], [2, 25, 'reference'], [15, 14, 'preference'], [-10, 25, 'state'], [3, 6, 'convention']];
function orb(g: G, x: number, y: number, c: string, r = 1) { x = Math.round(x); y = Math.round(y); rect(g, x - r - 1, y - r, r * 2 + 3, r * 2 + 1, C.ink); rect(g, x - r, y - r - 1, r * 2 + 1, r * 2 + 3, C.ink); rect(g, x - r, y - r, r * 2 + 1, r * 2 + 1, c); rect(g, x - r, y - r, 1, 1, '#fff'); }
function cabinet(g: G) {
  poly(g, [iso(105, 79), iso(122, 79), iso(122, 98), iso(105, 98)], 'rgba(50,25,20,.28)');
  box(g, 106, 80, 0, 15, 15, 12, '#39476b', '#2f3a5c', '#252e4b'); box(g, 105, 79, 12, 17, 17, 2, '#5d6f9e', '#46557f', '#384568');
  for (const a of [108, 115]) { face(g, 'R', 95, a, 2, 5, 8, '#46557f'); face(g, 'R', 95, a + 1, 7, 3, 1, C.yellow); }
}
/** Los recuerdos, unidos entre sí. `lit`: 0 en reposo, 1 recién consultados. */
function nodes(g: G, m: MemoryState, t: number, lit: number) {
  const [cx, cy] = iso(113.5, 87.5, 14), on = m.hooks, list = NODES.slice(0, Math.min(9, m.count)), at = list.map(([a, z], i): Pt => [cx + a + (on ? wave(t + i * 700, 5200, 1) : 0), cy - z + (on ? wave(t + i * 900, 3600, 1.2) : 0)]);
  const glow = on ? 0.13 + lit * 0.22 : 0.05; poly(g, [[cx - 5, cy], [cx + 6, cy], [cx + 17, cy - 28], [cx - 16, cy - 28]], `rgba(95,224,208,${glow})`);
  rect(g, cx - 5, cy - 1, 11, 2, on ? '#5fe0d0' : C.metalD);
  const line = ([ax, ay]: Pt, [bx, by]: Pt) => { const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))); for (let i = 0; i <= n; i++) rect(g, ax + ((bx - ax) * i) / (n || 1), ay + ((by - ay) * i) / (n || 1), 1, 1, on ? '#4b9fb0' : '#8a8fa8'); };
  const core: Pt = [cx, cy - 15]; for (const p of at) line(core, p);
  orb(g, core[0], core[1], on ? (lit ? '#d9fff9' : '#5fe0d0') : C.metal, 2);
  const hot = Math.floor(t / 160) % Math.max(1, list.length);
  at.forEach(([x, y], i) => { const c = KIND[m.types[i]] ?? KIND.convention; orb(g, x, y, !on ? C.metal : lit && i === hot ? '#fff' : c, lit && i === hot ? 2 : 1); });
}
/** Los gaps del proyecto, como notas en la pizarra: arriba los abiertos, del más urgente al menos; abajo, las mejoras para más adelante. */
function notes(g: G, m: Gaps, hide = 0) {
  const at = (list: string[], row: number) => list.forEach((c, i) => { const a = 94 - (i % 5) * 6.5, z = row - Math.floor(i / 5) * 8; face(g, 'L', 0, a, z, 5, 6, c); face(g, 'L', 0, a + 1, z + 3, 3, 1, 'rgba(50,25,20,.45)'); });
  const open = m.open.flatMap((n, p) => Array<string>(Math.min(n, 10)).fill([C.red, '#f08a3c', C.yellow, C.blue][p])).slice(0, 10);
  at(hide ? open.slice(0, -hide) : open, 46); at(Array<string>(Math.min(5, m.later)).fill('#b08be0'), 28);
}
/** Hojas de lo editado que aún nadie ha auditado. */
function paperwork(g: G, n: number, t: number) {
  if (!n) return;
  const h = Math.min(8, n); poly(g, [iso(109, 60), iso(122, 60), iso(122, 72), iso(109, 72)], 'rgba(50,25,20,.28)');
  box(g, 110, 61, 0, 11, 10, 2, C.woodL, C.wood, C.woodD);
  for (let i = 0; i < h; i++) box(g, 111 + (i % 2), 62 + ((i * 3) % 2), 2 + i * 2, 8, 7, 2, C.paper, i % 2 ? '#d8cfba' : '#eadfc8', '#c2b8a1');
  if (n >= 3) { const [x, y] = iso(116, 66, h * 2 + 4); rect(g, x - 2, y - 4, 5, 5, C.red); rect(g, x, y - 3, 1, 2, '#fff'); rect(g, x, y, 1, 1, '#fff'); if (Math.floor(t / 600) % 4 === 0) rect(g, x - 2, y - 6, 5, 1, C.red); }
}
/** Alguien de otra oficina que pasa un momento por esta. */
export interface Visitor { who: string; name: string; look: Look; /** Trae una carpeta; si no, viene a recogerla. */ brings: boolean; /** Su trabajo falló. */ bad?: boolean; /** Es de la memoria. */ memory?: boolean }
const SEATS = [{ x: 32, y: 72 }, { x: 62, y: 100 }, { x: 92, y: 102 }];
interface Guest extends Visitor { id: string; pos: { x: number; y: number }; /** Está junto a quien está en turno; `since` cuenta la entrega. */ near?: boolean; since: number; walking: boolean; out: boolean; dir: Pt }
/** La entrega: suelta la carpeta, la recibe el otro y se despiden. */
const GIVE = 450, TAKE = 750, HANDOVER = 1700;
/** Al lado de alguien, donde se vean los dos. */
const beside = (p: { x: number; y: number }) => (p.x < 40 && p.y > 60 ? { x: p.x + 18, y: p.y - 15 } : { x: p.x - 15, y: p.y + 18 });
function folder(R: (x: number, y: number, w: number, h: number, c: string) => void, x: number, y: number, bad?: boolean) {
  R(x - 3, y - 8, 11, 10, C.ink); R(x - 2, y - 7, 9, 8, '#d9a93a'); R(x - 1, y - 8, 7, 2, C.paper); R(x - 2, y - 5, 9, 6, C.yellow);
  if (bad) for (let i = 0; i < 5; i++) { R(x + i, y - 5 + i, 1, 1, '#b3202c'); R(x + 4 - i, y - 5 + i, 1, 1, '#b3202c'); } else R(x + 1, y - 3, 3, 2, C.hoodieD);
}
/** El móvil vibra sobre la mesa: algo terminó y no hace falta parar. */
function buzz(g: G, x: number, y: number, ok: boolean, t: number, still: boolean) {
  const on = !still && t % 900 < 500; x = Math.round(x + (on ? (Math.floor(t / 60) % 2 ? 1 : 0) : 0)); y = Math.round(y);
  rect(g, x - 5, y - 4, 11, 6, C.ink); rect(g, x - 4, y - 3, 9, 4, ok ? '#5fd08a' : '#f5574f');
  if (on) for (const d of [-8, 8]) rect(g, x + d, y - 4, 1, 5, C.yellow);
  bubble(g, x, y - 5, ok ? 'check' : 'cross', ok ? '#2f8f5b' : C.red);
}

/** Móvil de pie en la mesa, conectado al chat. */
function link(g: G, x: number, y: number, t: number, still: boolean) {
  x = Math.round(x); y = Math.round(y);
  rect(g, x - 3, y - 11, 7, 11, C.ink); rect(g, x - 2, y - 10, 5, 8, '#5fd08a'); rect(g, x - 1, y - 8, 3, 1, '#eafff2'); rect(g, x - 1, y - 6, 2, 1, '#eafff2');
  const n = still ? 2 : Math.floor(t / 500) % 3;
  if (n > 0) rect(g, x, y - 14, 1, 1, '#5fd08a'); if (n > 1) { rect(g, x - 2, y - 16, 5, 1, '#5fd08a'); rect(g, x - 3, y - 15, 1, 1, '#5fd08a'); rect(g, x + 3, y - 15, 1, 1, '#5fd08a'); }
}

/** Móvil en su soporte, con la terminal a distancia. (x, y) es el suelo. */
function stand(g: G, x: number, y: number, t: number) {
  x = Math.round(x); y = Math.round(y);
  rect(g, x - 5, y - 1, 11, 2, 'rgba(50,25,20,.28)'); rect(g, x - 4, y - 3, 9, 2, C.darkL); rect(g, x - 1, y - 6, 3, 4, C.dark);
  rect(g, x - 6, y - 24, 13, 19, C.ink); rect(g, x - 5, y - 23, 11, 17, '#14181f');
  for (let i = 0; i < 5; i++) { const n = Math.floor(t / 420) + i; rect(g, x - 4, y - 20 + i * 3, 3 + ((n * 5) % 6), 1, n % 4 ? C.green : C.yellow); }
  if (Math.floor(t / 500) % 2) rect(g, x + 3, y - 22, 2, 2, C.hoodie);
}
/** El aviso, en grande, sobre quien lo mira. */
function alert(g: G, x: number, y: number, ok: boolean, t: number) {
  x = Math.round(x + (t < 700 ? (Math.floor(t / 60) % 2 ? 1 : -1) : 0)); y = Math.round(y);
  rect(g, x - 7, y - 23, 15, 22, C.ink); rect(g, x - 6, y - 22, 13, 20, ok ? '#2f8f5b' : '#8e2430');
  if (ok) { for (let i = 0; i < 3; i++) rect(g, x - 4 + i, y - 12 + i, 2, 2, C.paper); for (let i = 0; i < 6; i++) rect(g, x - 1 + i, y - 11 - i, 2, 2, C.paper); }
  else for (let i = 0; i < 7; i++) { rect(g, x - 3 + i, y - 16 + i, 2, 2, C.paper); rect(g, x + 3 - i, y - 16 + i, 2, 2, C.paper); }
  if (t < 700) for (const d of [-11, 11]) rect(g, x + d, y - 16, 1, 8, C.yellow);
}

/** El gato de la oficina. `walk`: va andando; si no, está sentado y mueve la cola. */
function cat(g: G, x: number, y: number, t: number, walk: boolean, left: boolean) {
  x = Math.round(x); y = Math.round(y);
  const R = (a: number, b: number, w: number, h: number, c: string) => rect(g, left ? x - a - w + 1 : x + a, y + b, w, h, c), fur = '#e0913f', dark = '#b0662a', s = Math.floor(t / 130) % 2;
  R(-6, -1, 13, 2, 'rgba(50,25,20,.28)');
  if (walk) { R(-6, -7, 11, 5, fur); R(-4, -7, 1, 3, dark); R(-1, -7, 1, 3, dark); for (const [a, k] of [[-6, s], [-3, 1 - s], [1, s], [4, 1 - s]]) R(a, -2, 2, 2 - k, k ? dark : fur); R(-8, -11, 2, 5, fur); R(-9, -12 + s, 2, 2, dark); }
  else { R(-4, -8, 8, 8, fur); R(-3, -7, 1, 4, dark); R(-1, -7, 1, 4, dark); R(0, -4, 4, 4, '#f6d3a5'); const w = Math.round(wave(t, 1100, 2)); R(-7, -2, 4, 2, fur); R(-8, -5 + w, 2, 4, fur); }
  const hx = walk ? 3 : -1, hy = walk ? -12 : -15;
  R(hx, hy, 8, 7, fur); R(hx, hy - 2, 2, 2, fur); R(hx + 6, hy - 2, 2, 2, fur); R(hx + 1, hy, 1, 2, dark); R(hx + 4, hy, 1, 2, dark);
  const shut = !walk; R(hx + 3, hy + 3, 1, shut ? 1 : 2, C.ink); R(hx + 6, hy + 3, 1, shut ? 1 : 2, C.ink); R(hx + 4, hy + 5, 3, 1, '#f6d3a5'); R(hx + 5, hy + 4, 1, 1, '#d96a6a');
}

const SAMPLE: MemoryState = { count: 9, types: NODES.map(n => n[2]), pending: 0, hooks: true, gaps: { open: [0, 1, 2, 2], later: 1 } };

// ───────── El parque ─────────
const LEAF = ['#37784a', '#4f9d5d', '#6fbf78'];
function tree(g: G, x: number, y: number, t: number, k = 1) {
  const [px, py] = iso(x, y), s = Math.round(wave(t + x * 90, 4200, 1));
  rect(g, px - 10, py - 3, 21, 6, 'rgba(20,50,25,.3)'); rect(g, px - 2, py - 20, 5, 20, C.woodD); rect(g, px - 2, py - 20, 2, 20, C.wood);
  for (const [dx, dy, w, h, c] of [[-15, -36, 31, 15, 0], [-12, -46, 25, 16, 0], [-13, -38, 20, 12, 1], [-9, -47, 17, 14, 1], [-6, -52, 13, 8, 1], [-7, -48, 8, 6, 2], [-11, -37, 7, 4, 2], [4, -40, 6, 4, 1]] as const) rect(g, px + dx * k + (dy < -40 ? s : 0), py - 4 + (dy + 4) * k, w * k, h * k, LEAF[c]);
}
function pigeon(g: G, x: number, y: number, t: number, eats: boolean) {
  const down = eats && t % 620 < 300; x = Math.round(x); y = Math.round(y);
  rect(g, x - 3, y - 4, 7, 3, '#8b93ad'); rect(g, x - 5, y - 4, 3, 1, '#6a7290'); rect(g, x - 1, y - 3, 3, 1, '#6a7290'); rect(g, x, y - 1, 1, 1, C.hoodieL); rect(g, x + 2, y - 1, 1, 1, C.hoodieL);
  const h = down ? 3 : 0; rect(g, x + 3, y - 7 + h, 3, 4, '#5f7f96'); rect(g, x + 6, y - 6 + h, 1, 1, C.yellow); rect(g, x + 4, y - 6 + h, 1, 1, C.ink);
}
function duck(g: G, x: number, y: number, right: boolean) {
  x = Math.round(x); y = Math.round(y); const R = (a: number, b: number, w: number, h: number, c: string) => rect(g, right ? x + a : x - a - w + 1, y + b, w, h, c);
  R(-6, 1, 13, 1, '#bfe9f5'); R(-4, -3, 9, 4, C.paper); R(-5, -4, 2, 2, C.paper); R(-2, -2, 5, 2, '#dcd3bd'); R(3, -7, 4, 5, C.paper); R(7, -5, 2, 1, '#f08a3c'); R(5, -6, 1, 1, C.ink);
}
/** El parque, como una maqueta del mismo tamaño que la oficina. `body` dibuja a quien pasea. */
function park(g: G, sun: number, t: number, feeding: boolean, body: () => void) {
  const night = sun >= 1, dusk = sun > 0.82 && !night, sky = night ? ['#1d2350', '#2c3468', '#38407c'] : dusk ? ['#8b6bb5', '#d98a8f', '#ff9f6b'] : ['#7fc6f5', '#a5dafa', '#cdeefb'];
  rect(g, 0, 0, W, H, C.night);
  poly(g, [iso(0, ROOM, 0), iso(ROOM, ROOM, 0), iso(ROOM, ROOM, -7), iso(0, ROOM, -7)], '#7a5236'); poly(g, [iso(ROOM, 0, 0), iso(ROOM, ROOM, 0), iso(ROOM, ROOM, -7), iso(ROOM, 0, -7)], '#5f3f29');
  // Cielo, sol o luna, nubes y la ciudad a lo lejos
  for (const side of ['L', 'R'] as const) { face(g, side, 0, 0, 0, ROOM, WALL, sky[0]); face(g, side, 0, 0, 0, ROOM, 46, sky[1]); face(g, side, 0, 0, 0, ROOM, 28, sky[2]); }
  face(g, 'R', 0, 84, night ? 48 : 50 - sun * 18, 9, 9, night ? '#fff3c9' : dusk ? '#ff7a4d' : C.yellow); if (night) face(g, 'R', 0, 84, 52, 5, 5, sky[0]);
  if (night) for (let i = 0; i < 18; i++) if ((Math.floor(t / 700) + i) % 7) face(g, i % 2 ? 'L' : 'R', 0, (i * 37) % 118, 34 + ((i * 17) % 29), 1, 1, '#dfe6ff');
  const cloud = (side: 'L' | 'R', a: number, z: number) => { const c = night ? '#4a5390' : dusk ? '#ffd0b8' : '#fff', cut = (b: number, zz: number, w: number, h: number) => { const l = Math.max(0, b), r = Math.min(ROOM, b + w); if (r > l) face(g, side, 0, l, zz, r - l, h, c); }; cut(a, z, 22, 4); cut(a + 4, z + 4, 12, 3); cut(a + 8, z + 7, 5, 2); };
  cloud('R', ((t / 260) % 150) - 24, 52); cloud('R', ((t / 340 + 90) % 150) - 24, 41); cloud('L', 122 - ((t / 300 + 40) % 150), 49);
  for (const side of ['L', 'R'] as const) {
    for (const [a, w, h] of [[4, 11, 21], [17, 8, 30], [27, 13, 17], [43, 9, 26], [55, 12, 20], [70, 8, 33], [80, 14, 18], [97, 9, 27], [108, 12, 19]]) { face(g, side, 0, a, 0, w, h, night ? '#262b55' : dusk ? '#8d6790' : '#9dbfd6'); if (sun > 0.82) for (let i = 0; i < 5; i++) if ((a + i) % 3) face(g, side, 0, a + 2 + (i % 2) * 4, 9 + i * 3, 1, 2, h > 12 + i * 3 ? C.yellow : 'transparent'); }
    for (let a = 0; a < ROOM; a += 6) face(g, side, 0, a, 0, Math.min(6, ROOM - a), 9 + ((a * 7) % 5), LEAF[a % 12 ? 0 : 1]);
  }
  // Césped a franjas, camino y estanque
  for (let x = 0; x < ROOM; x += 12) poly(g, [iso(x, 0), iso(Math.min(ROOM, x + 12), 0), iso(Math.min(ROOM, x + 12), ROOM), iso(x, ROOM)], (x / 12) % 2 ? '#7cc274' : '#73b96c');
  poly(g, [iso(0, 64), iso(ROOM, 64), iso(ROOM, 86), iso(0, 86)], '#c9a56b'); poly(g, [iso(0, 66), iso(ROOM, 66), iso(ROOM, 84), iso(0, 84)], '#ecd3a0');
  for (let i = 0; i < 16; i++) { const [px, py] = iso((i * 29 + 5) % 120, 68 + ((i * 7) % 14)); rect(g, px, py, 2, 1, '#d2b27c'); }
  const ring = (r: number, c: string) => poly(g, Array.from({ length: 20 }, (_, i): Pt => iso(64 + Math.cos(i * 0.314) * r * 1.9, 104 + Math.sin(i * 0.314) * r * 0.92)), c);
  ring(17, '#b9a27a'); ring(15.5, '#4a97c4'); ring(14, '#63b4dc');
  for (let i = 0; i < 4; i++) { const [px, py] = iso(46 + i * 12, 99 + ((i * 5) % 9)); rect(g, px + wave(t + i * 700, 2600, 2), py, 5, 1, '#9fd8ef'); }
  for (let i = 0; i < 20; i++) { const x = (i * 43 + 8) % 118, y = (i * 31 + 6) % 58, [px, py] = iso(x + 2, y + 2); rect(g, px, py - 1, 1, 2, LEAF[0]); if (i % 2) rect(g, px - 1, py - 3, 3, 2, [C.hoodieL, C.yellow, C.paper, '#c9a2f0'][i % 4]); }
  tree(g, 22, 22, t, 1); tree(g, 104, 28, t, 0.9);
  // Farola y banco
  const [lx, ly] = iso(36, 54); rect(g, lx - 2, ly - 2, 5, 2, C.dark); rect(g, lx, ly - 40, 1, 40, C.dark); rect(g, lx - 3, ly - 47, 7, 7, C.dark); rect(g, lx - 2, ly - 46, 5, 5, sun > 0.82 ? '#ffe9a0' : '#dfe9f5');
  box(g, 48, 50, 0, 3, 9, 8, C.dark, C.dark, C.dark); box(g, 76, 50, 0, 3, 9, 8, C.dark, C.dark, C.dark);
  box(g, 46, 46, 10, 35, 2, 12, C.woodL, C.wood, C.woodD); face(g, 'R', 48, 46, 15, 35, 1, C.woodD); box(g, 46, 50, 8, 35, 10, 2, C.woodL, C.wood, C.woodD);
  body();
  for (const [i, a, b] of [[0, 84, 76], [1, 93, 70], [2, 76, 82]]) { const hop = feeding ? 0 : wave(t + i * 900, 5200, 5), [px, py] = iso(a + hop, b); pigeon(g, px, py, t + i * 210, feeding || i === 1); }
  const swim = (p: number, y: number) => { const q = (t / 9000 + p) % 1, right = q < 0.5, d = right ? q * 2 : 2 - q * 2, [px, py] = iso(48 + d * 32, y); duck(g, px, py, right); };
  swim(0.1, 102); swim(0.55, 109);
  tree(g, 12, 106, t, 0.85);
  // Luz
  if (night) { g.fillStyle = 'rgba(18,16,58,.34)'; g.fillRect(0, 0, W, H); poly(g, [[lx - 3, ly - 42], [lx + 4, ly - 42], [lx + 20, ly + 2], [lx - 19, ly + 2]], 'rgba(255,233,160,.2)'); rect(g, lx - 2, ly - 46, 5, 5, '#fff0b8'); }
  else if (dusk) { g.fillStyle = 'rgba(255,120,40,.1)'; g.fillRect(0, 0, W, H); }
}

// ───────── Motor ─────────
export class Office {
  private canvas: HTMLCanvasElement;
  private back = document.createElement('canvas');
  private buf = document.createElement('canvas');
  private pos = { ...SPOTS.desk };
  private act: Act = ACTS.idle;
  private anim: Anim = 'idle';
  private shot?: Shot;
  private arrived = 0;
  private last = 0;
  private entered = -1e9;
  private sunKey = -1;
  private absent = false;
  /** Desde cuándo está en el parque. */
  private outside = 0;
  /** Uso del plan, que marca la hora del día. */
  sky: { five?: number; week?: number; night: boolean } = { night: false };
  /** Se fue a casa: no queda uso. */
  away = false;
  /** Móvil que vigila una acción larga: en marcha, o avisando de que acabó bien o mal. */
  phone?: 'run' | 'ok' | 'bad';
  /** Memoria del proyecto, si está instalada. */
  memory?: MemoryState;
  visitors: ReadonlyMap<string, Visitor> = new Map();
  private guests: Guest[] = [];
  private served = new Set<string>();
  /** El gato, mientras está de visita. */
  private cat?: { x: number; y: number; walk: boolean; left: boolean };
  /** Algo de fondo terminó mientras trabaja. */
  buzz?: { ok: boolean; since: number };
  /** Hay un móvil conectado por control remoto. */
  linked = false;
  /** Momento en que se usó la memoria por última vez. */
  private lit = -1e9;
  private walking = false;
  private rang = 0;
  private still: boolean;
  private who = '';
  private tint?: string;
  private look: Look = DEFAULT_LOOK;
  private shift?: { who: string; look: Look; gone?: number };


  constructor(canvas: HTMLCanvasElement, still = false) {
    this.canvas = canvas; this.still = still;
    for (const c of [this.back, this.buf]) { c.width = W; c.height = H; }
  }

  /** Pone a alguien en turno. Si ya había otra persona, sale ella y entra la nueva. */
  onDuty(who: string, look: Look) {
    if (who === this.who) { this.look = look; if (this.shift && this.shift.who !== who) this.shift = undefined; else if (this.shift) this.shift.look = look; }
    else if (!this.who || this.still) { this.who = who; this.look = look; }
    else if (this.shift?.gone) { this.shift.who = who; this.shift.look = look; }
    else this.shift = { who, look };
  }
  /** La memoria se ilumina un momento: alguien la acaba de usar. */
  glow() { this.lit = performance.now(); }
  /** De uno en uno se acercan a quien está en turno; los demás esperan su vez. */
  private welcome(now: number, dt: number, free: boolean) {
    for (const id of this.served) if (!this.visitors.has(id)) this.served.delete(id);
    for (const [id, v] of this.visitors) {
      if (this.guests.length > SEATS.length) break;
      // Nadie está dos veces en la sala: si aún se está yendo, vuelve después.
      if (this.served.has(id) || this.guests.some(x => x.who === v.who)) continue;
      this.served.add(id); this.guests.push({ ...v, id, pos: { ...DOOR }, since: now, walking: false, out: false, dir: [1, 1] });
    }
    let turn = 0;
    for (const v of this.guests) {
      if (v.near && now - v.since > HANDOVER) v.out = true;
      if (!this.visitors.has(v.id)) v.out = true;
      const place = v.out ? -1 : turn++, to = place < 0 ? DOOR : place ? SEATS[place - 1] : beside(this.pos);
      const dx = to.x - v.pos.x, dy = to.y - v.pos.y, far = Math.hypot(dx, dy), step = this.still ? far : dt * 0.11;
      v.walking = far > step && far > 0.5; v.near = !place && !v.walking;
      if (v.walking) { v.pos.x += (dx / far) * step; v.pos.y += (dy / far) * step; v.dir = [dx, dy]; } else v.pos = { ...to };
      // La entrega empieza cuando están los dos y nada los distrae.
      if (!v.near || !free) v.since = now;
    }
    this.guests = this.guests.filter(v => !v.out || v.walking);
  }
  /** Quién está entregando o recogiendo ahora. */
  get meeting(): Visitor | undefined { return this.guests.find(v => v.near && !v.out && v.since < this.last); }
  /** La oficina pasa a ser la de otra persona, sin relevo. */
  seat(who: string, look: Look, tint: string) {
    if (who === this.who) return;
    this.who = who; this.look = look; this.tint = tint; this.sunKey = -1; this.pos = { ...SPOTS.desk }; this.shift = this.shot = undefined; this.guests = []; this.served.clear(); this.cat = undefined; this.entered = -1e9;
  }
  /** Hay relevo de turno; salir y volver la misma persona no cuenta. */
  get changing() { return !!this.shift && this.shift.who !== this.who; }

  draw(shot: Shot, now: number) {
    const dt = Math.min(100, now - this.last); this.last = now;
    if (shot !== this.shot) {
      if (shot.anim !== this.anim) this.arrived = now;
      this.shot = shot; this.anim = shot.anim; this.act = ACTS[shot.anim];
    }
    const h = new Date().getHours() + new Date().getMinutes() / 60;
    // Sin límites de plan que mostrar, el día sigue la hora local.
    const sun = this.sky.night ? 1 : this.sky.five !== undefined ? Math.min(0.99, this.sky.five / 100) : h >= 6 && h < 21 ? Math.min(0.99, (h - 6) / 15) : 1;
    const sunKey = Math.floor(sun * 40);
    if (sunKey !== this.sunKey) { room(this.back.getContext('2d')!, sun, this.tint); this.sunKey = sunKey; }
    if (this.absent && this.shift) { this.who = this.shift.who; this.look = this.shift.look; this.shift = undefined; }
    const park = this.act === ACTS.park, out = this.away || park;
    if (this.absent && !out) { this.absent = false; this.pos = { ...DOOR }; this.entered = now; this.arrived = now; }
    if (out && !this.absent && !this.shift) { if (this.still) this.absent = true; else this.shift = { who: this.who, look: this.look }; }
    // Caminar hasta el sitio de la animación
    const rung = (this.phone === 'ok' || this.phone === 'bad') && !this.shift;
    if (!rung) this.rang = 0; else this.rang ||= now;
    // Cuando suena el móvil se queda donde está a mirarlo.
    const host = !rung && !this.shift && this.guests.some(v => v.near && !v.out);
    const goal = this.shift ? DOOR : rung || host ? { ...this.pos } : SPOTS[this.act.at], dx = goal.x - this.pos.x, dy = goal.y - this.pos.y, far = Math.hypot(dx, dy), step = this.still ? far : dt * 0.14;
    this.walking = far > 0.5 && far > step;
    if (this.walking) { this.pos.x += (dx / far) * step; this.pos.y += (dy / far) * step; this.arrived = now; } else this.pos = { ...goal };
    if (this.shift && !this.walking) {
      this.shift.gone ??= now;
      if (now - this.shift.gone > 420) { this.who = this.shift.who; this.look = this.shift.look; this.shift = undefined; this.entered = now; this.arrived = now; this.absent = out; }
    }
    if (this.absent && park && !this.away) {
      this.outside ||= now;
      this.stroll(sun, this.still ? 16000 : now - this.outside, now, rung ? now - this.rang : undefined); this.present(); return;
    }
    this.outside = 0;
    const empty = !!this.shift?.gone || this.absent, leaving = !!this.shift || this.absent;

    const g = this.buf.getContext('2d')!, a = this.act, t = this.still ? 1000 : now - this.arrived;
    g.drawImage(this.back, 0, 0);
    if (this.absent) face(g, 'R', 12, 66, 24, 28, 18, '#10121f'); else monitor(g, shot.screen?.app ?? a.app ?? 'desktop', t, this.anim);
    this.welcome(now, dt, !this.walking && !leaving && !rung);
    const met = leaving || rung || this.walking ? undefined : this.guests.find(v => v.near && !v.out), stop = rung || !!met;
    // El gato entra cuando toca, se queda al lado y se va cuando vuelve el trabajo.
    const stay = this.anim === 'cat' && !this.walking && !leaving;
    if (stay && !this.cat) this.cat = { ...DOOR, walk: true, left: false };
    if (this.cat) {
      const to = stay ? beside(this.pos) : DOOR, kx = (stay ? to.x + 5 : to.x) - this.cat.x, ky = (stay ? to.y - 6 : to.y) - this.cat.y, kd = Math.hypot(kx, ky), ks = this.still ? kd : dt * 0.05;
      this.cat.walk = kd > ks && kd > 0.5; this.cat.left = this.cat.walk && kx - ky < 0;
      if (this.cat.walk) { this.cat.x += (kx / kd) * ks; this.cat.y += (ky / kd) * ks; } else if (stay) { this.cat.x += kx; this.cat.y += ky; } else this.cat = undefined;
    }
    const nearDoor = (this.cat?.walk && Math.hypot(this.cat.x - DOOR.x, this.cat.y - DOOR.y) < 18) || this.guests.some(v => v.walking && Math.hypot(v.pos.x - DOOR.x, v.pos.y - DOOR.y) < 22);
    if (!this.absent && (leaving || now - this.entered < 500 || nearDoor)) door(g, true);
    // «Ver todas las animaciones» enseña la memoria aunque no esté instalada.
    const mem = this.memory ?? (a.at === 'memory' ? SAMPLE : undefined), lit = a.at === 'memory' && !this.walking && !leaving ? 1 : Math.max(0, 1 - (now - this.lit) / 1600);
    const extras = [
      ...(mem ? [{ d: 182, draw: () => paperwork(g, this.anim === 'pile' ? Math.max(3, mem.pending) : mem.pending, now) }, { d: 202, draw: () => { cabinet(g); nodes(g, mem, this.still ? 1000 : now, lit); } }] : []),
      ...(this.cat ? [{ d: this.cat.x + this.cat.y, draw: () => { const k = this.cat!, [cx, cy] = iso(k.x, k.y); cat(g, cx, cy, this.still ? 1000 : now, k.walk, k.left); } }] : []),
      ...this.guests.map(v => ({ d: v.pos.x + v.pos.y, draw: () => this.guest(g, v, now) })),
    ].sort((p, q) => p.d - q.d), mine = this.pos.x + this.pos.y;
    // Los gaps comparten la pizarra con la lista de tareas, que tiene prioridad mientras se escribe.
    const pinning = this.anim === 'gap' || this.anim === 'gapdone' || this.anim === 'gapcheck', here = !this.walking && !leaving, gaps = this.memory?.gaps ?? (pinning ? SAMPLE.gaps : undefined);
    if (gaps && !(this.anim === 'plan' && here)) notes(g, gaps, here && this.anim === 'gap' && t < 1000 ? 1 : 0);
    if (!this.walking && !leaving && !stop) a.under?.(g, t);
    const seated = Math.hypot(this.pos.x - SPOTS.desk.x, this.pos.y - SPOTS.desk.y) < 1;
    const sit = (stop ? seated : a.at === 'desk') && !this.walking && !leaving, desk = SPOTS.desk;
    const [fx, fy] = iso(this.pos.x, this.pos.y);
    const behind = this.pos.x + this.pos.y < desk.x + desk.y;
    const seat = () => { chair(g, desk.x, desk.y, 'base', true); if (!sit) chair(g, desk.x, desk.y, 'back', true); };
    if (!sit && !behind) seat();
    if (sit) { chair(g, desk.x, desk.y, 'base', true); if (!a.back || stop) chair(g, desk.x, desk.y, 'back', false); }
    else if (!empty) { rect(g, fx - 7, fy - 2, 14, 3, 'rgba(50,25,20,.28)'); rect(g, fx - 5, fy - 3, 10, 5, 'rgba(50,25,20,.28)'); }
    for (const e of extras) if (e.d <= mine) e.draw();
    const ring = now - this.rang;
    const pose: Pose = rung ? { near: [7, -19], far: [-7, -12], hold: 'mobile', eyes: ring < 600 ? 'open' : this.phone === 'ok' ? 'happy' : 'sad', mouth: ring < 600 ? 'open' : this.phone === 'ok' ? 'smile' : 'sad', lift: ring < 220 ? 3 : 0 } : met ? this.receive(met, now) : a.pose(t);
    if (empty) { /* entre un turno y otro */ }
    else if (this.walking) person(g, fx, fy, { back: dx + dy < 0, flip: dx - dy < 0, sit: false, walk: now }, { near: [7 + wave(now, 440, 3), -12], far: [-7 - wave(now, 440, 3), -12] }, this.look);
    else person(g, fx, fy, { back: !!a.back && !stop, flip: met ? iso(met.pos.x, met.pos.y)[0] < fx : !!a.flip && !rung, sit }, pose, this.look);
    if (sit && a.back && !stop) chair(g, desk.x, desk.y, 'back', true);
    if (!sit && behind) seat();
    for (const e of extras) if (e.d > mine) e.draw();
    if (!this.walking && !leaving) { if (rung) alert(g, fx, fy - 42, this.phone === 'ok', ring); else if (met) this.pass(g, met, now); else a.fx?.(g, t, fx, fy - 40 - (pose.lift ?? 0)); }
    if (this.buzz && !this.absent && !rung && this.phone !== 'run') { const [bx, by] = iso(90, 27, 18); buzz(g, bx, by, this.buzz.ok, now - this.buzz.since, this.still); }
    else if (this.linked && this.phone !== 'run') { const [bx, by] = iso(90, 27, 18); link(g, bx, by, now, this.still); }
    // Luz ambiente; lo que brilla se vuelve a dibujar encima
    const dark = sun >= 1 ? (this.absent ? 0.58 : 0.3) : 0;
    if (dark || sun > 0.6) { g.fillStyle = dark ? `rgba(18,16,58,${dark})` : `rgba(255,120,40,${((sun - 0.6) * 0.32).toFixed(3)})`; g.fillRect(0, 0, W, H); }
    if (dark) {
      windowView(g, sun); if (mem?.hooks && !this.absent) nodes(g, mem, this.still ? 1000 : now, lit);
      if (this.absent) { const [zx, zy] = iso(84, 30, 34); for (let i = 0; i < 2; i++) { const y = (now / 90 + i * 9) % 18; rect(g, zx + i * 5 + wave(now + i * 500, 1400, 2), zy - y - 8, 1, 1, '#8f95c8'); } }
    }
    // La pantalla del móvil también brilla de noche. Se coloca donde no tape la actividad.
    if (this.phone === 'run' && !this.walking && !leaving) { const right = a.at === 'plant'; stand(g, fx + (right ? 22 : -23), fy + (sit ? 5 : 3), now); if (this.buzz) bubble(g, fx + (right ? 22 : -23), fy - 20, this.buzz.ok ? 'check' : 'cross', this.buzz.ok ? '#2f8f5b' : C.red); }
    tv(g, this.sky.five, this.sky.week, now);
    this.present();
  }

  /** En el parque: llega andando, se sienta y echa migas a las palomas. */
  private stroll(sun: number, t: number, now: number, ring?: number) {
    const g = this.buf.getContext('2d')!, still = this.still, clock = still ? 1000 : now;
    const k = Math.min(1, t / 5200), walking = k < 1 && ring === undefined, x = 118 - k * 54, y = k < 0.85 ? 74 : 74 - ((k - 0.85) / 0.15) * 14, s = (t - 5200) % 9000;
    const [fx, fy] = iso(x, y);
    const pose: Pose = ring !== undefined ? { near: [7, -19], far: [-7, -12], hold: 'mobile', eyes: ring < 600 ? 'open' : this.phone === 'ok' ? 'happy' : 'sad', mouth: ring < 600 ? 'open' : this.phone === 'ok' ? 'smile' : 'sad' }
      : walking ? { near: [7 + wave(now, 440, 3), -12], far: [-7 - wave(now, 440, 3), -12] }
      : s < 4500 ? { near: s % 1500 < 350 ? [13, -24] : [8, -15], far: [-5, -14], eyes: blink(s), mouth: 'smile' } : { near: [6, -13], far: [-7, -13], eyes: s < 7000 ? 'up' : 'closed', mouth: 'smile' };
    park(g, sun, clock, !walking && s < 4500, () => {
      if (walking) { rect(g, fx - 7, fy - 2, 14, 3, 'rgba(20,40,20,.28)'); rect(g, fx - 5, fy - 3, 10, 5, 'rgba(20,40,20,.28)'); }
      person(g, fx, fy, { back: false, flip: walking, sit: k === 1, walk: walking ? now : undefined }, pose, this.look);
      if (ring !== undefined) alert(g, fx, fy - 42, this.phone === 'ok', ring);
      else if (k === 1 && s < 4500) { const c = (s % 1500) / 700; if (c < 1) for (let i = 0; i < 3; i++) rect(g, fx + 12 + c * (6 + i * 4), fy - 23 + c * c * 30 - Math.sin(c * 3) * 5 + i, 1, 1, C.paper); }
    });
  }

  /** Se gira hacia quien llega y le da la carpeta, o la recibe. */
  private receive(v: Guest, now: number): Pose {
    const t = now - v.since, has = v.brings ? t > TAKE : t < GIVE;
    return { near: [t > 250 ? 13 : 8, -20], far: [-7, -12], hold: has ? (v.bad ? 'failed' : 'folder') : undefined, eyes: t < TAKE ? blink(now) : v.bad ? 'sad' : 'happy', mouth: v.bad && t > TAKE ? 'sad' : 'smile' };
  }
  private guest(g: G, v: Guest, now: number) {
    const [x, y] = iso(v.pos.x, v.pos.y), t = now - v.since, [dx, dy] = v.dir, mine = v.brings ? t < GIVE : t > TAKE || v.out, hold = mine && (!v.brings || !v.out) ? (v.bad ? 'failed' : 'folder') : undefined;
    rect(g, x - 7, y - 2, 14, 3, 'rgba(50,25,20,.28)'); rect(g, x - 5, y - 3, 10, 5, 'rgba(50,25,20,.28)');
    if (v.walking) return person(g, x, y, { back: dx + dy < 0, flip: dx - dy < 0, sit: false, walk: now }, { near: [7, -16], far: [-7 - wave(now, 440, 3), -12], hold }, v.look);
    const [mx] = iso(this.pos.x, this.pos.y);
    person(g, x, y, { back: false, flip: !!v.near && mx < x, sit: false }, { near: [v.near && t > 300 ? 13 : 9, -19], far: [-7, -12], hold, eyes: v.bad ? 'sad' : t > TAKE ? 'happy' : blink(now), mouth: v.bad ? 'sad' : Math.floor(t / 170) % 2 && t < GIVE && v.near ? 'open' : 'smile' }, v.look);
    if (!v.near) return;
    if (v.bad) bubble(g, x - 2, y - 41, 'cross', C.red); else if (v.memory) bubble(g, x - 2, y - 41, 'seal', '#2f8f5b'); else if (v.brings) bubble(g, x - 2, y - 41, 'check', '#2f8f5b');
  }
  /** La carpeta, de una mano a la otra. */
  private pass(g: G, v: Guest, now: number) {
    const k = (now - v.since - GIVE) / (TAKE - GIVE); if (k < 0 || k > 1 || this.still) return;
    const [gx, gy] = iso(v.pos.x, v.pos.y), [mx, my] = iso(this.pos.x, this.pos.y), d = gx < mx ? 1 : -1, a = [gx + 13 * d, gy - 19], b = [mx - 13 * d, my - 20], [p, q] = v.brings ? [a, b] : [b, a];
    const fx = Math.round(p[0] + (q[0] - p[0]) * k), fy = Math.round(p[1] + (q[1] - p[1]) * k - Math.sin(k * Math.PI) * 3);
    folder((x, y, w, h, c) => rect(g, x, y, w, h, c), fx, fy, v.bad);
  }

  /** Amplía a un múltiplo entero de píxeles reales y deja que el CSS ajuste el resto. */
  private present() {
    const c = this.canvas, k = Math.max(1, Math.min(8, Math.ceil((c.clientWidth * devicePixelRatio) / W)));
    if (c.width !== W * k) { c.width = W * k; c.height = H * k; }
    const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; g.drawImage(this.buf, 0, 0, W * k, H * k);
  }
}
