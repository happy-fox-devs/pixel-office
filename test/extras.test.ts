import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheFrom, savedCache } from '../src/cache.ts';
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

test('caché: duración según la respuesta; la lectura la renueva', () => {
  const w = cacheFrom({ cache_creation_input_tokens: 10, cache_read_input_tokens: 5, cache_creation: { ephemeral_1h_input_tokens: 10 } }, 0)!;
  assert.deepEqual(w, { until: 3600e3, ttl: 3600e3, tokens: 15 });
  assert.equal(cacheFrom({ cache_read_input_tokens: 15 }, 1000, w)!.until, 3601e3);
  assert.equal(cacheFrom({ cache_creation_input_tokens: 1, cache_creation: { ephemeral_5m_input_tokens: 1 } }, 0)!.until, 300e3);
  assert.equal(cacheFrom({ input_tokens: 3 }, 9, w), w); assert.equal(cacheFrom(undefined, 9), undefined);
  const row = (timestamp: string, parent: string | null = null) => ({ type: 'assistant', timestamp, parent_tool_use_id: parent, message: { usage: { cache_creation_input_tokens: 1, cache_creation: { ephemeral_1h_input_tokens: 1 } } } });
  assert.equal(savedCache([row('2027-01-01T00:00:00Z'), row('2027-01-01T05:00:00Z', 'ayudante')])!.until, Date.parse('2027-01-01T01:00:00Z'));
});
