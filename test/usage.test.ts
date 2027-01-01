import test from 'node:test';
import assert from 'node:assert/strict';
import { exhausted, fromEvent, fromReport, pctNow } from '../src/usage.ts';
const now = Date.parse('2027-01-01T12:00:00Z'), iso = (h: number) => new Date(now + h * 36e5).toISOString(), sec = (h: number) => now / 1000 + h * 3600;

test('informe: porcentajes, modelos y uso extra', () => {
  const u = fromReport({ rate_limits: { five_hour: { utilization: 42, resets_at: iso(2) }, seven_day: { utilization: 18, resets_at: iso(50) }, seven_day_opus: null, model_scoped: [{ display_name: 'Fable', utilization: 7, resets_at: null }], extra_usage: { is_enabled: true, utilization: 100 } } }, now)!;
  assert.equal(u.five!.pct, 42); assert.equal(u.week!.resets, now + 50 * 36e5); assert.deepEqual(u.models!.map(m => m.name), ['Fable']); assert.equal(u.extra, false);
  assert.equal(fromReport({ rate_limits: null }, now), undefined); assert.equal(fromReport({ rate_limits: { five_hour: { utilization: null } } }, now), undefined);
});
test('aviso real de Claude Code: fracciones y segundos', () => {
  const u = fromEvent({ status: 'allowed', resetsAt: sec(3), rateLimitType: 'five_hour', overageStatus: 'rejected', unifiedWindows: { five_hour: { utilization: 0.25, resetsAt: sec(3), status: 'allowed' }, seven_day: { utilization: 0.5, resetsAt: sec(90), status: 'allowed' } } }, undefined, now)!;
  assert.equal(u.five!.pct, 25); assert.equal(u.week!.pct, 50); assert.equal(u.extra, false); assert.equal(exhausted(u, now), undefined);
});
test('límite rechazado: agotado hasta que se renueva', () => {
  const u = fromEvent({ status: 'rejected', resetsAt: sec(1), rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 0.99, resetsAt: sec(1) } } }, undefined, now)!;
  assert.deepEqual(exhausted(u, now), { why: 'five', until: now + 36e5 }); assert.equal(exhausted(u, now + 36e5 + 1), undefined); assert.equal(pctNow(u.five, now + 36e5 + 1), 0);
});
test('la semana agotada manda sobre las 5 horas', () => {
  assert.equal(exhausted({ five: { pct: 100, resets: now + 1 }, week: { pct: 100, resets: now + 9 }, at: now }, now)!.until, now + 9);
});
test('el límite de un solo modelo no cierra la oficina; avisos vacíos conservan lo anterior', () => {
  const prev = { five: { pct: 10 }, at: 1 };
  assert.equal(exhausted(fromEvent({ status: 'rejected', rateLimitType: 'seven_day_opus', resetsAt: sec(9) }, prev, now), now), undefined);
  assert.equal(fromEvent({ status: 'allowed' }, prev, now)!.five!.pct, 10); assert.equal(fromEvent({ status: 'allowed' }, undefined, now), undefined);
});
