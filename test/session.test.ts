import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toEvents, userText } from '../src/transcript.ts';
import { Session, type SessionDeps } from '../src/session.ts';
import { accountEnv, currentAccount, prepareAccount, removeAccount, sessionAccount } from '../src/account.ts';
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
  assert.deepEqual(sent, ['vale']); assert.deepEqual(r.runs[0].extraArgs, { 'allow-account-switch': null }); assert.equal(r.runs[0].resume, 's1');
});

test('otra cuenta: cambiar de chat mientras pregunta cancela el envío', async () => {
  const r = rig(async function* () { yield ok('ok'); }, { currentAccount: () => 'B', sessionAccount: async () => 'A' });
  r.s.reset('s1'); const p = r.s.send('x'); await tickle(); r.s.reset('s2'); await p; await tickle();
  assert.equal(r.runs.length, 0); assert.equal(r.last('done'), undefined);
});

test('otra cuenta: también si el aviso viene de Claude Code', async () => {
  const sent: string[] = [];
  const r = rig(async function* (t, o) {
    if (!o.extraArgs) { o.stderr('This session was started with X, and this run would send its history using Y'); throw new Error('exit 1'); }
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

test('cambio de turno: pregunta aunque no se conozcan las cuentas, y solo una vez', async () => {
  const sent: string[] = [];
  const r = rig(async function* (t) { sent.push(t); yield init; yield ok('ok'); });
  await r.s.send('uno'); await tickle(); r.s.handOver(); assert.equal(r.s.id, 's1');
  const p = r.s.send('dos'); await tickle(); assert.equal(r.last('ask').ask.kind, 'account'); assert.deepEqual(sent, ['uno']);
  r.s.answer(r.last('ask').ask.id, { allow: true }); await p; await tickle();
  await r.s.send('tres'); await tickle(); assert.deepEqual(sent, ['uno', 'dos', 'tres']); assert.equal(r.out.filter(m => m.t === 'ask').length, 1);
});
test('cambio de turno: rechazar deja la pregunta pendiente para el próximo envío', async () => {
  const r = rig(async function* () { yield init; yield ok('ok'); });
  await r.s.send('uno'); await tickle(); r.s.handOver();
  for (let i = 0; i < 2; i++) { const p = r.s.send('dos'); await tickle(); r.s.answer(r.last('ask').ask.id, { allow: false }); await p; }
  assert.equal(r.out.filter(m => m.t === 'ask').length, 2); assert.equal(r.runs.length, 1);
});
test('repetir estado: ocupado y preguntas pendientes', async () => {
  const r = rig(async function* (_t, o) { yield init; await o.canUseTool('Bash', { command: 'x' }, { signal: new AbortController().signal, toolUseID: 't' }); yield ok('ok'); });
  await r.s.send('x'); await tickle(); r.out.length = 0; r.s.replay();
  assert.deepEqual(r.kinds(), ['mode', 'setup', 'cache', 'think', 'ask']); assert.equal(r.s.busy, true);
});
test('cuentas propias: aisladas, con historial común que sobrevive al borrarlas', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'po-')), main = path.join(root, 'main'), dir = path.join(root, 'acc/a');
  fs.mkdirSync(path.join(main, 'projects/p'), { recursive: true }); fs.mkdirSync(path.join(main, 'skills')); fs.writeFileSync(path.join(main, 'projects/p/s.jsonl'), 'x'); fs.writeFileSync(path.join(main, 'CLAUDE.md'), 'yo');
  prepareAccount(dir, main); prepareAccount(dir, main);
  assert.equal(fs.readFileSync(path.join(dir, 'projects/p/s.jsonl'), 'utf8'), 'x'); fs.writeFileSync(path.join(dir, '.claude.json'), '{}');
  const e = accountEnv(dir, { ANTHROPIC_API_KEY: 'k', PATH: '/b' }); assert.deepEqual(e, { CLAUDE_CONFIG_DIR: dir, PATH: '/b' });
  removeAccount(dir); assert.equal(fs.existsSync(dir), false);
  assert.equal(fs.readFileSync(path.join(main, 'projects/p/s.jsonl'), 'utf8'), 'x'); assert.equal(fs.readFileSync(path.join(main, 'CLAUDE.md'), 'utf8'), 'yo'); fs.rmSync(root, { recursive: true });
});
test('personajes: datos dañados se reparan', () => {
  const w = cleanWorker({ id: '../x', name: '  ', own: 1, look: { skin: 'url(x)', style: 'zzz' } });
  assert.equal(w.id, 'x'); assert.equal(w.name, 'Sin nombre'); assert.equal(w.look.skin, '#f2b48c'); assert.equal(w.look.style, 'short');
  assert.equal(cleanWorker({ id: 'main', own: true }).own, false);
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
