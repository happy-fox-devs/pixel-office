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
  next(now: number): Shot | undefined {
    if (!this.until) this.until = now + WAIT;
    if (now < this.until) return this.shot;
    if (this.shot) { this.shot = undefined; this.until = now + WAIT; return; }
    if (!this.bag.length) { this.bag = [...BREAKS]; for (let i = this.bag.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]]; } }
    this.shot = { anim: this.bag.pop()! }; this.until = now + LONG;
    return this.shot;
  }
}
