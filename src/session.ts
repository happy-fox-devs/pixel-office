import { randomUUID } from 'node:crypto';
import type { CanUseTool, Options, PermissionResult, PermissionUpdate, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, outputText, resultText, summarize } from './actions.ts';
import { guestOf, memoryNote, memoryAnswer } from './memory.ts';
import { cacheFrom, type Cache } from './cache.ts';
import { toCatalog } from './catalog.ts';
import type { Helper, Job, Answer, Ask, Catalog, Mode, Remote, Setup, ToView } from './protocol.ts';
import { userText } from './transcript.ts';

export interface SessionDeps {
  query: (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => Query;
  claudePath: () => string | undefined;
  cwd: string;
  /** Entorno del proceso. */
  env?: () => NodeJS.ProcessEnv;
  emit: (m: ToView) => void;
  exists: (p: string) => boolean;
  /** ¿Hay memoria del proyecto instalada en la carpeta? */
  memory?: () => boolean;
  currentAccount: () => string | undefined;
  sessionAccount: (id: string) => Promise<string | undefined>;
  /** Uso del plan que acompaña a las respuestas. */
  onLimits?: (info: unknown) => void;
  onCatalog?: (c: Catalog) => void;
}

export interface Image { media: string; data: string }
type Content = SDKUserMessage['message']['content'];

/** Entrada de mensajes que permanece abierta mientras dura la conversación. */
class Inbox implements AsyncIterable<SDKUserMessage> {
  private items: SDKUserMessage[] = [];
  private wake?: () => void;
  private closed = false;
  push(content: Content, uuid: SDKUserMessage['uuid']) { this.items.push({ type: 'user', uuid, message: { role: 'user', content }, parent_tool_use_id: null }); this.wake?.(); }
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
/** El SDK lo ofrece pero aún no lo declara en sus tipos. */
type RemoteQuery = Query & { enableRemoteControl(on: boolean, name?: string): Promise<{ session_url?: string; bridge_session_id?: string } | undefined> };
const MODES: Mode[] = ['default', 'acceptEdits', 'plan', 'auto'];

interface Live { q: Query; inbox: Inbox; stderr: string; lastText: string; stopped: boolean; busy: boolean; limited: boolean; known?: boolean }

export class Session {
  id?: string;
  mode: Mode = 'default';
  setup: Setup = {};
  private running?: string;
  cache?: Cache;
  private live?: Live;
  private remote: Remote = { state: 'off' };
  private remoteTry = 0;
  private remoteName = '';
  /** Mensajes ya mostrados: los demás que devuelva Claude Code se escribieron en otro dispositivo. */
  private shown = new Set<string>();
  private tools = new Map<string, { tool: string; input: any; denied?: boolean }>();
  private asks = new Map<string, { ask: Ask; finish: (a: Answer) => void }>();
  /** Ayudantes de este proceso, por su tarea y por la acción que los llamó. */
  private helpers = new Map<string, Helper>();
  /** Tareas en segundo plano, por su id. */
  private back = new Map<string, string>();
  /** Comandos y vigilantes de segundo plano, también los terminados. */
  private jobs = new Map<string, Job>();
  /** Lo que se sabe de cada comando al empezar; puede pasar a segundo plano después. */
  private begun = new Map<string, Partial<Job>>();
  private lastSent: Content = '';
  private allowSwitch = false;
  private approved?: string;
  private epoch = 0;
  private seq = 0;
  private d: SessionDeps;
  constructor(d: SessionDeps) { this.d = d; }

  /** `note` es contexto del editor: Claude lo recibe, pero no se muestra como parte del mensaje. */
  async send(text: string, images: Image[] = [], note = '') {
    this.d.emit({ t: 'user', text, images: images.length || undefined, at: Date.now() });
    // Un comando solo se reconoce si el mensaje empieza por «/».
    if (text.startsWith('/')) note = '';
    await this.deliver(images.length || note ? [
      ...images.map(i => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.media as 'image/png', data: i.data } })),
      ...(note ? [{ type: 'text' as const, text: note }] : []), ...(text ? [{ type: 'text' as const, text }] : []),
    ] : text);
  }

  private async deliver(text: Content) {
    this.lastSent = text;
    if (!(await this.permit(this.epoch)) || (!this.live && !this.start())) return;
    this.d.emit({ t: 'think' });
    this.live!.busy = true;
    const uuid = randomUUID(); this.shown.add(uuid);
    this.live!.inbox.push(text, uuid);
  }

  /** Antes de enviar el historial a una cuenta distinta hay que preguntar. */
  private async permit(epoch: number): Promise<boolean> {
    if (this.id) {
      const [now, before] = [this.d.currentAccount(), await this.d.sessionAccount(this.id)];
      if (epoch !== this.epoch) return false;
      if (now && before && now !== before && this.approved !== now) {
        if (!(await this.askAccount('Este chat empezó con otra cuenta. Si continúas, su historial completo se enviará con la cuenta que tiene ahora la sesión iniciada en Claude Code.', epoch))) return false;
        this.approved = now; this.allowSwitch = true;
        this.shutdown();
      }
    }
    return true;
  }

  private get linked() { return this.remote.state !== 'off'; }
  private tellRemote(r: Remote) {
    const before = this.remote.state, had = before === 'on' || before === 'retry';
    this.remote = r; this.d.emit({ t: 'remote', remote: r });
    if (r.state === 'on' && !had) this.d.emit({ t: 'mark', text: 'Control remoto activado' });
    if (r.state === 'off' && had) this.d.emit({ t: 'mark', text: r.error ? 'Se perdió el control remoto' : 'Control remoto desactivado' });
  }
  /** Conecta este chat con el móvil y claude.ai, o lo desconecta. Claude sigue trabajando aquí. */
  async setRemote(on: boolean, name = this.remoteName) {
    const epoch = this.epoch;
    if (!on) {
      const before = this.remote, q = this.live?.q as RemoteQuery | undefined;
      if (before.state === 'off') return;
      this.remoteTry++;
      // Si aún conectaba, se corta en cuanto termine de conectar.
      if (before.state === 'wait') return this.tellRemote({ state: 'off' });
      try { await q?.enableRemoteControl(false); } catch { if (epoch === this.epoch && this.linked) this.tellRemote({ ...before, error: 'No se pudo desactivar. Inténtalo de nuevo o cierra este chat.' }); return; }
      if (epoch === this.epoch && this.linked) this.tellRemote({ state: 'off' });
      return;
    }
    if (this.remote.state !== 'off') return;
    this.remoteName = name;
    const n = ++this.remoteTry, mine = () => n === this.remoteTry && epoch === this.epoch;
    this.tellRemote({ state: 'wait' });
    const ok = await this.permit(epoch);
    if (!mine()) return;
    if (!ok || (!this.live && !this.start())) return this.tellRemote({ state: 'off' });
    const live = this.live!, q = live.q as RemoteQuery;
    try {
      const r = await q.enableRemoteControl(true, name.slice(0, 80) || undefined);
      const url = r?.session_url ?? (r?.bridge_session_id && `https://claude.ai/code/${r.bridge_session_id}`);
      if (this.live !== live) return;
      if (!mine()) { if (!this.linked) await q.enableRemoteControl(false).catch(() => {}); return; }
      if (!url || !/^https:\/\//.test(url)) throw new Error('Claude Code no dio un enlace. Prueba a actualizarlo.');
      this.tellRemote({ state: 'on', url });
    } catch (e) { if (this.live === live && mine()) this.tellRemote(remoteError(e instanceof Error ? e.message : String(e))); }
  }
  private bridge(state: unknown, detail: unknown) {
    const r = this.remote;
    if (r.state !== 'on' && r.state !== 'retry') return;
    if (state === 'failed') { this.remoteTry++; this.tellRemote(remoteError(String(detail ?? 'se cortó la conexión'))); }
    else if (state === 'reconnecting' && r.state === 'on') this.tellRemote({ state: 'retry', url: r.url });
    else if ((state === 'connected' || state === 'ready') && r.state === 'retry') this.tellRemote({ state: 'on', url: r.url });
  }
  /** Claude Code devuelve cada mensaje al leerlo; los que no salieron de aquí vienen del control remoto. */
  private echo(m: { uuid?: string; parent_tool_use_id: string | null; message: SDKUserMessage['message']; origin?: { kind: string } }, live: Live) {
    if (!this.linked || m.parent_tool_use_id || !m.uuid || this.shown.has(m.uuid)) return;
    if (m.origin && m.origin.kind !== 'human') return;
    const blocks = typeof m.message.content === 'string' ? [{ type: 'text' as const, text: m.message.content }] : m.message.content;
    const text = userText(blocks.flatMap(b => (b.type === 'text' ? [b.text] : [])).join('\n')), images = blocks.filter(b => b.type === 'image').length;
    if (!text && !images) return;
    this.shown.add(m.uuid); live.busy = true;
    this.d.emit({ t: 'user', text, images: images || undefined, at: Date.now(), remote: true }); this.d.emit({ t: 'think' });
  }

  private get memory() { return !!this.d.memory?.(); }
  private update(h: Helper, change: Partial<Helper> = {}) { Object.assign(h, change); this.d.emit({ t: 'helper', helper: { ...h } }); }
  /** Cierra los ayudantes que ya no pueden seguir. */
  private dismiss(all: boolean) {
    if (all) {
      this.begun.clear();
      for (const j of this.jobs.values()) if (j.status === 'work') Object.assign(j, { status: 'stopped', until: Date.now() });
      if (this.back.size) { this.back.clear(); this.tellBack(); }
    }
    for (const h of new Set(this.helpers.values())) if (h.status === 'work' && (all || !h.back)) this.update(h, { status: 'stopped', until: Date.now() }); }
  /** A quién pertenece un mensaje; si no se anunció, se deduce de la acción que lo llamó. */
  private helperOf(m: { parent_tool_use_id: string | null; agent_id?: string }): Helper | undefined {
    const id = m.parent_tool_use_id;
    if (!id) return;
    let h = this.helpers.get(id) ?? this.helpers.get(m.agent_id ?? '');
    if (!h) {
      const i = this.tools.get(id)?.input ?? {};
      h = { id, name: String(i.description ?? i.skill ?? 'Encargo'), type: String(i.subagent_type ?? ''), kind: this.memory ? guestOf(i.subagent_type) : undefined, prompt: String(i.prompt ?? ''), back: false, status: 'work', since: Date.now() };
      this.helpers.set(id, h); this.update(h);
    }
    return h;
  }
  async stopHelper(id: string) { const h = this.helpers.get(id); if (h?.task && h.status === 'work') try { await this.live?.q.stopTask(h.task); } catch { /* acababa de terminar */ } }

  private tellBack() { this.d.emit({ t: 'back', names: [...this.back.values()], jobs: [...this.jobs.values()].map(j => ({ ...j })) }); }
  async stopJob(id: string) { if (this.jobs.get(id)?.status === 'work') try { await this.live?.q.stopTask(id); } catch { /* acababa de terminar */ } }
  /** Lee lo último que escribió una tarea, sin gastar un turno. */
  async output(id: string) {
    if (!this.jobs.has(id)) return;
    try {
      // El SDK lo ofrece pero aún no lo declara en sus tipos.
      const o = await (this.live!.q as unknown as { getTaskOutput(id: string): Promise<{ output: string; truncated: boolean }> }).getTaskOutput(id);
      this.d.emit({ t: 'output', id, text: o.output.replace(/\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*\x07/g, '').replace(/\r\n/g, '\n').replace(/[^\n]*\r(?!\n)/g, ''), cut: o.truncated });
    } catch { this.d.emit({ t: 'output', id }); }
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
        cwd: this.d.cwd, env, pathToClaudeCodeExecutable: exe, resume: this.id, permissionMode: this.mode, model: this.setup.model, effort: this.setup.effort,
        systemPrompt: { type: 'preset', preset: 'claude_code' }, settingSources: ['user', 'project', 'local'], includePartialMessages: true, includeHookEvents: this.memory, forwardSubagentText: true,
        stderr: s => { live.stderr = (live.stderr + s).slice(-4000); },
        canUseTool: this.canUseTool,
        extraArgs: { 'replay-user-messages': null, ...(this.allowSwitch ? { 'allow-account-switch': null } : {}) },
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
    this.dismiss(true);
    const only = !live.busy && this.remote.state === 'wait';
    if (this.remote.state !== 'off') { this.remoteTry++; this.tellRemote({ state: 'off', error: 'Claude Code se cerró.' }); }
    if (live.stopped) return;
    this.fail([live.stderr.trim(), failure].filter(Boolean).join('\n') || 'Claude Code se cerró inesperadamente.', false, only);
  }

  /** `only`: no había ningún mensaje en curso, solo se conectaba el control remoto. */
  private fail(text: string, limit = false, only = false) {
    const other = !this.allowSwitch && text.match(OTHER_ACCOUNT)?.[0];
    if (other) {
      const epoch = this.epoch;
      this.shutdown();
      void this.askAccount(other.trim().slice(0, 600), epoch).then(ok => { if (ok) { this.allowSwitch = true; this.approved = this.d.currentAccount(); return only ? this.setRemote(true) : this.deliver(this.lastSent); } });
      return;
    }
    this.d.emit({ t: 'done', status: 'error', text, login: !limit && LOGIN.test(text), limit });
  }

  private handle(m: SDKMessage, live: Live) {
    const { emit, cwd, exists } = this.d;
    const raw = m as { subtype?: string; state?: unknown; detail?: unknown };
    if (m.type === 'system' && raw.subtype === 'bridge_state') return this.bridge(raw.state, raw.detail);
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          this.id = m.session_id;
          if (m.model && m.model !== this.running) { this.running = m.model; emit({ t: 'setup', setup: this.setup, running: m.model }); }
          if (!live.known) { live.known = true; void this.catalog(live); }
        }
        if (m.subtype === 'status') {
          if (m.status === 'compacting') emit({ t: 'wait', label: 'Ordenando la memoria de la conversación' });
          else if (m.status === 'requesting') emit({ t: 'think' });
        }
        if ((m.subtype === 'init' || m.subtype === 'status') && m.permissionMode && MODES.includes(m.permissionMode as Mode) && m.permissionMode !== this.mode) {
          this.mode = m.permissionMode as Mode; emit({ t: 'mode', mode: this.mode });
        }
        if (m.subtype === 'compact_boundary') this.setCache(undefined);
        if (m.subtype === 'compact_boundary') emit({ t: 'mark', text: 'Conversación resumida para liberar espacio' });
        if (m.subtype === 'hook_response' && this.memory) { const note = memoryNote(m.hook_event, m.stdout); if (note) emit({ t: 'memory', note }); }
        if (m.subtype === 'task_started' && (m.task_type === 'local_agent' || m.subagent_type) && !m.ambient) {
          const old = this.helpers.get(m.task_id), id = m.tool_use_id ?? m.task_id;
          if (old) { this.helpers.set(id, old); this.update(old, { status: 'work', until: undefined, back: !!m.is_backgrounded }); } // Se le pidió seguir
          else {
            const h: Helper = { id, task: m.task_id, parent: this.helpers.get(m.parent_task_id ?? '')?.id, name: m.description, type: m.subagent_type ?? '', kind: this.memory ? guestOf(m.subagent_type) : undefined, prompt: m.prompt ?? '', back: !!m.is_backgrounded, status: 'work', since: Date.now() };
            this.helpers.set(m.task_id, h); this.helpers.set(id, h); this.update(h);
          }
        }
        else if (m.subtype === 'task_started' && !m.ambient) {
          const call = this.tools.get(m.tool_use_id ?? ''), command = call?.input?.command, by = this.helpers.get(m.parent_task_id ?? '')?.name;
          const info: Partial<Job> = { kind: call?.tool === 'Monitor' ? 'watch' : m.task_type === 'local_bash' ? 'command' : 'other', since: Date.now(), ...(command && { command: String(command) }), ...(by && { by }) };
          this.begun.set(m.task_id, info);
          const j = this.jobs.get(m.task_id); if (j) { Object.assign(j, info, { status: 'work', until: undefined }); this.tellBack(); } // La lista llegó antes
        }
        // Llega antes que la lista nueva: aún se sabe si estaba en segundo plano.
        if (m.subtype === 'task_notification') {
          this.begun.delete(m.task_id);
          const j = this.jobs.get(m.task_id);
          if (j) { Object.assign(j, { status: ({ completed: 'ok', failed: 'bad', stopped: 'stopped' } as const)[m.status], until: Date.now() }); if (!this.back.has(m.task_id)) this.tellBack(); }
        }
        if (m.subtype === 'task_notification' && this.back.has(m.task_id)) {
          const name = this.back.get(m.task_id)!; this.back.delete(m.task_id); this.tellBack();
          if (!m.reason) emit({ t: 'news', ok: m.status === 'completed', text: `${{ completed: 'Terminó', failed: 'Falló', stopped: 'Se detuvo' }[m.status]} «${name}»`, ...(this.helpers.has(m.task_id) && { helper: true }) });
        }
        if (m.subtype === 'background_tasks_changed') {
          // Lo que desaparece sin aviso lo recoge su propia notificación, si llega.
          const now = new Map(m.tasks.filter(t => !t.ambient).map(t => [t.task_id, t.description] as const));
          if ([...now.keys()].join() !== [...this.back.keys()].join()) {
            for (const t of m.tasks) if (now.has(t.task_id) && !this.back.has(t.task_id) && t.task_type !== 'local_agent' && !t.subagent_type)
              this.jobs.set(t.task_id, { kind: t.task_type === 'local_bash' ? 'command' : 'other', since: Date.now(), ...this.begun.get(t.task_id), id: t.task_id, name: t.description, status: 'work' });
            for (const j of this.jobs.values()) if (j.status === 'work' && !now.has(j.id)) Object.assign(j, { status: 'stopped', until: Date.now() });
            this.back = now; this.tellBack();
          }
        }
        if (m.subtype === 'task_progress' || m.subtype === 'task_updated' || m.subtype === 'task_notification') {
          const h = this.helpers.get(m.task_id);
          if (!h) break;
          if (m.subtype === 'task_progress') this.update(h, { tokens: m.usage.total_tokens });
          else if (m.subtype === 'task_updated') { if (m.patch.is_backgrounded) this.update(h, { back: true }); }
          else this.update(h, { status: ({ completed: 'ok', failed: 'bad', stopped: 'stopped' } as const)[m.status], until: Date.now(), tokens: m.usage?.total_tokens ?? h.tokens });
        }
        if (m.subtype === 'api_retry') emit({ t: 'wait', label: 'El servicio está ocupado; reintentando' });
        break;
      case 'rate_limit_event': this.d.onLimits?.(m.rate_limit_info); break;
      case 'assistant': {
        const helper = this.helperOf(m), to = helper ? (x: ToView) => emit({ t: 'in', id: helper.id, m: x }) : emit;
        // Un ayudante en segundo plano no mantiene ocupado al principal.
        if (!helper) live.busy = true; else if (m.message.model && m.message.model !== helper.model && !m.message.model.startsWith('<')) this.update(helper, { model: m.message.model });
        if (m.error === 'rate_limit' && m.parent_tool_use_id === null) live.limited = true;
        if (!helper) this.setCache(cacheFrom(m.message.usage, Date.now(), this.cache));
        for (const b of m.message.content) {
          if (b.type === 'text' && b.text.trim()) { if (!helper) live.lastText = b.text; to({ t: 'text', text: b.text, at: Date.now() }); }
          else if (b.type === 'tool_use') {
            const known = this.tools.get(b.id);
            this.tools.set(b.id, { tool: b.name, input: b.input, denied: known?.denied });
            to({ t: 'action', action: describe(b.name, b.input as any, b.id, cwd, exists, this.memory) });
          }
        }
        break;
      }
      case 'stream_event':
        if (m.parent_tool_use_id === null && m.event.type === 'content_block_delta' && m.event.delta.type === 'text_delta') emit({ t: 'delta', text: m.event.delta.text });
        break;
      case 'user': {
        if ('isReplay' in m && m.isReplay) { this.echo(m, live); break; }
        const helper = this.helperOf(m);
        if (!Array.isArray(m.message.content)) break;
        for (const b of m.message.content) {
          if (b.type !== 'tool_result') continue;
          const t = this.tools.get(b.tool_use_id);
          if (!t) continue;
          this.tools.delete(b.tool_use_id);
          const wait = b.is_error ? memoryAnswer(t.tool, t.input, resultText(b.content)) : undefined, ok = !b.is_error || !!wait;
          const end: ToView = { t: 'end', id: b.tool_use_id, ok, denied: t.denied, summary: t.denied ? 'No lo permitiste' : wait ? wait : summarize(t.tool, t.input, b.content, ok), output: t.denied ? undefined : outputText(t.tool, b.content) };
          emit(helper ? { t: 'in', id: helper.id, m: end } : end);
        }
        break;
      }
      case 'result': {
        const text = (m.subtype === 'success' ? m.result : m.errors.join('\n')) || live.lastText;
        const said = !!live.lastText;
        live.lastText = '';
        const limited = live.limited; live.limited = false;
        live.busy = !!(m.queued_turn_count);
        this.clearAsks();
        this.dismiss(false);
        if (live.stopped) { live.stopped = false; emit({ t: 'done', status: 'stopped', text: 'Me detuve.' }); }
        else if (m.is_error) this.fail(text || 'Algo salió mal.', limited);
        else {
          // Algunos comandos («/…») responden sin un mensaje de Claude.
          if (!said && text) emit({ t: 'text', text });
          emit({ t: 'done', status: 'ok', text }); if (m.queued_turn_count) emit({ t: 'think' });
        }
        break;
      }
    }
  }

  /** Si la petición se retiró, se respondió desde otro dispositivo o se detuvo: no es un rechazo de aquí. */
  private canUseTool: CanUseTool = async (tool, input, o): Promise<PermissionResult> => {
    const signal = o.signal;
    if (tool === 'AskUserQuestion' && Array.isArray(input.questions)) {
      const a = await this.ask(id => ({ id, kind: 'question', questions: input.questions as any }), signal);
      if (!a.allow && signal.aborted) return GONE;
      return a.allow ? { behavior: 'allow', updatedInput: { ...input, answers: a.answers ?? {} } } : this.deny(o.toolUseID, tool, input, 'El usuario prefirió no responder.');
    }
    if (tool === 'ExitPlanMode') {
      const a = await this.ask(id => ({ id, kind: 'plan', plan: String(input.plan ?? '') }), signal);
      if (!a.allow && signal.aborted) return GONE;
      return a.allow ? { behavior: 'allow', updatedInput: input } : this.deny(o.toolUseID, tool, input, a.feedback || 'El usuario quiere seguir ajustando el plan.');
    }
    const look = describe(tool, input, o.toolUseID, this.d.cwd, this.d.exists, this.memory);
    const updates = o.suppressAlwaysAllowRule ? undefined : o.suggestions;
    const reason = [o.agentID ? `Lo pide ${this.helpers.has(o.agentID) ? `el ayudante «${this.helpers.get(o.agentID)!.name}»` : 'un ayudante'}.` : '', o.decisionReason ?? '', o.blockedPath ? `Fuera del proyecto: ${o.blockedPath}` : ''].filter(Boolean).join(' ');
    const a = await this.ask(id => ({ id, kind: 'permission', title: look.label, screen: look.screen, reason: reason || undefined, always: alwaysLabel(updates) }), signal);
    if (!a.allow && signal.aborted) return GONE;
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
    this.d.emit({ t: 'setup', setup: this.setup, running: this.running });
    this.d.emit({ t: 'cache', cache: this.cache });
    if (this.linked) this.d.emit({ t: 'remote', remote: this.remote });
    if (this.back.size || this.jobs.size) this.tellBack();
    if (this.busy) this.d.emit({ t: 'think' });
    for (const { ask } of this.asks.values()) this.d.emit({ t: 'ask', ask });
  }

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
    try { await this.live?.q.setPermissionMode(mode); } catch { this.mode = before; this.d.emit({ t: 'mark', text: 'Tu cuenta o este modelo no permite ese modo' }); }
    this.d.emit({ t: 'mode', mode: this.mode });
  }

  /** Cambia modelo y esfuerzo, también a mitad de una conversación. */
  async setSetup(next: Setup) {
    const before = this.setup, q = this.live?.q;
    this.setup = next;
    try {
      if (q && next.model !== before.model) { await q.setModel(next.model); this.running = undefined; }
      // Cada modelo tiene su propia caché.
      if (next.model !== before.model) this.setCache(undefined);
      if (q && next.effort !== before.effort) await q.applyFlagSettings({ effortLevel: next.effort ?? null });
    } catch { this.setup = before; this.d.emit({ t: 'mark', text: 'No se pudo cambiar el modelo' }); }
    this.d.emit({ t: 'setup', setup: this.setup, running: this.running });
  }
  private setCache(c?: Cache) { if (c !== this.cache) { this.cache = c; this.d.emit({ t: 'cache', cache: c }); } }
  private async catalog(live: Live) {
    try { const [i, commands] = [await live.q.initializationResult(), await live.q.supportedCommands()]; this.d.onCatalog?.(toCatalog({ ...i, commands })); } catch { /* queda el anterior */ }
  }
  /** Recoge plugins y skills que se acaban de instalar, sin perder la conversación. */
  async reload() {
    const live = this.live;
    if (!live || live.busy) return;
    try { await live.q.reloadPlugins(); await this.catalog(live); } catch { /* se verán al abrir otro chat */ }
  }

  /** Empieza de cero, o deja lista una conversación anterior para continuarla. */
  reset(id?: string) {
    this.epoch++; this.remoteTry++;
    if (this.remote.state === 'wait') this.tellRemote({ state: 'off' });
    this.shutdown();
    this.clearAsks();
    this.jobs.clear();
    this.setCache(undefined);
    this.id = id; this.allowSwitch = false; this.approved = undefined;
  }

  private shutdown() {
    const live = this.live;
    this.live = undefined;
    this.tools.clear(); this.shown.clear();
    if (this.remote.state === 'on' || this.remote.state === 'retry') { this.remoteTry++; this.tellRemote({ state: 'off' }); }
    this.dismiss(true); this.helpers.clear();
    live?.inbox.close();
    live?.q.close();
  }
  dispose() { this.reset(); }
}

const GONE: PermissionResult = { behavior: 'deny', message: 'La petición se retiró.' };
function remoteError(raw: string): Remote {
  const s = raw.replace(/^Error:\s*/, '').trim();
  if (LOGIN.test(s) || /full-scope|claude\.ai (login|subscription|account)|re-?auth/i.test(s)) return { state: 'off', login: true, error: 'El control remoto necesita una sesión iniciada con tu cuenta de Claude (no sirve una clave de API).' };
  if (/polic|organi[sz]ation|admin/i.test(s)) return { state: 'off', error: `Tu organización no lo permite, o falta activarlo. ${s}`.slice(0, 400) };
  return { state: 'off', error: `No se pudo conectar: ${s}`.slice(0, 400) };
}
function alwaysLabel(u?: PermissionUpdate[]): string | undefined {
  if (!u?.length) return;
  if (u.every(x => x.type === 'setMode')) return u.some(x => x.type === 'setMode' && x.mode === 'acceptEdits') ? 'Permitir todas las ediciones en esta conversación' : undefined;
  const rules = u.flatMap(x => (x.type === 'addRules' ? x.rules.map(r => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : r.toolName)) : x.type === 'addDirectories' ? x.directories : []));
  if (!rules.length) return;
  const session = u.every(x => x.destination === 'session');
  return `Permitir ${session ? 'en esta conversación' : 'siempre'}: ${rules.join(', ')}`.slice(0, 160);
}

