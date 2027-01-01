import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { getSessionMessages, getSubagentMessages, listSessions, listSubagents, query } from '@anthropic-ai/claude-agent-sdk';
import { accountEmail, accountEnv, currentAccount, prepareAccount, removeAccount, sessionAccount } from './account.ts';
import { locateClaude } from './locate.ts';
import { cleanWorker, DEFAULT_LOOK } from './look.ts';
import { savedCache } from './cache.ts';
import { askCatalog } from './catalog.ts';
import { findFiles, ideNote, mention, type Open } from './files.ts';
import type { Attachment, Catalog, HelperLog, Mode, OfficeMsg, Setup, ToHost, ToView, Worker } from './protocol.ts';
import { Session } from './session.ts';
import { shortPath } from './actions.ts';
import { toEvents } from './transcript.ts';
import { guestOf, hasMemory, memoryState } from './memory.ts';
import { askUsage } from './meter.ts';
import { exhausted, fromEvent, pctNow, when, type Usage } from './usage.ts';

const LEFT = 'pixelOffice.view', RIGHT = 'pixelOffice.viewRight', WORKERS = 'workers', CHATS = 'chats', USAGE = 'usage', CATALOG = 'catalog', SETUP = 'setup', SHARE = 'share', MODE = 'mode';
const IMAGES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const MINUTE = 60_000, PAGE = 300;
const config = () => vscode.workspace.getConfiguration('pixelOffice');
const settings = () => ({ t: 'config' as const, sound: config().get('sound', true), rest: Math.max(0, Math.min(100, config().get('rest', 50))) });
const findClaude = () => locateClaude(config().get('claudePath', ''), vscode.extensions.getExtension('anthropic.claude-code')?.extensionPath);
const mainDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');

interface Chat { key: string; worker: string; title: string; session: Session; /** Lo mostrado en la bitácora, por si el panel se vuelve a crear. */ log: ToView[]; /** Lo que pasó en la oficina de cada ayudante. */ helpers: Map<string, HelperLog>; draft: string; /** Se quedó a medias por el límite. */ paused?: boolean }

class Office implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private ready = false;
  private later: OfficeMsg[] = [];
  private cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
  private workers: Worker[];
  private chats: Chat[] = [];
  private active = '';
  private ctx: vscode.ExtensionContext;
  private bar: vscode.StatusBarItem;
  private usage: Record<string, Usage>;
  private asked = new Map<string, number>();
  private resting = new Set<string>();
  private clock: NodeJS.Timeout;
  private catalogs: Record<string, Catalog>;
  private fresh = new Map<string, Promise<void>>();
  private files?: { at: number; list: Promise<string[]> };
  private share: boolean;
  private memory = '';
  private memoryTimer?: NodeJS.Timeout;

  constructor(ctx: vscode.ExtensionContext, bar: vscode.StatusBarItem) {
    this.ctx = ctx; this.bar = bar;
    this.usage = ctx.globalState.get(USAGE, {});
    this.catalogs = ctx.workspaceState.get(CATALOG, {});
    this.share = ctx.globalState.get(SHARE, true);
    this.workers = ctx.globalState.get<any[]>(WORKERS, []).map(cleanWorker).filter(w => w.id);
    if (!this.workers.some(w => w.id === 'main')) this.workers.unshift({ id: 'main', name: 'Claude', look: DEFAULT_LOOK, own: false });
    const saved = ctx.workspaceState.get<{ active: number; list: { worker: string; title: string; session?: string; handed?: boolean; setup?: Setup; mode?: Mode }[] }>(CHATS);
    for (const c of saved?.list ?? []) { const s = this.addChat(c.worker, c.session, c.title).session; s.handedOver = !!c.handed; if (c.setup) s.setup = c.setup; if (c.mode) s.mode = c.mode; }
    if (!this.chats.length) this.addChat('main');
    this.active = (this.chats[saved?.active ?? 0] ?? this.chats[0]).key;
    for (const k of Object.keys(this.usage)) if (exhausted(this.usage[k], Date.now())) this.resting.add(k);
    this.clock = setInterval(() => this.tick(), MINUTE / 2);
    this.status();
  }

  // ── Personas y cuentas ──
  private worker(id: string) { return this.workers.find(w => w.id === id) ?? this.workers[0]; }
  private accountDir(w: Worker) { return w.own ? path.join(this.ctx.globalStorageUri.fsPath, 'accounts', w.id) : undefined; }
  private env(w: Worker) { return accountEnv(this.accountDir(w)); }

  // ── Uso del plan ──
  /** Quienes comparten inicio de sesión comparten límites. */
  private meterKey(w: Worker) { return w.own ? w.id : 'main'; }
  private saveUsage(key: string, u: Usage | undefined) {
    if (!u) return;
    this.usage[key] = u;
    if (exhausted(u, Date.now())) this.resting.add(key);
    void this.ctx.globalState.update(USAGE, this.usage);
    this.sync();
  }
  /** Consulta el uso de cada cuenta; como mucho una vez cada `age` ms. */
  private async measure(age: number) {
    const exe = findClaude();
    if (!exe) return;
    for (const w of this.workers) {
      const key = this.meterKey(w);
      if (Date.now() - (this.asked.get(key) ?? 0) < age || (w.own && !accountEmail(this.env(w)))) continue;
      this.asked.set(key, Date.now());
      this.saveUsage(key, await askUsage(query, exe, this.env(w), os.homedir()));
    }
  }
  private tick() {
    const now = Date.now();
    for (const key of [...this.resting]) {
      if (exhausted(this.usage[key], now)) continue;
      this.resting.delete(key); this.asked.delete(key); this.sync();
      for (const c of this.chats) if (c.paused && this.meterKey(this.worker(c.worker)) === key) void this.offer(c);
    }
    if (this.view?.visible) void this.measure(5 * MINUTE);
    this.status();
  }
  private async offer(c: Chat) {
    const yes = 'Continuar';
    if ((await vscode.window.showInformationMessage(`${this.worker(c.worker).name} volvió al trabajo. ¿Continúa con «${c.title}»?`, yes)) === yes) await this.carryOn(c);
  }
  private async carryOn(c: Chat) { if (!c.session.busy && this.chats.includes(c)) { this.active = c.key; this.sync(); await c.session.send('Continúa donde lo dejaste.'); } }

  private status() {
    const now = Date.now(), who = [...new Set(this.chats.filter(c => c.session.waiting).map(c => this.worker(c.worker).name))];
    const w = this.worker(this.chat(this.active)?.worker ?? 'main'), u = this.usage[this.meterKey(w)], out = exhausted(u, now);
    const five = pctNow(u?.five, now), week = pctNow(u?.week, now), meter = [five !== undefined && `5 h ${Math.round(five)}%`, week !== undefined && `sem ${Math.round(week)}%`].filter(Boolean).join(' · ');
    this.bar.text = who.length ? `$(bell-dot) ${who.join(', ')} necesita respuesta` : out && !u?.extra ? `$(home) ${w.name} vuelve ${when(out.until, now) || 'más tarde'}` : meter ? `$(pulse) ${meter}` : '$(mail) Oficina';
    this.bar.tooltip = ['Abrir Pixel Office', u?.five && `5 horas: se renueva ${when(u.five.resets, now)}`, u?.week && `Semana: se renueva ${when(u.week.resets, now)}`].filter(Boolean).join('\n');
  }

  // ── Chats ──
  private addChat(worker: string, session?: string, title = ''): Chat {
    const chat = { key: randomUUID(), worker: this.worker(worker).id, title, log: [], helpers: new Map(), draft: '' } as unknown as Chat;
    const env = () => this.env(this.worker(chat.worker));
    chat.session = new Session({
      query, cwd: this.cwd, claudePath: findClaude, exists: fs.existsSync, env, memory: () => hasMemory(this.cwd),
      currentAccount: () => currentAccount(env()),
      sessionAccount: id => sessionAccount(id), // El historial es común a todas las cuentas.
      onLimits: i => { const k = this.meterKey(this.worker(chat.worker)); this.saveUsage(k, fromEvent(i, this.usage[k], Date.now())); },
      onCatalog: c => this.saveCatalog(this.meterKey(this.worker(chat.worker)), c),
      emit: m => this.fromChat(chat, m),
    });
    chat.session.setup = { ...this.ctx.globalState.get<Setup>(SETUP, {}) };
    chat.session.mode = this.ctx.globalState.get<Mode>(MODE, 'default');
    if (session) chat.session.reset(session);
    this.chats.push(chat);
    return chat;
  }
  private saveCatalog(key: string, c?: Catalog) {
    if (c) { this.catalogs[key] = c; void this.ctx.workspaceState.update(CATALOG, this.catalogs); }
    for (const w of this.workers) if (this.meterKey(w) === key) this.post({ t: 'catalog', worker: w.id, catalog: this.catalogs[key] });
  }
  /** Comandos y modelos: primero lo último conocido, y una vez por sesión se actualiza. */
  private async catalog(w: Worker) {
    const key = this.meterKey(w), exe = findClaude();
    if (this.catalogs[key]) this.saveCatalog(key);
    if (!this.fresh.has(key)) this.fresh.set(key, (async () => { const c = exe ? await askCatalog(query, exe, this.env(w), this.cwd) : undefined; if (!c) this.fresh.delete(key); this.saveCatalog(key, c); })());
    await this.fresh.get(key);
  }
  /** Lo que hay abierto en el editor ahora mismo. */
  private opened(): Open | undefined {
    const e = vscode.window.activeTextEditor;
    if (!e || e.document.uri.scheme !== 'file') return;
    const s = e.selection, file = shortPath(e.document.uri.fsPath, this.cwd);
    return s.isEmpty ? { file } : { file, from: s.start.line + 1, to: s.end.line + 1, text: e.document.getText(s).slice(0, 20000) };
  }
  editorChanged() {
    const o = this.opened(), base = o && path.basename(o.file);
    this.post({ t: 'open', on: this.share, name: o && (o.text ? `${base}:${o.from}${o.to !== o.from ? `-${o.to}` : ''}` : base) });
  }
  private async attach(key: string, uris: vscode.Uri[]) {
    const items: Attachment[] = [];
    for (const u of uris) {
      const media = IMAGES[path.extname(u.fsPath).slice(1).toLowerCase()], name = path.basename(u.fsPath);
      if (!media) items.push({ name, path: shortPath(u.fsPath, this.cwd).replaceAll('\\', '/') });
      else if ((await vscode.workspace.fs.stat(u)).size > 30e6) void vscode.window.showWarningMessage(`«${name}» pesa demasiado para adjuntarla.`);
      else items.push({ name, media, data: Buffer.from(await vscode.workspace.fs.readFile(u)).toString('base64') });
    }
    this.post({ t: 'attach', key, items });
  }
  watchMemory(): vscode.Disposable[] {
    return ['.recall', '.recall/{nodes,local}/*', '.recall/index.json', '.claude/settings*.json'].flatMap(p => {
      const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(this.cwd), p)), f = () => this.memoryChanged();
      return [w, w.onDidCreate(f), w.onDidChange(f), w.onDidDelete(f)];
    });
  }
  /** La memoria se puede instalar, quitar o cambiar con la oficina abierta. */
  memoryChanged(now = false) {
    clearTimeout(this.memoryTimer);
    this.memoryTimer = setTimeout(() => { const state = memoryState(this.cwd), k = JSON.stringify(state) ?? ''; if (now || k !== this.memory) { this.memory = k; this.post({ t: 'memory', state }); } }, now ? 0 : 250);
  }
  private chat(key: string) { return this.chats.find(c => c.key === key); }

  private fromChat(chat: Chat, m: ToView) {
    if (m.t === 'user' && !chat.title) { chat.title = m.text.replace(/\s+/g, ' ').slice(0, 60); this.sync(); }
    if (['user', 'wait', 'text', 'mark', 'action', 'end', 'memory', 'news', 'done'].includes(m.t)) { chat.log.push(m); if (chat.log.length > 6000) chat.log.splice(0, 1000); }
    if (m.t === 'helper') { const h = chat.helpers.get(m.helper.id); if (h) h.helper = m.helper; else chat.helpers.set(m.helper.id, { helper: m.helper, log: [] }); }
    if (m.t === 'in') { const l = chat.helpers.get(m.id)?.log; l?.push(m.m); if (l && l.length > 3000) l.splice(0, 500); }
    this.post({ t: 'chat', key: chat.key, m });
    if (m.t === 'user') chat.paused = false;
    if (m.t === 'done') { chat.paused = m.limit; this.sync(); void this.sendSessions(); void this.measure(MINUTE); }
    if (m.t === 'ask' || m.t === 'unask') setImmediate(() => this.status());
  }

  /** Guarda el estado y lo refleja en el panel. */
  private sync() {
    void this.ctx.workspaceState.update(CHATS, { active: this.chats.findIndex(c => c.key === this.active), list: this.chats.map(c => ({ worker: c.worker, title: c.title, session: c.session.id, handed: c.session.handedOver, setup: c.session.setup, mode: c.session.mode })) });
    this.post({
      t: 'office', active: this.active, workers: this.workers.map(w => ({ ...w, email: accountEmail(this.env(w)), usage: this.usage[this.meterKey(w)] })),
      chats: this.chats.map(c => ({ key: c.key, worker: c.worker, title: c.title, session: c.session.id, mode: c.session.mode, setup: c.session.setup })),
    });
    this.status();
  }

  post(m: OfficeMsg) { if (this.ready) void this.view?.webview.postMessage(m); }
  /** Para órdenes que abren el panel: espera a que esté listo. */
  postWhenReady(m: OfficeMsg) { if (this.ready) this.post(m); else this.later.push(m); }

  newChat(worker?: string) {
    // Un chat vacío de la misma persona ya sirve.
    const who = worker ?? this.chat(this.active)?.worker ?? 'main';
    const blank = this.chats.find(c => !c.session.id && !c.session.busy && !c.title && c.worker === who);
    this.active = (blank ?? this.addChat(who)).key;
    this.sync();
  }
  stop() { return this.chat(this.active)?.session.stop(); }
  dispose() { clearInterval(this.clock); clearTimeout(this.memoryTimer); for (const c of this.chats) c.session.dispose(); }

  private async loadHistory(c: Chat, all = false) {
    const id = c.session.id;
    if (id && !c.log.length) {
      let old: ToView[] = [];
      try { 
        const rows = await getSessionMessages(id, { dir: this.cwd });
        old = toEvents(rows, this.cwd, hasMemory(this.cwd));
        // La caché es de cada cuenta: tras un cambio de turno no sirve.
        if (c.session.id === id && !c.session.handedOver) c.session.cache ??= savedCache(rows as Parameters<typeof savedCache>[0]);
      } catch { /* se trata como borrado */ }
      if (c.session.id !== id) return;
      // Claude Code borra los chats antiguos: sin historial no se puede continuar.
      if (old.length) c.log.unshift(...old); else if (!c.session.busy) { c.session.reset(); c.title = ''; }
    }
    const from = all ? 0 : Math.max(0, c.log.length - PAGE);
    this.post({ t: 'chat', key: c.key, m: { t: 'history', log: c.log.slice(from), more: from, draft: c.draft, helpers: [...c.helpers.values()] } });
    c.session.replay();
  }

  /** Ayudante de un chat guardado: su conversación vive en un archivo aparte. */
  private async oldHelper(c: Chat, id: string) {
    const session = c.session.id, known = c.helpers.get(id);
    if (known || !session) return;
    let input: any, found: ToView[] = [];
    try {
      const dir = { dir: this.cwd };
      for (const m of await getSessionMessages(session, dir)) { const b = (m.message as any)?.content; if (Array.isArray(b)) input ??= b.find((x: any) => x?.type === 'tool_use' && x.id === id)?.input; }
      for (const agent of await listSubagents(session, dir)) {
        const rows = await getSubagentMessages(session, agent, dir), first = (rows[0]?.message as any)?.content;
        if (!input?.prompt || (typeof first === 'string' ? first : first?.find?.((b: any) => b?.type === 'text')?.text) !== input.prompt) continue;
        found = toEvents(rows.slice(1).map(m => ({ ...m, parent_tool_use_id: null })) as Parameters<typeof toEvents>[0], this.cwd, hasMemory(this.cwd)); break;
      }
    } catch { /* ya no está */ }
    if (c.session.id !== session) return;
    const now = Date.now();
    this.fromChat(c, { t: 'helper', helper: { id, name: String(input?.description ?? 'Encargo'), type: String(input?.subagent_type ?? ''), kind: hasMemory(this.cwd) ? guestOf(input?.subagent_type) : undefined, prompt: String(input?.prompt ?? ''), back: false, status: 'past', since: now, until: now } });
    for (const m of found.length ? found : [{ t: 'mark', text: 'Su conversación ya no está guardada' } as ToView]) this.fromChat(c, { t: 'in', id, m });
  }

  private async receive(m: ToHost): Promise<unknown> {
    switch (m.t) {
      case 'ready':
        this.ready = true;
        this.post(settings());
        this.sync(); this.editorChanged(); this.memoryChanged(true);
        for (const k of Object.keys(this.catalogs)) this.saveCatalog(k);
        await Promise.all(this.chats.map(c => this.loadHistory(c)));
        this.sync();
        for (const l of this.later.splice(0)) this.post(l);
        void this.measure(MINUTE);
        void this.catalog(this.worker(this.chat(this.active)?.worker ?? 'main'));
        return this.sendSessions();
      case 'refresh': return this.sync();
      case 'all': { const c = this.chat(m.key); return c && this.loadHistory(c, true); }
      case 'usage': return this.measure(10_000);
      case 'continue': { const c = this.chat(m.key); return c && this.carryOn(c); }
      case 'sessions': return this.sendSessions();
      case 'draft': { const c = this.chat(m.key); if (c) c.draft = m.text; return; }
      case 'send': {
        const files = m.files ?? [], images = files.flatMap(f => ('data' in f ? [f] : [])), paths = files.flatMap(f => ('path' in f ? [mention(f.path)] : []));
        const o = this.share ? this.opened() : undefined;
        return this.chat(m.key)?.session.send([m.text, paths.join(' ')].filter(Boolean).join('\n\n'), images, o && ideNote(o));
      }
      case 'setup': {
        const c = this.chat(m.key);
        if (!c) return;
        await c.session.setSetup(m.setup);
        await this.ctx.globalState.update(SETUP, c.session.setup); // Los chats nuevos empiezan con lo último elegido.
        return this.sync();
      }
      case 'catalog': { const c = this.chat(m.key); return c && this.catalog(this.worker(c.worker)); }
      case 'files': {
        if (!this.files || Date.now() - this.files.at > 20_000) this.files = { at: Date.now(), list: Promise.resolve(vscode.workspace.findFiles('**/*', '{**/node_modules/**,**/.git/**,**/dist/**,**/.next/**,**/build/**}', 20000)).then(l => l.map(u => shortPath(u.fsPath, this.cwd).replaceAll('\\', '/'))) };
        return this.post({ t: 'files', q: m.q, rows: findFiles(await this.files.list, m.q) });
      }
      case 'pick': { const u = await vscode.window.showOpenDialog({ canSelectMany: true, defaultUri: vscode.Uri.file(this.cwd), openLabel: 'Adjuntar', title: 'Adjuntar archivos o imágenes' }); return u && this.attach(m.key, u); }
      case 'drop': return this.attach(m.key, m.uris.map(u => vscode.Uri.parse(u)).filter(u => u.scheme === 'file').slice(0, 20));
      case 'share': this.share = m.on; await this.ctx.globalState.update(SHARE, m.on); return this.editorChanged();
      case 'terminal': { const c = this.chat(m.key); return c && this.terminal(this.worker(c.worker), `Claude Code: ${this.worker(c.worker).name}`, m.command); }
      case 'stophelper': return this.chat(m.key)?.session.stopHelper(m.id);
      case 'stopjob': return this.chat(m.key)?.session.stopJob(m.id);
      case 'output': return this.chat(m.key)?.session.output(m.id);
      case 'helper': { const c = this.chat(m.key); return c && this.oldHelper(c, m.id); }
      case 'stop': return this.chat(m.key)?.session.stop();
      case 'mode': {
        const c = this.chat(m.key);
        if (!c) return;
        await c.session.setMode(m.mode);
        // Los chats nuevos empiezan con el último modo elegido, salvo Plan, que es para una tarea concreta.
        if (c.session.mode !== 'plan') await this.ctx.globalState.update(MODE, c.session.mode);
        return this.sync();
      }
      case 'answer': return this.chat(m.key)?.session.answer(m.id, m.answer);
      case 'newchat': return this.newChat(m.worker);
      case 'focus': if (this.chat(m.key)) { this.active = m.key; this.sync(); } return;
      case 'closechat': {
        const c = this.chat(m.key);
        if (!c) return;
        if (c.session.busy && (await vscode.window.showWarningMessage('Este chat sigue trabajando. ¿Lo detengo y lo cierro?', { modal: true }, 'Detener y cerrar')) !== 'Detener y cerrar') return;
        const i = this.chats.indexOf(c);
        if (i < 0) return;
        this.chats.splice(i, 1); c.session.dispose();
        if (!this.chats.length) this.addChat(c.worker);
        if (this.active === c.key) this.active = this.chats[Math.min(i, this.chats.length - 1)].key;
        return this.sync();
      }
      case 'shift': {
        const c = this.chat(m.key), w = this.workers.find(x => x.id === m.worker);
        if (!c || !w || c.worker === w.id) return;
        // No se interrumpe el trabajo de nadie: la otra persona empieza un chat aparte.
        if (c.session.busy || c.session.waiting) return this.newChat(w.id);
        const before = this.accountDir(this.worker(c.worker));
        c.worker = w.id;
        if (before !== this.accountDir(w)) c.session.handOver();
        this.sync();
        if (c.log.length) this.fromChat(c, { t: 'mark', text: `${w.name} toma el turno` });
        return;
      }
      case 'open': {
        const there = this.chats.find(c => c.session.id === m.id);
        if (there) { this.active = there.key; return this.sync(); }
        const now = this.chat(this.active)!;
        const c = now.session.id || now.session.busy || now.title ? this.addChat(now.worker) : now;
        c.session.reset(m.id); c.log = []; c.helpers.clear();
        c.title = (await this.sessionRows()).find(r => r.id === m.id)?.title.slice(0, 60) ?? 'Chat anterior';
        this.active = c.key; this.sync();
        await this.loadHistory(c);
        return this.sync();
      }
      case 'saveWorker': {
        const old = this.workers.find(w => w.id === m.worker.id);
        // Quién usa qué cuenta se decide al contratar; después solo cambian nombre y aspecto.
        const w = cleanWorker(old ? { ...m.worker, own: old.own } : { ...m.worker, id: randomUUID() });
        if (old) this.workers[this.workers.indexOf(old)] = w;
        else {
          if (w.own) prepareAccount(this.accountDir(w)!, mainDir());
          this.workers.push(w);
        }
        await this.ctx.globalState.update(WORKERS, this.workers);
        if (old) return this.sync();
        await this.receive({ t: 'shift', key: m.key, worker: w.id });
        if (w.own) this.login(w);
        return;
      }
      case 'removeWorker': {
        const w = this.workers.find(x => x.id === m.id);
        if (!w || w.id === 'main') return;
        if (this.chats.some(c => c.worker === w.id && c.session.busy)) return vscode.window.showInformationMessage(`${w.name} está trabajando. Espera a que termine o detén su chat.`);
        const detail = w.own ? 'Se borrarán de este equipo su inicio de sesión y los ajustes de su cuenta. Tus chats se conservan.' : 'Tus chats se conservan.';
        if ((await vscode.window.showWarningMessage(`¿Despedir a ${w.name}?`, { modal: true, detail }, 'Despedir')) !== 'Despedir') return;
        for (const c of this.chats) if (c.worker === w.id) { c.worker = 'main'; if (w.own) c.session.handOver(); }
        this.workers = this.workers.filter(x => x !== w);
        await this.ctx.globalState.update(WORKERS, this.workers);
        if (w.own) { removeAccount(this.accountDir(w)!); delete this.usage[w.id]; this.resting.delete(w.id); await this.ctx.globalState.update(USAGE, this.usage); }
        return this.sync();
      }
      case 'login': return this.login(this.worker(m.worker));
      case 'file': return vscode.window.showTextDocument(vscode.Uri.file(path.resolve(this.cwd, m.path)), { preview: true });
    }
  }

  private login(w: Worker) { this.terminal(w, `Iniciar sesión: ${w.name}`, '/login'); }
  /** Abre Claude Code en la terminal con la cuenta de esta persona. */
  private terminal(w: Worker, name: string, command: string) {
    const exe = findClaude();
    if (!exe) return void vscode.window.showErrorMessage('No encuentro Claude Code. Instálalo o indica su ruta en `pixelOffice.claudePath`.');
    const js = /\.[cm]?js$/i.test(exe), dir = this.accountDir(w);
    // null quita la variable heredada en la terminal.
    const env = dir ? { CLAUDE_CONFIG_DIR: dir, ANTHROPIC_API_KEY: null, ANTHROPIC_AUTH_TOKEN: null, CLAUDE_CODE_OAUTH_TOKEN: null } : undefined;
    vscode.window.createTerminal({ name, shellPath: js ? 'node' : exe, shellArgs: [...(js ? [exe] : []), command], cwd: this.cwd, env }).show();
  }
  refresh() { this.fresh.clear(); for (const c of this.chats) void c.session.reload(); this.sync(); void this.measure(10_000); }

  private async sessionRows() {
    try {
      return (await listSessions({ dir: this.cwd, limit: 50 })).filter(s => !s.archived)
        .map(s => ({ id: s.sessionId, title: (s.customTitle || s.summary || s.firstPrompt || 'Sin título').slice(0, 120), when: s.lastModified }));
    } catch { return []; }
  }
  private async sendSessions() { this.post({ t: 'sessions', rows: await this.sessionRows() }); }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view; this.ready = false;
    const root = this.ctx.extensionUri, w = view.webview;
    w.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(root, 'dist'), vscode.Uri.joinPath(root, 'media')] };
    w.onDidReceiveMessage((m: ToHost) => this.receive(m).catch(e => vscode.window.showErrorMessage(`Pixel Office: ${e?.message ?? e}`)));
    view.onDidDispose(() => { if (this.view === view) { this.view = undefined; this.ready = false; } });
    const uri = (...p: string[]) => String(w.asWebviewUri(vscode.Uri.joinPath(root, ...p)));
    w.html = fs.readFileSync(vscode.Uri.joinPath(root, 'media', 'office.html').fsPath, 'utf8')
      .replaceAll('{{nonce}}', randomBytes(16).toString('hex')).replaceAll('{{csp}}', w.cspSource)
      .replaceAll('{{css}}', uri('media', 'office.css')).replaceAll('{{js}}', uri('dist', 'webview.js'));
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  bar.text = '$(mail) Oficina'; bar.tooltip = 'Abrir Pixel Office'; bar.command = 'pixelOffice.open'; bar.show();
  const office = new Office(ctx, bar);
  const right = () => config().get('side') === 'right';
  const show = () => vscode.commands.executeCommand(`${right() ? RIGHT : LEFT}.focus`);
  const move = async (side: 'left' | 'right') => {
    // Las versiones antiguas del editor no dejan que una extensión se coloque en la barra derecha.
    if (side === 'right' && !(await vscode.commands.getCommands(true)).includes(`${RIGHT}.focus`)) {
      await show();
      return void vscode.window.showInformationMessage('Esta versión del editor no permite moverla con un comando. Arrastra el icono de Pixel Office a la barra derecha: se quedará ahí.');
    }
    await config().update('side', side, vscode.ConfigurationTarget.Global);
    await show();
  };
  ctx.subscriptions.push(
    bar, office,
    // Dos ubicaciones, pero la condición `when` de cada vista deja visible solo una.
    ...[LEFT, RIGHT].map(v => vscode.window.registerWebviewViewProvider(v, office, { webviewOptions: { retainContextWhenHidden: true } })),
    vscode.commands.registerCommand('pixelOffice.moveRight', () => move('right')),
    vscode.commands.registerCommand('pixelOffice.moveLeft', () => move('left')),
    vscode.commands.registerCommand('pixelOffice.open', show),
    vscode.commands.registerCommand('pixelOffice.new', async () => { await show(); office.newChat(); }),
    vscode.commands.registerCommand('pixelOffice.stop', () => office.stop()),
    vscode.commands.registerCommand('pixelOffice.demo', async () => { await show(); office.postWhenReady({ t: 'demo' }); }),
    vscode.window.onDidChangeActiveTextEditor(() => office.editorChanged()),
    vscode.window.onDidChangeTextEditorSelection(() => office.editorChanged()),
    vscode.window.onDidCloseTerminal(() => office.refresh()),
    ...office.watchMemory(),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('pixelOffice.sound') || e.affectsConfiguration('pixelOffice.rest')) office.post(settings()); }),
  );
}
export function deactivate() {}
