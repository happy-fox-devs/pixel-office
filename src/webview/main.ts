import MarkdownIt from 'markdown-it';
import qrcode from 'qrcode-generator';
import type { Remote as Link, Helper, Job, HelperLog, MemoryState, Ask, Answer, Anim, Attachment, Catalog, ChatRow, Effort, Setup, Look, Mode, OfficeMsg, Screen, SessionRow, ToHost, ToView, WorkerRow } from '../protocol.ts';
import { helperCast, EXTRAS, HAIRS, PANTS, randomLook, SKINS, STYLES, TOPS } from '../look.ts';
import { exhausted, pctNow, when, type Usage, type Window } from '../usage.ts';
import type { Cache } from '../cache.ts';
import { plural } from '../words.ts';
import { Breaks, NOTICE, PATIENCE, Remote, THINKING } from './breaks.ts';
import { Director, type Shot } from './director.ts';
import { type Visitor, ACTS, Office, portrait } from './office.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void; getState(): any; setState(s: any): void };
const api = acquireVsCodeApi();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Crea un elemento; el texto siempre entra como texto, nunca como HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
const button = (text: string, cls: string, run: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
// html:false escapa cualquier etiqueta que venga en la respuesta; las imágenes externas no se cargan.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true }).disable('image');

// ───────── Escena ─────────
const office = new Office($<HTMLCanvasElement>('office'), matchMedia('(prefers-reduced-motion: reduce)').matches);
const CAPTION: Record<Anim, string> = {
  idle: '', mail: '¡Correo nuevo!', readmail: 'Leyendo tu correo', think: 'Pensando', search: 'Revisando el archivo', edit: 'Editando', create: 'Creando un archivo', terminal: 'En la terminal',
  web: 'Navegando', plan: 'Organizando tareas', phone: 'Hablando con un ayudante', book: 'Consultando el manual', coffee: 'Pausa para café', ask: 'Necesito tu respuesta', success: '¡Listo!', fail: 'Algo falló', send: 'Enviándote la respuesta', generic: 'Trabajando',
  recall: 'Consultando la memoria', remember: 'Guardando un recuerdo', tidy: 'Ordenando la memoria', pile: 'Hay cambios sin auditar', audit: 'Enviando a auditar', gap: 'Anotando un gap', gapdone: 'Cerrando un gap', gapcheck: 'Revisando los gaps',
  smoke: 'Salió a fumar', game: 'Jugando una partida', ball: 'Botando la pelota', water: 'Regando la planta', nap: 'Echando una siesta', scroll: 'Mirando el móvil', dance: 'Bailando', stretch: 'Estirando', guitar: 'Tocando la guitarra', pizza: 'Comiendo pizza', gaze: 'Mirando por la ventana', comic: 'Leyendo un cómic', cube: 'Resolviendo el cubo', plane: 'Lanzando un avión de papel', music: 'Escuchando música', yoga: 'Haciendo yoga', darts: 'Jugando a los dardos', cat: 'Visita del gato', park: 'De paseo por el parque',
};
const breaks = new Breaks(), remote = new Remote(), remoteIn = new Remote(), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let demo: { list: Anim[]; since: number } | undefined;
let shown: Shot | undefined, lastFrame = 0;

function code(lines: Screen['lines'], box: HTMLElement) {
  box.replaceChildren(...lines.map(l => el('div', { '+': 'add', '-': 'del', $: 'cmd', '*': 'hot', ' ': '' }[l.k], `${l.k === ' ' ? '' : l.k === '*' ? '› ' : l.k + ' '}${l.t}` || ' ')));
}
function frame(now: number) {
  requestAnimationFrame(frame);
  if (now - lastFrame < 62) return; // ~15 fps: aire retro y poca CPU
  lastFrame = now;
  // Los demás chats también avanzan, para estar al día cuando vuelvas a ellos.
  for (const c of chats.values()) { if (c !== here) c.director.tick(now); for (const h of c.helpers.values()) if (h !== inside) h.chat.director.tick(now); }
  peek(now);
  // Una acción larga: descansa con el móvil a la vista hasta que le avisa.
  const c0 = here, working = c0?.busy && !c0.asks.size && !editing && !demo && !office.changing;
  // Ocupado pero sin nada que mostrar: está pensando.
  if (working && !c0.director.pending && c0.director.current.anim === 'idle') c0.director.push({ anim: 'think' });
  const quiet = c0 && !c0.director.pending ? c0.director.age(now) : 0;
  // Algo en segundo plano terminó: le llega un mensaje esté donde esté, lo lee y luego sigue.
  const news = c0?.news && now < c0.news.until && !c0.asks.size && !editing && !demo && !office.changing ? c0.news : undefined;
  const call = news ? undefined : working ? remote.step(now, { running: c0.rows.size > 0, stalled: quiet > PATIENCE, thinking: !c0.writing && quiet > THINKING }) : void remote.stop();
  // Mientras mira el aviso, lo siguiente espera.
  let shot: Shot = (call?.phone === 'done' || news ? undefined : here?.director.tick(now)) ?? IDLE;
  if (call) shot = call.shot;
  if (news) shot = shown ?? IDLE;
  office.phone = news ? (news.ok ? 'ok' : 'bad') : !call ? undefined : call.phone === 'run' ? 'run' : c0!.failed ? 'bad' : 'ok';
  if (editing) shot = IDLE;
  else if (demo) {
    const n = (now - demo.since) / 2600, last = demo.list.length - 1, i = n < last + 5 ? Math.min(last, Math.floor(n)) : last + 1; // El parque va al final y dura más
    if (i >= demo.list.length) demo = undefined;
    else shot = shown?.anim === demo.list[i] && shown.label?.startsWith(`${i + 1}/`) ? shown : { anim: demo.list[i], label: `${i + 1}/${demo.list.length} · ${CAPTION[demo.list[i]] || 'Esperando'}` };
  }
  const rest = resting(here);
  // Sin trabajo, sin preguntas y sin nadie cambiando de turno: toca descanso.
  const free = !news && shot.anim === 'idle' && here && !here.busy && !here.asks.size && !here.director.pending && !editing && !demo && !rest && !office.changing;
  if (free) shot = breaks.next(now) ?? (here!.back.length ? waitingFor(here!) : shot); else if (!news) breaks.stop();
  shown = shot;
  office.visitors = !editing && !demo && !rest && here ? callers(here, now) : NOBODY;
  // Si está en el parque, vuelve para recibir al ayudante.
  if (free && shot.anim === 'park' && office.visitors.size) { breaks.stop(); shown = shot = IDLE; }
  office.buzz = c0?.buzz && now - c0.buzz.since < BUZZ && !editing && !demo ? c0.buzz : undefined;
  const met = !editing && !demo ? office.meeting : undefined;
  office.linked = !editing && !demo && (c0?.remote.state === 'on' || c0?.remote.state === 'retry');
  office.away = !!rest && !editing && !demo;
  const caption = rest && !demo && !editing ? `En casa${rest.until ? ` hasta ${when(rest.until, Date.now())}` : ""}` : office.changing ? 'Cambio de turno' : news ? `Mensaje: ${news.text}` : call?.phone === 'done' ? (c0!.failed ? '¡El móvil! Algo falló' : '¡El móvil! Ya terminó') : met ? (!met.brings ? `Encargo entregado: ${met.name}` : met.bad ? `Vuelve sin lograrlo: ${met.name}` : `Informe recibido: ${met.name}`) : shot.label ?? CAPTION[shot.anim];
  if ($('caption').textContent !== caption) $('caption').textContent = caption;
  office.draw(shot, now);
}
const NOBODY = new Map<string, Visitor>(), VISIT = 20000, BUZZ = 2700;
/** Los ayudantes pasan a recoger su encargo y vuelven a entregar el informe. Si hay cola, esperan su turno. */
function callers(c: Chat, now: number) {
  let out: Map<string, Visitor> | undefined;
  for (const h of c.helpers.values()) for (const [at, brings] of [[h.came, false], [h.back, true]] as const)
    if (at && now - at < VISIT) (out ??= new Map()).set(`${h.row.id}${brings}${at}`, { who: h.row.id, name: h.row.name, look: h.look, brings, bad: brings && h.row.status === 'bad', memory: !!h.row.kind });
  return out ?? NOBODY;
}
const IDLE: Shot = { anim: 'idle' };
/** En su puesto, con algo aún en marcha en segundo plano. */
const waitingFor = (c: Chat): Shot => (c.pause ??= { anim: 'idle', label: `En segundo plano: ${c.back.length > 1 ? `${c.back.length} tareas` : c.back[0]}` });
/** Está en casa si se agotó el plan, no hay uso extra y no queda nada en marcha. */
function resting(c?: Chat) {
  const u = workerOf(c)?.usage;
  return c && !c.busy && !c.asks.size && !c.director.pending && c.director.current.anim === 'idle' && !u?.extra ? exhausted(u, Date.now()) : undefined;
}

// ───────── Sonido ─────────
let replaying = false, sound = true, audio: AudioContext | undefined;
function chime(...notes: number[]) {
  if (!sound || replaying) return;
  try {
    audio ??= new AudioContext();
    notes.forEach((f, i) => { const o = audio!.createOscillator(), g = audio!.createGain(), t = audio!.currentTime + i * 0.09; o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13); o.connect(g).connect(audio!.destination); o.start(t); o.stop(t + 0.14); });
  } catch { /* sin audio disponible */ }
}

// ───────── Chats ─────────
const main = $('log'), log = $('insidelog');
const post = (m: ToHost) => api.postMessage(m);
/** Dónde se está viendo una conversación, si se ve. */
const pane = (c: Chat) => (c === here ? main : inside?.chat === c ? log : undefined);
/** Mantiene una conversación en lo último. Solo se suelta si la persona sube, y vuelve a seguir cuando baja del todo. */
class Follow {
  on = true; private top = 0; private size = ''; /** Último gesto de la persona sobre la conversación. */ private hand = -1e9; private sizes = new ResizeObserver(() => this.keep());
  readonly box: HTMLElement; readonly changed: () => void;
  constructor(box: HTMLElement, changed = () => {}) {
    this.box = box; this.changed = changed;
    for (const e of ['wheel', 'touchmove', 'pointerdown', 'keydown']) box.addEventListener(e, () => { this.hand = performance.now(); }, { passive: true });
    box.addEventListener('scroll', () => {
      if (!box.clientHeight) return; // Oculta: no lo movió nadie.
      // Si algo se encoge, el navegador también sube: eso no cuenta.
      const size = this.measure(), up = box.scrollTop < this.top - 1 && (size === this.size || performance.now() - this.hand < 500); this.top = box.scrollTop; this.size = size;
      if (box.scrollHeight - box.scrollTop - box.clientHeight < 4) this.set(true); else if (up) this.set(false);
    });
  }
  private set(on: boolean) { this.on = on; this.box.classList.toggle('follow', on); this.changed(); }
  private measure() { return `${this.box.scrollHeight} ${this.box.clientHeight}`; }
  private keep() { if (this.on) { this.box.scrollTop = this.box.scrollHeight; this.top = this.box.scrollTop; } this.size = this.measure(); }
  /** Lo que se muestra dentro: crece al escribir, al abrir un bloque o al cargar una imagen. */
  watch(...content: HTMLElement[]) { this.sizes.disconnect(); for (const e of [this.box, ...content]) this.sizes.observe(e); }
  end() { this.set(true); this.keep(); }
  at(top: number) { this.set(false); this.box.scrollTop = top; this.top = this.box.scrollTop; }
}
const chatView: Follow = new Follow(main, () => { $('down').hidden = chatView.on; });
const roomView = new Follow(log);
const view = (c: Chat) => (pane(c) === main ? chatView : pane(c) ? roomView : undefined);
const stuck = (c: Chat) => !!view(c)?.on;
const bottom = (c: Chat) => view(c)?.end();
const toEnd = () => chatView.end();

/** Respuesta en Markdown, con botón para copiar en cada bloque de código. */
function letter(box: HTMLElement, text: string) {
  box.innerHTML = md.render(text);
  for (const pre of box.querySelectorAll('pre')) {
    const text = pre.textContent ?? '', block = el('div', 'block'), bar = el('div'), lang = /language-(\S+)/.exec(pre.firstElementChild?.className ?? '')?.[1] ?? 'texto';
    const copy = button('Copiar', 'alt', () => { void navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copiado'; setTimeout(() => { copy.textContent = 'Copiar'; }, 1200); }); });
    bar.append(el('span', '', lang), copy); pre.replaceWith(block); block.append(bar, pre);
  }
}

/** Todo lo que pertenece a un chat; solo uno está a la vista. */
class Chat {
  director = new Director();
  talk = el('div', 'talk'); askBox = el('div');
  rows = new Map<string, HTMLElement>(); asks = new Map<string, HTMLElement>();
  remote: Link = { state: 'off' }; busy = false; unread = false; /** Cómo acabó la última acción. */ failed = false; draft = ''; mode: Mode = 'default'; top?: number;
  helpers = new Map<string, Room>(); private helper?: { look: Look; role: string };
  /** Tareas en segundo plano y el aviso de la última que terminó. */
  back: string[] = []; jobs: Job[] = []; pause?: Shot; news?: { ok: boolean; text: string; until: number }; /** Terminó algo mientras trabajaba. */ buzz?: { ok: boolean; since: number };
  get writing() { return !!this.live; }
  setup: Setup = {}; running?: string; files: Attachment[] = []; cache?: Cache;
  row: ChatRow;
  private wait = el('div', 'busy'); private waitText = el('span'); private since = 0;
  /** La respuesta a este correo ya lleva remitente. */
  private signed = false;
  private live?: { box: HTMLElement; text: string; timer?: number };
  /** `helper`: es la conversación de un ayudante, no un chat. */
  constructor(row: ChatRow, helper?: { look: Look; role: string }) { this.row = row; this.helper = helper; this.wait.append(el('i'), this.waitText); this.wait.setAttribute('role', 'status'); this.clear(); }

  clear() {
    this.rows.clear(); this.live = undefined; this.signed = false;
    if (this.helper) { this.talk.replaceChildren(); return; }
    this.helpers.clear();
    const w = workerOf(this), hi = el('div', 'hello');
    if (w) hi.append(face(w.look), el('b', '', `${w.name} espera tu correo`)); hi.append('Pide un cambio, una revisión o pregunta por tu proyecto.');
    this.talk.replaceChildren(hi);
  }
  /** Añade algo al final; si estabas abajo, te mantiene abajo. */
  add<T extends HTMLElement>(node: T, follow = false): T {
    const stick = follow ? !!pane(this) : stuck(this);
    this.talk.querySelector('.hello')?.remove();
    this.talk.append(node);
    if (this.busy) this.talk.append(this.wait);
    if (stick) bottom(this);
    return node;
  }
  /** Correo nuevo. El remitente solo va en el primero de cada respuesta. */
  private mail(cls: string, at?: number) {
    const d = el('article', `mail ${cls}`), box = el('div', 'letter'), mine = cls === 'mine';
    if (mine || !this.signed) {
      const h = el('header'), w = workerOf(this), look = this.helper ? (mine ? w?.look : this.helper.look) : mine ? undefined : w?.look;
      if (look) h.append(face(look)); else { const s = el('span', 'stamp'); s.append(svg('M2.5 4h11v8h-11zM2.5 4.5 8 9l5.5-4.5')); h.append(s); }
      h.append(el('b', '', this.helper ? (mine ? `Encargo de ${w?.name ?? 'Claude'}` : this.helper.role) : mine ? 'Tú' : w?.name ?? 'Claude'));
      if (at) { const t = new Date(at), e = el('time', '', t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); e.dateTime = t.toISOString(); e.title = t.toLocaleString(); h.append(e); }
      d.append(h);
    }
    this.signed = !mine; d.append(box);
    return { d, box };
  }
  said(text: string, images = 0, at?: number, remote = false) {
    const { d, box } = this.mail('mine', at); box.textContent = text;
    if (remote) { const s = el('small', 'viaremote', 'Por control remoto'); s.prepend(svg(PHONE)); d.append(s); }
    if (images) { if (text) box.append(el('br')); box.append(el('span', 'pill', images > 1 ? `${images} imágenes` : 'Imagen adjunta')); }
    if (text.length > 900 || text.split('\n').length > 12) { d.classList.add('long'); const all = button('Ver mensaje completo', 'link', () => { d.classList.remove('long'); all.remove(); }); d.append(all); }
    this.add(d, true);
  }
  /** La respuesta va apareciendo; se redibuja unas 12 veces por segundo como mucho. */
  delta(text: string) {
    if (!this.live) { const { d, box } = this.mail('', Date.now()); this.live = { box, text: '' }; this.add(d); }
    const l = this.live; l.text += text;
    l.timer ??= window.setTimeout(() => { l.timer = undefined; const stick = stuck(this); letter(l.box, l.text); if (stick) bottom(this); }, 80);
  }
  text(text: string, at?: number) {
    const l = this.live; this.live = undefined;
    if (l) { clearTimeout(l.timer); const stick = stuck(this); letter(l.box, text); if (stick) bottom(this); return; }
    const { d, box } = this.mail('', at); letter(box, text); this.add(d);
  }
  working(on: boolean, since = Date.now()) {
    if (on === this.busy) return;
    this.busy = on;
    if (on) { this.since = since; this.tick(); const stick = stuck(this); this.talk.append(this.wait); if (stick) bottom(this); }
    else { this.wait.remove(); if (this.live) { clearTimeout(this.live.timer); letter(this.live.box, this.live.text); this.live = undefined; } }
  }
  tick() {
    if (!this.busy) return;
    const s = Math.round((Date.now() - this.since) / 1000), what = this.asks.size ? 'Esperando tu respuesta' : this.live ? 'Escribiendo' : this.rows.size ? 'Trabajando' : 'Pensando';
    this.waitText.textContent = `${what}…${s > 2 ? ` ${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`}` : ''}`;
  }
}
setInterval(() => here?.tick(), 1000);
const chats = new Map<string, Chat>();
let here: Chat | undefined, workers: WorkerRow[] = [];
const workerOf = (c?: Chat) => workers.find(w => w.id === c?.row.worker) ?? workers[0];

function paint() {
  if (!here) return;
  here.unread = false;
  buttons(); controls(); crew();
  strip();
}
function buttons() { $('stop').hidden = !here?.busy; $<HTMLButtonElement>('send').disabled = !text.value.trim() && !here?.files.length; $('send').hidden = !!here?.busy && $<HTMLButtonElement>('send').disabled; }
function enter(c: Chat) {
  if (here === c) return;
  // Lo escrito antes de que cargara la oficina pasa al chat que se abre.
  const early = here ? '' : text.value;
  if (here) { here.draft = text.value; here.top = chatView.on ? undefined : main.scrollTop; }
  here = c; demo = undefined; inside = undefined; map = false; show(); remote.stop(); closeMenu(); unlink(); far();
  main.replaceChildren(c.talk); $('asks').replaceChildren(c.askBox);
  if (early) { c.draft = early; post({ t: 'draft', key: c.row.key, text: early }); }
  text.value = c.draft; grow();
  c.tick(); chatView.watch(c.talk); if (c.top === undefined) toEnd(); else chatView.at(c.top);
  paint();
}
const faces = new Map<string, HTMLCanvasElement>();
/** Retrato de alguien; se dibuja una vez por aspecto. */
function face(look: Look) {
  const k = JSON.stringify(look), c = el('canvas');
  if (!faces.has(k)) { const f = el('canvas'); portrait(f, look); faces.set(k, f); }
  const f = faces.get(k)!; c.width = f.width; c.height = f.height; c.getContext('2d')!.drawImage(f, 0, 0); c.setAttribute('aria-hidden', 'true');
  return c;
}
function strip() {
  const focus = (document.activeElement as HTMLElement | null)?.dataset?.chat;
  $('chats').replaceChildren(...[...chats.values()].map((c, i) => {
    const w = workerOf(c), state = c.asks.size ? 'ask' : c.busy ? 'busy' : c.unread ? 'mail' : '', title = c.row.title || 'Chat nuevo';
    const d = el('div', `chat${state && ` s-${state}`}${c === here ? ' on' : ''}`), go = button('', 'go', () => post({ t: 'focus', key: c.row.key }));
    go.setAttribute('role', 'tab'); go.setAttribute('aria-selected', String(c === here)); go.dataset.chat = c.row.key;
    go.title = `${title} · ${w.name}${{ ask: ' · necesita tu respuesta', busy: ' · trabajando', mail: ' · respuesta sin leer', '': '' }[state]}${i < 9 ? ` (Alt+${i + 1})` : ''}`;
    go.setAttribute('aria-label', go.title);
    go.append(face(w.look), el('span', '', title), el('i'));
    const x = button('×', 'x', () => post({ t: 'closechat', key: c.row.key })); x.title = 'Cerrar (queda en chats anteriores)'; x.setAttribute('aria-label', `Cerrar ${title}`);
    d.append(go, x);
    return d;
  }));
  if (focus) document.querySelector<HTMLElement>(`[data-chat="${focus}"]`)?.focus();
  $('chats').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// ───────── Turnos ─────────
let editing = false;
function staff(open: boolean) {
  editing = false; $('staff').hidden = !open; $('desk').hidden = open; if (!open) requestAnimationFrame(() => { if (chatView.on) toEnd(); }); $('duty').setAttribute('aria-expanded', String(open));
  duty();
  if (!open) return;
  post({ t: 'refresh' }); post({ t: 'usage' });
  roster();
}
function duty() {
  const w = workerOf(here);
  if (!w || editing) return;
  office.onDuty(w.id, w.look); meter();
  $('dutyname').textContent = w.name; portrait($<HTMLCanvasElement>('dutyface'), w.look);
}
function svg(d: string) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 16 16'); p.setAttribute('d', d); s.append(p); return s; }
/** Cuánto queda de caché en este chat. */
function cacheClock() {
  const c = here?.cache, ms = (c?.until ?? 0) - Date.now(), box = $('cache');
  box.hidden = ms <= 0;
  if (!c || ms <= 0) return;
  const m = Math.floor(ms / 60000), t = m ? `${m}m` : '<1m', k = c.tokens >= 1000 ? `${Math.round(c.tokens / 1000)} mil` : String(c.tokens);
  box.replaceChildren(svg('M8 4.6V8l2.3 1.4M8 2.2a5.8 5.8 0 1 1 0 11.6A5.8 5.8 0 0 1 8 2.2'), t); box.classList.toggle('soon', ms < c.ttl / 6);
  box.title = `Caché del chat: quedan ${m ? `${m} min` : 'menos de 1 min'}. Si escribes antes, Claude reutiliza ${k} tokens y gasta mucho menos uso. Cada respuesta reinicia el reloj.`;
  box.setAttribute('aria-label', box.title);
}
setInterval(cacheClock, 5000);
function gauge(w: Window) {
  const p = pctNow(w, Date.now())!, g = el('span', `gauge${p >= 90 ? ' hot' : p >= 70 ? ' warm' : ''}`), i = el('i'); i.style.width = `${p}%`; g.append(i); return g;
}
const percent = (w: Window) => `${Math.round(pctNow(w, Date.now())!)}%`;
function meter() {
  const u = workerOf(here)?.usage, now = Date.now(), box = $('meter');
  office.sky = { five: pctNow(u?.five, now), week: pctNow(u?.week, now), night: !!exhausted(u, now) };
  const list = ([['5 h', u?.five], ['Sem', u?.week]] as [string, Window | undefined][]).filter(x => x[1]) as [string, Window][];
  box.hidden = !list.length;
  box.replaceChildren(...list.flatMap(([n, w]) => [el('span', '', n), gauge(w), el('span', '', percent(w))]));
  box.setAttribute('aria-label', `Uso. ${list.map(([n, w]) => `${n}: ${percent(w)}`).join('. ')}`);
}
setInterval(() => { if (!editing) meter(); }, 20000);
function uses(u: Usage) {
  const d = el('div', 'uses'), now = Date.now();
  for (const [n, w] of [['5 horas', u.five], ['Semana', u.week], ...(u.models ?? []).map(m => [`Semana · ${m.name}`, m])] as [string, Window | undefined][])
    if (w) d.append(el('span', '', n), gauge(w), el('span', '', `${percent(w)}${w.resets && w.resets > now ? ` · ↻ ${when(w.resets, now)}` : ''}`));
  return d;
}
function roster() {
  const box = $('staff'), now = workerOf(here);
  box.replaceChildren(el('h2', '', 'Uso del plan'), el('p', '', now.email ? `Sesión de Claude Code: ${now.email}` : 'Se usa la sesión iniciada en Claude Code.'));
  if (now.usage) { const card = el('div', 'card'); card.append(uses(now.usage)); box.append(card); }
  box.append(el('h2', '', '¿Quién toma el turno?'), el('p', '', here?.busy ? 'Este chat está trabajando: quien elijas empezará uno nuevo.' : 'Cambia el personaje que atiende este chat.'));
  for (const w of workers) {
    const card = el('div', `card${w === now ? ' on' : ''}`), row = el('div', 'person'), take = button('', 'take', () => { if (here && w !== now) post({ t: 'shift', key: here.row.key, worker: w.id }); staff(false); });
    const info = el('span'); info.append(el('b', '', w.name));
    take.append(face(w.look), info); row.append(take); if (w === now) row.append(el('span', 'pill ok', 'En turno'));
    row.append(button('Editar', 'alt', () => edit(w))); card.append(row); box.append(card);
  }
  const btns = el('div', 'btns'); btns.append(button('+ Contratar a alguien', '', () => edit()), button('Volver', 'alt', () => staff(false)));
  box.append(btns);
}
function edit(w?: WorkerRow) {
  editing = true;
  const box = $('staff'), look: Look = { ...(w?.look ?? randomLook()) };
  const face = el('canvas', 'face'), name = el('input'); name.type = 'text'; name.maxLength = 24; name.id = 'wname'; name.value = w?.name ?? ''; name.placeholder = 'Por ejemplo: Ana';
  const fields = el('div');
  const preview = () => { portrait(face, look); office.onDuty(workerOf(here).id, look); };
  const group = (title: string, buttons: HTMLButtonElement[]) => { const f = el('fieldset', 'field'), o = el('div', 'opts'); f.append(el('legend', '', title)); o.append(...buttons); f.append(o); return f; };
  const choice = <K extends keyof Look>(title: string, key: K, list: [Look[K], string][], colors = false) => group(title, list.map(([v, label], i) => {
    const b = button(colors ? '' : label, colors ? 'swatch' : 'alt', () => { look[key] = v; draw(); });
    if (colors) { b.style.background = String(v); b.setAttribute('aria-label', `${title} ${i + 1}`); }
    b.setAttribute('aria-pressed', String(look[key] === v)); b.dataset.k = `${key}${i}`;
    return b;
  }));
  const colors = (a: string[]) => a.map(c => [c, c] as [string, string]);
  const draw = () => {
    const at = (document.activeElement as HTMLElement | null)?.dataset?.k;
    fields.replaceChildren(
      choice('Piel', 'skin', colors(SKINS), true), choice('Peinado', 'style', STYLES), choice('Color de pelo', 'hair', colors(HAIRS), true),
      choice('Sudadera', 'top', colors(TOPS), true), choice('Pantalón', 'pants', colors(PANTS), true), choice('Accesorio', 'extra', EXTRAS),
    );
    if (at) fields.querySelector<HTMLElement>(`[data-k="${at}"]`)?.focus();
    preview();
  };
  const form = el('form'), head = el('fieldset', 'field'), label = el('label', '', 'Nombre'); label.htmlFor = 'wname'; head.append(label, name);
  const save = el('button', '', w ? 'Guardar' : 'Contratar'); save.type = 'submit';
  const btns = el('div', 'btns');
  btns.append(save, button('Al azar', 'alt', () => { Object.assign(look, randomLook()); draw(); }), button('Cancelar', 'alt', () => { editing = false; duty(); roster(); }));
  if (w && w.id !== 'main') btns.append(button('Despedir', 'alt', () => { post({ t: 'removeWorker', id: w.id }); editing = false; duty(); roster(); }));
  form.onsubmit = e => {
    e.preventDefault();
    if (!name.value.trim()) { name.focus(); return; }
    post({ t: 'saveWorker', key: here!.row.key, worker: { id: w?.id ?? '', name: name.value.trim(), look } });
    // Al contratar, la escena vuelve a quien estaba para que se vea el relevo.
    editing = false; duty(); staff(false);
  };
  form.append(face, head, fields, btns);
  box.replaceChildren(el('h2', '', w ? `Editar a ${w.name}` : 'Contratar a alguien'), form); box.scrollTop = 0;
  draw(); name.focus();
}

document.addEventListener('click', e => {
  const a = (e.target as HTMLElement).closest?.('.letter a');
  const href = a?.getAttribute('href') ?? '';
  if (!a || /^(https?|mailto):/i.test(href)) return;
  e.preventDefault();
  const file = decodeURIComponent(href).replace(/#.*$/, '').replace(/:\d+(-\d+)?$/, '');
  if (file) api.postMessage({ t: 'file', path: file });
});
const ago = (w: number) => { const m = Math.round((Date.now() - w) / 60000); return m < 1 ? 'ahora' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

// ───────── Preguntas ─────────
function askCard(c: Chat, a: Ask) {
  c.asks.get(a.id)?.remove();
  const card = el('div', 'ask'), tag = (t: string) => card.append(el('span', 'tag', t)), btns = el('div', 'btns');
  const reply = (answer: Answer) => post({ t: 'answer', key: c.row.key, id: a.id, answer });
  const note = el('input'); note.type = 'text'; note.placeholder = 'Opcional: dile qué hacer en su lugar'; note.setAttribute('aria-label', note.placeholder);
  const no = (t: string, cls = 'alt') => button(t, cls, () => reply({ allow: false, feedback: note.value.trim() || undefined }));
  if (a.kind === 'permission') {
    tag('Permiso necesario'); card.append(el('h3', '', `¿Me das permiso? ${a.title}`));
    if (a.reason) card.append(el('p', '', a.reason));
    if (a.screen.lines.length) { const c = el('div', 'code'); code(a.screen.lines, c); card.append(c); }
    btns.append(button('Permitir', 'allow', () => reply({ allow: true })), no('Rechazar', 'reject'));
    if (a.always) btns.append(button(a.always, 'alt', () => reply({ allow: true, always: true })));
    card.append(note, btns);
  } else if (a.kind === 'plan') {
    const body = el('div', 'letter'); body.innerHTML = md.render(a.plan || 'El plan está listo.');
    btns.append(button('Aprobar plan', 'allow', () => reply({ allow: true })), no('Seguir planeando'));
    tag('Plan'); card.append(el('h3', '', 'Este es mi plan'), body, note, btns);
  } else if (a.kind === 'account') {
    btns.append(button('Continuar con la cuenta actual', 'allow', () => reply({ allow: true })), button('No enviar', 'alt', () => reply({ allow: false })));
    tag('Cambio de cuenta'); card.append(el('h3', '', '¿Continuar este chat con la cuenta actual?'), el('p', '', a.detail), btns);
  } else {
    const form = el('form'); tag('Pregunta');
    const read = a.questions.map((q, n) => {
      const f = el('fieldset'), other = el('input'); f.append(el('legend', '', q.question));
      const inputs = q.options.map(o => { const l = el('label'), i = el('input'); i.type = q.multiSelect ? 'checkbox' : 'radio'; i.name = `${a.id}-${n}`; i.value = o.label; l.append(i, ` ${o.label}`); if (o.description) l.append(el('small', '', o.description)); f.append(l); return i; });
      other.type = 'text'; other.placeholder = 'Otra respuesta'; other.setAttribute('aria-label', `Otra respuesta a: ${q.question}`); f.append(other); form.append(f);
      if (!q.multiSelect) other.oninput = () => { if (other.value) inputs.forEach(i => { i.checked = false; }); };
      return () => [...inputs.filter(i => i.checked).map(i => i.value), other.value.trim()].filter(Boolean).join(', ');
    });
    const go = el('button', 'allow', 'Responder'); go.type = 'submit';
    form.onsubmit = e => { e.preventDefault(); const r = read.map(f => f()); const miss = r.findIndex(x => !x); if (miss >= 0) return void form.querySelectorAll('fieldset')[miss].querySelector('input')!.focus(); reply({ allow: true, answers: Object.fromEntries(a.questions.map((q, i) => [q.question, r[i]])) }); };
    btns.append(go, button('No responder', 'alt', () => reply({ allow: false }))); form.append(btns); card.append(form);
  }
  c.asks.set(a.id, card); c.askBox.append(card);
}

// ───────── Oficinas de los ayudantes ─────────
/** Un ayudante con su personaje, su conversación y su oficina. */
interface Room { row: Helper; chat: Chat; look: Look; tint: string; role: string; /** Cuándo vino por el encargo y cuándo volvió con el informe. */ came?: number; back?: number; line?: HTMLElement }
/** Ventana abierta: una oficina, el mapa o ninguna. */
let inside: Room | undefined, map = false, job: Job | undefined;
const room = new Office($<HTMLCanvasElement>('room'), calm);
const thousands = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')} mil` : String(n));
const lasted = (h: Pick<Helper, 'since' | 'until'> & { status: string }) => { if (h.status === 'past') return ''; const s = Math.max(0, Math.round(((h.until ?? Date.now()) - h.since) / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const STATUS = { work: 'Trabajando', ok: 'Terminó', bad: 'Falló', stopped: 'Detenido', past: 'Encargo anterior' };
const modelName = (id?: string) => id && (catalog()?.models.find(m => m.value !== 'default' && m.id === id)?.name ?? id.replace(/^claude-|-\d{8}$/g, ''));
const doing = (h: Room) => (h.row.status === 'work' ? [...h.chat.rows.values()].at(-1)?.querySelector('.head')?.textContent || 'Pensando' : STATUS[h.row.status]);

function helped(c: Chat, row: Helper) {
  let h = c.helpers.get(row.id); const before = h?.row.status;
  if (!h) {
    const cast = helperCast(row), chat = new Chat({ ...c.row, key: c.row.key, title: row.name }, cast);
    h = { row, chat, ...cast }; c.helpers.set(row.id, h);
    if (row.prompt) chat.said(row.prompt);
    if (!replaying && row.status === 'work') { h.came = performance.now(); chat.director.push({ anim: 'mail', label: 'Encargo nuevo', screen: mailScreen(row.prompt, 'Encargo') }, { anim: 'readmail', label: 'Leyendo el encargo' }, { anim: 'think' }); }
  }
  else if (!replaying && row.status === 'work' && before !== 'work') h.came = performance.now(); // Se le pidió seguir
  h.row = row; h.chat.working(row.status === 'work', row.since);
  if (row.status !== 'work' && before !== row.status) {
    for (const li of h.chat.rows.values()) li.classList.remove('run'); h.chat.rows.clear();
    if (!replaying && before) { if (row.status !== 'stopped') h.back = performance.now(); h.chat.director.push(...(row.status === 'ok' ? [{ anim: 'send', label: 'Enviando su informe' }, { anim: 'success' }] : row.status === 'bad' ? [{ anim: 'fail' }] : []) as Shot[], { anim: 'idle' }); }
  }
  now(h); if (c === here && !replaying) crew();
  if (inside === h) details(); else if (map && c === here) chart();
}
/** Refresca la línea de un ayudante en el chat que lo llamó. */
function now(h: Room) {
  if (h.line) h.line.textContent = [doing(h), lasted(h.row)].filter(Boolean).join(' · ');
  if (inside === h) details();
}
/** Entrada a la oficina de un ayudante, dentro de la acción que lo llamó. */
function doorway(c: Chat, id: string) {
  const d = button('', 'doorway', () => { const h = c.helpers.get(id); if (h) visit(h); else { waiting = id; post({ t: 'helper', key: c.row.key, id }); } }), line = el('span', 'now', STATUS.past);
  const fill = () => { const h = c.helpers.get(id); if (!h || h.line === line) return; h.line = line; d.prepend(face(h.look)); now(h); };
  d.append(line, el('b', '', 'Ver su oficina')); d.dataset.helper = id; (d as any).fill = fill;
  return d;
}
let waiting = '';
/** Cuántas tareas y ayudantes siguen en marcha; también abre los terminados. */
function crew() {
  for (const d of here?.talk.querySelectorAll<HTMLElement>('.doorway') ?? []) (d as any).fill();
  const people = [...here?.helpers.values() ?? []].filter(h => h.row.status === 'work').length, tasks = here?.jobs.filter(j => j.status === 'work').length ?? 0, n = people + tasks, b = $('crew');
  const word = !n ? 'Tareas' : tasks ? (n === 1 ? 'tarea' : 'tareas') : n === 1 ? 'ayudante' : 'ayudantes';
  b.hidden = !here || (!here.helpers.size && !here.jobs.length); b.classList.toggle('on', n > 0);
  b.replaceChildren(...(n ? [el('i'), String(n)] : [svg(GLYPH.other)]), el('span', '', word)); b.setAttribute('aria-label', n ? `${n} ${word} en marcha` : 'Tareas terminadas');
  if (waiting && here?.helpers.has(waiting)) { const h = here.helpers.get(waiting)!; waiting = ''; requestAnimationFrame(() => visit(h)); }
}
/** Control remoto: el botón de la barra y su ventana con el enlace y el QR. */
const PHONE = 'M5 2h6v12H5zM7.3 12h1.4';
function unlink() { $('farbox').hidden = true; $('far').setAttribute('aria-expanded', 'false'); }
function link(start = false) {
  if (!here) return;
  closeMenu(); $('farbox').hidden = false; $('far').setAttribute('aria-expanded', 'true');
  if (start) askRemote(true); far();
}
function askRemote(on: boolean) { if (here) post({ t: 'remote', key: here.row.key, on }); }
function far() {
  const r = here?.remote ?? { state: 'off' as const }, b = $('far'), box = $('farbox');
  const word = { off: 'Control remoto', wait: 'Control remoto: conectando', on: 'Control remoto activado', retry: 'Control remoto: reconectando' }[r.state];
  b.className = r.state; b.title = word; b.setAttribute('aria-label', word);
  if (box.hidden) return;
  const had = box.contains(document.activeElement), btns = el('div', 'btns'), parts: Node[] = [el('h3', '', word)];
  if (r.error) { const e = el('p', 'bad', r.error); e.setAttribute('role', 'alert'); parts.push(e); }
  if (r.state === 'off') {
    parts.push(el('p', '', 'Sigue y controla este chat desde la app de Claude o claude.ai/code, con tu misma cuenta. El trabajo se hace en este equipo; la conversación se comparte con claude.ai mientras esté activo.'));
    btns.append(button(r.error ? 'Reintentar' : 'Activar', '', () => askRemote(true)));
    if (r.login) btns.append(button('Iniciar sesión', 'alt', () => post({ t: 'login' })));
  } else if (r.state === 'wait') { parts.push(el('p', '', 'Conectando con claude.ai…')); btns.append(button('Cancelar', 'alt', () => askRemote(false))); }
  else {
    const code = el('canvas'); code.setAttribute('role', 'img'); code.setAttribute('aria-label', 'Código QR con el enlace de este chat'); qr(code, r.url!);
    const side = el('div'), open = el('a', '', 'Abrir en claude.ai'); open.href = r.url!;
    const copy = button('Copiar enlace', 'alt', () => { void navigator.clipboard.writeText(r.url!).then(() => { copy.textContent = 'Copiado'; setTimeout(() => { copy.textContent = 'Copiar enlace'; }, 1500); }); });
    side.append(el('p', '', r.state === 'retry' ? 'Se cortó la conexión; reintentando…' : 'Escanea el código con el móvil. Mantén abiertos el editor y este chat.'), open);
    const row = el('div', 'qr'); row.append(code, side); parts.push(row);
    btns.append(copy, button('Desactivar', 'alt', () => askRemote(false)));
  }
  box.replaceChildren(...parts, btns); if (had) btns.querySelector('button')?.focus();
}
function qr(c: HTMLCanvasElement, url: string) {
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), s = 4, m = 4; c.width = c.height = (n + m * 2) * s;
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) g.fillRect((x + m) * s, (y + m) * s, s, s);
}
function visit(h: Room) {
  inside = h; map = false; job = undefined; remoteIn.stop();
  room.seat(h.row.id, h.look, h.tint); log.replaceChildren(h.chat.talk);
  details(); show(); roomView.watch(h.chat.talk); bottom(h.chat); $('leave').focus();
}
function show() {
  $('helpers').hidden = !inside && !map && !job; $('job').hidden = !job; $('inside').hidden = !inside; $('map').hidden = !map; $('upmap').hidden = !inside && !job;
  $('crew').setAttribute('aria-expanded', String(!$('helpers').hidden));
  $('htitle').textContent = inside ? inside.row.name : job ? job.name : 'Tareas';
}
function leave() { const h = inside; inside = undefined; map = false; job = undefined; show(); if (h?.line?.isConnected) h.line.closest('button')!.focus(); else text.focus(); }
function details() {
  const h = inside; if (!h) return;
  const r = h.row, m = $('hmeta');
  m.replaceChildren(el('span', `pill ${r.status}`, STATUS[r.status]), ...[lasted(r), r.tokens && `${thousands(r.tokens)} tokens`, h.role, modelName(r.model), r.back && 'En segundo plano'].flatMap(x => (x ? [el('span', 'pill', x)] : [])));
  $('dismiss').hidden = r.status !== 'work' || !r.task;
}
function openMap() { inside = undefined; job = undefined; map = true; chart(); show(); $('leave').focus(); }
/** Árbol: el personaje principal y, debajo, a quién llamó cada uno. */
function chart() {
  const box = $('map'), c = here; if (!c) return;
  const focus = (document.activeElement as HTMLElement | null)?.dataset?.room, w = workerOf(c);
  const item = (look: Look, title: string, doing: string, sub: (string | number | undefined)[], state: string, pill: string, run: () => void, id = '') => {
    const b = button('', 'seat', run), t = el('span'); t.append(el('b', '', title)); if (doing) t.append(el('small', 'now', doing)); t.append(el('small', '', sub.filter(Boolean).join(' · '))); b.append(face(look), t, el('span', `pill ${state}`, pill)); b.dataset.room = id; return b;
  };
  const under = (parent?: string): HTMLElement | '' => {
    const list = [...c.helpers.values()].filter(h => (h.row.parent && c.helpers.has(h.row.parent) ? h.row.parent : undefined) === parent); if (!list.length) return '';
    const ul = el('ul'); for (const h of list) { const li = el('li'); li.append(item(h.look, h.row.name, h.row.status === 'work' ? doing(h) : '', [lasted(h.row), h.row.tokens && `${thousands(h.row.tokens)} tokens`, h.role, modelName(h.row.model)], h.row.status, h.row.status === 'past' ? 'Anterior' : STATUS[h.row.status], () => visit(h), h.row.id), under(h.row.id)); ul.append(li); }
    return ul;
  };
  const list = c.jobs.length ? el('section', 'jobs') : '';
  if (list) {
    list.append(el('h3', '', 'En segundo plano'));
    // Primero lo que sigue en marcha; dentro de cada grupo, lo más reciente.
    for (const j of [...c.jobs].sort((a, b) => Number(b.status === 'work') - Number(a.status === 'work') || b.since - a.since)) {
      const b = button('', 'seat', () => openJob(j)), t = el('span'), i = el('span', 'glyph'); i.append(svg(GLYPH[j.kind]));
      t.append(el('b', '', j.name)); if (j.command && j.command !== j.name) t.append(el('small', 'now', j.command.replace(/\s+/g, ' ')));
      t.append(el('small', '', [KIND[j.kind], lasted(j), j.by && `de ${j.by}`].filter(Boolean).join(' · '))); b.append(i, t, el('span', `pill ${j.status}`, jobState(j))); b.dataset.room = j.id; list.append(b);
    }
  }
  box.replaceChildren(item(w.look, c.row.title || 'Chat nuevo', '', [w.name, modelName(c.running)], 'ok', 'En turno', leave), under(), list);
  if (focus) box.querySelector<HTMLElement>(`[data-room="${focus}"]`)?.focus();
}
const KIND = { command: 'Comando', watch: 'Vigilante', other: 'Tarea' };
const GLYPH = { command: 'M3 4.5 6.5 8 3 11.5M8.5 11.5H13', watch: 'M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6', other: 'M3 4h10M3 8h10M3 12h6' };
const jobState = (j: Job) => (j.status === 'work' ? 'En marcha' : j.status === 'stopped' ? 'Detenida' : STATUS[j.status]);
/** Cuándo se pidió la última salida; 0 si ya llegó. */
let polled = 0;
function readJob(id: string) { if (here) { polled = performance.now(); post({ t: 'output', key: here.row.key, id }); } }
function openJob(j: Job) {
  inside = undefined; map = false; job = j; $('joutput').textContent = 'Leyendo…'; $('joutput').className = 'none'; $('jcommand').textContent = j.command ?? ''; $('jcommand').hidden = !j.command;
  jobbed(); show(); readJob(j.id); $('leave').focus();
}
function jobbed() {
  const j = job; if (!j) return;
  $('jmeta').replaceChildren(el('span', `pill ${j.status}`, jobState(j)), ...[lasted(j), KIND[j.kind], j.by && `de ${j.by}`].flatMap(x => (x ? [el('span', 'pill', x)] : [])));
  $('jstop').hidden = j.status !== 'work';
}
/** Muestra la salida y sigue el final, salvo que se haya subido a leer. */
function heard(t?: string, cut?: boolean) {
  const o = $('joutput'), none = !t?.trim(), stick = o.scrollHeight - o.scrollTop - o.clientHeight < 24;
  // Si deja de poder leerse, se conserva lo último que se vio.
  if (t === undefined && !o.classList.contains('none')) return;
  const s = t === undefined ? 'No se puede leer la salida de esta tarea.' : none ? (job?.status === 'work' ? 'Aún no ha escrito nada.' : 'No escribió nada.') : (cut ? '… (solo el final)\n' : '') + t.trimEnd();
  o.className = none ? 'none' : ''; if (o.textContent !== s) o.textContent = s; if (stick) o.scrollTop = o.scrollHeight;
}
/** Dibuja la oficina abierta; también aquí una acción larga acaba en descanso con el móvil. */
function peek(t: number) {
  const h = inside; if (!h) return;
  const d = h.chat.director, call = h.row.status === 'work' ? remoteIn.step(t, { running: h.chat.rows.size > 0, stalled: !d.pending && d.age(t) > PATIENCE }) : void remoteIn.stop();
  const shot = call?.shot ?? d.tick(t);
  room.phone = !call ? undefined : call.phone === 'run' ? 'run' : h.chat.failed ? 'bad' : 'ok';
  room.sky = { ...office.sky, night: false }; room.memory = office.memory; room.draw(shot, t);
  const caption = call?.phone === 'done' ? (h.chat.failed ? '¡El móvil! Algo falló' : '¡El móvil! Ya terminó') : shot.label ?? CAPTION[shot.anim]; if ($('hcaption').textContent !== caption) $('hcaption').textContent = caption;
}
setInterval(() => { for (const h of here?.helpers.values() ?? []) if (h.row.status === 'work') { h.chat.tick(); now(h); } if (map) chart(); if (job?.status === 'work') { jobbed(); if (!polled || performance.now() - polled > 8000) readJob(job.id); } }, 1000);

/** Describe la memoria a quien no ve el dibujo. */
function remembered(s?: MemoryState) {
  $('office').setAttribute('aria-label', `Personaje trabajando en su oficina${s ? `. Memoria del proyecto: ${plural(s.count, 'recuerdo', 'recuerdos')}, ${plural(s.pending, 'archivo', 'archivos')} sin auditar${s.gaps ? `, ${plural(s.gaps.open.reduce((a, b) => a + b), 'gap abierto', 'gaps abiertos')}` : ''}` : ''}`);
}

// ───────── Mensajes de la extensión ─────────
const mailScreen = (text: string, title: string): Screen => ({ app: 'mail', title, lines: text.split('\n').slice(0, 5).map(t => ({ k: ' ', t })) });
/** Añade algo al detalle plegable de una acción. */
function unfold(li: HTMLElement, node: HTMLElement, open = false) {
  const d = li.querySelector('details')!; let box = d.querySelector('.body');
  if (!box) { box = el('div', 'body'); d.append(box); d.classList.remove('bare'); d.querySelector('summary')!.removeAttribute('tabindex'); }
  box.append(node); if (open) d.open = true;
}
const firstLine = (s: string) => s.split('\n').find(x => x.trim())?.replace(/[#*`]/g, '').trim().slice(0, 160) ?? '';

function on(c: Chat, m: ToView) {
  if (c === here && !['mode', 'setup', 'history', 'back', 'output'].includes(m.t)) demo = undefined;
  switch (m.t) {
    case 'mode': c.mode = m.mode; break;
    case 'remote': c.remote = m.remote; if (c === here) far(); return;
    case 'cache': c.cache = m.cache; if (c === here) cacheClock(); return;
    case 'setup': c.setup = m.setup; c.running = m.running ?? (m.setup.model ? undefined : c.running); break;
    case 'user':
      c.said(m.text, m.images, m.at, m.remote); c.working(true); chime(880, 1175);
      c.director.push({ anim: 'mail', screen: mailScreen(m.text, 'Correo nuevo'), ...(m.remote && { label: 'Correo desde otro dispositivo' }) }, { anim: 'readmail', screen: mailScreen(m.text, 'De: tú') });
      break;
    case 'think': c.working(true); c.director.push({ anim: 'think' }); break;
    case 'wait': c.add(el('div', 'mark', m.label)); c.director.push({ anim: 'coffee', label: m.label }); break;
    case 'mark': c.add(el('div', 'mark', m.text)); break;
    case 'delta': c.delta(m.text); return;
    case 'text': c.text(m.text, m.at); break;
    case 'back': c.back = m.names; c.jobs = m.jobs; c.pause = undefined; if (c !== here) return;
      if (job) { const j = c.jobs.find(x => x.id === job!.id); if (j) { if (j.status !== 'work' && job.status === 'work') readJob(j.id); job = j; jobbed(); } else leave(); }
      crew(); if (map) chart(); return;
    case 'output':
      if (c !== here || job?.id !== m.id) return;
      polled = 0; heard(m.text, m.cut); return;
    case 'news':
      c.add(el('div', `news${m.ok ? '' : ' bad'}`, m.text));
      if (replaying) break;
      chime(988, 1319);
      // Un ayudante trae el informe en mano. Si ya está con otra cosa, el móvil solo vibra en la mesa.
      if (m.helper) break;
      if (c.busy) c.buzz = { ok: m.ok, since: performance.now() }; else c.news = { ...m, until: performance.now() + NOTICE };
      break;
    case 'action': {
      const a = m.action, li = el('div', 'act run'), fold = el('details', 'bare'), d = el('summary', 'head'), [verb, ...rest] = a.label.split(' '), what = rest.join(' ');
      d.append(el('b', '', verb), ' ', a.path ? button(what, 'link what', () => post({ t: 'file', path: a.path! })) : el('span', 'what', what)); d.title = a.label;
      d.tabIndex = -1; d.onclick = e => { if (fold.classList.contains('bare')) e.preventDefault(); };
      if (a.missing) { const s = el('span', 'missing', 'sin animación'); s.title = `Puedes pedir una animación para: ${a.screen.title}`; d.append(s); }
      fold.append(d); li.append(fold); c.add(li); c.rows.set(a.id, li);
      if (a.tool === 'Agent' || a.tool === 'Task') li.append(doorway(c, a.id));
      if (a.screen.lines.length) {
        const lines = el('div', 'code'), diff = a.screen.app === 'editor' || a.screen.app === 'folder';
        code(a.screen.lines, lines); unfold(li, lines, diff || a.anim === 'plan');
      }
      if (a.screen.app === 'memory' && c === here && !replaying) office.glow();
      if (a.anim !== 'ask') c.director.push({ anim: a.anim, screen: a.screen, label: a.label });
      break;
    }
    case 'end': {
      const li = c.rows.get(m.id); c.rows.delete(m.id);
      c.failed = !m.ok;
      if (li) {
        const stick = stuck(c);
        li.classList.remove('run'); li.classList.add(m.ok ? 'ok' : m.denied ? 'denied' : 'bad');
        const why = !m.ok && (m.summary?.length ?? 0) > 24;
        if (m.summary) { const s = el('span', 'sum', why ? (m.denied ? 'Rechazada' : 'Falló') : m.summary); s.title = m.summary; li.querySelector('.head')!.append(s); }
        if (why) unfold(li, el('div', 'why', m.summary), !m.denied);
        // La salida solo aporta si dice más que el resumen.
        if (m.output && m.output !== m.summary) unfold(li, el('div', 'code out', m.output));
        if (stick) bottom(c);
      }
      if (!m.ok && !m.denied) c.director.push({ anim: 'fail', label: m.summary });
      break;
    }
    case 'memory': {
      const { kind, label, items } = m.note, d = el('span'), [verb, ...rest] = label.split(' '); d.append(el('b', '', verb), ` ${rest.join(' ')}`);
      if (kind === 'ready') { c.add(el('div', 'mark', label)); break; }
      const li = el('div', `memo ${kind}`), list = el('div', 'notes'); d.className = 'head'; li.append(d); c.add(li);
      for (const i of items) { const r = el('div'), name = button(i.title, 'link', () => post({ t: 'file', path: i.path })); if (i.type) r.append(el('i', '', i.type)); r.append(name); if (i.stale) { const s = el('span', 'missing', 'por revisar'); s.title = 'El código que lo respaldaba cambió: puede estar desactualizado.'; r.append(s); } list.append(r); }
      li.append(list);
      if (kind === 'nudge') li.append(button('Enviar a auditar', 'alt', () => { if (!c.busy) post({ t: 'send', key: c.row.key, text: '/audit' }); }));
      if (c === here && !replaying) office.glow();
      c.director.push({ anim: kind === 'nudge' ? 'pile' : 'recall', label, screen: { app: 'memory', title: label, lines: [] } });
      break;
    }
    case 'helper': helped(c, m.helper); return;
    case 'in': { const h = c.helpers.get(m.id); if (h) { on(h.chat, m.m); now(h); } return; }
    case 'ask': askCard(c, m.ask); c.director.interrupt({ anim: 'ask' }); chime(660, 660); break;
    case 'unask': c.asks.get(m.id)?.remove(); c.asks.delete(m.id); if (!c.asks.size) c.director.resume(performance.now()); break;
    case 'done': {
      c.working(false);
      for (const li of c.rows.values()) li.classList.remove('run'); c.rows.clear();
      if (m.status === 'ok') { chime(784, 988, 1319); c.director.push({ anim: 'send', screen: mailScreen(m.text, 'Para: tú') }, { anim: 'success' }, { anim: 'idle' }); }
      else if (m.status === 'stopped') { c.add(el('div', 'mark', m.text === 'Me detuve.' ? 'Detenido' : m.text)); c.director.clear(); c.director.push({ anim: 'idle' }); }
      else {
        const d = el('div', 'trouble'), btns = el('div', 'btns'); d.append(el('b', '', m.login ? 'Sin iniciar sesión' : m.limit ? 'Límite del plan alcanzado' : 'Algo salió mal'), m.text);
        if (m.login) btns.append(button('Iniciar sesión', '', () => post({ t: 'login' })));
        if (m.limit) btns.append(button('Continuar', 'alt', () => post({ t: 'continue', key: c.row.key })));
        if (btns.childNodes.length) d.append(btns);
        c.add(d); c.director.push({ anim: 'fail', label: firstLine(m.text) }, { anim: 'idle' });
      }
      break;
    }
    case 'history': {
      if (c === here && (inside || map)) { inside = undefined; map = false; show(); }
      c.director.clear(); c.director.push({ anim: 'idle' }); c.working(false); c.clear(); c.asks.clear(); c.askBox.replaceChildren();
      // Reconstruye la conversación sin repetir animaciones ni sonidos.
      const stage = c.director; c.director = new Director(); replaying = true;
      if (m.more) { const d = el('div', 'more'); d.append(button('Mostrar mensajes anteriores', 'alt', () => post({ t: 'all', key: c.row.key }))); c.add(d); }
      for (const e of m.log) on(c, e);
      for (const h of m.helpers) { helped(c, h.helper); const r = c.helpers.get(h.helper.id)!; for (const e of h.log) on(r.chat, e); now(r); }
      replaying = false; c.director = stage; c.working(false);
      for (const li of c.rows.values()) li.classList.remove('run'); c.rows.clear();
      c.unread = false; c.draft = (c === here && text.value) || m.draft; c.top = undefined;
      if (c === here) { text.value = c.draft; grow(); toEnd(); paint(); }
      break;
    }
  }
  if (replaying) return;
  if (m.t === 'done' && c !== here) c.unread = m.status === 'ok';
  if (c === here) { buttons(); c.tick(); }
  if (c === here && (m.t === 'mode' || m.t === 'setup')) controls();
  if (!['text', 'action', 'end', 'mark', 'setup'].includes(m.t)) strip();
}
let past: SessionRow[] = [];
/** Chats guardados de esta carpeta, agrupados por fecha. */
function listPast() {
  const q = $<HTMLInputElement>('find').value.trim().toLowerCase(), box = $('sessions'), now = new Date(), day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const rows = past.filter(r => r.title.toLowerCase().includes(q)); let group = '';
  box.replaceChildren();
  if (!rows.length) box.append(el('div', 'empty', q ? 'Ningún chat coincide.' : 'No hay chats en esta carpeta.'));
  for (const r of rows) {
    const g = r.when >= day ? 'Hoy' : r.when >= day - 864e5 ? 'Ayer' : r.when >= day - 6 * 864e5 ? 'Esta semana' : 'Más antiguos';
    if (g !== group) box.append(el('h3', '', group = g));
    const b = button('', 'row', () => { history(false); post({ t: 'open', id: r.id }); });
    b.append(el('span', '', r.title), el('time', '', ago(r.when))); b.title = r.title;
    if (r.id === here?.row.session) b.setAttribute('aria-current', 'true');
    box.append(b);
  }
}
function history(open: boolean) {
  $('history').hidden = !open; $('past').setAttribute('aria-expanded', String(open));
  if (open) { $<HTMLInputElement>('find').value = ''; listPast(); post({ t: 'sessions' }); $('find').focus(); }
}
function onOffice(m: OfficeMsg) {
  switch (m.t) {
    case 'chat': { const c = chats.get(m.key); if (c) on(c, m.m); break; }
    case 'config': sound = m.sound; breaks.rest = m.rest; break;
    case 'memory': office.memory = m.state; remembered(m.state); break;
    case 'demo': staff(false); demo = { list: Object.keys(ACTS) as Anim[], since: performance.now() }; break;
    case 'office': {
      workers = m.workers;
      const old = new Map(chats); chats.clear();
      for (const r of m.chats) { const c = old.get(r.key) ?? new Chat(r); c.row = r; c.mode = r.mode; c.setup = r.setup; chats.set(r.key, c); }
      const next = chats.get(m.active)!;
      if (next !== here) { enter(next); if (!$('staff').hidden) staff(false); } else strip();
      duty(); controls();
      if (!$('staff').hidden && !editing) roster();
      break;
    }
    case 'sessions': past = m.rows; listPast(); break;
    case 'catalog': if (m.catalog) catalogs.set(m.worker, m.catalog); else if (!catalogs.has(m.worker)) catalogs.set(m.worker, { commands: [], models: [] }); controls(); redraw?.(); break;
    case 'files': if (m.q === fileQuery) { fileRows = m.rows; redraw?.(); } break;
    case 'attach': { const c = chats.get(m.key); if (c) void addFiles(c, m.items); break; }
    case 'open': opened = m; chips(); break;
  }
}
window.addEventListener('message', e => onOffice(e.data));

// ───────── Controles ─────────
const text = $<HTMLTextAreaElement>('text');
const grow = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 2}px`; };
const draft = () => { grow(); buttons(); if (here) post({ t: 'draft', key: here.row.key, text: text.value }); };
text.oninput = () => { draft(); suggest(); };
text.onkeydown = e => {
  if (!$('menu').hidden && menuKey(e)) return;
  if (e.key === 'Tab' && e.shiftKey && here) { e.preventDefault(); const i = MODES.findIndex(m => m[0] === here!.mode); post({ t: 'mode', key: here.row.key, mode: MODES[(i + 1) % MODES.length][0] }); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>('composer').requestSubmit(); }
};
$('composer').onsubmit = e => {
  e.preventDefault();
  const v = text.value.trim(), files = here?.files ?? [];
  if (!here || (!v && !files.length)) return;
  closeMenu(); text.value = '';
  if (!shortcut(v)) { post({ t: 'send', key: here.row.key, text: v, files: files.length ? files : undefined }); here.files = []; chips(); }
  draft();
};

// ───────── Menús del cuadro de escribir ─────────
interface Opt { name: string; desc?: string; group?: string; on?: boolean; run: () => void }
let opts: Opt[] = [], at = 0, menuOf = '', redraw: (() => void) | undefined;
const catalogs = new Map<string, Catalog>();
const catalog = () => here && catalogs.get(workerOf(here).id);
function closeMenu() { $('menu').hidden = true; menuOf = ''; redraw = undefined; for (const b of ['plus', 'slash', 'model', 'mode']) $(b).setAttribute('aria-expanded', 'false'); }
/** `list` se vuelve a pedir cuando llegan datos nuevos; `empty` explica por qué no hay nada. */
function openMenu(of: string, list: () => Opt[], empty = '') {
  closeMenu(); menuOf = of; at = 0; if ($(of)) $(of).setAttribute('aria-expanded', 'true');
  redraw = () => {
    opts = list(); at = Math.min(at, Math.max(0, opts.length - 1)); let group = '';
    const box = $('menu'); box.replaceChildren(); box.className = of;
    opts.forEach((o, i) => {
      if (o.group && o.group !== group) box.append(el('h3', '', group = o.group));
      const b = button('', `opt${i === at ? ' at' : ''}`, () => pick(i)); b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(!!o.on)); b.tabIndex = -1; b.title = o.desc ?? '';
      b.append(el('b', '', o.name), el('small', '', o.desc)); if (o.on) b.append(el('i', '', '✓'));
      box.append(b);
    });
    if (!opts.length) { if (!empty) { closeMenu(); return; } box.append(el('p', '', empty)); }
    box.hidden = false;
  };
  redraw();
}
function pick(i: number) { const o = opts[i]; closeMenu(); text.focus(); o?.run(); }
function menuKey(e: KeyboardEvent): boolean {
  const go = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (go && opts.length) { at = (at + go + opts.length) % opts.length; [...$('menu').querySelectorAll('.opt')].forEach((o, i) => { o.classList.toggle('at', i === at); if (i === at) o.scrollIntoView({ block: 'nearest' }); }); }
  else if (e.key === 'Escape') closeMenu();
  else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.isComposing && opts.length) {
    // Un comando ya escrito entero se envía directamente.
    if (e.key === 'Enter' && menuOf === 'slash' && text.value.trim() === `/${opts[at].name.slice(1)}`) { closeMenu(); return false; }
    pick(at);
  } else return false;
  e.preventDefault(); e.stopPropagation(); return true;
}
const toggle = (id: string, open: () => void) => { $(id).onclick = () => { if (menuOf === id) closeMenu(); else open(); text.focus(); }; };

// Comandos y skills
const TERMINAL: [string, string][] = [['plugin', 'Instalar y gestionar plugins (abre la terminal)'], ['permissions', 'Reglas de permisos (abre la terminal)'], ['hooks', 'Ver los hooks (abre la terminal)'], ['agents', 'Gestionar agentes (abre la terminal)']];
const OURS: [string, string][] = [['remote-control', 'Seguir este chat desde el móvil o claude.ai'], ['clear', 'Empezar un chat nuevo'], ['model', 'Elegir modelo'], ['effort', 'Elegir esfuerzo'], ['resume', 'Abrir un chat anterior'], ['usage', 'Ver el uso del plan'], ['login', 'Iniciar sesión en Claude Code (abre la terminal)']];
function commands(q: string, put: (name: string) => void): Opt[] {
  const own = new Set([...OURS, ...TERMINAL].map(x => x[0]));
  const all = [...OURS.map(([name, desc]) => ({ name, desc, aliases: undefined as string[] | undefined })), ...(catalog()?.commands ?? []).filter(c => !own.has(c.name)), ...TERMINAL.map(([name, desc]) => ({ name, desc, aliases: undefined }))];
  const rank = (c: typeof all[number]) => { const n = [c.name, ...(c.aliases ?? [])].map(x => x.toLowerCase()); return n.some(x => x.startsWith(q)) ? 0 : n.some(x => x.includes(q)) ? 1 : q.length > 2 && c.desc.toLowerCase().includes(q) ? 2 : 9; };
  return all.map(c => [rank(c), c] as const).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(([, c]) => ({ name: `/${c.name}`, desc: c.desc, run: () => put(c.name) }));
}
/** Órdenes que atiende la propia extensión. */
function shortcut(v: string): boolean {
  const name = /^\/([\w-]+)$/.exec(v)?.[1];
  if (!name || !here) return false;
  if (TERMINAL.some(x => x[0] === name)) { post({ t: 'terminal', key: here.row.key, command: v }); return true; }
  switch (name) {
    case 'clear': post({ t: 'newchat' }); return true;
    case 'model': case 'effort': setTimeout(modelMenu); return true;
    case 'resume': setTimeout(() => history(true)); return true;
    case 'usage': staff(true); return true;
    case 'login': post({ t: 'login' }); return true;
    case 'remote-control': case 'rc': link(here.remote.state === 'off'); return true;
  }
  return false;
}
const need = () => { if (here) post({ t: 'catalog', key: here.row.key }); };
const put = (v: string, caret = v.length) => { text.value = v; text.setSelectionRange(caret, caret); draft(); text.focus(); };
let fileQuery = '', fileRows: string[] = [], asked = '';
/** Al escribir «/» al principio o «@» en cualquier parte aparecen las sugerencias. */
function suggest() {
  const before = text.value.slice(0, text.selectionStart), cmd = /^\/(\S*)$/.exec(before), ref = /(?:^|\s)@([^\s@"]*)$/.exec(before);
  if (cmd) {
    if (asked !== here?.row.worker) { asked = here?.row.worker ?? ''; need(); }
    openMenu('slash', () => commands(cmd[1].toLowerCase(), n => { const rest = text.value.slice(before.length).trimStart(); if (/^(clear|model|effort|resume|usage|login|remote-control|plugin|permissions|hooks|agents)$/.test(n) && !rest) { put(''); shortcut(`/${n}`); } else put(`/${n} ${rest}`, n.length + 2); }));
  } else if (ref) {
    fileQuery = ref[1]; post({ t: 'files', q: fileQuery });
    openMenu('text', () => fileRows.map(f => ({ name: f.slice(f.lastIndexOf('/') + 1), desc: f, run: () => { const start = before.length - ref[1].length - 1, m = `${/\s/.test(f) ? `@"${f}"` : `@${f}`} `; put(text.value.slice(0, start) + m + text.value.slice(before.length), start + m.length); } })), 'Ningún archivo coincide.');
  } else if (menuOf === 'slash' || menuOf === 'text') closeMenu();
}
toggle('slash', () => { const old = text.value; if (!old) { put('/'); suggest(); return; } need(); openMenu('slash', () => commands('', n => put(`/${n} ${old}`))); });

// Modelo, esfuerzo y permisos
const EFFORTS: [Effort, string, string][] = [['low', 'Bajo', 'Más rápido y gasta menos'], ['medium', 'Medio', 'Equilibrado'], ['high', 'Alto', 'Piensa más'], ['xhigh', 'Muy alto', 'Para problemas difíciles'], ['max', 'Máximo', 'Lo más a fondo; gasta mucho más']];
const MODES: [Mode, string, string, string][] = [
  ['default', 'Manual', 'Manual', 'Pregunta antes de editar y de casi todos los comandos'], ['acceptEdits', 'Editar', 'Aceptar ediciones', 'Edita y borra archivos del proyecto sin preguntar'],
  ['plan', 'Plan', 'Plan', 'Explora y presenta un plan antes de editar'], ['auto', 'Auto', 'Auto', 'Hace lo que considera de bajo riesgo, bloquea el resto y casi no pregunta'],
];
function modelMenu() {
  need();
  const set = (s: Setup) => here && post({ t: 'setup', key: here.row.key, setup: s });
  openMenu('model', () => {
    const list = catalog()?.models ?? [], now = here!.setup, cur = list.find(m => m.value === (now.model ?? 'default')), can = cur?.efforts ?? [];
    const row = (m: Catalog['models'][number]) => ({ group: m.old ? 'Versiones anteriores' : 'Modelo', name: m.value === 'default' ? 'Predeterminado' : m.name, desc: m.desc, on: m.value === (now.model ?? 'default'), run: () => set({ model: m.value === 'default' ? undefined : m.value, effort: now.effort && m.efforts.includes(now.effort) ? now.effort : undefined }) });
    return [
      ...list.filter(m => !m.old).map(row),
      ...(can.length ? [{ group: 'Esfuerzo', name: 'Predeterminado', desc: 'El de tus ajustes', on: !now.effort, run: () => set({ ...now, effort: undefined }) }] : []),
      ...EFFORTS.filter(e => can.includes(e[0])).map(([v, n, d]) => ({ group: 'Esfuerzo', name: n, desc: d, on: now.effort === v, run: () => set({ ...now, effort: v }) })),
      ...list.filter(m => m.old).map(row),
    ];
  }, 'Preguntando a Claude Code qué modelos tienes…');
}
toggle('model', modelMenu);
toggle('mode', () => openMenu('mode', () => MODES.map(([v, , n, d]) => ({ group: 'Modo · Mayús+Tab para cambiar', name: n, desc: d, on: here!.mode === v, run: () => post({ t: 'mode', key: here!.row.key, mode: v }) }))));
function controls() {
  if (!here) return;
  const list = catalog()?.models ?? [], { model, effort } = here.setup, id = here.running ?? list.find(m => m.value === (model ?? 'default'))?.id;
  const name = list.find(m => m.value === model)?.name ?? list.find(m => m.value !== 'default' && m.id === id)?.name ?? model ?? id ?? 'Modelo', e = EFFORTS.find(x => x[0] === effort)?.[1];
  $('model').replaceChildren(el('b', '', name), e ? ` ${e}` : '');
  $('mode').textContent = MODES.find(m => m[0] === here!.mode)![1];
  cacheClock(); chips();
}

// Adjuntos
let opened: { name?: string; on: boolean } = { on: true };
function chips() {
  const box = $('chips'); box.replaceChildren();
  if (opened.name) {
    const b = button('', `chip${opened.on ? '' : ' off'}`, () => post({ t: 'share', on: !opened.on })); b.append(el('span', '', opened.name));
    b.title = opened.on ? 'Claude sabrá que tienes esto abierto o seleccionado. Pulsa para no compartirlo.' : 'No se comparte. Pulsa para compartirlo.'; b.setAttribute('aria-pressed', String(opened.on)); box.append(b);
  }
  here?.files.forEach(f => {
    const d = el('span', 'chip'), x = button('×', '', () => { here!.files = here!.files.filter(o => o !== f); chips(); buttons(); }); x.setAttribute('aria-label', `Quitar ${f.name}`);
    const t = thumbs.get(f); if (t) d.append(t); d.append(el('span', '', f.name), x); box.append(d);
  });
}
const thumbs = new WeakMap<Attachment, HTMLCanvasElement>();
/** Reduce las imágenes grandes: Claude no aprovecha más de ~2000 px y el envío tiene un tope. */
async function shrink(name: string, blob: Blob): Promise<Attachment> {
  const img = await createImageBitmap(blob), draw = (max: number) => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = el('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); return c; };
  const c = draw(2000); let url = c.toDataURL('image/png'); if (url.length > 4.5e6) url = c.toDataURL('image/jpeg', 0.85);
  const a: Attachment = { name, media: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) };
  thumbs.set(a, draw(90)); return a;
}
async function addFiles(c: Chat, items: (Attachment | File)[]) {
  for (const i of items) {
    try {
      if (i instanceof File) { if (i.type.startsWith('image/')) c.files.push(await shrink(i.name || 'Imagen', i)); }
      else if ('data' in i) c.files.push(await shrink(i.name, new Blob([Uint8Array.from(atob(i.data), x => x.charCodeAt(0))], { type: i.media })));
      else if (!c.files.some(f => 'path' in f && f.path === i.path)) c.files.push(i);
    } catch { c.add(el('div', 'mark', `No se pudo leer «${i.name}»`)); }
  }
  if (c === here) { chips(); buttons(); text.focus(); }
}
toggle('plus', () => openMenu('plus', () => [
  { name: 'Archivo o imagen…', desc: 'Desde tu equipo', run: () => post({ t: 'pick', key: here!.row.key }) },
  { name: 'Archivo del proyecto', desc: 'También escribiendo @', run: () => { const v = text.value; put(v && !/\s$/.test(v) ? `${v} @` : `${v}@`); suggest(); } },
  { name: 'Archivo abierto', desc: opened.name ?? 'No hay ninguno abierto', on: !!opened.name && opened.on, run: () => post({ t: 'share', on: !opened.on }) },
]));
text.onpaste = e => { const f = [...(e.clipboardData?.files ?? [])].filter(x => x.type.startsWith('image/')); if (f.length && here) { e.preventDefault(); void addFiles(here, f); } };
const composer = $('composer');
composer.ondragover = e => { e.preventDefault(); composer.classList.add('drop'); };
composer.ondragleave = () => composer.classList.remove('drop');
composer.ondrop = e => {
  e.preventDefault(); composer.classList.remove('drop');
  if (!here || !e.dataTransfer) return;
  const uris = e.dataTransfer.getData('application/vnd.code.uri-list') || e.dataTransfer.getData('text/uri-list');
  if (uris) post({ t: 'drop', key: here.row.key, uris: uris.split(/\r?\n/).filter(u => u && !u.startsWith('#')) }); else void addFiles(here, [...e.dataTransfer.files]);
};
document.addEventListener('pointerdown', e => { if (!$('menu').hidden && !(e.target as HTMLElement).closest('#menu, .bar, #text')) closeMenu(); });

$('stop').onclick = () => here && post({ t: 'stop', key: here.row.key });
$('new').onclick = () => post({ t: 'newchat' });
$('meter').onclick = () => staff(!!$('staff').hidden);
$('duty').onclick = () => staff(!!$('staff').hidden);
$('past').onclick = () => history(!!$('history').hidden);
$('find').oninput = listPast;
$('down').onclick = toEnd;
$('far').onclick = () => { if ($('farbox').hidden) link(); else unlink(); };
$('crew').onclick = () => { if (map || inside || job) leave(); else openMap(); };
$('jstop').onclick = () => { if (here && job) post({ t: 'stopjob', key: here.row.key, id: job.id }); };
$('upmap').onclick = openMap; $('leave').onclick = leave;
$('dismiss').onclick = () => { if (here && inside) post({ t: 'stophelper', key: here.row.key, id: inside.row.id }); };
document.addEventListener('pointerdown', e => { if (!$('farbox').hidden && !(e.target as HTMLElement).closest('#farbox, #far')) unlink(); if (!$('history').hidden && !(e.target as HTMLElement).closest('#history, #past')) history(false); });
new ResizeObserver(() => { document.body.style.setProperty('--foot', `${$('composer').offsetHeight + $('asks').offsetHeight + 16}px`); }).observe($('composer'));
new ResizeObserver(() => document.body.style.setProperty('--foot', `${$('composer').offsetHeight + $('asks').offsetHeight + 16}px`)).observe($('asks'));

// Tamaño de la oficina
const scene = document.querySelector<HTMLElement>('.scene')!, split = $('split');
const resize = (px?: number) => {
  if (px === undefined) document.body.style.removeProperty('--scene');
  else document.body.style.setProperty('--scene', `${Math.round(Math.max(90, Math.min(innerHeight * 0.7, px)))}px`);
  api.setState({ ...api.getState(), scene: px });
};
resize(api.getState()?.scene);
split.onpointerdown = e => { split.setPointerCapture(e.pointerId); const y = e.clientY, h = scene.clientHeight; split.onpointermove = v => resize(h + v.clientY - y); };
split.onpointerup = split.onpointercancel = () => { split.onpointermove = null; };
split.ondblclick = () => resize();
split.onkeydown = e => { const d = e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0; if (d) { e.preventDefault(); resize(scene.clientHeight + d); } };
document.addEventListener('keydown', e => {
  const n = e.altKey && !e.ctrlKey && !e.metaKey ? /^Digit([1-9])$/.exec(e.code) : null;
  const c = n ? [...chats.values()][Number(n[1]) - 1] : undefined;
  if (c) { e.preventDefault(); post({ t: 'focus', key: c.row.key }); }
  else if (e.key !== 'Escape') return;
  else if (!$('menu').hidden) closeMenu();
  else if (!$('farbox').hidden) { unlink(); $('far').focus(); }
  else if (!$('helpers').hidden) leave();
  else if (!$('history').hidden) { history(false); $('past').focus(); }
  else if (!$('staff').hidden) staff(false);
  else if (here?.busy && document.activeElement === text) post({ t: 'stop', key: here.row.key });
});
requestAnimationFrame(frame);
post({ t: 'ready' });
