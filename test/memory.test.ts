import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe as look, summarize } from '../src/actions.ts';
import { gapsIn, hasMemory, memoryAnswer, memoryCommand, memoryNote, memoryState } from '../src/memory.ts';
import { Session } from '../src/session.ts';
import type { ToView } from '../src/protocol.ts';

const CLI = 'node "C:/Users/ana/agent-recall/bin/recall.js"';
const hook = (event: string, text: string) => memoryNote(event, JSON.stringify(event === 'Stop' ? { systemMessage: text } : { hookSpecificOutput: { hookEventName: event, additionalContext: text } }));

test('memoria: se detecta solo si está instalada, con su recuento y lo pendiente', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'memo-')), put = (f: string, s: string) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  try {
    assert.equal(hasMemory(dir), false); assert.equal(memoryState(dir), undefined);
    put('.recall/nodes/gotcha-precios.md', ''); put('.recall/nodes/decision-orm.md', '');
    assert.deepEqual(memoryState(dir), { count: 2, types: ['decision', 'gotcha'], pending: 0, hooks: false });
    put('.recall/index.json', JSON.stringify({ nodes: [{ t: 'gotcha' }, { t: 'decision', inv: true }] }));
    put('.recall/local/pending.jsonl', '{"file":"a.js"}\n{"file":"a.js"}\nroto\n{"file":"b.js"}\n');
    put('.claude/settings.json', JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node "C:/x/adapters/claude/hooks/recall.js"' }] }] } }));
    assert.deepEqual(memoryState(dir), { count: 1, types: ['gotcha'], pending: 2, hooks: true });
  } finally { fs.rmSync(dir, { recursive: true }); }
});

test('memoria: entiende lo que dicen sus hooks y calla con los de otros', () => {
  const r = hook('UserPromptSubmit', "recall: 2 possibly relevant memories from this project's store. Titles are complete facts — open a file only if you need the reasoning.\n- [convention] Usamos Drizzle, no Prisma — .recall/nodes/convention-orm.md (9 tok)\n- [gotcha ⚠stale] Precios — en centavos — .recall/nodes/gotcha-p.md (13 tok)")!;
  assert.equal(r.label, 'Consultó 2 recuerdos');
  assert.deepEqual(r.items[1], { type: 'Trampa', stale: true, title: 'Precios — en centavos', path: '.recall/nodes/gotcha-p.md' });
  assert.equal(hook('SessionStart', 'recall: 1 memories available (1 project). Relevant')!.label, 'Memoria lista: 1 recuerdo');
  const n = hook('Stop', 'recall: 7 file(s) edited without an audit:\n  src/a.js\n  src/b.js\n  … and 5 more\nRun /audit to review them')!;
  assert.equal(n.label, '7 archivos sin auditar'); assert.deepEqual(n.items.map(i => i.path), ['src/a.js', 'src/b.js']);
  assert.equal(hook('UserPromptSubmit', 'otra cosa'), undefined); assert.equal(memoryNote('Stop', ''), undefined); assert.equal(memoryNote('Stop', 'no es json'), undefined);
});

test('memoria: reconoce sus comandos, archivos y agentes; sin ella todo sigue igual', () => {
  const see = (tool: string, input: any, on = true) => { const a = look(tool, input, '1', '/p', () => false, on); return [a.anim, a.label]; };
  assert.deepEqual(see('Bash', { command: `${CLI} query "qué \\"ORM\\" usamos" --k 5` }), ['recall', 'Consultando la memoria: «qué "ORM" usamos»']);
  assert.deepEqual(see('Bash', { command: `cd /p && ${CLI} write --type gotcha \\\n  --title "Precios en centavos" --stdin-body <<'E'\nx\nE` }), ['remember', 'Guardando en la memoria: «Precios en centavos»']);
  assert.equal(see('PowerShell', { command: `${CLI} verify` })[0], 'tidy'); assert.equal(see('Bash', { command: 'recall pending --json' })[0], 'pile');
  assert.equal(memoryCommand('git log && echo recall query'), undefined); assert.equal(memoryCommand('npm run recall-query'), undefined);
  assert.deepEqual(see('Agent', { subagent_type: 'recall-auditor', description: 'Módulo de clientes' }), ['audit', 'Enviando a auditar: Módulo de clientes']);
  assert.equal(see('Agent', { subagent_type: 'Explore', description: 'x' })[0], 'phone');
  assert.equal(see('Read', { file_path: '/p/.recall/nodes/gotcha-p.md' })[0], 'recall'); assert.equal(see('Read', { file_path: '/p/src/a.js' })[0], 'search');
  assert.equal(see('Bash', { command: `${CLI} verify` }, false)[0], 'terminal'); assert.equal(see('Agent', { subagent_type: 'recall-auditor' }, false)[0], 'phone');
});

const say = (parent: string | null, ...content: any[]) => ({ type: 'assistant', parent_tool_use_id: parent, message: { model: 'claude-haiku-5-5', content } });
const result = (parent: string | null, id: string, content: string, is_error = false) => ({ type: 'user', parent_tool_use_id: parent, message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
async function run(script: any[]) {
  const out: ToView[] = [], seen: any[] = [], stopped: string[] = [];
  const s = new Session({ cwd: '/p', claudePath: () => '/c', exists: () => false, memory: () => true, currentAccount: () => undefined, sessionAccount: async () => undefined, emit: m => out.push(m),
    query: (({ prompt, options }: any) => { seen.push(options); const g: any = (async function* () { for await (const _ of prompt) yield* script; })(); g.close = () => {}; g.stopTask = async (t: string) => { stopped.push(t); }; return g; }) as any });
  await s.send('hola'); await new Promise(r => setTimeout(r, 15));
  return { s, out, options: seen[0], stopped, helpers: out.flatMap(m => (m.t === 'helper' ? [m.helper] : [])) };
}
const call = (id: string, input: any) => ({ type: 'tool_use', id, name: 'Agent', input });
const started = (id: string, more = {}) => ({ type: 'system', subtype: 'task_started', task_id: `k-${id}`, tool_use_id: id, description: 'Revisar', subagent_type: 'recall-auditor', is_backgrounded: false, task_type: 'local_agent', prompt: 'Audita', ...more });
const ended = (id: string, status = 'completed') => ({ type: 'system', subtype: 'task_notification', task_id: `k-${id}`, tool_use_id: id, status, usage: { total_tokens: 900 } });
const end = { type: 'result', subtype: 'success', is_error: false, result: 'Listo' };

test('ayudante: lo suyo va a su oficina y no se mezcla con el chat', async () => {
  const r = await run([say(null, call('a', { subagent_type: 'recall-auditor', description: 'Revisar', prompt: 'Audita' })), started('a'),
    say('a', { type: 'text', text: 'Miro' }, { type: 'tool_use', id: 'x', name: 'Read', input: { file_path: '/p/a.js' } }), result('a', 'x', 'uno'), ended('a'), result(null, 'a', 'informe'), end]);
  assert.equal(r.options.forwardSubagentText, true); assert.equal(r.options.includeHookEvents, true);
  assert.deepEqual(r.out.filter(m => m.t === 'action').map((m: any) => m.action.tool), ['Agent']);
  assert.deepEqual(r.out.flatMap(m => (m.t === 'in' ? [`${m.id}:${m.m.t}`] : [])), ['a:text', 'a:action', 'a:end']);
  const h = r.helpers.at(-1)!; assert.deepEqual([h.kind, h.status, h.tokens, h.model], ['auditor', 'ok', 900, 'claude-haiku-5-5']);
  assert.deepEqual(r.out.filter(m => m.t === 'text').map((m: any) => m.text), ['Listo']);
});

test('ayudante: en segundo plano sigue tras la respuesta, se puede detener y conoce a quien lo llamó', async () => {
  const r = await run([say(null, call('a', {}), call('b', {})), started('a', { is_backgrounded: true }), started('b'), started('c', { parent_task_id: 'k-a', is_backgrounded: true }), end, say('a', { type: 'text', text: 'sigo' })]);
  const last = (id: string) => r.helpers.filter(h => h.id === id).at(-1)!;
  assert.equal(last('a').status, 'work'); assert.equal(last('b').status, 'stopped'); assert.equal(last('c').parent, 'a');
  assert.equal(r.s.busy, false, 'no mantiene ocupado al principal');
  await r.s.stopHelper('a'); await r.s.stopHelper('b'); assert.deepEqual(r.stopped, ['k-a']);
  r.s.dispose(); assert.equal(r.helpers.length && r.out.flatMap(m => (m.t === 'helper' ? [m.helper] : [])).filter(h => h.id === 'a').at(-1)!.status, 'stopped');
});

const entry = (id: string, p: string, done = 'pendiente') => `### ${id} · ${p} · Título de ${id}\n- **Dónde surge:** \`a.js\`\n- **Resolución:** ${done}\n`;
test('gaps: se cuentan por prioridad y se entiende qué cambió', () => {
  const file = `# Gaps\n    ### GAP-000 · P2 · ejemplo\n## Abiertos\n${entry('GAP-001', 'P0')}${entry('CRM-GAP-7', 'P2')}${entry('LP-3', 'P2')}### GAP-9 mal escrito\n## Cerrados\n${entry('GAP-002', 'P1', 'commit x')}\n## Cerrados con mejoras pendientes\n${entry('GAP-003', 'P3', 'parcial')}`;
  assert.deepEqual(gapsIn(file), { open: [1, 0, 2, 0], later: 1 }); assert.deepEqual(gapsIn(file.replaceAll('\n', '\r\n')), gapsIn(file));
  const see = (tool: string, input: any, on = true) => { const a = look(tool, { file_path: '/p/docs/GAPS.md', ...input }, '1', '/p', () => true, on); return [a.anim, a.label]; };
  assert.deepEqual(see('Edit', { old_string: '## Abiertos', new_string: `## Abiertos\n${entry('GAP-004', 'P1')}` }), ['gap', 'Anotando el gap GAP-004: Título de GAP-004']);
  assert.deepEqual(see('Edit', { old_string: '- **Resolución:** pendiente', new_string: '- **Resolución:** commit abc' }), ['gapdone', 'Cerrando gaps']);
  assert.deepEqual(see('Edit', { old_string: entry('GAP-001', 'P0'), new_string: entry('GAP-001', 'P0', 'commit abc') }), ['gapdone', 'Cerrando el gap GAP-001: Título de GAP-001']);
  assert.deepEqual(see('Edit', { old_string: entry('GAP-001', 'P0'), new_string: '' }), ['gap', 'Actualizando los gaps']);
  assert.deepEqual(see('Read', {}), ['gapcheck', 'Leyendo los gaps']); assert.equal(see('Read', {}, false)[0], 'search');
  const cli = (c: string) => look('Bash', { command: `${CLI} gaps${c}` }, '1', '/p', () => false, true); assert.deepEqual([cli('').anim, cli(' --next-id').label, cli(' --init').anim], ['gapcheck', 'Buscando el número del próximo gap', 'gap']);
});
test('gaps: los avisos al empezar y al terminar', () => {
  assert.equal(hook('SessionStart', 'gaps: 2 open (P1 1, P3 1) in docs/GAPS.md.')!.label, 'Memoria lista: 2 gaps abiertos (P1 1, P3 1)');
  assert.equal(hook('SessionStart', 'recall: 3 memories available (3 project). X\n\n⚠ docs/GAPS.md has 1 format problem(s) — `x gaps` lists them.')!.label, 'Memoria lista: 3 recuerdos · docs/GAPS.md tiene 1 error de formato');
  assert.equal(hook('SessionStart', '⚠ docs/GAPS.md is missing — create it')!.label, 'Memoria lista: falta docs/GAPS.md'); assert.equal(hook('SessionStart', '⚠ 4 file(s) edited since the last audit.'), undefined);
  const n = hook('Stop', 'recall: 3 file(s) edited without an audit:\n  a.js\nRun /audit to review them and capture what was learned.\nNo docs/ or README edits among them — if behaviour changed')!; assert.equal(n.label, '3 archivos sin auditar · la documentación no se tocó'); assert.equal(n.items.length, 1);
});
test('gaps: encontrar errores de formato no es un fallo, salvo que falle otra cosa', () => {
  const say = (text: string, c = `${CLI} gaps`) => memoryAnswer('Bash', { command: c }, text), out = 'Exit code 1\ndocs/GAPS.md: 1 open (P1 1) · 0 closed\nproblems:\n  line 3: mal\n  line 9: mal';
  assert.equal(say(out), '2 errores de formato'); assert.equal(say('Exit code 1\ndocs/GAPS.md does not exist — run: recall gaps --init'), 'Falta docs/GAPS.md');
  assert.equal(say(`${out}\nnpm ERR! falló`), undefined); assert.equal(say('Exit code 1\ndocs/GAPS.md: 0 open\nformat ok'), undefined); assert.equal(say(out, 'cat x'), undefined);
});

test('memoria: pedir aprobación no es un fallo', async () => {
  const r = await run([say(null, { type: 'tool_use', id: 'w', name: 'Bash', input: { command: `${CLI} write --type decision --title "X"` } }), result(null, 'w', 'Exit code 3\nneeds approval: decision memories', true), end]);
  const e = r.out.find(m => m.t === 'end') as any; assert.equal(e.ok, true); assert.equal(e.summary, 'Falta tu aprobación');
});

test('segundo plano: avisa al terminar, sea comando o ayudante', async () => {
  assert.equal(summarize('Bash', {}, 'Command running in background with ID: x. Output…', true), 'En segundo plano');
  const sys = (subtype: string, x: any) => ({ type: 'system', subtype, ...x }), list = (...t: any[]) => sys('background_tasks_changed', { tasks: t }), a = { task_id: 'a', description: 'npm test' }, b = { task_id: 'b', description: 'Revisar' };
  const { out: r } = await run([list(a), list(a, b, { task_id: 'z', description: 'vigía', ambient: true }), end,
    sys('task_notification', { task_id: 'otra', status: 'completed' }), sys('task_notification', { task_id: 'b', status: 'failed' }), list(a), sys('task_notification', { task_id: 'a', status: 'completed' }), list()]);
  assert.deepEqual(r.filter((m: any) => m.t === 'news'), [{ t: 'news', ok: false, text: 'Falló «Revisar»' }, { t: 'news', ok: true, text: 'Terminó «npm test»' }]);
  assert.deepEqual(r.filter((m: any) => m.t === 'back').map((m: any) => m.names), [['npm test'], ['npm test', 'Revisar'], ['npm test'], []]);
});

test('segundo plano: comandos y vigilantes se listan, se leen y se detienen', async () => {
  const sys = (subtype: string, x: any) => ({ type: 'system', subtype, ...x }), tool = (id: string, name: string, input: any) => ({ type: 'tool_use', id, name, input });
  const list = (...ids: string[]) => sys('background_tasks_changed', { tasks: ids.map(i => ({ task_id: i, description: `tarea ${i}`, task_type: i === 'g' ? 'local_agent' : 'local_bash' })) });
  const r = await run([say(null, tool('u1', 'Bash', { command: 'npm run dev' }), tool('u2', 'Monitor', { command: 'tail -f x' })), sys('task_started', { task_id: 'a', tool_use_id: 'u1', task_type: 'local_bash', description: 'x' }), list('a', 'g'),
    list('a', 'b', 'g'), sys('task_started', { task_id: 'b', tool_use_id: 'u2', task_type: 'local_bash', description: 'y' }), sys('task_notification', { task_id: 'a', status: 'failed' }), list('b'), end]);
  const jobs = () => (r.out.filter(m => m.t === 'back').at(-1) as any).jobs.map((j: any) => [j.id, j.kind, j.command, j.status]);
  assert.deepEqual(jobs(), [['a', 'command', 'npm run dev', 'bad'], ['b', 'watch', 'tail -f x', 'work']]);
  assert.deepEqual(r.out.filter(m => m.t === 'news'), [{ t: 'news', ok: false, text: 'Falló «tarea a»' }]);
  await r.s.stopJob('a'); await r.s.stopJob('b'); assert.deepEqual(r.stopped, ['b']);
  await r.s.output('b'); await r.s.output('nadie'); assert.deepEqual(r.out.filter(m => m.t === 'output'), [{ t: 'output', id: 'b' }], 'sin lector, lo dice');
  r.s.dispose(); assert.equal((r.out.filter(m => m.t === 'back').at(-1) as any).jobs[1].status, 'stopped');
});

test('segundo plano: un ayudante trae el informe en persona', async () => {
  const r = await run([say(null, call('a', {})), started('a', { is_backgrounded: true }), { type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'k-a', task_type: 'local_agent', description: 'Revisar' }] }, end, ended('a')]);
  assert.deepEqual(r.out.filter(m => m.t === 'news'), [{ t: 'news', ok: true, text: 'Terminó «Revisar»', helper: true }]);
});
