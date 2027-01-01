import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toEvents, userText } from '../src/transcript.ts';
import { Session, type SessionDeps } from '../src/session.ts';
import { currentAccount, sessionAccount } from '../src/account.ts';
import { cleanWorker } from '../src/look.ts';
import type { ToView } from '../src/protocol.ts';

const tickle = () => new Promise(r => setTimeout(r, 15));
const init = { type: 'system', subtype: 'init', session_id: 's1', permissionMode: 'default' };
const say = (...content: any[]) => ({ type: 'assistant', parent_tool_use_id: null, message: { content } });
const use = (name: string, input: any, id = 't1') => ({ type: 'tool_use', id, name, input });
const res = (id: string, content: string, is_error = false) => ({ type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
const ok = (result: string) => ({ type: 'result', subtype: 'success', is_error: false, result });

function rig(script: (text: string, o: any, run: number) => AsyncGenerator<any>, over: Partial<SessionDeps> = {}) {
  const out: ToView[] = []; const runs: any[] = [];
  const s = new Session({
    cwd: '/p', claudePath: () => '/bin/claude', exists: () => false, currentAccount: () => undefined, sessionAccount: async () => undefined,
    emit: m => out.push(m),
    query: ({ prompt, options }: any) => {
      const n = runs.push(options); let stop: any;
      const g: any = (async function* () { for await (const u of prompt) yield* script(u.message.content, options, n); })();
      g.close = () => {}; g.interrupt = async () => stop?.(); g.setPermissionMode = async () => {};
      return g;
    }, ...over,
  });
  return { s, out, runs, kinds: () => out.map(m => m.t), last: (t: ToView['t']) => out.filter(m => m.t === t).at(-1) as any };
}

test('mensaje completo: comentario, acción, resultado y respuesta', async () => {
  const r = rig(async function* () {
    yield init; yield say({ type: 'text', text: 'Voy' }); yield say(use('Bash', { command: 'ls' })); yield res('t1', 'a\nb'); yield say({ type: 'text', text: 'Listo' }); yield ok('Listo');
  });
  await r.s.send('hola'); await tickle();
  assert.deepEqual(r.kinds(), ['user', 'think', 'text', 'action', 'end', 'text', 'done']);
  assert.equal(r.last('done').text, 'Listo'); assert.equal(r.s.id, 's1');
  await r.s.send('otra'); await tickle();
  assert.equal(r.runs.length, 1, 'reutiliza el mismo proceso');
});

test('permiso: permitir, siempre y rechazar', async () => {
  const got: any[] = []; const sug = [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }] }];
  const r = rig(async function* (_t, o) {
    yield say(use('Bash', { command: 'npm test' }));
    got.push(await o.canUseTool('Bash', { command: 'npm test' }, { signal: new AbortController().signal, toolUseID: 't1', suggestions: sug }));
    yield res('t1', 'x', got.at(-1).behavior === 'deny'); yield ok('fin');
  });
  const go = async (a: any) => { await r.s.send('x'); await tickle(); r.s.answer(r.last('ask').ask.id, a); await tickle(); };
  await go({ allow: true }); assert.equal(got[0].updatedPermissions, undefined);
  assert.equal(r.last('ask').ask.always, 'Permitir siempre: Bash(npm test:*)');
  await go({ allow: true, always: true }); assert.deepEqual(got[1].updatedPermissions, sug);
  await go({ allow: false, feedback: 'usa pnpm' }); assert.match(got[2].message, /usa pnpm/); assert.equal(r.last('end').denied, true);
});

test('preguntas: devuelve las respuestas', async () => {
  let got: any; const input = { questions: [{ question: '¿Color?', header: 'C', multiSelect: false, options: [] }] };
  const r = rig(async function* (_t, o) { got = await o.canUseTool('AskUserQuestion', input, { signal: new AbortController().signal, toolUseID: 't' }); yield ok('ok'); });
  await r.s.send('x'); await tickle(); r.s.answer(r.last('ask').ask.id, { allow: true, answers: { '¿Color?': 'azul' } }); await tickle();
  assert.equal(got.updatedInput.answers['¿Color?'], 'azul');
});

test('otra cuenta: nada se envía hasta aceptar', async () => {
  const sent: string[] = [];
  const r = rig(async function* (t) { sent.push(t); yield init; yield ok('ok'); }, { currentAccount: () => 'B', sessionAccount: async () => 'A' });
  r.s.reset('s1');
  const no = r.s.send('secreto'); await tickle(); assert.equal(r.last('ask').ask.kind, 'account'); assert.equal(r.runs.length, 0);
  r.s.answer(r.last('ask').ask.id, { allow: false }); await no; assert.deepEqual(sent, []); assert.equal(r.last('done').status, 'stopped');
  const yes = r.s.send('vale'); await tickle(); r.s.answer(r.last('ask').ask.id, { allow: true }); await yes; await tickle();
  assert.deepEqual(sent, ['vale']); assert.ok('allow-account-switch' in r.runs[0].extraArgs); assert.equal(r.runs[0].resume, 's1');
});

test('otra cuenta: cambiar de chat mientras pregunta cancela el envío', async () => {
  const r = rig(async function* () { yield ok('ok'); }, { currentAccount: () => 'B', sessionAccount: async () => 'A' });
  r.s.reset('s1'); const p = r.s.send('x'); await tickle(); r.s.reset('s2'); await p; await tickle();
  assert.equal(r.runs.length, 0); assert.equal(r.last('done'), undefined);
});

test('otra cuenta: también si el aviso viene de Claude Code', async () => {
  const sent: string[] = [];
  const r = rig(async function* (t, o) {
    if (!('allow-account-switch' in o.extraArgs)) { o.stderr('This session was started with X, and this run would send its history using Y'); throw new Error('exit 1'); }
    sent.push(t); yield ok('ok');
  });
  r.s.reset('s1'); await r.s.send('hola'); await tickle();
  assert.equal(r.last('ask').ask.kind, 'account'); r.s.answer(r.last('ask').ask.id, { allow: true }); await tickle();
  assert.deepEqual(sent, ['hola']); assert.equal(r.last('done').status, 'ok');
});

test('sin Claude Code y sin sesión iniciada: errores claros', async () => {
  const a = rig(async function* () {}, { claudePath: () => undefined }); await a.s.send('x'); assert.match(a.last('done').text, /claudePath/);
  const b = rig(async function* () { yield { type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login' }; });
  await b.s.send('x'); await tickle(); assert.equal(b.last('done').login, true);
});

test('respuesta en vivo; un comando sin mensaje también se ve', async () => {
  const d = (text: string, parent: string | null = null) => ({ type: 'stream_event', parent_tool_use_id: parent, event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
  const r = rig(async function* (t) { if (t === 'a') { yield d('Ho'); yield d('x', 'ayudante'); yield d('la'); yield say({ type: 'text', text: 'Hola' }); yield ok('Hola'); } else yield ok('Contexto: 10%'); });
  await r.s.send('a'); await tickle(); assert.deepEqual(r.kinds(), ['user', 'think', 'delta', 'delta', 'text', 'done']);
  await r.s.send('/context'); await tickle(); assert.equal(r.last('text').text, 'Contexto: 10%');
});
test('historial: conversación completa sin mensajes internos', () => {
  const u = (content: any, extra = {}) => ({ type: 'user', message: { content }, ...extra }), a = (...content: any[]) => ({ type: 'assistant', message: { content } });
  const e = toEvents([
    u('hola'), a({ type: 'thinking', thinking: '' }, { type: 'text', text: 'Miro' }, use('Bash', { command: 'ls' })), u([{ type: 'tool_result', tool_use_id: 't1', content: 'a\nb' }]), a({ type: 'text', text: 'Listo' }),
    u('<artifact-content-authored-by-others/>\nThe summarized conversation included…'), u('<task-notification>x</task-notification>'), u('aviso', { origin: { kind: 'task-notification' } }), u([{ type: 'text', text: '[Request interrupted by user]' }]),
    u([{ type: 'image' }, { type: 'text', text: '<ide_opened_file>x.ts</ide_opened_file>mira' }]),
  ], '/p');
  assert.deepEqual(e.map(x => x.t), ['user', 'text', 'action', 'end', 'text', 'mark', 'mark', 'user']);
  assert.deepEqual(toEvents([u('hola', { timestamp: '2027-01-01T10:00:00.000Z' })], '/p'), [{ t: 'user', text: 'hola', images: undefined, at: Date.UTC(2027, 0, 1, 10) }]);
  assert.deepEqual(e.at(-1), { t: 'user', text: 'mira', images: 1 }); assert.equal((e[3] as any).output, 'a\nb');
});
test('texto del usuario: respeta HTML y muestra los comandos', () => {
  assert.equal(userText('<div>hola</div> arregla esto'), '<div>hola</div> arregla esto');
  assert.equal(userText('<command-name>/compact</command-name><command-args>corto</command-args>'), '/compact corto'); assert.equal(userText('<local-command-stdout>x</local-command-stdout>'), '');
});

test('cuentas: lee la última de la transcripción y la actual', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'po-')); const dir = path.join(home, '.claude/projects/-p'); fs.mkdirSync(dir, { recursive: true });
  const row = (a: string) => JSON.stringify({ type: 'attachment', attachment: { accountUuid: a, organizationUuid: 'o' } });
  fs.writeFileSync(path.join(dir, 's1.jsonl'), [row('A'), '{"x":1}', row('B'), '{"accountUuid" roto'].join('\n'));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'B', organizationUuid: 'o' } }));
  assert.equal(await sessionAccount('s1', {}, home), 'B/o'); assert.equal(currentAccount({}, home), 'B/o');
  assert.equal(await sessionAccount('nada', {}, home), undefined); fs.rmSync(home, { recursive: true });
});

test('repetir estado: ocupado y preguntas pendientes', async () => {
  const r = rig(async function* (_t, o) { yield init; await o.canUseTool('Bash', { command: 'x' }, { signal: new AbortController().signal, toolUseID: 't' }); yield ok('ok'); });
  await r.s.send('x'); await tickle(); r.out.length = 0; r.s.replay();
  assert.deepEqual(r.kinds(), ['mode', 'setup', 'cache', 'think', 'ask']); assert.equal(r.s.busy, true);
});
test('personajes: datos dañados se reparan', () => {
  const w = cleanWorker({ id: '../x', name: '  ', own: 1, look: { skin: 'url(x)', style: 'zzz' } });
  assert.equal(w.id, 'x'); assert.equal(w.name, 'Sin nombre'); assert.equal(w.look.skin, '#f2b48c'); assert.equal(w.look.style, 'short');
  assert.equal('own' in cleanWorker({ id: 'a', own: true }), false);
});
test('límite del plan: avisa del uso y marca el chat como cortado', async () => {
  const seen: any[] = [];
  const r = rig(async function* (t) {
    yield { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } };
    if (t === 'a') { yield { ...say({ type: 'text', text: 'Límite' }), error: 'rate_limit' }; yield { type: 'result', subtype: 'success', is_error: true, result: 'You hit your limit' }; } else yield { type: 'result', subtype: 'success', is_error: true, result: 'otro fallo' };
  }, { onLimits: i => seen.push(i) });
  await r.s.send('a'); await tickle(); assert.equal(r.last('done').limit, true); assert.equal(seen.length, 1);
  await r.s.send('b'); await tickle(); assert.equal(r.last('done').limit, false);
});

test('adjuntos y contexto del editor; un comando va sin contexto', async () => {
  const got: any[] = []; const r = rig(async function* (c) { got.push(c); yield ok('x'); });
  await r.s.send('mira', [{ media: 'image/png', data: 'AA' }], '<ide_opened_file>a.ts</ide_opened_file>'); await tickle();
  assert.deepEqual(got[0].map((b: any) => b.type), ['image', 'text', 'text']); assert.equal(got[0][2].text, 'mira');
  const { at, ...first } = r.out[0] as any; assert.deepEqual(first, { t: 'user', text: 'mira', images: 1 }); assert.ok(Math.abs(Date.now() - at) < 5000);
  await r.s.send('/compact', [], 'nota'); await tickle(); assert.equal(got[1], '/compact');
});
test('modelo y esfuerzo: al empezar y en marcha; si falla, vuelve al anterior', async () => {
  const calls: any[] = []; let bad = false;
  const r = rig(async function* () { yield { ...init, model: 'm-1' }; yield ok('x'); });
  const q0 = (r.s as any).d.query; (r.s as any).d.query = (p: any) => Object.assign(q0(p), { setModel: async (m: any) => { if (bad) throw 1; calls.push(['m', m]); }, applyFlagSettings: async (f: any) => { calls.push(f); } });
  await r.s.setSetup({ model: 'opus', effort: 'low' }); assert.equal(calls.length, 0);
  await r.s.send('a'); await tickle(); assert.equal(r.runs[0].model, 'opus'); assert.equal(r.runs[0].effort, 'low'); assert.equal(r.last('setup').running, 'm-1');
  await r.s.setSetup({ model: 'haiku' }); assert.deepEqual(calls, [['m', 'haiku'], { effortLevel: null }]);
  bad = true; await r.s.setSetup({ model: 'zzz' }); assert.equal(r.s.setup.model, 'haiku');
});

function phone(over: any = {}, deps: Partial<SessionDeps> = {}) {
  const calls: any[] = [], feed: any[] = []; let wake: any;
  const out: ToView[] = [];
  const s = new Session({ cwd: '/p', claudePath: () => '/c', exists: () => false, currentAccount: () => undefined, sessionAccount: async () => undefined, emit: m => out.push(m),
    query: ({ options }: any) => {
      const g: any = (async function* () { for (;;) { while (feed.length) { const m = feed.shift(); if (m === 'fin') throw new Error('exit 1'); yield m; } await new Promise(r => { wake = r; }); } })();
      g.close = () => {}; g.options = options; g.enableRemoteControl = over.enable ?? (async (on: boolean, name?: string) => { calls.push([on, name]); return on ? { session_url: 'https://claude.ai/code/x' } : undefined; });
      return g;
    }, ...deps });
  return { s, out, calls, push: async (...m: any[]) => { feed.push(...m); wake?.(); await tickle(); }, state: () => (out.filter(m => m.t === 'remote').at(-1) as any)?.remote, of: (t: string) => out.filter(m => m.t === t) as any[] };
}
const typed = (text: string, uuid: string, more = {}) => ({ type: 'user', uuid, isReplay: true, parent_tool_use_id: null, message: { role: 'user', content: text }, ...more });

test('control remoto: se activa sin enviar nada, muestra lo escrito fuera y se desactiva', async () => {
  const p = phone(); await p.s.setRemote(true, 'Mi chat'); await tickle();
  assert.deepEqual(p.calls, [[true, 'Mi chat']]); assert.deepEqual(p.state(), { state: 'on', url: 'https://claude.ai/code/x' });
  await p.push(typed('desde el móvil', 'u1'), typed('desde el móvil', 'u1'), typed('<task-notification>x</task-notification>', 'u2'), typed('otro', 'u3', { origin: { kind: 'peer' } }));
  assert.deepEqual(p.of('user').map(m => [m.text, m.remote]), [['desde el móvil', true]]); assert.equal(p.s.busy, true);
  await p.s.setRemote(false); assert.equal(p.state().state, 'off'); assert.deepEqual(p.calls.at(-1), [false, undefined]);
});

test('control remoto: el mensaje propio no se repite', async () => {
  let id = ''; const p = phone({}, {}); await p.s.setRemote(true);
  const live = (p.s as any).live, push = live.inbox.push.bind(live.inbox); live.inbox.push = (c: any, u: string) => { id = u; push(c, u); };
  await p.s.send('hola'); await p.push(typed('hola', id)); assert.equal(p.of('user').length, 1);
});

test('control remoto: corte, reconexión, pérdida y cierre', async () => {
  const p = phone(); await p.s.setRemote(true); const st = (state: string, detail?: string) => p.push({ type: 'system', subtype: 'bridge_state', state, detail });
  await st('reconnecting'); assert.equal(p.state().state, 'retry'); await st('connected'); assert.equal(p.state().state, 'on');
  await st('failed', 'adiós'); assert.match(p.state().error, /adiós/); assert.equal(p.of('mark').at(-1).text, 'Se perdió el control remoto');
  await p.s.setRemote(true); p.s.reset(); assert.equal(p.state().state, 'off');
});

test('control remoto: sin sesión se explica, y cancelar mientras conecta lo corta', async () => {
  const p = phone({ enable: async () => { throw new Error('/login'); } }); await p.s.setRemote(true); assert.equal(p.state().login, true);
  let go: any; const seen: boolean[] = []; const q = phone({ enable: (on: boolean) => { seen.push(on); return on ? new Promise(r => { go = r; }) : Promise.resolve(); } });
  const w = q.s.setRemote(true); await tickle(); await q.s.setRemote(false); assert.equal(q.state().state, 'off');
  go({ session_url: 'https://claude.ai/code/x' }); await w; assert.deepEqual(seen, [true, false]); assert.equal(q.state().state, 'off');
});

test('control remoto: con otra cuenta pregunta antes de compartir el historial', async () => {
  const p = phone({}, { currentAccount: () => 'B', sessionAccount: async () => 'A' }); p.s.reset('s1');
  const no = p.s.setRemote(true); await tickle(); assert.equal(p.calls.length, 0); p.s.answer(p.of('ask').at(-1).ask.id, { allow: false }); await no; assert.equal(p.state().state, 'off'); assert.equal(p.calls.length, 0);
  const yes = p.s.setRemote(true); await tickle(); p.s.answer(p.of('ask').at(-1).ask.id, { allow: true }); await yes; assert.equal(p.state().state, 'on');
});

test('un permiso respondido desde otro dispositivo no figura como rechazado', async () => {
  const c = new AbortController(); let got: any;
  const r = rig(async function* (_t, o) { yield say(use('Bash', { command: 'ls' })); got = await o.canUseTool('Bash', { command: 'ls' }, { signal: c.signal, toolUseID: 't1' }); yield res('t1', 'a'); yield ok('fin'); });
  await r.s.send('x'); await tickle(); c.abort(); await tickle();
  assert.equal(got.behavior, 'deny'); assert.ok(!r.last('end').denied); assert.equal(r.last('end').ok, true); assert.equal(r.last('unask').id, r.last('ask').ask.id);
});
