import type { Look, Worker } from './protocol.ts';

export const SKINS = ['#f7cfa9', '#f2b48c', '#d9956a', '#a9673f', '#6f412a'];
export const HAIRS = ['#4a2c3a', '#23202c', '#8a4b2a', '#e0a94a', '#c9503a', '#b9bccb', '#5a79d6', '#d06aa8'];
export const TOPS = ['#e0654a', '#4b8f88', '#5b78d0', '#e2b13c', '#8a5cc0', '#58a35f', '#3b4058', '#ece3d2'];
export const PANTS = ['#3f5488', '#35384c', '#7b5a43', '#5d6f57'];
export const STYLES: [Look['style'], string][] = [['short', 'Corto'], ['long', 'Largo'], ['curly', 'Rizado'], ['bun', 'Moño'], ['bald', 'Calvo']];
export const EXTRAS: [Look['extra'], string][] = [['none', 'Nada'], ['glasses', 'Gafas'], ['headphones', 'Audífonos'], ['cap', 'Gorra'], ['beard', 'Barba']];

export const DEFAULT_LOOK: Look = { skin: SKINS[1], hair: HAIRS[0], style: 'short', top: TOPS[0], pants: PANTS[0], extra: 'none' };
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export const randomLook = (): Look => ({ skin: pick(SKINS), hair: pick(HAIRS), style: pick(STYLES)[0], top: pick(TOPS), pants: pick(PANTS), extra: pick(EXTRAS)[0] });

/** Repara lo que venga del almacenamiento o del panel. */
export function cleanWorker(w: any): Worker {
  const l = w?.look ?? {}, from = <T>(v: unknown, all: T[], d: T) => (all.includes(v as T) ? (v as T) : d);
  return {
    id: String(w?.id ?? '').replace(/[^\w-]/g, '').slice(0, 40), name: String(w?.name ?? '').trim().slice(0, 24) || 'Sin nombre', own: w?.id !== 'main' && !!w?.own,
    look: { skin: from(l.skin, SKINS, DEFAULT_LOOK.skin), hair: from(l.hair, HAIRS, DEFAULT_LOOK.hair), style: from(l.style, STYLES.map(s => s[0]), 'short'), top: from(l.top, TOPS, DEFAULT_LOOK.top), pants: from(l.pants, PANTS, DEFAULT_LOOK.pants), extra: from(l.extra, EXTRAS.map(s => s[0]), 'none') },
  };
}
