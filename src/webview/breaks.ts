import type { Anim } from '../protocol.ts';
import type { Shot } from './director.ts';

/** Probabilidad de cada descanso, en %. Suman 100. Tras elegir uno no repite los dos últimos. */
export const ODDS = {
  coffee: 14, scroll: 12, game: 11, stretch: 10, gaze: 10, ball: 8, water: 8, pizza: 7, guitar: 6, dance: 5, nap: 4, smoke: 3, park: 2,
} satisfies Partial<Record<Anim, number>>;
export type Break = keyof typeof ODDS;
export const BREAKS = Object.keys(ODDS) as Break[];
/** Cuánto dura cada uno, en ms; el resto, `USUAL`. */
const LENGTH: Partial<Record<Break, number>> = { park: 42000, nap: 24000, game: 20000, guitar: 18000, water: 10000, stretch: 9000 };
const USUAL = 14000, FIRST = 8000;

/** Sin trabajo alterna ratos en su puesto con descansos elegidos al azar según `ODDS`. */
export class Breaks {
  /** Parte del tiempo libre que pasa descansando, de 0 a 100. */
  rest = 50;
  private recent: Break[] = [];
  private shot?: Shot;
  private until = 0;
  private rnd: () => number;
  private skip: Break[];
  /** `skip`: descansos que aquí no tocan. */
  constructor(rnd: () => number = Math.random, skip: Break[] = []) { this.rnd = rnd; this.skip = skip; }
  /** Hay trabajo: se acaba el descanso. */
  stop() { this.shot = undefined; this.until = 0; }
  private pick(): Break {
    const from = BREAKS.filter(b => !this.recent.includes(b) && !this.skip.includes(b));
    let n = this.rnd() * from.reduce((s, b) => s + ODDS[b], 0);
    const b = from.find(x => (n -= ODDS[x]) < 0) ?? from[0];
    this.recent = [...this.recent, b].slice(-2);
    return b;
  }
  private length(b: Break) { return (LENGTH[b] ?? USUAL) * (0.75 + this.rnd() * 0.5); }
  /** `soon`: el primer descanso empieza ya. */
  next(now: number, soon = false): Shot | undefined {
    if (!this.rest && !soon) { this.stop(); return; }
    if (!this.until) this.until = now + (soon ? 0 : FIRST);
    if (now < this.until) return this.shot;
    // Entre descansos vuelve a su puesto; cuanto menos descanse, más rato se queda.
    if (this.shot && this.rest < 100) { this.shot = undefined; this.until = now + USUAL * (0.75 + this.rnd() * 0.5) * (100 - (this.rest || 50)) / (this.rest || 50); return; }
    const b = this.pick();
    this.shot = { anim: b }; this.until = now + this.length(b);
    return this.shot;
  }
}

/** Cuánto aguanta mirando la pantalla antes de irse a descansar. */
export const PATIENCE = 10000;
/** Si solo está pensando, sin ninguna acción en marcha, aguanta más. */
export const THINKING = 40000;
export const NOTICE = 1700;
export interface Phone { shot: Shot; phone: 'run' | 'done' }

/** Descansos mientras una acción larga sigue en marcha: deja el móvil a la vista y vuelve cuando le avisa. */
export class Remote {
  private breaks: Breaks;
  private shot?: Shot;
  private until = 0;
  /** Salió mientras pensaba, no durante una acción. */
  private idle = false;
  constructor(breaks = new Breaks(Math.random, ['park'])) { this.breaks = breaks; breaks.rest = 100; }
  stop() { this.breaks.stop(); this.shot = undefined; this.until = 0; }
  /** `running`: hay una acción en marcha; `stalled`: lleva un buen rato y no hay nada nuevo que mostrar; `thinking`: lleva mucho pensando. */
  step(now: number, s: { running: boolean; stalled: boolean; thinking?: boolean }): Phone | undefined {
    if (this.until) { if (now < this.until) return { shot: this.shot!, phone: 'done' }; this.stop(); return; }
    if (!this.shot) this.idle = !s.running && !!s.thinking;
    const on = this.idle ? !!s.thinking : s.running;
    if (!on && this.shot && !this.idle) { this.until = now + NOTICE; return { shot: this.shot, phone: 'done' }; }
    if (!on || !s.stalled) { this.stop(); return; }
    this.shot = this.breaks.next(now, true) ?? this.shot;
    return this.shot && { shot: this.shot, phone: 'run' };
  }
}
