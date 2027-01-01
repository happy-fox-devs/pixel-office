import type { Options, Query, SDKControlInitializeResponse, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import type { Catalog } from './protocol.ts';

export function toCatalog(r: Pick<SDKControlInitializeResponse, 'commands' | 'models'>): Catalog {
  return {
    commands: r.commands.map(c => ({ name: c.name, desc: (c.description ?? '').slice(0, 200), hint: c.argumentHint || undefined, aliases: c.aliases })),
    models: r.models.map(m => ({ value: m.value, name: m.displayName, desc: m.description, id: m.resolvedModel, efforts: m.supportsEffort === false ? [] : m.supportedEffortLevels ?? [], auto: m.supportsAutoMode, old: !!(m as { overflow?: boolean }).overflow })),
  };
}
/** Pregunta a Claude Code qué comandos, skills y modelos hay. No envía mensajes ni arranca servidores MCP. */
export async function askCatalog(query: (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query, exe: string, env: NodeJS.ProcessEnv, cwd: string): Promise<Catalog | undefined> {
  let end = () => {}, timer: NodeJS.Timeout | undefined;
  const open = new Promise<void>(r => { end = r; });
  const q = query({ prompt: (async function* () { await open; })(), options: { cwd, env, pathToClaudeCodeExecutable: exe, settingSources: ['user', 'project', 'local'], persistSession: false, mcpServers: {}, strictMcpConfig: true, settings: { disableAllHooks: true } } });
  try {
    const late = new Promise<undefined>(r => { timer = setTimeout(() => r(undefined), 20000); });
    const r = await Promise.race([q.initializationResult(), late]);
    return r && toCatalog(r);
  } catch { return; }
  finally { clearTimeout(timer); end(); q.close(); }
}
