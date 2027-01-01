import test from 'node:test';
import assert from 'node:assert/strict';
import { findFiles, ideNote, mention } from '../src/files.ts';
import { userText } from '../src/transcript.ts';
import { Breaks, BREAKS } from '../src/webview/breaks.ts';

test('archivos: primero los que empiezan así', () => {
  assert.deepEqual(findFiles(['src/login.ts', 'src/blog/login/index.ts', 'x/mylogin.ts', 'z.md'], 'LOGIN'), ['src/login.ts', 'x/mylogin.ts', 'src/blog/login/index.ts']);
  assert.equal(mention('a b/c.ts'), '@"a b/c.ts"'); assert.equal(mention('c.ts'), '@c.ts');
});
test('el contexto del editor no aparece luego como texto tuyo', () => {
  assert.equal(userText(`${ideNote({ file: 'a.ts', from: 1, to: 2, text: 'x\ny' })}\nhola`), 'hola'); assert.equal(userText(`${ideNote({ file: 'a.ts' })}\nhola`), 'hola');
});
test('descansos: los 12 sin repetir, alternando con ratos sentado', () => {
  const b = new Breaks(), seen: string[] = []; let last: unknown;
  for (let n = 1; seen.length < 12; n += 500) { const s = b.next(n); if (s && s !== last) seen.push(s.anim); last = s; }
  assert.deepEqual([...seen].sort(), [...BREAKS].sort());
  b.stop(); assert.equal(b.next(1e9), undefined);
});
