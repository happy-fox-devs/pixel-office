import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheFrom, savedCache } from '../src/cache.ts';
import { findFiles, ideNote, mention } from '../src/files.ts';
import { userText } from '../src/transcript.ts';
import { Breaks, BREAKS, NEARBY, ODDS, Remote } from '../src/webview/breaks.ts';

test('archivos: primero los que empiezan así', () => {
  assert.deepEqual(findFiles(['src/login.ts', 'src/blog/login/index.ts', 'x/mylogin.ts', 'z.md'], 'LOGIN'), ['src/login.ts', 'x/mylogin.ts', 'src/blog/login/index.ts']);
  assert.equal(mention('a b/c.ts'), '@"a b/c.ts"'); assert.equal(mention('c.ts'), '@c.ts');
});
test('el contexto del editor no aparece luego como texto tuyo', () => {
  assert.equal(userText(`${ideNote({ file: 'a.ts', from: 1, to: 2, text: 'x\ny' })}\nhola`), 'hola'); assert.equal(userText(`${ideNote({ file: 'a.ts' })}\nhola`), 'hola');
});
test('descansos: reparte el tiempo y respeta los porcentajes', () => {
  assert.equal(Object.values(ODDS).reduce((a, b) => a + b), 100);
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const run = (rest: number, skip: any[] = []) => {
    const b = new Breaks(rnd, skip), seen: string[] = []; b.rest = rest; let last: unknown, off = 0, still = 0, worst = 0; const N = 1600000;
    for (let n = 1; n <= N; n++) { const s = b.next(n * 500); if (s) { off++; still = 0; } else worst = Math.max(worst, ++still); if (s && s !== last) seen.push(s.anim); last = s; }
    return { seen, off: off / N, worst: worst / 2, share: (k: string) => (100 * seen.filter(x => x === k).length) / seen.length };
  };
  const r = run(12);
  assert.equal(BREAKS.length, 20);
  assert.ok(r.off > 0.08 && r.off < 0.17, `descansa ${r.off}`); assert.ok(r.worst < 200, `quieto ${r.worst} s`);
  for (const k of BREAKS) assert.ok(Math.abs(r.share(k) - ODDS[k]) < 3, `${k}: ${r.share(k)}`);
  assert.ok(r.seen.every((x, i) => x !== r.seen[i - 1] && x !== r.seen[i - 2]));
  const half = run(50).off; assert.ok(half > 0.42 && half < 0.58, `la mitad: ${half}`);
  assert.equal(run(0).off, 0); assert.ok(run(100).off > 0.99); assert.ok(!run(50, NEARBY).seen.includes('park'));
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

test('acción larga: descansa con el móvil, le avisa y vuelve', () => {
  const r = new Remote(), run = { running: true, stalled: true };
  assert.equal(r.step(1, { running: true, stalled: false }), undefined);
  const a = r.step(100, run)!; assert.equal(a.phone, 'run');
  const d = r.step(200, { running: false, stalled: false })!; assert.equal(d.phone, 'done'); assert.equal(d.shot, a.shot);
  assert.equal(r.step(1500, run)!.phone, 'done'); assert.equal(r.step(2000, { running: false, stalled: false }), undefined);
  r.step(3000, run); assert.equal(r.step(3100, { running: true, stalled: false }), undefined, 'acción nueva: vuelve sin aviso');
  assert.equal(r.step(3200, { running: false, stalled: false }), undefined, 'ya estaba en su sitio');
  const t = { running: false, stalled: true, thinking: true };
  assert.equal(r.step(4000, { ...t, thinking: false }), undefined); assert.equal(r.step(4100, t)!.phone, 'run', 'lleva mucho pensando');
  assert.equal(r.step(4200, { running: true, stalled: false }), undefined, 'hay algo nuevo: vuelve sin aviso');
});
