import MarkdownIt from 'markdown-it';
import type { Ask, Answer, Anim, Mail, Screen, ToHost, ToView } from '../protocol.ts';
import { Director, type Shot } from './director.ts';
import { ACTS, Office } from './office.ts';

declare function acquireVsCodeApi(): { postMessage(m: ToHost): void };
const api = acquireVsCodeApi();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
/** Crea un elemento; el texto siempre entra como texto, nunca como HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
const button = (text: string, cls: string, run: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
// html:false escapa cualquier etiqueta que venga en la respuesta; las imágenes externas no se cargan.
const md = new MarkdownIt({ html: false, linkify: true }).disable('image');

// ───────── Escena ─────────
const director = new Director();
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
function present(s: Shot) {
  shown = s;
  $('caption').textContent = s.label ?? CAPTION[s.anim];
  const on = !!s.screen?.lines.length;
  if (on) { $('mtitle').textContent = s.screen!.title; code(s.screen!.lines, $('mbody')); $('mbody').className = 'code'; }
  // El monitor conserva lo último que mostró mientras piensa, para que el panel no salte.
  if (on || s.anim === 'idle' || s.anim === 'ask') $('monitor').hidden = !on;
}
function frame(now: number) {
  requestAnimationFrame(frame);
  if (now - lastFrame < 62) return; // ~15 fps: aire retro y poca CPU
  lastFrame = now;
  let shot: Shot;
  if (demo) {
    const i = Math.floor((now - demo.since) / 2600);
    if (i >= demo.list.length) { demo = undefined; shot = director.tick(now); }
    else shot = shown?.anim === demo.list[i] ? shown : { anim: demo.list[i], label: `${i + 1}/${demo.list.length} · ${CAPTION[demo.list[i]] || 'Esperando'}` };
  } else shot = director.tick(now);
  if (shot !== shown) present(shot);
  office.draw(shot, now);
}
requestAnimationFrame(frame);

// ───────── Sonido ─────────
let sound = true, audio: AudioContext | undefined;
function chime(...notes: number[]) {
  if (!sound) return;
  try {
    audio ??= new AudioContext();
    notes.forEach((f, i) => { const o = audio!.createOscillator(), g = audio!.createGain(), t = audio!.currentTime + i * 0.09; o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13); o.connect(g).connect(audio!.destination); o.start(t); o.stop(t + 0.14); });
  } catch { /* sin audio disponible */ }
}

// ───────── Bitácora ─────────
const log = $('log'), main = document.querySelector('main')!;
const rows = new Map<string, HTMLLIElement>();
function entry(icon: string, cls: string, content: string | HTMLElement): HTMLLIElement {
  log.querySelector('.empty')?.remove();
  const li = el('li', cls); li.dataset.i = icon;
  const d = el('div'); d.append(content); li.append(d);
  const stick = main.scrollHeight - main.scrollTop - main.clientHeight < 40;
  log.append(li);
  while (log.childElementCount > 500) log.firstElementChild!.remove();
  if (stick && !log.hidden) main.scrollTop = main.scrollHeight;
  return li;
}
function emptyLog() { rows.clear(); log.replaceChildren(el('li', 'empty', 'Tu oficina está lista. Escribe un correo y mira cómo se trabaja en él.')); }

// ───────── Bandeja ─────────
let mails: Mail[] = [], unread = 0;
function show(tab: 'log' | 'mail') {
  for (const t of ['log', 'mail']) { $(t).hidden = t !== tab; $(`tab-${t}`).setAttribute('aria-selected', String(t === tab)); }
  if (tab === 'mail') { unread = 0; main.scrollTop = 0; } else main.scrollTop = main.scrollHeight;
  $('unread').hidden = !unread; $('unread').textContent = String(unread);
}
function renderMails() {
  const box = $('mails');
  box.replaceChildren();
  if (!mails.length) box.append(el('div', 'empty', 'Aquí llegarán las respuestas.'));
  [...mails].reverse().forEach((m, i) => {
    const d = el('details', m.from), s = el('summary'), body = el('div', 'letter');
    s.append(el('b', '', m.from === 'me' ? 'Tú' : 'Claude'), m.text.replace(/[#*`>_]/g, '').slice(0, 120));
    d.append(s, body);
    const fill = () => { if (!body.childNodes.length) body.innerHTML = md.render(m.text); };
    d.ontoggle = () => d.open && fill();
    if (i === 0) { d.open = true; fill(); }
    box.append(d);
  });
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
const asks = new Map<string, HTMLElement>();
function askCard(a: Ask) {
  const card = el('div', 'ask'), btns = el('div', 'btns');
  const reply = (answer: Answer) => api.postMessage({ t: 'answer', id: a.id, answer });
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
    card.append(el('h3', '', '¿Continúo este chat con otra cuenta?'), el('p', '', a.detail), btns);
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
  asks.set(a.id, card); $('asks').append(card);
}

// ───────── Mensajes de la extensión ─────────
function setBusy(b: boolean) { $('stop').hidden = !b; }
const mailScreen = (text: string, title: string): Screen => ({ app: 'mail', title, lines: text.split('\n').slice(0, 5).map(t => ({ k: ' ', t })) });
const firstLine = (s: string) => s.split('\n').find(x => x.trim())?.replace(/[#*`]/g, '').trim().slice(0, 160) ?? '';

function on(m: ToView) {
  if (m.t !== 'sessions' && m.t !== 'config' && m.t !== 'mode' && m.t !== 'demo') demo = undefined;
  switch (m.t) {
    case 'config': sound = m.sound; break;
    case 'mode': $<HTMLSelectElement>('mode').value = m.mode; break;
    case 'user':
      setBusy(true); show('log'); entry('✉', 'me', m.text.length > 400 ? m.text.slice(0, 400) + '…' : m.text);
      mails.push({ from: 'me', text: m.text }); renderMails(); chime(880, 1175);
      director.push({ anim: 'mail', screen: mailScreen(m.text, 'Correo nuevo') }, { anim: 'readmail', screen: mailScreen(m.text, 'De: tú') });
      break;
    case 'think': setBusy(true); director.push({ anim: 'think' }); break;
    case 'wait': entry('☕', 'note', m.label); director.push({ anim: 'coffee', label: m.label }); break;
    case 'note': entry('“', 'note', m.text); break;
    case 'action': {
      const a = m.action, d = el('div');
      d.append(a.path ? button(a.label, 'link', () => api.postMessage({ t: 'file', path: a.path! })) : a.label);
      if (a.missing) { const s = el('span', 'missing', `sin animación: ${a.screen.title}`); s.title = 'Puedes pedir una animación para esta acción'; d.append(s); }
      rows.set(a.id, entry('…', a.helper ? 'helper' : '', d));
      if (!a.helper && a.anim !== 'ask') director.push({ anim: a.anim, screen: a.screen, label: a.label });
      break;
    }
    case 'end': {
      const li = rows.get(m.id); rows.delete(m.id);
      if (li) { li.classList.add(m.ok ? 'ok' : 'bad'); li.dataset.i = m.ok ? '✓' : m.denied ? '⊘' : '✗'; if (m.summary) li.append(el('small', '', m.summary)); }
      if (!m.ok && !m.denied && !li?.classList.contains('helper')) director.push({ anim: 'fail', label: m.summary, screen: { app: 'terminal', title: 'Error', lines: [{ k: '-', t: m.summary }] } });
      break;
    }
    case 'ask': askCard(m.ask); director.interrupt({ anim: 'ask' }); chime(660, 660); break;
    case 'unask': asks.get(m.id)?.remove(); asks.delete(m.id); if (!asks.size) director.resume(performance.now()); break;
    case 'done': {
      setBusy(false);
      for (const li of rows.values()) li.dataset.i = '–'; rows.clear();
      if (m.status === 'ok') {
        entry('✉', 'ok', button(`Respuesta: ${firstLine(m.text) || 'terminado'}`, 'link', () => show('mail')));
        mails.push({ from: 'claude', text: m.text || 'Terminado.' }); renderMails(); show('mail'); chime(784, 988, 1319);
        director.push({ anim: 'send', screen: mailScreen(m.text, 'Para: tú') }, { anim: 'success' }, { anim: 'idle' });
      } else if (m.status === 'stopped') { entry('■', 'note', m.text); director.clear(); director.push({ anim: 'idle' }); }
      else {
        const d = el('div'); d.append(m.text); if (m.login) d.append(el('br'), button('Iniciar sesión', '', () => api.postMessage({ t: 'login' })));
        entry('✗', 'bad', d); show('log'); director.push({ anim: 'fail', label: firstLine(m.text) }, { anim: 'idle' });
      }
      break;
    }
    case 'history':
      setBusy(false); director.clear(); director.push({ anim: 'idle' }); emptyLog(); mails = m.mails; renderMails(); show(mails.length ? 'mail' : 'log');
      break;
    case 'sessions': $('sessions').replaceChildren(...(m.rows.length ? m.rows.map(r => { const b = button('', 'row', () => { if (r.id !== m.current) api.postMessage({ t: 'open', id: r.id }); }); b.append(el('span', '', r.title), el('time', '', ago(r.when))); b.title = r.title; if (r.id === m.current) b.setAttribute('aria-current', 'true'); return b; }) : [el('div', 'empty', 'No hay chats en esta carpeta.')])); break;
    case 'demo': demo = { list: Object.keys(ACTS) as Anim[], since: performance.now() }; break;
  }
}
window.addEventListener('message', e => on(e.data));

// ───────── Controles ─────────
const text = $<HTMLTextAreaElement>('text');
const grow = () => { text.style.height = 'auto'; text.style.height = `${text.scrollHeight + 2}px`; };
text.oninput = grow;
text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $<HTMLFormElement>('composer').requestSubmit(); } };
$('composer').onsubmit = e => { e.preventDefault(); const v = text.value.trim(); if (!v) return; text.value = ''; grow(); api.postMessage({ t: 'send', text: v }); };
$('stop').onclick = () => api.postMessage({ t: 'stop' });
$('new').onclick = () => api.postMessage({ t: 'new' });
$('mode').onchange = e => api.postMessage({ t: 'mode', mode: (e.target as HTMLSelectElement).value as any });
$('tab-log').onclick = () => show('log');
$('tab-mail').onclick = () => { show('mail'); api.postMessage({ t: 'sessions' }); };
emptyLog(); renderMails();
api.postMessage({ t: 'ready' });
