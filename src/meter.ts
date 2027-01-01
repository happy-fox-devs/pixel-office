import type { Options, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { fromReport, type Usage } from './usage.ts';

/** Consulta los límites del plan. No envía ningún mensaje, así que no gasta uso ni crea un chat. */
export async function askUsage(query: (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query, exe: string, env: NodeJS.ProcessEnv, cwd: string): Promise<Usage | undefined> {
  let end = () => {};
  const open = new Promise<void>(r => { end = r; });
  const q = query({
    prompt: (async function* () { await open; })(),
    options: { cwd, env, pathToClaudeCodeExecutable: exe, settingSources: [], persistSession: false, mcpServers: {}, strictMcpConfig: true },
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    // API experimental: si cambia de nombre, quedan los avisos que trae cada respuesta.
    const ask = q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET;
    if (typeof ask !== 'function') return;
    const late = new Promise<undefined>(r => { timer = setTimeout(() => r(undefined), 20000); });
    return fromReport(await Promise.race([ask.call(q, { skipBehaviors: true }), late]), Date.now());
  } catch { return; }
  finally { clearTimeout(timer); end(); q.close(); }
}
