/** Caché de la conversación en los servidores de Claude: mientras dura, seguir el chat cuesta mucho menos. */
export interface Cache { until: number; ttl: number; tokens: number }
const MIN = 60_000;

/** Cada respuesta que lee o escribe la caché vuelve a poner el reloj a cero. */
export function cacheFrom(usage: any, at: number, prev?: Cache): Cache | undefined {
  const wrote = usage?.cache_creation_input_tokens || 0, read = usage?.cache_read_input_tokens || 0;
  if (!wrote && !read) return prev;
  const c = usage.cache_creation ?? {}, ttl = c.ephemeral_1h_input_tokens ? 60 * MIN : c.ephemeral_5m_input_tokens ? 5 * MIN : prev?.ttl ?? 5 * MIN;
  return { until: at + ttl, ttl, tokens: wrote + read };
}
/** La de un chat guardado, a partir de sus mensajes. */
export function savedCache(rows: { type: string; message?: any; parent_tool_use_id?: string | null; timestamp?: string }[]): Cache | undefined {
  let c: Cache | undefined;
  for (const m of rows) if (m.type === 'assistant' && !m.parent_tool_use_id && m.timestamp) c = cacheFrom(m.message?.usage, Date.parse(m.timestamp), c);
  return c;
}
