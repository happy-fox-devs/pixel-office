import type { Action, Anim, Screen } from '../protocol.ts';

/** Una escena: qué hace el personaje y qué muestra su monitor. */
export interface Shot { anim: Anim; screen?: Screen; min?: number; label?: string; action?: Action }

const MIN: Partial<Record<Anim, number>> = {
  mail: 1300, readmail: 1400, think: 500, search: 1500, plan: 1700, edit: 1500, create: 1700, terminal: 1200,
  web: 1400, phone: 1400, book: 1400, generic: 1200, fail: 1500, send: 1700, success: 1700, coffee: 800, idle: 0,
  recall: 2200, remember: 2200, tidy: 1800, pile: 2000, audit: 2200, gap: 2200, gapdone: 2400, gapcheck: 2000,
};
/** Nunca se descartan: cuentan el principio y el final de la historia. */
const KEEP = new Set<Anim>(['mail', 'readmail', 'send', 'success', 'idle']);
const MAX_QUEUE = 4;

/**
 * Las acciones reales pueden durar milisegundos. El director las encola para que
 * se alcancen a ver, y acelera o descarta las intermedias para no quedarse atrás.
 */
export class Director {
  current: Shot = { anim: 'idle' };
  private queue: Shot[] = [];
  private since = 0;
  private modal?: Shot;

  push(...shots: Shot[]) {
    for (const s of shots) {
      const last = this.queue.at(-1);
      if (last?.anim === s.anim) { this.queue[this.queue.length - 1] = s; continue; }
      // Pensar es relleno: lo sustituye cualquier acción que venga después.
      if (last?.anim === 'think') this.queue.pop();
      this.queue.push(s);
    }
    while (this.queue.length > MAX_QUEUE) {
      const i = this.queue.findIndex(s => !KEEP.has(s.anim));
      if (i < 0) break;
      this.queue.splice(i, 1);
    }
  }

  /** Una pregunta interrumpe lo que se esté mostrando hasta que se responde. */
  interrupt(shot: Shot) { this.modal = shot; }
  resume(now: number) { if (this.modal) { this.modal = undefined; this.since = Math.min(this.since, now); } }

  clear() { this.queue = []; this.modal = undefined; }
  get pending() { return this.queue.length; }
  /** Tiempo que lleva en pantalla la escena actual. */
  age(now: number) { return now - this.since; }

  tick(now: number): Shot {
    if (this.modal) return this.modal;
    if (this.queue.length) {
      const speed = this.queue.length > 2 ? 2 : 1;
      const min = (this.current.min ?? MIN[this.current.anim] ?? 1000) / speed;
      if (now - this.since >= min) { this.current = this.queue.shift()!; this.since = now; }
    }
    return this.current;
  }
}
