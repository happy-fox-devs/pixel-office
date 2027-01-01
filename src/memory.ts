import fs from 'node:fs';
import path from 'node:path';
import { plural } from './words.ts';
import type { GuestKind, MemoryNote, MemoryState } from './protocol.ts';

/**
 * Memoria del proyecto (agent-recall): una carpeta `.recall/` con un recuerdo por archivo,
 * unos hooks que la consultan solos y un agente que audita. Aquí se detecta y se interpreta
 * lo que hace; si no está instalada, nada de esto se activa.
 */
const read = (f: string) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const json = (s: string): any => { try { return JSON.parse(s); } catch { return undefined; } };
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Lo mismo que mira agent-recall para saber si hay memoria en la carpeta. */
export const hasMemory = (cwd: string) => ['nodes', 'index.json'].some(f => fs.existsSync(path.join(cwd, '.recall', f)));

export function memoryState(cwd: string): MemoryState | undefined {
  if (!hasMemory(cwd)) return;
  const at = (...p: string[]) => path.join(cwd, '.recall', ...p);
  let types: string[] = (json(read(at('index.json')))?.nodes ?? []).filter((n: any) => !n?.inv).map((n: any) => str(n?.t));
  // El índice no se sube al repositorio: recién clonado, se cuentan los archivos (tipo-nombre.md).
  if (!types.length) try { types = fs.readdirSync(at('nodes')).filter(f => f.endsWith('.md')).map(f => f.split('-')[0]); } catch { /* vacía */ }
  const pending = new Set(read(at('local', 'pending.jsonl')).split(/\r?\n/).map(l => str(json(l)?.file)).filter(Boolean)).size;
  // Instalada solo para otro agente: Claude no la consulta por su cuenta.
  const hooks = ['settings.json', 'settings.local.json'].some(f => Object.values(json(read(path.join(cwd, '.claude', f)))?.hooks ?? {}).flat().some((g: any) => g?.hooks?.some((h: any) => /[\\/]hooks[\\/]recall\.js/.test(str(h?.command)))));
  return { count: types.length, types: types.slice(0, 9), pending, hooks };
}

const TYPES: Record<string, string> = { convention: 'Convención', decision: 'Decisión', gotcha: 'Trampa', pattern: 'Patrón', preference: 'Preferencia', reference: 'Referencia', feedback: 'Corrección', state: 'Estado' };

/** Lo que dijo un hook de la memoria. Los hooks de otros devuelven `undefined`. */
export function memoryNote(event: string, stdout: string): MemoryNote | undefined {
  const o = json(stdout), text = str(event === 'Stop' ? o?.systemMessage : o?.hookSpecificOutput?.additionalContext);
  if (event === 'SessionStart') {
    const n = text.match(/^recall: (\d+) memories available/);
    if (!n) return;
    const run = text.match(/^⏵ autopilot in progress: (.+?) \(/m);
    return { kind: 'ready', label: `Memoria lista: ${plural(+n[1], 'recuerdo', 'recuerdos')}${run ? ` · piloto automático en «${run[1]}»` : ''}`, items: [] };
  }
  if (event === 'UserPromptSubmit') {
    const items = [...text.matchAll(/^- \[(\w+)( ⚠stale)?\] (.+) — (\S.*?) \(\d+ tok\)$/gm)].map(m => ({ type: TYPES[m[1]] ?? m[1], stale: !!m[2] || undefined, title: m[3], path: m[4] }));
    if (!/^recall: /.test(text) || !items.length) return;
    return { kind: 'recall', label: `Consultó ${plural(items.length, 'recuerdo', 'recuerdos')}`, items };
  }
  if (event === 'Stop') {
    const n = text.match(/^recall: (\d+) file\(s\) edited without an audit/);
    if (!n) return;
    return { kind: 'nudge', label: `${plural(+n[1], 'archivo', 'archivos')} sin auditar`, items: [...text.matchAll(/^ {2}([^…\s].*)$/gm)].map(m => ({ title: m[1], path: m[1] })) };
  }
}

/** Quién viene a la oficina cuando la memoria delega en uno de sus agentes. */
export const guestOf = (agent: unknown): GuestKind | undefined => {
  const m = /^(?:.*:)?recall-(auditor|initializer|worker(?:-fast|-deep)?)$/.exec(str(agent));
  return m ? ({ auditor: 'auditor', initializer: 'archivist', worker: 'worker', 'worker-fast': 'fast', 'worker-deep': 'deep' } as const)[m[1] as 'auditor'] : undefined;
};

const CLI = /(?:^|[;&|(]\s*)(?:node\s+(?:"[^"\n]*[\\/]recall\.js"|'[^'\n]*[\\/]recall\.js'|[^\s"']*[\\/]recall\.js)|recall)((?:\s+--(?:cwd|k|limit)\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--json)*)\s+(query|pinned|write|supersede|undo|restore|verify|reindex|gc|stats|log|pending|audit-record|recurring)\b([\s\S]*)/m;
/** Orden de la memoria dentro de un comando de terminal. */
export function memoryCommand(command: string): { name: string; rest: string } | undefined {
  const m = CLI.exec(command);
  return m ? { name: m[2], rest: m[3] } : undefined;
}
/** Valor de una opción (`--title "…"`), o el primer texto suelto. */
export const option = (rest: string, name?: string) => {
  const m = new RegExp(`${name ? `--${name}` : '^'}\\s+(?:"((?:\\\\.|[^"\\\\])*)"|'([^']*)'|(\\S+))`).exec(rest);
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').replace(/\\(.)/g, '$1');
};
/** La memoria no escribe decisiones ni preferencias sin permiso: no es un fallo. */
export const needsApproval = (tool: string, input: any, text: string) => (tool === 'Bash' || tool === 'PowerShell') && !!memoryCommand(str(input?.command)) && /^needs approval:/m.test(text);
