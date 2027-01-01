/** Mensajes entre la extensión y la oficina. */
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
export interface Mail { from: 'me' | 'claude'; text: string }
export interface SessionRow { id: string; title: string; when: number }

export type ToView =
  | { t: 'user'; text: string }
  | { t: 'think' }
  | { t: 'wait'; label: string }
  | { t: 'action'; action: Action }
  | { t: 'end'; id: string; ok: boolean; denied?: boolean; summary: string }
  | { t: 'note'; text: string }
  | { t: 'ask'; ask: Ask }
  | { t: 'unask'; id: string }
  | { t: 'done'; status: 'ok' | 'error' | 'stopped'; text: string; login?: boolean }
  | { t: 'mode'; mode: Mode }
  | { t: 'sessions'; rows: SessionRow[]; current?: string }
  | { t: 'history'; title: string; mails: Mail[] }
  | { t: 'config'; sound: boolean; folder: string }
  | { t: 'demo' };

export type ToHost =
  | { t: 'ready' } | { t: 'send'; text: string } | { t: 'stop' } | { t: 'new' } | { t: 'login' }
  | { t: 'answer'; id: string; answer: Answer } | { t: 'open'; id: string }
  | { t: 'file'; path: string } | { t: 'mode'; mode: Mode } | { t: 'sessions' };
