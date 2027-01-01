import type { Anim } from '../protocol.ts';
import type { Shot } from './director.ts';

export const BREAKS: Anim[] = ['coffee', 'smoke', 'game', 'ball', 'water', 'nap', 'scroll', 'dance', 'stretch', 'guitar', 'pizza', 'gaze'];
const WAIT = 8000, LONG = 14000;

/** Qué hace mientras espera trabajo: un rato sentado, un descanso, y así sin repetir hasta agotar la lista. */
export class Breaks {
  private bag: Anim[] = [];
  private shot?: Shot;
  private until = 0;
  private rnd: () => number;
  constructor(rnd: () => number = Math.random) { this.rnd = rnd; }
  /** Hay trabajo: se acaba el descanso. */
  stop() { this.shot = undefined; this.until = 0; }
  /** `soon`: el primer descanso empieza ya. */
  next(now: number, soon = false): Shot | undefined {
    if (!this.until) this.until = now + (soon ? 0 : WAIT);
    if (now < this.until) return this.shot;
    if (this.shot) { this.shot = undefined; this.until = now + WAIT; return; }
    if (!this.bag.length) { this.bag = [...BREAKS]; for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; } }
    this.shot = { anim: this.bag.pop()! }; this.until = now + LONG;
    return this.shot;
  }
}

/** Cuánto aguanta mirando la pantalla antes de irse a descansar. */
export const PATIENCE = 10000;
const NOTICE = 1700;
export interface Phone { shot: Shot; phone: 'run' | 'done' }

/** Descansos mientras una acción larga sigue en marcha: deja el móvil a la vista y vuelve cuando le avisa. */
export class Remote {
  private breaks: Breaks;
  private shot?: Shot;
  private until = 0;
  constructor(breaks = new Breaks()) { this.breaks = breaks; }
  stop() { this.breaks.stop(); this.shot = undefined; this.until = 0; }
  /** `running`: hay una acción en marcha; `stalled`: lleva un buen rato y no hay nada nuevo que mostrar. */
  step(now: number, s: { running: boolean; stalled: boolean }): Phone | undefined {
    if (this.until) { if (now < this.until) return { shot: this.shot!, phone: 'done' }; this.stop(); return; }
    if (!s.running && this.shot) { this.until = now + NOTICE; return { shot: this.shot, phone: 'done' }; }
    if (!s.running || !s.stalled) { this.stop(); return; }
    this.shot = this.breaks.next(now, true);
    return this.shot && { shot: this.shot, phone: 'run' };
  }
}
