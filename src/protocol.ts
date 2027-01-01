/** Mensajes entre la extensión y la oficina. */
import type { Usage } from './usage.ts';

export type Anim =
  | 'idle' | 'mail' | 'readmail' | 'think' | 'search' | 'edit' | 'create' | 'terminal' | 'web'
  | 'plan' | 'phone' | 'book' | 'coffee' | 'ask' | 'success' | 'fail' | 'send' | 'generic';

export type ScreenApp = 'desktop' | 'mail' | 'editor' | 'folder' | 'terminal' | 'browser' | 'files' | 'board' | 'phone' | 'book' | 'gear';
export interface ScreenLine { k: '+' | '-' | ' ' | '$' | '*'; t: string }
export interface Screen { app: ScreenApp; title: string; lines: ScreenLine[] }

export interface Action {
  id: string; tool: string; anim: Anim; label: string;
  /** Archivo que se puede abrir desde la bitácora. */
  path?: string;
  screen: Screen;
  /** La herramienta no tiene animación propia. */
  missing?: boolean;
  /** La hace un ayudante (subagente). */
  helper?: boolean;
}

export interface Question { question: string; header: string; multiSelect: boolean; options: { label: string; description?: string }[] }
export type Ask =
  | { id: string; kind: 'permission'; title: string; screen: Screen; reason?: string; always?: string }
  | { id: string; kind: 'plan'; plan: string }
  | { id: string; kind: 'question'; questions: Question[] }
  | { id: string; kind: 'account'; detail: string };
export type Answer = { allow: boolean; always?: boolean; answers?: Record<string, string>; feedback?: string };

export type Mode = 'default' | 'acceptEdits' | 'plan';
export interface SessionRow { id: string; title: string; when: number }

export interface Look { skin: string; hair: string; style: 'short' | 'long' | 'curly' | 'bun' | 'bald'; top: string; pants: string; extra: 'none' | 'glasses' | 'headphones' | 'cap' | 'beard' }
/** Un personaje: atiende con una cuenta de Claude. `own` = tiene su propio inicio de sesión. */
export interface Worker { id: string; name: string; look: Look; own: boolean }
export interface WorkerRow extends Worker { email?: string; usage?: Usage }
export interface ChatRow { key: string; worker: string; title: string; session?: string }

/** Mensajes de un chat concreto. */
export type ToView =
  | { t: 'user'; text: string; images?: number }
  /** Trozo de la respuesta que se está escribiendo. */
  | { t: 'delta'; text: string }
  /** Texto completo de Claude; sustituye a los trozos. */
  | { t: 'text'; text: string }
  /** Separador: cambio de turno, resumen, detenido. */
  | { t: 'mark'; text: string }
  | { t: 'think' }
  | { t: 'wait'; label: string }
  | { t: 'action'; action: Action }
  | { t: 'end'; id: string; ok: boolean; denied?: boolean; summary: string; output?: string }
  | { t: 'ask'; ask: Ask }
  | { t: 'unask'; id: string }
  | { t: 'done'; status: 'ok' | 'error' | 'stopped'; text: string; login?: boolean; /** Lo cortó el límite del plan. */ limit?: boolean }
  | { t: 'mode'; mode: Mode }
  | { t: 'history'; log: ToView[]; /** Cuántos eventos anteriores no se enviaron. */ more: number; draft: string };
/** Mensajes de la oficina entera. */
export type OfficeMsg =
  | { t: 'office'; workers: WorkerRow[]; chats: ChatRow[]; active: string }
  | { t: 'sessions'; rows: SessionRow[] }
  | { t: 'config'; sound: boolean }
  | { t: 'demo' }
  | { t: 'chat'; key: string; m: ToView };

export type ToHost =
  | { t: 'ready' } | { t: 'sessions' } | { t: 'refresh' } | { t: 'usage' } | { t: 'continue'; key: string } | { t: 'all'; key: string } | { t: 'file'; path: string } | { t: 'open'; id: string }
  | { t: 'newchat'; worker?: string } | { t: 'closechat'; key: string } | { t: 'focus'; key: string } | { t: 'shift'; key: string; worker: string }
  | { t: 'saveWorker'; worker: Worker; key: string } | { t: 'removeWorker'; id: string } | { t: 'login'; worker: string }
  | { t: 'draft'; key: string; text: string } | { t: 'send'; key: string; text: string } | { t: 'stop'; key: string } | { t: 'mode'; key: string; mode: Mode }
  | { t: 'answer'; key: string; id: string; answer: Answer };
