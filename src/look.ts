import type { GuestKind, Look, Worker } from './protocol.ts';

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

/** Personajes de los agentes de la memoria del proyecto. */
const CAST: Record<GuestKind, [Look, string, string]> = {
  auditor: [{ skin: '#d9956a', hair: '#8a4b2a', style: 'bun', top: '#ece3d2', pants: '#35384c', extra: 'glasses' }, '#5b6a9a', 'Auditoría'],
  archivist: [{ skin: '#f2b48c', hair: '#b9bccb', style: 'short', top: '#7b5a43', pants: '#5d6f57', extra: 'beard' }, '#8f6b4a', 'Archivo'],
  fast: [{ skin: '#f7cfa9', hair: '#e0a94a', style: 'short', top: '#58a35f', pants: '#3f5488', extra: 'cap' }, '#5a9a5f', 'Ayudante rápido'],
  worker: [{ skin: '#d9956a', hair: '#8a4b2a', style: 'curly', top: '#e2b13c', pants: '#35384c', extra: 'headphones' }, '#b58a35', 'Ayudante'],
  deep: [{ skin: '#6f412a', hair: '#23202c', style: 'bald', top: '#8a5cc0', pants: '#35384c', extra: 'glasses' }, '#7d5bb0', 'Ayudante experto'],
};
const TINTS = ['#4f78b8', '#9a5f8f', '#b56a4a', '#5a9a5f', '#7d5bb0', '#a8863c'];
const ROLES: Record<string, string> = { Explore: 'Explorador', Plan: 'Planificador', '': 'Ayudante', 'general-purpose': 'Ayudante', claude: 'Ayudante' };
/** Aspecto, color de oficina y oficio de un ayudante. El mismo encargo siempre se ve igual. */
export function helperCast(h: { id: string; type: string; kind?: GuestKind }): { look: Look; tint: string; role: string } {
  if (h.kind) { const [look, tint, role] = CAST[h.kind]; return { look, tint, role }; }
  let n = 7; for (const c of h.id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  const of = <T>(a: T[]) => { const v = a[n % a.length]; n = Math.floor(n / a.length) ^ (n * 2654435761 >>> 0); n >>>= 0; return v; };
  return { look: { skin: of(SKINS), hair: of(HAIRS), style: of(STYLES)[0], top: of(TOPS), pants: of(PANTS), extra: of(EXTRAS)[0] }, tint: of(TINTS), role: ROLES[h.type] ?? h.type };
}
