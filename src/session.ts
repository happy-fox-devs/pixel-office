import type { CanUseTool, Options, PermissionResult, PermissionUpdate, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, resultText, summarize } from './actions.ts';
import type { Answer, Ask, Mode, ToView } from './protocol.ts';

export interface SessionDeps {
  query: (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query;
  claudePath: () => string | undefined;
  cwd: string;
  /** Entorno del proceso: decide con qué cuenta trabaja. */
  env?: () => NodeJS.ProcessEnv;
  emit: (m: ToView) => void;
  exists: (p: string) => boolean;
  currentAccount: () => string | undefined;
  sessionAccount: (id: string) => Promise<string | undefined>;
  /** Uso del plan que acompaña a las respuestas. */
  onLimits?: (info: unknown) => void;
}

/** Entrada de mensajes que permanece abierta mientras dura la conversación. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private wake?: () => void;
  private closed = false;
  push(text: string) { this.items.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }); this.wake?.(); }
  close() { this.closed = true; this.wake?.(); }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.items.length) yield this.items.shift()!;
      if (this.closed) return;
      await new Promise<void>(r => { this.wake = r; });
    }
  }
}

const OTHER_ACCOUNT = /This session was started with[\s\S]*|[\s\S]*--allow-account-switch[\s\S]*/;
const LOGIN = /not logged in|please run \/login|\/login|invalid api key|authentication_failed|oauth token/i;
const MODES: Mode[] = ['default', 'acceptEdits', 'plan'];

interface Live { q: Query; inbox: Inbox; stderr: string; lastText: string; stopped: boolean; busy: boolean; limited: boolean }

export class Session {
  id?: string;
  mode: Mode = 'default';
  private live?: Live;
  private tools = new Map<string, { tool: string; input: any; denied?: boolean }>();
  private asks = new Map<string, { ask: Ask; finish: (a: Answer) => void }>();
  private lastSent = '';
  private allowSwitch = false;
  private approved?: string;
  /** El chat acaba de pasar a otra persona y aún no se ha confirmado. */
  handedOver = false;
  private epoch = 0;
  private seq = 0;
  private d: SessionDeps;
  constructor(d: SessionDeps) { this.d = d; }

  async send(text: string) {
    this.d.emit({ t: 'user', text });
    await this.deliver(text);
  }

  private async deliver(text: string) {
    const epoch = this.epoch;
    this.lastSent = text;
    if (this.id) {
      const [now, before] = [this.d.currentAccount(), await this.d.sessionAccount(this.id)];
      if (epoch !== this.epoch) return;
      // Tras un cambio de turno se pregunta también si alguna de las dos cuentas es desconocida.
      if (now && before ? now !== before && this.approved !== now : this.handedOver) {
        if (!(await this.askAccount('Este chat empezó con otra cuenta. Si continúas, su historial completo se enviará con la cuenta de quien está ahora en turno.', epoch))) return;
        this.approved = now; this.allowSwitch = true;
        this.shutdown();
      }
      this.handedOver = false;
    }
    if (!this.live && !this.start()) return;
    this.d.emit({ t: 'think' });
    this.live!.busy = true;
    this.live!.inbox.push(text);
  }

  private async askAccount(detail: string, epoch: number): Promise<boolean> {
    const a = await this.ask(id => ({ id, kind: 'account', detail }));
    if (epoch !== this.epoch) return false;
    if (!a.allow) this.d.emit({ t: 'done', status: 'stopped', text: 'No se envió nada. Puedes volver a tu otra cuenta o empezar una conversación nueva.' });
    return a.allow;
  }

  private start(): boolean {
    const exe = this.d.claudePath();
    if (!exe) {
      this.d.emit({ t: 'done', status: 'error', text: 'No encuentro Claude Code en este equipo. Instálalo, o indica su ruta en el ajuste `pixelOffice.claudePath`.' });
      return false;
    }
    const env: NodeJS.ProcessEnv = { ...(this.d.env?.() ?? process.env) };
    delete env.ELECTRON_RUN_AS_NODE; // El editor la define; rompería apps Electron lanzadas por Claude.
    const live = { inbox: new Inbox(), stderr: '', lastText: '', stopped: false, busy: false, limited: false } as unknown as Live;
    live.q = this.d.query({
      prompt: live.inbox,
      options: {
        cwd: this.d.cwd, env, pathToClaudeCodeExecutable: exe, resume: this.id, permissionMode: this.mode,
        systemPrompt: { type: 'preset', preset: 'claude_code' }, settingSources: ['user', 'project', 'local'],
        stderr: s => { live.stderr = (live.stderr + s).slice(-4000); },
        canUseTool: this.canUseTool,
        ...(this.allowSwitch ? { extraArgs: { 'allow-account-switch': null } } : {}),
      },
    });
    this.live = live;
    void this.consume(live);
    return true;
  }

  private async consume(live: Live) {
    let failure = '';
    try { for await (const m of live.q) { if (this.live !== live) return; this.handle(m, live); } }
    catch (e) { failure = e instanceof Error ? e.message : String(e); }
    if (this.live !== live) return;
    this.live = undefined;
    this.clearAsks();
    if (live.stopped) return;
    this.fail([live.stderr.trim(), failure].filter(Boolean).join('\n') || 'Claude Code se cerró inesperadamente.');
  }

  private fail(text: string, limit = false) {
    const other = !this.allowSwitch && text.match(OTHER_ACCOUNT)?.[0];
    if (other) {
      const epoch = this.epoch;
      this.shutdown();
      void this.askAccount(other.trim().slice(0, 600), epoch).then(ok => { if (ok) { this.allowSwitch = true; this.approved = this.d.currentAccount(); return this.deliver(this.lastSent); } });
      return;
    }
    this.d.emit({ t: 'done', status: 'error', text, login: !limit && LOGIN.test(text), limit });
  }

  private handle(m: SDKMessage, live: Live) {
    const { emit, cwd, exists } = this.d;
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') this.id = m.session_id;
        if (m.subtype === 'status') {
          if (m.status === 'compacting') emit({ t: 'wait', label: 'Ordenando la memoria de la conversación' });
          else if (m.status === 'requesting') emit({ t: 'think' });
        }
        if ((m.subtype === 'init' || m.subtype === 'status') && m.permissionMode && MODES.includes(m.permissionMode as Mode) && m.permissionMode !== this.mode) {
          this.mode = m.permissionMode as Mode; emit({ t: 'mode', mode: this.mode });
        }
        if (m.subtype === 'api_retry') emit({ t: 'wait', label: 'El servicio está ocupado; reintentando' });
        break;
      case 'rate_limit_event': this.d.onLimits?.(m.rate_limit_info); break;
      case 'assistant': {
        live.busy = true;
        if (m.error === 'rate_limit' && m.parent_tool_use_id === null) live.limited = true;
        const helper = m.parent_tool_use_id !== null;
        for (const b of m.message.content) {
          if (b.type === 'text' && !helper && b.text.trim()) {
            if (live.lastText) emit({ t: 'note', text: live.lastText });
            live.lastText = b.text;
          } else if (b.type === 'tool_use') {
            // El texto previo a una acción es un comentario; el último será la respuesta.
            if (!helper && live.lastText) { emit({ t: 'note', text: live.lastText }); live.lastText = ''; }
            const known = this.tools.get(b.id);
            this.tools.set(b.id, { tool: b.name, input: b.input, denied: known?.denied });
            emit({ t: 'action', action: { ...describe(b.name, b.input as any, b.id, cwd, exists), helper } });
          }
        }
        break;
      }
      case 'user':
        if (!Array.isArray(m.message.content)) break;
        for (const b of m.message.content) {
          if (b.type !== 'tool_result') continue;
          const t = this.tools.get(b.tool_use_id);
          if (!t) continue;
          this.tools.delete(b.tool_use_id);
          const ok = !b.is_error;
          emit({ t: 'end', id: b.tool_use_id, ok, denied: t.denied, summary: t.denied ? 'No lo permitiste' : summarize(t.tool, t.input, b.content, ok) });
        }
        break;
      case 'result': {
        const text = (m.subtype === 'success' ? m.result : m.errors.join('\n')) || live.lastText;
        live.lastText = '';
        const limited = live.limited; live.limited = false;
        live.busy = !!(m.queued_turn_count);
        this.clearAsks();
        if (live.stopped) { live.stopped = false; emit({ t: 'done', status: 'stopped', text: 'Me detuve.' }); }
        else if (m.is_error) this.fail(text || 'Algo salió mal.', limited);
        else { emit({ t: 'done', status: 'ok', text }); if (m.queued_turn_count) emit({ t: 'think' }); }
        break;
      }
    }
  }

  private canUseTool: CanUseTool = async (tool, input, o): Promise<PermissionResult> => {
    const signal = o.signal;
    if (tool === 'AskUserQuestion' && Array.isArray(input.questions)) {
      const a = await this.ask(id => ({ id, kind: 'question', questions: input.questions as any }), signal);
      return a.allow ? { behavior: 'allow', updatedInput: { ...input, answers: a.answers ?? {} } } : this.deny(o.toolUseID, tool, input, 'El usuario prefirió no responder.');
    }
    if (tool === 'ExitPlanMode') {
      const a = await this.ask(id => ({ id, kind: 'plan', plan: String(input.plan ?? '') }), signal);
      return a.allow ? { behavior: 'allow', updatedInput: input } : this.deny(o.toolUseID, tool, input, a.feedback || 'El usuario quiere seguir ajustando el plan.');
    }
    const look = describe(tool, input, o.toolUseID, this.d.cwd, this.d.exists);
    const updates = o.suppressAlwaysAllowRule ? undefined : o.suggestions;
    const reason = [o.agentID ? 'Lo pide un ayudante.' : '', o.decisionReason ?? '', o.blockedPath ? `Fuera del proyecto: ${o.blockedPath}` : ''].filter(Boolean).join(' ');
    const a = await this.ask(id => ({ id, kind: 'permission', title: look.label, screen: look.screen, reason: reason || undefined, always: alwaysLabel(updates) }), signal);
    if (!a.allow) return this.deny(o.toolUseID, tool, input, a.feedback ? `El usuario lo rechazó y dijo: ${a.feedback}` : 'El usuario rechazó esta acción.');
    return { behavior: 'allow', updatedInput: input, ...(a.always && updates ? { updatedPermissions: updates } : {}) };
  };

  private deny(id: string, tool: string, input: any, message: string): PermissionResult {
    const t = this.tools.get(id);
    if (t) t.denied = true; else this.tools.set(id, { tool, input, denied: true });
    return { behavior: 'deny', message };
  }

  private ask(make: (id: string) => Ask, signal?: AbortSignal): Promise<Answer> {
    const id = `q${++this.seq}`;
    return new Promise(resolve => {
      const finish = (a: Answer) => {
        if (!this.asks.delete(id)) return;
        signal?.removeEventListener('abort', cancel);
        this.d.emit({ t: 'unask', id }); resolve(a);
      };
      const cancel = () => finish({ allow: false });
      const ask = make(id);
      this.asks.set(id, { ask, finish });
      if (signal?.aborted) return cancel();
      signal?.addEventListener('abort', cancel);
      this.d.emit({ t: 'ask', ask });
    });
  }
  answer(id: string, a: Answer) { this.asks.get(id)?.finish(a); }
  private clearAsks() { for (const a of [...this.asks.values()]) a.finish({ allow: false }); }

  get busy() { return !!this.live?.busy; }
  get waiting() { return this.asks.size > 0; }
  /** Repite lo que está en curso, por si el panel se volvió a crear. */
  replay() {
    this.d.emit({ t: 'mode', mode: this.mode });
    if (this.busy) this.d.emit({ t: 'think' });
    for (const { ask } of this.asks.values()) this.d.emit({ t: 'ask', ask });
  }
  /** Otra persona toma este chat: se conserva la conversación, pero con su cuenta. */
  handOver() { const id = this.id; this.reset(id); this.handedOver = !!id; }

  async stop() {
    const live = this.live;
    if (!live?.busy) { this.clearAsks(); return; }
    live.stopped = true;
    this.clearAsks();
    try { await live.q.interrupt(); }
    catch { if (this.live === live) { this.shutdown(); this.d.emit({ t: 'done', status: 'stopped', text: 'Me detuve.' }); } }
  }

  async setMode(mode: Mode) {
    if (!MODES.includes(mode)) return;
    const before = this.mode;
    this.mode = mode;
    try { await this.live?.q.setPermissionMode(mode); } catch { this.mode = before; }
    this.d.emit({ t: 'mode', mode: this.mode });
  }

  /** Empieza de cero, o deja lista una conversación anterior para continuarla. */
  reset(id?: string) {
    this.epoch++;
    this.shutdown();
    this.clearAsks();
    this.id = id; this.allowSwitch = false; this.approved = undefined; this.handedOver = false;
  }

  private shutdown() {
    const live = this.live;
    this.live = undefined;
    this.tools.clear();
    live?.inbox.close();
    live?.q.close();
  }
  dispose() { this.reset(); }
}

function alwaysLabel(u?: PermissionUpdate[]): string | undefined {
  if (!u?.length) return;
  if (u.every(x => x.type === 'setMode')) return u.some(x => x.type === 'setMode' && x.mode === 'acceptEdits') ? 'Permitir todas las ediciones en esta conversación' : undefined;
  const rules = u.flatMap(x => (x.type === 'addRules' ? x.rules.map(r => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)) : x.type === 'addDirectories' ? x.directories : []));
  if (!rules.length) return;
  const session = u.every(x => x.destination === 'session');
  return `Permitir ${session ? 'en esta conversación' : 'siempre'}: ${rules.join(', ')}`.slice(0, 160);
}

/** Correos de una conversación guardada: lo que escribiste y la última respuesta de cada turno. */
export function toMails(messages: { type: string; message: any; parent_tool_use_id?: string | null }[]) {
  const mails: { from: 'me' | 'claude'; text: string }[] = [];
  for (const m of messages) {
    if (m.parent_tool_use_id || (m.type !== 'user' && m.type !== 'assistant')) continue;
    const text = resultText(m.message?.content).trim();
    if (!text || (m.type === 'user' && /^<(command-|local-command|system-reminder|task-notification)|^\[Request interrupted/.test(text))) continue;
    const from = m.type === 'user' ? 'me' : 'claude';
    if (from === 'claude' && mails.at(-1)?.from === 'claude') mails.pop();
    mails.push({ from, text });
  }
  return mails;
}
