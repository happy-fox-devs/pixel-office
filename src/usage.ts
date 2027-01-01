/** Porcentaje usado (0-100) y cuándo se renueva (ms). */
export interface Window { pct: number; resets?: number }
export interface Usage { five?: Window; week?: Window; models?: (Window & { name: string })[]; /** Puede seguir con uso extra al agotarse el plan. */ extra?: boolean; at: number }

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const clamp = (v: number) => Math.max(0, Math.min(100, v));
const ms = (v: unknown) => { const t = typeof v === 'number' ? v * 1000 : typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : undefined; };

/** Respuesta de `get_usage`: porcentajes 0-100 y fechas ISO. */
export function fromReport(r: any, now: number): Usage | undefined {
  const l = r?.rate_limits;
  if (!l) return;
  const win = (w: any): Window | undefined => { const p = num(w?.utilization); return p === undefined ? undefined : { pct: clamp(p), resets: ms(w.resets_at) }; };
  const named = [['Opus', l.seven_day_opus], ['Sonnet', l.seven_day_sonnet], ...(Array.isArray(l.model_scoped) ? l.model_scoped.map((m: any) => [String(m?.display_name ?? 'Modelo'), m]) : [])] as [string, any][];
  const models = new Map<string, Window & { name: string }>();
  for (const [name, w] of named) { const v = win(w); if (v) models.set(name, { name, ...v }); }
  const five = win(l.five_hour), week = win(l.seven_day), x = l.extra_usage;
  if (!five && !week) return;
  return { five, week, models: [...models.values()], extra: !!x?.is_enabled && (num(x.utilization) ?? 0) < 100, at: now };
}

/** Aviso que acompaña a cada respuesta: fracciones 0-1 y segundos. */
export function fromEvent(info: any, prev: Usage | undefined, now: number): Usage | undefined {
  if (!info) return prev;
  const next: Usage = { ...prev, at: now };
  const set = (type: string, u: unknown, resets: unknown, status: unknown) => {
    const k = type === 'five_hour' ? 'five' : type === 'seven_day' ? 'week' : undefined, p = num(u);
    if (!k) return;
    const pct = status === 'rejected' ? 100 : p === undefined ? undefined : clamp(p * 100);
    if (pct !== undefined) next[k] = { pct, resets: ms(resets) ?? next[k]?.resets };
  };
  const all = info.unifiedWindows ?? {};
  for (const t of ['five_hour', 'seven_day']) if (all[t]) set(t, all[t].utilization, all[t].resetsAt, all[t].status);
  // El estado general manda: un límite rechazado está agotado aunque el porcentaje redondee por debajo.
  if (info.rateLimitType && (!all[info.rateLimitType] || info.status === 'rejected')) set(info.rateLimitType, info.utilization, info.resetsAt, info.status);
  if (info.isUsingOverage || info.overageInUse) next.extra = true;
  else if (info.overageStatus) next.extra = info.overageStatus !== 'rejected';
  return next.five || next.week ? next : prev;
}

/** Porcentaje ahora: al pasar la hora de renovación, la ventana está vacía. */
export const pctNow = (w: Window | undefined, now: number) => (!w ? undefined : w.resets !== undefined && w.resets <= now ? 0 : w.pct);

/** Si el plan está agotado: cuál límite y hasta cuándo. */
export function exhausted(u: Usage | undefined, now: number): { why: 'five' | 'week'; until?: number } | undefined {
  const full = (w?: Window) => (pctNow(w, now) ?? 0) >= 100;
  // La semana manda: aunque se renueven las 5 horas, seguiría sin poder trabajar.
  if (full(u?.week)) return { why: 'week', until: u!.week!.resets };
  if (full(u?.five)) return { why: 'five', until: u!.five!.resets };
  return undefined;
}

/** «15:20», «mañana 9:00» o «lun 9:00». */
export function when(t: number | undefined, now: number): string {
  if (!t) return '';
  const d = new Date(t), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), days = Math.round((day(d) - day(new Date(now))) / 864e5);
  const hour = d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
  return days <= 0 ? hour : days === 1 ? `mañana ${hour}` : `${d.toLocaleDateString('es', { weekday: 'short' })} ${hour}`;
}
