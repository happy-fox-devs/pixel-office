import path from 'node:path';
import { gapChange, GAPS, guestOf, memoryCommand, option } from './memory.ts';
import type { Action, Anim, Screen, ScreenApp, ScreenLine } from './protocol.ts';

type Input = Record<string, any>;
const MAX_LINES = 14;
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const cut = (s: string, n = 90) => { const one = s.replace(/\s+/g, ' ').trim(); return one.length > n ? one.slice(0, n - 1) + '…' : one; };
const lines = (s: string, k: ScreenLine['k']): ScreenLine[] =>
  s.replace(/\n$/, '').split('\n').slice(0, MAX_LINES).map(t => ({ k, t: t.slice(0, 200) }));
const host = (url: string) => { try { return new URL(url).host; } catch { return cut(url, 40); } };

export function shortPath(file: string, cwd: string): string {
  const p = /^[a-z]:[\\/]|\\/i.test(cwd + file) ? path.win32 : path.posix;
  if (!p.isAbsolute(file)) return file;
  const rel = p.relative(cwd, file);
  return rel && !rel.startsWith('..') && !p.isAbsolute(rel) ? rel : file;
}

interface Look { anim: Anim; app: ScreenApp; label: string; title?: string; lines?: ScreenLine[]; path?: string }

/**
 * Qué se ve y qué se lee para cada herramienta.
 * Para dar animación a una herramienta nueva, añade aquí su entrada.
 */
const LOOKS: Record<string, (i: Input, c: { rel: (p: string) => string; exists: (p: string) => boolean }) => Look> = {
  Read: (i, c) => ({ anim: 'search', app: 'files', label: `Leyendo ${c.rel(str(i.file_path))}`, path: str(i.file_path) }),
  Glob: i => ({ anim: 'search', app: 'files', label: `Buscando archivos ${cut(str(i.pattern), 50)}` }),
  Grep: i => ({ anim: 'search', app: 'files', label: `Buscando «${cut(str(i.pattern), 50)}»` }),
  ToolSearch: i => ({ anim: 'search', app: 'files', label: `Buscando herramientas: ${cut(str(i.query), 50)}` }),
  Edit: (i, c) => ({
    anim: 'edit', app: 'editor', label: `Editando ${c.rel(str(i.file_path))}`, title: c.rel(str(i.file_path)), path: str(i.file_path),
    lines: [...lines(str(i.old_string), '-').slice(0, 6), ...lines(str(i.new_string), '+').slice(0, 8)],
  }),
  MultiEdit: (i, c) => {
    const e = Array.isArray(i.edits) ? i.edits : [];
    return { anim: 'edit', app: 'editor', label: `Editando ${c.rel(str(i.file_path))} (${e.length} cambios)`, title: c.rel(str(i.file_path)), path: str(i.file_path),
      lines: e.slice(0, 3).flatMap((x: Input) => [...lines(str(x.old_string), '-').slice(0, 2), ...lines(str(x.new_string), '+').slice(0, 3)]) };
  },
  NotebookEdit: (i, c) => ({ anim: 'edit', app: 'editor', label: `Editando ${c.rel(str(i.notebook_path))}`, title: c.rel(str(i.notebook_path)), path: str(i.notebook_path), lines: lines(str(i.new_source), '+') }),
  Write: (i, c) => {
    const f = str(i.file_path), again = c.exists(f);
    return { anim: again ? 'edit' : 'create', app: again ? 'editor' : 'folder', label: `${again ? 'Reescribiendo' : 'Creando'} ${c.rel(f)}`, title: c.rel(f), path: f, lines: lines(str(i.content), '+') };
  },
  Bash: (i, c) => {
    // Crear un archivo con `cat > x <<EOF` o `touch x` también es crear un archivo.
    const m = str(i.command).match(/^\s*(?:cat\s*>\s*([^\s<>|;&]+)\s*<<|touch\s+([^\s<>|;&-][^\s<>|;&]*)\s*$)/), f = (m?.[1] ?? m?.[2])?.replace(/^['"]|['"]$/g, '');
    if (f) return { anim: 'create', app: 'folder', label: `Creando ${c.rel(f)} desde la terminal`, title: str(i.description) || f, lines: lines(str(i.command), '$') };
    return { anim: 'terminal', app: 'terminal', label: `Ejecutando ${cut(str(i.command), 80)}`, title: str(i.description) || 'Terminal', lines: lines(str(i.command), '$') };
  },
  TaskOutput: () => ({ anim: 'terminal', app: 'terminal', label: 'Revisando una tarea en segundo plano' }),
  TaskStop: () => ({ anim: 'terminal', app: 'terminal', label: 'Deteniendo una tarea en segundo plano' }),
  Monitor: i => ({ anim: 'terminal', app: 'terminal', label: `Vigilando ${cut(str(i.description) || str(i.command), 60)}`, lines: lines(str(i.command), '$') }),
  WebSearch: i => ({ anim: 'web', app: 'browser', label: `Buscando en la web «${cut(str(i.query), 60)}»`, title: 'Buscador', lines: [{ k: '*', t: str(i.query) }] }),
  WebFetch: i => ({ anim: 'web', app: 'browser', label: `Visitando ${host(str(i.url))}`, title: host(str(i.url)), lines: [{ k: '*', t: str(i.url) }] }),
  TodoWrite: i => ({ anim: 'plan', app: 'board', label: 'Actualizando la lista de tareas', title: 'Pizarra',
    lines: (Array.isArray(i.todos) ? i.todos : []).slice(0, MAX_LINES).map((t: Input) => ({ k: t.status === 'completed' ? '+' : t.status === 'in_progress' ? '*' : ' ', t: str(t.content) } as ScreenLine)) }),
  TaskCreate: i => ({ anim: 'plan', app: 'board', label: `Anotando tarea: ${cut(str(i.subject), 60)}`, title: 'Pizarra', lines: [{ k: '*', t: str(i.subject) }] }),
  TaskUpdate: i => ({ anim: 'plan', app: 'board', label: `Actualizando la tarea ${str(i.taskId)}`, title: 'Pizarra' }),
  TaskList: () => ({ anim: 'plan', app: 'board', label: 'Repasando las tareas', title: 'Pizarra' }),
  TaskGet: () => ({ anim: 'plan', app: 'board', label: 'Repasando una tarea', title: 'Pizarra' }),
  EnterPlanMode: () => ({ anim: 'plan', app: 'board', label: 'Empezando a planear', title: 'Pizarra' }),
  ExitPlanMode: () => ({ anim: 'plan', app: 'board', label: 'Presentando el plan', title: 'Pizarra' }),
  Agent: i => ({ anim: 'phone', app: 'phone', label: `Llamando a un ayudante: ${cut(str(i.description), 60)}`, title: 'Llamada', lines: lines(str(i.prompt), ' ') }),
  SendMessage: () => ({ anim: 'phone', app: 'phone', label: 'Hablando con un ayudante', title: 'Llamada' }),
  Skill: i => ({ anim: 'book', app: 'book', label: `Consultando el manual «${cut(str(i.skill), 50)}»`, title: str(i.skill) || 'Manual' }),
  AskUserQuestion: () => ({ anim: 'ask', app: 'mail', label: 'Haciéndote una pregunta' }),
};
LOOKS.Task = LOOKS.Agent;
LOOKS.PowerShell = LOOKS.Bash;
LOOKS.BashOutput = LOOKS.TaskOutput;
LOOKS.KillShell = LOOKS.TaskStop;

const MEMORY: Record<string, (rest: string) => [Anim, string]> = {
  query: r => ['recall', `Consultando la memoria: «${cut(option(r), 50)}»`],
  pinned: () => ['recall', 'Consultando los recuerdos fijados'], stats: () => ['recall', 'Contando los recuerdos'], log: () => ['recall', 'Consultando el diario de la memoria'],
  recurring: () => ['recall', 'Buscando errores que se repiten'], pending: () => ['pile', 'Revisando qué falta por auditar'],
  write: r => ['remember', option(r, 'type') === 'state' ? 'Guardando por dónde va el trabajo' : `Guardando en la memoria: «${cut(option(r, 'title'), 60)}»`],
  restore: r => ['remember', `Recuperando el recuerdo ${cut(option(r), 50)}`], 'audit-record': () => ['remember', 'Archivando la auditoría'],
  supersede: r => ['tidy', `Jubilando el recuerdo ${cut(option(r), 50)}`], undo: r => ['tidy', `Retirando el recuerdo ${cut(option(r), 50)}`],
  verify: () => ['tidy', 'Comprobando que los recuerdos siguen vigentes'], reindex: () => ['tidy', 'Reordenando la memoria'], gc: () => ['tidy', 'Limpiando la memoria'],
  gaps: r => (/--init\b/.test(r) ? ['gap', 'Creando el registro de gaps'] : ['gapcheck', /--next-id\b/.test(r) ? 'Buscando el número del próximo gap' : 'Revisando los gaps']),
};
const AGENTS = { auditor: 'Enviando a auditar', archivist: 'Encargando el archivo del proyecto', worker: 'Encargando trabajo', fast: 'Encargando un recado rápido', deep: 'Encargando un problema difícil' };
/** Acciones de la memoria del proyecto. Solo se llama si está instalada. */
function memoryLook(tool: string, i: Input, rel: (p: string) => string): Look | undefined {
  if (tool === 'Bash' || tool === 'PowerShell') {
    const c = memoryCommand(str(i.command));
    if (!c) return;
    const [anim, label] = MEMORY[c.name](c.rest);
    return { anim, app: c.name === 'gaps' ? 'board' : 'memory', label, title: c.name === 'gaps' ? 'Gaps' : 'Memoria', lines: lines(str(i.command), '$') };
  }
  if (tool === 'Agent' || tool === 'Task') {
    const who = guestOf(i.subagent_type);
    return who && { anim: 'audit', app: 'memory', label: `${AGENTS[who]}: ${cut(str(i.description), 60)}`, title: 'Encargo', lines: lines(str(i.prompt), ' ') };
  }
  const file = str(i.file_path), at = rel(file).replaceAll('\\', '/').match(/^\.recall\/(nodes|archive|audits|INDEX\.md|local\/proposals\.md)/)?.[1];
  if (rel(file).replaceAll('\\', '/') === GAPS) {
    if (tool === 'Read') return { anim: 'gapcheck', app: 'board', label: 'Leyendo los gaps', path: file };
    if (tool === 'Write' || tool === 'Edit') return { ...gapChange(str(i.old_string), str(i.content ?? i.new_string)), app: 'board', path: file, lines: lines(str(i.content ?? i.new_string), '+') };
  }
  if (!at) return;
  const name = path.posix.basename(file.replaceAll('\\', '/')), what = at === 'audits' ? 'la auditoría' : at === 'INDEX.md' ? 'el índice de la memoria,' : at.startsWith('local') ? 'las propuestas,' : 'el recuerdo';
  if (tool === 'Read') return { anim: 'recall', app: 'memory', label: `Leyendo ${what} ${name}`, path: file };
  if (tool === 'Write' || tool === 'Edit') return { anim: 'remember', app: 'memory', label: `Escribiendo ${what} ${name}`, path: file, lines: lines(str(i.content ?? i.new_string), '+') };
}

/** `memory`: la carpeta tiene memoria instalada, y sus acciones se reconocen. */
export function describe(tool: string, input: Input, id: string, cwd: string, exists: (p: string) => boolean = () => false, memory = false): Action {
  const look = (memory ? memoryLook(tool, input ?? {}, p => shortPath(p, cwd)) : undefined) ?? (Object.hasOwn(LOOKS, tool) ? LOOKS[tool](input ?? {}, { rel: p => shortPath(p, cwd), exists }) : undefined);
  if (!look) {
    const name = tool.startsWith('mcp__') ? tool.split('__').slice(1).join(' › ') : tool;
    return { id, tool, anim: 'generic', label: `Usando ${name}`, missing: true,
      screen: { app: 'gear', title: name, lines: lines(JSON.stringify(input ?? {}, null, 1), ' ') } };
  }
  const screen: Screen = { app: look.app, title: look.title ?? look.label, lines: look.lines ?? [] };
  return { id, tool, anim: look.anim, label: look.label, path: look.path || undefined, screen };
}

/** Texto plano de un resultado de herramienta. */
export function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(b => (b?.type === 'text' ? str(b.text) : '')).filter(Boolean).join('\n');
}

/** Resumen de una línea del resultado, para la bitácora. */
export function summarize(tool: string, input: Input, content: unknown, ok: boolean): string {
  const text = resultText(content).replace(/<\/?tool_use_error>/g, '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const rows = text.split('\n').map(s => s.trim()).filter(Boolean);
  if (!ok) return cut(rows.find(r => /^(\w*(Error|Exception)\b.*:|error\b|fatal:|FAIL\b)/i.test(r)) ?? rows.find((r, n) => !(n === 0 && /^Exit code \d+$/.test(r))) ?? rows[0] ?? 'Falló', 140);
  const count = (s: unknown) => (str(s) ? str(s).replace(/\n$/, '').split('\n').length : 0);
  switch (tool) {
    case 'Read': return rows.length ? `${rows.length} líneas` : '';
    case 'Edit': return `+${count(input.new_string)} −${count(input.old_string)}`;
    case 'Write': return `${count(input.content)} líneas`;
    case 'Bash': case 'PowerShell': if (/^Command (running in|was moved to the) background/.test(text)) return 'En segundo plano'; return cut(rows.at(-1) ?? 'Sin salida', 140);
    case 'Agent': case 'Task': return /^Async agent launched/.test(text) ? 'Trabaja en segundo plano' : 'Terminó el encargo';
    case 'Glob': case 'Grep': return cut(rows[0] ?? 'Sin resultados', 100);
    default: return '';
  }
}

/** Salida para mostrar al desplegar una acción. Lo leído o buscado ya lo resume la línea. */
export function outputText(tool: string, content: unknown): string | undefined {
  if (['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'TodoWrite', 'AskUserQuestion', 'ExitPlanMode'].includes(tool)) return;
  let raw = resultText(content);
  if (/^Async agent launched/.test(raw)) return;
  // El informe de un ayudante llega sangrado y tras unos avisos internos para Claude.
  const frame = /^\[Subagent hand-back\][^\n]*\n/m.exec(raw);
  if (frame && (tool === 'Agent' || tool === 'Task')) raw = raw.slice(frame.index + frame[0].length).replace(/^ {2}/gm, '');
  const s = raw.replace(/<\/?tool_use_error>/g, '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim();
  return s ? (s.length > 4000 ? `${s.slice(0, 4000)}\n…` : s) : undefined;
}
