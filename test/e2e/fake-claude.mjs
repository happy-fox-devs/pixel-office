// Un Claude Code de mentira: habla el mismo protocolo, pero no usa red, cuenta ni gasta uso.
import readline from 'node:readline';
const say = m => process.stdout.write(JSON.stringify({ session_id: '11111111-1111-4111-8111-111111111111', uuid: crypto.randomUUID(), parent_tool_use_id: null, ...m }) + '\n');
// Poco después de conectar llega un mensaje escrito en el móvil.
const fromPhone = () => setTimeout(() => { say({ type: 'user', isReplay: true, message: { role: 'user', content: 'hola desde el móvil' } }); text('Recibido en el equipo'); done('ok'); }, 700);
const sys = (subtype, more = {}) => say({ type: 'system', subtype, ...more });
const use = (id, name, input) => say({ type: 'assistant', message: { id: `m-${id}`, role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'tool_use', id, name, input }], usage: {} } });
const did = (id, content) => say({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
const text = t => say({ type: 'assistant', message: { id: `m-${t.length}`, role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: t }], usage: {} } });
const done = result => say({ type: 'result', subtype: 'success', is_error: false, result, usage: {}, modelUsage: {} });
const wait = ms => new Promise(r => setTimeout(r, ms));
const pending = new Map();
const ask = (tool_name, input, tool_use_id) => new Promise(r => { const request_id = crypto.randomUUID(); pending.set(request_id, r); say({ type: 'control_request', request_id, request: { subtype: 'can_use_tool', tool_name, input, tool_use_id } }); });
const ANSWERS = {
  remote_control: { session_url: 'https://claude.ai/code/session_prueba' },
  initialize: { commands: [{ name: 'compact', description: 'Resumir', argumentHint: '' }], models: [{ value: 'default', displayName: 'Haiku', description: '' }], account: {}, output_style: 'default', available_output_styles: [] },
  get_task_output: { output: 'caso 1 ok\ncaso 2 ok\n', total_bytes: 20, truncated: false },
};
async function turn() {
  sys('init', { model: 'claude-haiku-5-5', permissionMode: 'default', tools: [], slash_commands: [], mcp_servers: [], cwd: process.cwd() });
  use('a', 'Read', { file_path: 'hola.txt' }); await wait(600); did('a', 'hola');
  const input = { command: 'npm test' }, ok = await ask('Bash', input, 'b');
  use('b', 'Bash', input); await wait(300); did('b', ok.behavior === 'allow' ? 'permitido' : 'rechazado');
  use('c', 'Bash', { command: 'npm run watch', run_in_background: true });
  const task = { task_id: 'bg1', task_type: 'local_bash', description: 'Vigilar cambios' };
  sys('task_started', { ...task, tool_use_id: 'c', is_backgrounded: true }); sys('background_tasks_changed', { tasks: [task] });
  did('c', 'Command running in background with ID: bg1'); text(`Respuesta de prueba: ${ok.behavior}`); done('ok');
  await wait(6000);
  sys('task_notification', { task_id: 'bg1', status: 'completed', output_file: '', summary: '' }); sys('background_tasks_changed', { tasks: [] });
}
readline.createInterface({ input: process.stdin }).on('line', l => {
  const m = JSON.parse(l);
  if (m.request?.subtype === 'remote_control' && m.request.enabled) fromPhone();
  if (m.type === 'control_request') say({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: ANSWERS[m.request.subtype] ?? {} } });
  else if (m.type === 'control_response') { pending.get(m.response.request_id)?.(m.response.response); pending.delete(m.response.request_id); }
  else if (m.type === 'user') void turn();
}).on('close', () => process.exit(0));
