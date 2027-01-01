/** Mensajes entre la extensión y la oficina. */
import type { Cache } from './cache.ts';
import type { Usage } from './usage.ts';

export type Anim =
  | 'idle' | 'mail' | 'readmail' | 'think' | 'search' | 'edit' | 'create' | 'terminal' | 'web'
  | 'plan' | 'phone' | 'book' | 'coffee' | 'ask' | 'success' | 'fail' | 'send' | 'generic'
  // Memoria del proyecto
  | 'recall' | 'remember' | 'tidy' | 'pile' | 'audit' | 'gap' | 'gapdone' | 'gapcheck'
  // Descansos, cuando no hay trabajo
  | 'smoke' | 'game' | 'ball' | 'water' | 'nap' | 'scroll' | 'dance' | 'stretch' | 'guitar' | 'pizza' | 'gaze' | 'comic' | 'cube' | 'plane' | 'music' | 'yoga' | 'darts' | 'cat' | 'park';

export type ScreenApp = 'desktop' | 'mail' | 'editor' | 'folder' | 'terminal' | 'browser' | 'files' | 'board' | 'phone' | 'book' | 'gear' | 'game' | 'memory';
export interface ScreenLine { k: '+' | '-' | ' ' | '$' | '*'; t: string }
export interface Screen { app: ScreenApp; title: string; lines: ScreenLine[] }

export interface Action {
  id: string; tool: string; anim: Anim; label: string;
  /** Archivo que se puede abrir desde la bitácora. */
  path?: string;
  screen: Screen;
  /** La herramienta no tiene animación propia. */
  missing?: boolean;
}

/** Memoria instalada en la carpeta. `hooks`: Claude la consulta solo en cada mensaje. */
export interface MemoryState { count: number; /** De qué tipo son los primeros recuerdos. */ types: string[]; /** Archivos editados desde la última auditoría. */ pending: number; hooks: boolean; /** Registro de gaps, si existe. */ gaps?: Gaps }
/** Lo que falta o falla en el proyecto (docs/GAPS.md): abiertos de P0 a P3, y cerrados a los que les queda una mejora. */
export interface Gaps { open: [number, number, number, number]; later: number }
export interface MemoryNote { kind: 'ready' | 'recall' | 'nudge'; label: string; items: { title: string; path: string; type?: string; /** Puede estar desactualizado. */ stale?: boolean }[] }
/** Agentes de la memoria: cada uno tiene su personaje. */
export type GuestKind = 'auditor' | 'archivist' | 'worker' | 'fast' | 'deep';

/** Un ayudante (subagente): trabaja en su propia oficina. `id` es la acción que lo llamó. */
export interface Helper {
  id: string; task?: string; /** Ayudante que lo llamó, si no fue el principal. */ parent?: string;
  name: string; type: string; kind?: GuestKind; prompt: string; model?: string; back: boolean;
  /** `past`: de un chat guardado; no consta cómo acabó. */
  status: 'work' | 'ok' | 'bad' | 'stopped' | 'past'; since: number; until?: number; tokens?: number;
}
/** Un comando o vigilante que sigue en segundo plano. Los ayudantes van aparte. */
export interface Job {
  id: string; kind: 'command' | 'watch' | 'other'; name: string; command?: string; /** Ayudante que lo lanzó, si no fue el principal. */ by?: string;
  status: 'work' | 'ok' | 'bad' | 'stopped'; since: number; until?: number;
}
export interface HelperLog { helper: Helper; log: ToView[] }

export interface Question { question: string; header: string; multiSelect: boolean; options: { label: string; description?: string }[] }
export type Ask =
  | { id: string; kind: 'permission'; title: string; screen: Screen; reason?: string; always?: string }
  | { id: string; kind: 'plan'; plan: string }
  | { id: string; kind: 'question'; questions: Question[] }
  | { id: string; kind: 'account'; detail: string };
export type Answer = { allow: boolean; always?: boolean; answers?: Record<string, string>; feedback?: string };

export type Mode = 'default' | 'acceptEdits' | 'plan' | 'auto';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface Setup { /** Sin valor: el de tus ajustes de Claude Code. */ model?: string; effort?: Effort }
export interface Catalog {
  commands: { name: string; desc: string; hint?: string; aliases?: string[] }[];
  models: { value: string; name: string; desc: string; id?: string; efforts: Effort[]; auto?: boolean; /** Versión anterior. */ old?: boolean }[];
}
/** Imagen en base64, o archivo que se menciona por su ruta. */
export type Attachment = { name: string; media: string; data: string } | { name: string; path: string };
export interface SessionRow { id: string; title: string; when: number }

export interface Look { skin: string; hair: string; style: 'short' | 'long' | 'curly' | 'bun' | 'bald'; top: string; pants: string; extra: 'none' | 'glasses' | 'headphones' | 'cap' | 'beard' }
/** Un personaje: nombre y aspecto. Todos usan la sesión iniciada en Claude Code. */
export interface Worker { id: string; name: string; look: Look }
export interface WorkerRow extends Worker { email?: string; usage?: Usage }
export interface ChatRow { key: string; worker: string; title: string; session?: string; mode: Mode; setup: Setup }

/** Control remoto: seguir este chat desde el móvil o claude.ai. */
export interface Remote { state: 'off' | 'wait' | 'on' | 'retry'; url?: string; /** Por qué no se pudo. */ error?: string; /** Se arregla iniciando sesión. */ login?: boolean }

/** Mensajes de un chat concreto. */
export type ToView =
  | { t: 'user'; text: string; images?: number; /** Cuándo se envió. */ at?: number; /** Llegó por el control remoto. */ remote?: boolean }
  /** Trozo de la respuesta que se está escribiendo. */
  | { t: 'delta'; text: string }
  /** Texto completo de Claude; sustituye a los trozos. */
  | { t: 'text'; text: string; at?: number }
  /** Lo que sigue en marcha en segundo plano (comandos y ayudantes). */
  | { t: 'back'; names: string[]; /** Comandos y vigilantes, también los terminados. */ jobs: Job[] }
  /** El final de lo que lleva escrito una tarea; sin `text`, no se pudo leer. */
  | { t: 'output'; id: string; text?: string; cut?: boolean }
  /** Algo que estaba en segundo plano terminó. */
  | { t: 'news'; ok: boolean; text: string; /** Era un ayudante: viene en persona. */ helper?: boolean }
  /** Separador: cambio de turno, resumen, detenido. */
  | { t: 'mark'; text: string }
  | { t: 'think' }
  | { t: 'wait'; label: string }
  | { t: 'action'; action: Action }
  | { t: 'end'; id: string; ok: boolean; denied?: boolean; summary: string; output?: string }
  | { t: 'memory'; note: MemoryNote }
  | { t: 'helper'; helper: Helper }
  /** Algo que pasa en la oficina de un ayudante. */
  | { t: 'in'; id: string; m: ToView }
  | { t: 'ask'; ask: Ask }
  | { t: 'unask'; id: string }
  | { t: 'done'; status: 'ok' | 'error' | 'stopped'; text: string; login?: boolean; /** Lo cortó el límite del plan. */ limit?: boolean }
  | { t: 'mode'; mode: Mode }
  | { t: 'remote'; remote: Remote }
  | { t: 'cache'; cache?: Cache }
  /** `running` es el modelo que respondió de verdad. */
  | { t: 'setup'; setup: Setup; running?: string }
  | { t: 'history'; log: ToView[]; /** Cuántos eventos anteriores no se enviaron. */ more: number; draft: string; helpers: HelperLog[] };
/** Mensajes de la oficina entera. */
export type OfficeMsg =
  | { t: 'office'; workers: WorkerRow[]; chats: ChatRow[]; active: string }
  | { t: 'sessions'; rows: SessionRow[] }
  | { t: 'config'; sound: boolean; rest: number }
  | { t: 'demo' }
  | { t: 'memory'; state?: MemoryState }
  | { t: 'catalog'; worker: string; catalog?: Catalog }
  | { t: 'files'; q: string; rows: string[] }
  | { t: 'attach'; key: string; items: Attachment[] }
  /** Archivo abierto en el editor, y si se comparte. */
  | { t: 'open'; name?: string; on: boolean }
  | { t: 'chat'; key: string; m: ToView };

export type ToHost =
  | { t: 'ready' } | { t: 'sessions' } | { t: 'refresh' } | { t: 'usage' } | { t: 'continue'; key: string } | { t: 'all'; key: string } | { t: 'file'; path: string } | { t: 'open'; id: string }
  | { t: 'newchat'; worker?: string } | { t: 'closechat'; key: string } | { t: 'focus'; key: string } | { t: 'shift'; key: string; worker: string }
  | { t: 'saveWorker'; worker: Worker; key: string } | { t: 'removeWorker'; id: string } | { t: 'login' }
  | { t: 'draft'; key: string; text: string } | { t: 'send'; key: string; text: string; files?: Attachment[] } | { t: 'stop'; key: string } | { t: 'stophelper'; key: string; id: string } | { t: 'stopjob'; key: string; id: string } | { t: 'output'; key: string; id: string } | { t: 'helper'; key: string; id: string } | { t: 'mode'; key: string; mode: Mode }
  | { t: 'setup'; key: string; setup: Setup } | { t: 'catalog'; key: string } | { t: 'files'; q: string } | { t: 'pick'; key: string } | { t: 'drop'; key: string; uris: string[] } | { t: 'share'; on: boolean } | { t: 'terminal'; key: string; command: string }
  | { t: 'remote'; key: string; on: boolean }
  | { t: 'answer'; key: string; id: string; answer: Answer };
