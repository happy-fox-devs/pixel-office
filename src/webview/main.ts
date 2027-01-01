import MarkdownIt from 'markdown-it';
import type { Ask, Answer, Anim, ChatRow, Look, Mode, OfficeMsg, Screen, SessionRow, ToHost, ToView, WorkerRow } from '../protocol.ts';
import { EXTRAS, HAIRS, PANTS, randomLook, SKINS, STYLES, TOPS } from '../look.ts';
import { exhausted, pctNow, when, type Usage, type Window } from '../usage.ts';
import { Director, type Shot } from './director.ts';
import { ACTS, Office, portrait } from './office.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void; getState(): any; setState(s: any): void };
const api = acquireVsCodeApi();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Crea un elemento; el texto siempre entra como texto, nunca como HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
const button = (text: string, cls: string, run: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
// html:false escapa cualquier etiqueta que venga en la respuesta; las imágenes externas no se cargan.
const md = new MarkdownIt({ html: false, linkify: true }).disable('image');

// ───────── Escena ─────────
const office = new Office($<HTMLCanvasElement>('office'), matchMedia('(prefers-reduced-motion: reduce)').matches);
const CAPTION: Record<Anim, string> = {
  idle: '', mail: '¡Correo nuevo!', readmail: 'Leyendo tu correo', think: 'Pensando', search: 'Revisando el archivo', edit: 'Editando', create: 'Creando un archivo', terminal: 'En la terminal',
  web: 'Navegando', plan: 'Organizando tareas', phone: 'Hablando con un ayudante', book: 'Consultando el manual', coffee: 'Pausa para café', ask: 'Necesito tu respuesta', success: '¡Listo!', fail: 'Algo falló', send: 'Enviándote la respuesta', generic: 'Trabajando',
};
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
  for (const c of chats.values()) if (c !== here) c.director.tick(now);
  let shot: Shot = here?.director.tick(now) ?? IDLE;
  if (editing) shot = IDLE;
  else if (demo) {
    const i = Math.floor((now - demo.since) / 2600);
    if (i >= demo.list.length) demo = undefined;
    else shot = shown?.anim === demo.list[i] && shown.label?.startsWith(`${i + 1}/`) ? shown : { anim: demo.list[i], label: `${i + 1}/${demo.list.length} · ${CAPTION[demo.list[i]] || 'Esperando'}` };
  }
  shown = shot;
  const rest = resting(here);
  office.away = !!rest && !editing && !demo;
  const caption = rest && !demo && !editing ? `En casa${rest.until ? ` hasta ${when(rest.until, Date.now())}` : ""}` : office.changing ? 'Cambio de turno' : shot.label ?? CAPTION[shot.anim];
  if ($('caption').textContent !== caption) $('caption').textContent = caption;
  office.draw(shot, now);
}
const IDLE: Shot = { anim: 'idle' };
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
const main = $('log');
const post = (m: ToHost) => api.postMessage(m);
const atEnd = () => main.scrollHeight - main.scrollTop - main.clientHeight < 60;
const toEnd = () => { main.scrollTop = main.scrollHeight; $('down').hidden = true; };
main.addEventListener('scroll', () => { $('down').hidden = atEnd(); });

/** Respuesta en Markdown, con botón para copiar en cada bloque de código. */
function letter(box: HTMLElement, text: string) {
  box.innerHTML = md.render(text);
  for (const pre of box.querySelectorAll('pre')) {
    const code = pre.textContent ?? '';
    pre.append(button('Copiar', 'copy alt', () => { void navigator.clipboard.writeText(code).then(() => { const b = pre.querySelector('.copy')!; b.textContent = 'Copiado'; setTimeout(() => { b.textContent = 'Copiar'; }, 1200); }); }));
  }
}

/** Todo lo que pertenece a un chat; solo uno está a la vista. */
class Chat {
  director = new Director();
  talk = el('div', 'talk'); askBox = el('div');
  rows = new Map<string, HTMLElement>(); asks = new Map<string, HTMLElement>();
  busy = false; unread = false; draft = ''; mode: Mode = 'default'; top?: number;
  row: ChatRow;
  private wait = el('div', 'busy'); private waitText = el('span'); private since = 0;
  private live?: { box: HTMLElement; text: string; timer?: number };
  constructor(row: ChatRow) { this.row = row; this.wait.append(el('i'), this.waitText); this.wait.setAttribute('role', 'status'); this.clear(); }

  clear() {
    this.rows.clear(); this.live = undefined;
    const w = workerOf(this), hi = el('div', 'hello');
    if (w) hi.append(face(w.look), el('b', '', `${w.name} espera tu correo`)); hi.append('Pide un cambio, una revisión o pregunta por tu proyecto.');
    this.talk.replaceChildren(hi);
  }
  /** Añade algo al final; si estabas abajo, te mantiene abajo. */
  add<T extends HTMLElement>(node: T, follow = false): T {
    const stick = this === here && (follow || atEnd());
    this.talk.querySelector('.hello')?.remove();
    this.talk.append(node);
    if (this.busy) this.talk.append(this.wait);
    if (stick) toEnd();
    return node;
  }
  step(cls: string, content: string | HTMLElement) { const d = el('div', `step ${cls}`), h = el('div', 'head'); h.append(content); d.append(h); return this.add(d); }
  said(text: string, images = 0) {
    const d = el('div', 'said', text);
    if (images) d.append(el('small', '', images > 1 ? `${images} imágenes` : 'Imagen adjunta'));
    if (text.length > 900 || text.split('\n').length > 12) { d.classList.add('long'); d.title = 'Mostrar completo'; d.onclick = () => { d.classList.remove('long'); d.title = ''; d.onclick = null; }; }
    this.add(d, true);
  }
  /** La respuesta va apareciendo; se redibuja unas 12 veces por segundo como mucho. */
  delta(text: string) {
    if (!this.live) { const d = el('div', 'step run'), box = el('div', 'letter'); d.append(box); this.live = { box, text: '' }; this.add(d); }
    const l = this.live; l.text += text;
    l.timer ??= window.setTimeout(() => { l.timer = undefined; const stick = this === here && atEnd(); letter(l.box, l.text); if (stick) toEnd(); }, 80);
  }
  text(text: string) {
    const l = this.live; this.live = undefined;
    if (l) { clearTimeout(l.timer); const stick = this === here && atEnd(); letter(l.box, text); l.box.parentElement!.className = 'step'; if (stick) toEnd(); return; }
    const d = el('div', 'step'), box = el('div', 'letter'); letter(box, text); d.append(box); this.add(d);
  }
  working(on: boolean) {
    if (on === this.busy) return;
    this.busy = on;
    if (on) { this.since = Date.now(); this.tick(); const stick = this === here && atEnd(); this.talk.append(this.wait); if (stick) toEnd(); }
    else { this.wait.remove(); if (this.live) { clearTimeout(this.live.timer); letter(this.live.box, this.live.text); this.live.box.parentElement!.className = 'step'; this.live = undefined; } }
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
  buttons(); $<HTMLSelectElement>('mode').value = here.mode;
  strip();
}
function buttons() { $('stop').hidden = !here?.busy; $<HTMLButtonElement>('send').disabled = !text.value.trim(); $('send').hidden = !!here?.busy && !text.value.trim(); }
function enter(c: Chat) {
  if (here === c) return;
  if (here) { here.draft = text.value; here.top = atEnd() ? undefined : main.scrollTop; }
  here = c; demo = undefined;
  main.replaceChildren(c.talk); $('asks').replaceChildren(c.askBox);
  text.value = c.draft; grow();
  c.tick(); if (c.top === undefined) toEnd(); else main.scrollTop = c.top;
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
    const d = el('div', `chat ${state && `s-${state}`}${c === here ? ' on' : ''}`), go = button('', 'go', () => post({ t: 'focus', key: c.row.key }));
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
  editing = false; $('staff').hidden = !open; $('desk').hidden = open; if (!open) requestAnimationFrame(() => { if (here?.top === undefined) toEnd(); }); $('duty').setAttribute('aria-expanded', String(open));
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
  box.replaceChildren(el('h2', '', '¿Quién toma el turno?'), el('p', '', here?.busy ? 'Este chat está trabajando: quien elijas empezará uno nuevo.' : 'Quien elijas atenderá este chat con su cuenta.'));
  for (const w of workers) {
    const row = el('div', `person${w === now ? ' on' : ''}`), take = button('', 'take', () => { if (here && w !== now) post({ t: 'shift', key: here.row.key, worker: w.id }); staff(false); });
    const info = el('span'); info.append(el('b', '', w.name + (w === now ? ' · en turno' : '')), el('small', '', w.email ?? (w.own ? 'Sin iniciar sesión' : 'Cuenta de este equipo')));
    take.append(face(w.look), info); row.append(take);
    if (!w.email) row.append(button('Iniciar sesión', 'alt', () => post({ t: 'login', worker: w.id })));
    row.append(button('Editar', 'alt', () => edit(w)));
    box.append(row); if (w.usage) box.append(uses(w.usage));
  }
  const btns = el('div', 'btns'); btns.append(button('+ Contratar a alguien', '', () => edit()), button('Volver', 'alt', () => staff(false)));
  box.append(btns);
}
function edit(w?: WorkerRow) {
  editing = true;
  const box = $('staff'), look: Look = { ...(w?.look ?? randomLook()) };
  const face = el('canvas', 'face'), name = el('input'); name.type = 'text'; name.maxLength = 24; name.id = 'wname'; name.value = w?.name ?? ''; name.placeholder = 'Por ejemplo: Trabajo, Personal, Ana…';
  let own = true;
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
      ...(w ? [] : [group('Cuenta de Claude', ([[true, 'Otra cuenta'], [false, 'La de este equipo']] as [boolean, string][]).map(([v, l], i) => { const b = button(l, 'alt', () => { own = v; draw(); }); b.setAttribute('aria-pressed', String(own === v)); b.dataset.k = `own${i}`; return b; })),
        el('p', '', own ? 'Al guardar se abrirá una terminal para iniciar sesión con esa cuenta. Tus chats se comparten entre turnos; siempre se pregunta antes de pasar uno a otra cuenta.' : 'Usará el mismo inicio de sesión, solo cambia el personaje.')]),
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
    post({ t: 'saveWorker', key: here!.row.key, worker: { id: w?.id ?? '', name: name.value.trim(), look, own } });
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
  const card = el('div', 'ask'), btns = el('div', 'btns');
  const reply = (answer: Answer) => post({ t: 'answer', key: c.row.key, id: a.id, answer });
  const note = el('input'); note.type = 'text'; note.placeholder = 'Opcional: dile qué hacer en su lugar'; note.setAttribute('aria-label', note.placeholder);
  const no = (t: string) => button(t, 'alt', () => reply({ allow: false, feedback: note.value.trim() || undefined }));
  if (a.kind === 'permission') {
    card.append(el('h3', '', `¿Me das permiso? ${a.title}`));
    if (a.reason) card.append(el('p', '', a.reason));
    if (a.screen.lines.length) { const c = el('div', 'code'); code(a.screen.lines, c); card.append(c); }
    btns.append(button('Permitir', '', () => reply({ allow: true })), no('Rechazar'));
    if (a.always) btns.append(button(a.always, 'alt', () => reply({ allow: true, always: true })));
    card.append(note, btns);
  } else if (a.kind === 'plan') {
    const body = el('div', 'letter'); body.innerHTML = md.render(a.plan || 'El plan está listo.');
    btns.append(button('Aprobar plan', '', () => reply({ allow: true })), no('Seguir planeando'));
    card.append(el('h3', '', 'Este es mi plan'), body, note, btns);
  } else if (a.kind === 'account') {
    btns.append(button('Continuar con la cuenta actual', '', () => reply({ allow: true })), button('No enviar', 'alt', () => reply({ allow: false })));
    card.append(el('h3', '', `¿${workerOf(c).name} continúa este chat con su cuenta?`), el('p', '', a.detail), btns);
  } else {
    const form = el('form');
    const read = a.questions.map((q, n) => {
      const f = el('fieldset'), other = el('input'); f.append(el('legend', '', q.question));
      const inputs = q.options.map(o => { const l = el('label'), i = el('input'); i.type = q.multiSelect ? 'checkbox' : 'radio'; i.name = `${a.id}-${n}`; i.value = o.label; l.append(i, ` ${o.label}`); if (o.description) l.append(el('small', '', o.description)); f.append(l); return i; });
      other.type = 'text'; other.placeholder = 'Otra respuesta'; other.setAttribute('aria-label', `Otra respuesta a: ${q.question}`); f.append(other); form.append(f);
      if (!q.multiSelect) other.oninput = () => { if (other.value) inputs.forEach(i => { i.checked = false; }); };
      return () => [...inputs.filter(i => i.checked).map(i => i.value), other.value.trim()].filter(Boolean).join(', ');
    });
    const go = el('button', '', 'Responder'); go.type = 'submit';
    form.onsubmit = e => { e.preventDefault(); const r = read.map(f => f()); const miss = r.findIndex(x => !x); if (miss >= 0) return void form.querySelectorAll('fieldset')[miss].querySelector('input')!.focus(); reply({ allow: true, answers: Object.fromEntries(a.questions.map((q, i) => [q.question, r[i]])) }); };
    btns.append(go, button('No responder', 'alt', () => reply({ allow: false }))); form.append(btns); card.append(form);
  }
  c.asks.set(a.id, card); c.askBox.append(card);
}

// ───────── Mensajes de la extensión ─────────
const mailScreen = (text: string, title: string): Screen => ({ app: 'mail', title, lines: text.split('\n').slice(0, 5).map(t => ({ k: ' ', t })) });
const firstLine = (s: string) => s.split('\n').find(x => x.trim())?.replace(/[#*`]/g, '').trim().slice(0, 160) ?? '';

function on(c: Chat, m: ToView) {
  if (c === here && m.t !== 'mode' && m.t !== 'history') demo = undefined;
  switch (m.t) {
    case 'mode': c.mode = m.mode; break;
    case 'user':
      c.said(m.text, m.images); c.working(true); chime(880, 1175);
      c.director.push({ anim: 'mail', screen: mailScreen(m.text, 'Correo nuevo') }, { anim: 'readmail', screen: mailScreen(m.text, 'De: tú') });
      break;
    case 'think': c.working(true); c.director.push({ anim: 'think' }); break;
    case 'wait': c.add(el('div', 'mark', m.label)); c.director.push({ anim: 'coffee', label: m.label }); break;
    case 'mark': c.add(el('div', 'mark', m.text)); break;
    case 'delta': c.delta(m.text); return;
    case 'text': c.text(m.text); break;
    case 'action': {
      const a = m.action, d = el('span'), [verb, ...rest] = a.label.split(' '), what = rest.join(' ');
      d.append(el('b', '', verb), ' ', a.path ? button(what, 'link', () => post({ t: 'file', path: a.path! })) : what);
      if (a.missing) { const s = el('span', 'missing', 'sin animación'); s.title = `Puedes pedir una animación para: ${a.screen.title}`; d.append(s); }
      const li = c.step(`run${a.helper ? ' helper' : ''}`, d); c.rows.set(a.id, li);
      if (a.screen.lines.length) {
        const box = el('details'), body = el('div', 'code'), diff = a.screen.app === 'editor' || a.screen.app === 'folder';
        code(a.screen.lines, body); box.open = diff || a.anim === 'plan';
        box.append(el('summary', '', diff ? 'Cambio' : a.anim === 'terminal' ? 'Comando y salida' : 'Detalle'), body); li.append(box);
      }
      if (!a.helper && a.anim !== 'ask') c.director.push({ anim: a.anim, screen: a.screen, label: a.label });
      break;
    }
    case 'end': {
      const li = c.rows.get(m.id); c.rows.delete(m.id);
      if (li) {
        const stick = c === here && atEnd();
        li.classList.remove('run'); li.classList.add(m.ok ? 'ok' : 'bad');
        if (m.summary) li.querySelector('.head')!.after(el('div', 'sum', m.summary));
        // La salida solo aporta si dice más que el resumen.
        if (m.output && m.output !== m.summary) {
          let box = li.querySelector('details');
          if (!box) { box = el('details'); box.append(el('summary', '', 'Resultado')); li.append(box); }
          box.append(el('div', 'code out', m.output));
        }
        if (stick) toEnd();
      }
      if (!m.ok && !m.denied && !li?.classList.contains('helper')) c.director.push({ anim: 'fail', label: m.summary });
      break;
    }
    case 'ask': askCard(c, m.ask); c.director.interrupt({ anim: 'ask' }); chime(660, 660); break;
    case 'unask': c.asks.get(m.id)?.remove(); c.asks.delete(m.id); if (!c.asks.size) c.director.resume(performance.now()); break;
    case 'done': {
      c.working(false);
      for (const li of c.rows.values()) li.classList.remove('run'); c.rows.clear();
      if (m.status === 'ok') { chime(784, 988, 1319); c.director.push({ anim: 'send', screen: mailScreen(m.text, 'Para: tú') }, { anim: 'success' }, { anim: 'idle' }); }
      else if (m.status === 'stopped') { c.add(el('div', 'mark', m.text === 'Me detuve.' ? 'Detenido' : m.text)); c.director.clear(); c.director.push({ anim: 'idle' }); }
      else {
        const d = el('div'), btns = el('div', 'btns'); d.append(m.text);
        if (m.login) btns.append(button('Iniciar sesión', '', () => post({ t: 'login', worker: workerOf(c).id })));
        if (m.limit) btns.append(button('Continuar', 'alt', () => post({ t: 'continue', key: c.row.key })));
        if (btns.childNodes.length) d.append(btns);
        c.step('bad', d); c.director.push({ anim: 'fail', label: firstLine(m.text) }, { anim: 'idle' });
      }
      break;
    }
    case 'history': {
      c.director.clear(); c.director.push({ anim: 'idle' }); c.working(false); c.clear(); c.asks.clear(); c.askBox.replaceChildren();
      // Reconstruye la conversación sin repetir animaciones ni sonidos.
      const stage = c.director; c.director = new Director(); replaying = true;
      if (m.more) { const d = el('div', 'more'); d.append(button('Mostrar mensajes anteriores', 'alt', () => post({ t: 'all', key: c.row.key }))); c.add(d); }
      for (const e of m.log) on(c, e);
      replaying = false; c.director = stage; c.working(false);
      for (const li of c.rows.values()) li.classList.remove('run'); c.rows.clear();
      c.unread = false; c.draft = m.draft; c.top = undefined;
      if (c === here) { text.value = c.draft; grow(); toEnd(); paint(); }
      break;
    }
  }
  if (replaying) return;
  if (m.t === 'done' && c !== here) c.unread = m.status === 'ok';
  if (c === here) { buttons(); c.tick(); }
  if (c === here && m.t === 'mode') $<HTMLSelectElement>('mode').value = c.mode;
  if (!['text', 'action', 'end', 'mark'].includes(m.t)) strip();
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
    case 'config': sound = m.sound; break;
    case 'demo': staff(false); demo = { list: Object.keys(ACTS) as Anim[], since: performance.now() }; break;
    case 'office': {
      workers = m.workers;
      const old = new Map(chats); chats.clear();
      for (const r of m.chats) { const c = old.get(r.key) ?? new Chat(r); c.row = r; chats.set(r.key, c); }
      const next = chats.get(m.active)!;
      if (next !== here) { enter(next); if (!$('staff').hidden) staff(false); } else strip();
      duty();
      if (!$('staff').hidden && !editing) roster();
      break;
    }
    case 'sessions': past = m.rows; listPast(); break;
  }
}
window.addEventListener('message', e => onOffice(e.data));

// ───────── Controles ─────────
const text = $<HTMLTextAreaElement>('text');
const grow = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 2}px`; };
text.oninput = () => { grow(); buttons(); if (here) post({ t: 'draft', key: here.row.key, text: text.value }); };
text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>('composer').requestSubmit(); } };
$('composer').onsubmit = e => { e.preventDefault(); const v = text.value.trim(); if (!v || !here) return; text.value = ''; grow(); buttons(); post({ t: 'draft', key: here.row.key, text: '' }); post({ t: 'send', key: here.row.key, text: v }); };
$('stop').onclick = () => here && post({ t: 'stop', key: here.row.key });
$('new').onclick = () => post({ t: 'newchat' });
$('meter').onclick = () => staff(!!$('staff').hidden);
$('duty').onclick = () => staff(!!$('staff').hidden);
$('mode').onchange = e => here && post({ t: 'mode', key: here.row.key, mode: (e.target as HTMLSelectElement).value as Mode });
$('past').onclick = () => history(!!$('history').hidden);
$('find').oninput = listPast;
$('down').onclick = toEnd;
document.addEventListener('pointerdown', e => { if (!$('history').hidden && !(e.target as HTMLElement).closest('#history, #past')) history(false); });
new ResizeObserver(() => { const stick = atEnd(); document.body.style.setProperty('--foot', `${$('composer').offsetHeight + $('asks').offsetHeight + 12}px`); if (stick) toEnd(); }).observe($('composer'));
new ResizeObserver(() => document.body.style.setProperty('--foot', `${$('composer').offsetHeight + $('asks').offsetHeight + 12}px`)).observe($('asks'));

// Tamaño de la oficina
const scene = document.querySelector<HTMLElement>('.scene')!, split = $('split');
const resize = (px?: number) => {
  if (px === undefined) document.body.style.removeProperty('--scene');
  else document.body.style.setProperty('--scene', `${Math.round(Math.max(90, Math.min(innerHeight * 0.7, px)))}px`);
  api.setState({ ...api.getState(), scene: px });
};
resize(api.getState()?.scene);
split.onpointerdown = e => { split.setPointerCapture(e.pointerId); const y = e.clientY, h = scene.offsetHeight; split.onpointermove = v => resize(h + v.clientY - y); };
split.onpointerup = split.onpointercancel = () => { split.onpointermove = null; };
split.ondblclick = () => resize();
split.onkeydown = e => { const d = e.key === 'ArrowUp' ? -20 : e.key === 'ArrowDown' ? 20 : 0; if (d) { e.preventDefault(); resize(scene.offsetHeight + d); } };
document.addEventListener('keydown', e => {
  const n = e.altKey && !e.ctrlKey && !e.metaKey ? /^Digit([1-9])$/.exec(e.code) : null;
  const c = n ? [...chats.values()][Number(n[1]) - 1] : undefined;
  if (c) { e.preventDefault(); post({ t: 'focus', key: c.row.key }); }
  else if (e.key !== 'Escape') return;
  else if (!$('history').hidden) { history(false); $('past').focus(); }
  else if (!$('staff').hidden) staff(false);
  else if (here?.busy && document.activeElement === text) post({ t: 'stop', key: here.row.key });
});
requestAnimationFrame(frame);
post({ t: 'ready' });
