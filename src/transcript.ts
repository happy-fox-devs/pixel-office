import { describe, outputText, resultText, summarize } from './actions.ts';
import { memoryAnswer } from './memory.ts';
import type { ToView } from './protocol.ts';

interface Row { type: string; message?: any; parent_tool_use_id?: string | null; origin?: { kind?: string }; timestamp?: string }

/** Quita de un mensaje del usuario lo que añadió el editor o Claude Code. Vacío = no lo escribió la persona. */
export function userText(raw: string): string {
  let s = raw.replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '').trim();
  const command = s.match(/<command-name>\s*(\/[^<\s]+)\s*<\/command-name>/);
  if (command) return [command[1], s.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1].trim()].filter(Boolean).join(' ');
  // Etiquetas internas: <local-command-stdout>, <task-notification>, <artifact-content-authored-by-others/>…
  if (/^<[a-z]+(?:[-_][a-z]+)+[\s/>]/.test(s)) return '';
  return s;
}

/** Convierte una conversación guardada en los mismos eventos que llegan en vivo. */
export function toEvents(rows: Row[], cwd: string, memory = false): ToView[] {
  const out: ToView[] = [], tools = new Map<string, { tool: string; input: any }>();
  for (const m of rows) {
    if (m.parent_tool_use_id) continue;
    const when = Date.parse(m.timestamp ?? ''), at = when ? { at: when } : {};
    const c = m.message?.content, blocks: any[] = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    if (m.type === 'assistant') {
      for (const b of blocks) {
        if (b.type === 'text' && b.text?.trim()) out.push({ t: 'text', text: b.text, ...at });
        else if (b.type === 'tool_use') { tools.set(b.id, { tool: b.name, input: b.input ?? {} }); out.push({ t: 'action', action: describe(b.name, b.input ?? {}, b.id, cwd, undefined, memory) }); }
      }
    } else if (m.type === 'user') {
      const said: string[] = []; let images = 0;
      for (const b of blocks) {
        if (b.type === 'image') images++;
        else if (b.type === 'text') said.push(b.text ?? '');
        else if (b.type === 'tool_result') {
          const t = tools.get(b.tool_use_id);
          if (!t) continue;
          tools.delete(b.tool_use_id);
          const wait = b.is_error ? memoryAnswer(t.tool, t.input, resultText(b.content)) : undefined, ok = !b.is_error || !!wait;
          out.push({ t: 'end', id: b.tool_use_id, ok, summary: wait ? wait : summarize(t.tool, t.input, b.content, ok), output: outputText(t.tool, b.content) });
        }
      }
      const raw = said.join('\n').trim();
      if (/^\[Request interrupted/.test(raw)) { out.push({ t: 'mark', text: 'Detenido' }); continue; }
      if (/^This session is being continued from a previous conversation/.test(raw) || /^<(artifact-content-authored-by-others|tools-used-before-summary)\b/.test(raw)) { if (out.at(-1)?.t !== 'mark') out.push({ t: 'mark', text: 'Conversación resumida para liberar espacio' }); continue; }
      if (['peer', 'task-notification', 'coordinator', 'observer', 'auto-continuation'].includes(m.origin?.kind ?? '')) continue;
      const text = userText(raw);
      if (text || images) out.push({ t: 'user', text, images: images || undefined, ...at });
    }
  }
  return out;
}
