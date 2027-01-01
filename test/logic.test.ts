import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, shortPath, summarize } from '../src/actions.ts';
import { Director } from '../src/webview/director.ts';
import { locateClaude, type Env } from '../src/locate.ts';

test('editar muestra el cambio real', () => {
  const a = describe('Edit', { file_path: '/p/src/login.ts', old_string: 'a', new_string: 'b\nc' }, '1', '/p');
  assert.equal(a.anim, 'edit'); assert.equal(a.label, 'Editando src/login.ts');
  assert.deepEqual(a.screen.lines.map(l => l.k + l.t), ['-a', '+b', '+c']);
});
test('crear usa la carpeta; si el archivo existe, el editor', () => {
  const i = { file_path: '/p/n.ts', content: 'x' };
  assert.equal(describe('Write', i, '1', '/p').anim, 'create');
  assert.equal(describe('Write', i, '1', '/p', () => true).anim, 'edit');
});
test('crear archivos desde la terminal', () => {
  const b = (command: string) => describe('Bash', { command }, '1', '/p');
  assert.equal(b("cat > test.js <<'E'\nx\nE").anim, 'create'); assert.equal(b("cat > test.js <<'E'\nx\nE").label, 'Creando test.js desde la terminal');
  assert.equal(b('touch a.txt').anim, 'create'); assert.equal(b('cat a.txt').anim, 'terminal'); assert.equal(b('touch a && rm b').anim, 'terminal');
});
test('herramienta sin animación queda marcada', () => {
  for (const t of ['mcp__Gmail__send', 'Nueva', 'constructor']) {
    const a = describe(t, {}, '1', '/p'); assert.equal(a.anim, 'generic'); assert.equal(a.missing, true);
  }
});
test('entradas incompletas no rompen nada', () => {
  for (const t of ['Read', 'Edit', 'MultiEdit', 'Write', 'Bash', 'WebFetch', 'TodoWrite', 'Agent', 'Skill']) describe(t, {}, '1', '/p');
  describe('Read', undefined as any, '1', '/p');
});
test('rutas cortas', () => {
  assert.equal(shortPath('/p/a/b', '/p'), 'a/b'); assert.equal(shortPath('/otro/b', '/p'), '/otro/b');
  assert.equal(shortPath('C:\\p\\a\\b.ts', 'C:\\p'), 'a\\b.ts'); assert.equal(shortPath('D:\\x', 'C:\\p'), 'D:\\x');
});
test('resúmenes', () => {
  assert.equal(summarize('Bash', {}, 'Exit code 2\nls: no existe', false), 'ls: no existe');
  assert.equal(summarize('Bash', {}, 'Exit code 1\nfile:///x.js:2\n  throw\nTypeError: no es función\n at x', false), 'TypeError: no es función');
  assert.equal(summarize('Bash', {}, 'uno\n\x1b[32mTests: 3 ok\x1b[0m\n', true), 'Tests: 3 ok');
  assert.equal(summarize('Edit', { old_string: 'a', new_string: 'b\nc' }, '', true), '+2 −1');
});

test('director: respeta la duración mínima', () => {
  const d = new Director(); d.push({ anim: 'mail' }, { anim: 'readmail' });
  assert.equal(d.tick(0).anim, 'mail'); assert.equal(d.tick(500).anim, 'mail'); assert.equal(d.tick(1300).anim, 'readmail');
});
test('director: una avalancha no lo deja atrás ni pierde el final', () => {
  const d = new Director(); d.push({ anim: 'mail' }); d.tick(0);
  for (let i = 0; i < 50; i++) d.push({ anim: i % 2 ? 'edit' : 'search' });
  d.push({ anim: 'send' }, { anim: 'success' }, { anim: 'idle' });
  const seen: string[] = []; let t = 0;
  for (; t < 9000; t += 50) { const a = d.tick(t).anim; if (seen.at(-1) !== a) seen.push(a); }
  assert.deepEqual(seen.slice(-3), ['send', 'success', 'idle']); assert.equal(d.pending, 0);
});
test('director: la pregunta interrumpe y luego continúa', () => {
  const d = new Director(); d.push({ anim: 'edit' }); d.tick(5000);
  d.interrupt({ anim: 'ask' }); assert.equal(d.tick(5001).anim, 'ask');
  d.resume(9000); assert.equal(d.tick(9001).anim, 'edit');
});

const env = (platform: NodeJS.Platform, home: string, PATH: string, files: string[]): Env =>
  ({ platform, home, env: { PATH }, isFile: f => files.includes(f), realpath: f => f });
test('localizar claude', () => {
  assert.equal(locateClaude('', undefined, env('linux', '/h', '/a:/b', ['/b/claude'])), '/b/claude');
  assert.equal(locateClaude('', undefined, env('darwin', '/h', '', ['/h/.local/bin/claude'])), '/h/.local/bin/claude');
  assert.equal(locateClaude('', '/ext', env('linux', '/h', '', ['/ext/resources/native-binary/claude'])), '/ext/resources/native-binary/claude');
  assert.equal(locateClaude('/mal', undefined, env('linux', '/h', '/b', ['/b/claude'])), undefined);
  const exe = 'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe';
  assert.equal(locateClaude('', undefined, env('win32', 'C:\\h', 'C:\\npm', ['C:\\npm\\claude.cmd', exe])), exe);
});
