import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as vscode from 'vscode';
import { getSessionMessages, listSessions, query } from '@anthropic-ai/claude-agent-sdk';
import { currentAccount, sessionAccount } from './account.ts';
import { locateClaude } from './locate.ts';
import type { ToHost, ToView } from './protocol.ts';
import { Session, toMails } from './session.ts';

const VIEW = 'pixelOffice.view';
const config = () => vscode.workspace.getConfiguration('pixelOffice');
const findClaude = () => locateClaude(config().get('claudePath', ''), vscode.extensions.getExtension('anthropic.claude-code')?.extensionPath);

class Office implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;
  private ready = false;
  private backlog: ToView[] = [];
  private cwd = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? os.homedir();
  private root: vscode.Uri;
  readonly session: Session;

  constructor(root: vscode.Uri) {
    this.root = root;
    this.session = new Session({
      query, cwd: this.cwd, claudePath: findClaude, exists: fs.existsSync, currentAccount, sessionAccount,
      emit: m => { this.post(m); if (m.t === 'done') void this.sendSessions(); },
    });
  }

  post(m: ToView) { if (this.ready) void this.view?.webview.postMessage(m); else this.backlog.push(m); }

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view; this.ready = false;
    view.webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.root, 'dist'), vscode.Uri.joinPath(this.root, 'media')] };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((m: ToHost) => this.receive(m).catch(e => vscode.window.showErrorMessage(`Pixel Office: ${e?.message ?? e}`)));
    view.onDidDispose(() => { if (this.view === view) { this.view = undefined; this.ready = false; } });
  }

  private async receive(m: ToHost) {
    switch (m.t) {
      case 'ready':
        this.ready = true;
        this.post({ t: 'config', sound: config().get('sound', true), folder: path.basename(this.cwd) });
        this.post({ t: 'mode', mode: this.session.mode });
        for (const b of this.backlog.splice(0)) this.post(b);
        return this.sendSessions();
      case 'send': return this.session.send(m.text);
      case 'stop': return this.session.stop();
      case 'new': return this.fresh();
      case 'answer': return this.session.answer(m.id, m.answer);
      case 'mode': return this.session.setMode(m.mode);
      case 'sessions': return this.sendSessions();
      case 'open': {
        const mails = toMails(await getSessionMessages(m.id, { dir: this.cwd }));
        this.session.reset(m.id);
        this.post({ t: 'history', title: '', mails });
        return this.sendSessions();
      }
      case 'file': {
        const file = path.resolve(this.cwd, m.path);
        await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true });
        return;
      }
      case 'login': {
        const exe = findClaude();
        if (!exe) return;
        const js = /\.[cm]?js$/i.test(exe);
        vscode.window.createTerminal({ name: 'Claude: iniciar sesión', shellPath: js ? 'node' : exe, shellArgs: [...(js ? [exe] : []), '/login'], cwd: this.cwd }).show();
      }
    }
  }

  fresh() { this.session.reset(); this.post({ t: 'history', title: '', mails: [] }); void this.sendSessions(); }

  private async sendSessions() {
    try {
      const rows = (await listSessions({ dir: this.cwd, limit: 50 })).filter(s => !s.archived)
        .map(s => ({ id: s.sessionId, title: (s.customTitle || s.summary || s.firstPrompt || 'Sin título').slice(0, 120), when: s.lastModified }));
      this.post({ t: 'sessions', rows, current: this.session.id });
    } catch { /* Carpeta sin conversaciones todavía. */ }
  }

  private html(w: vscode.Webview) {
    const nonce = randomBytes(16).toString('hex');
    const uri = (...p: string[]) => w.asWebviewUri(vscode.Uri.joinPath(this.root, ...p));
    return fs.readFileSync(vscode.Uri.joinPath(this.root, 'media', 'office.html').fsPath, 'utf8')
      .replaceAll('{{nonce}}', nonce).replaceAll('{{csp}}', w.cspSource)
      .replaceAll('{{css}}', String(uri('media', 'office.css'))).replaceAll('{{js}}', String(uri('dist', 'webview.js')));
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  const office = new Office(ctx.extensionUri);
  const show = () => vscode.commands.executeCommand(`${VIEW}.focus`);
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  item.text = '$(mail) Oficina'; item.tooltip = 'Abrir Pixel Office'; item.command = 'pixelOffice.open'; item.show();
  ctx.subscriptions.push(
    item, { dispose: () => office.session.dispose() },
    vscode.window.registerWebviewViewProvider(VIEW, office, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('pixelOffice.open', show),
    vscode.commands.registerCommand('pixelOffice.new', async () => { await show(); office.fresh(); }),
    vscode.commands.registerCommand('pixelOffice.stop', () => office.session.stop()),
    vscode.commands.registerCommand('pixelOffice.demo', async () => { await show(); office.post({ t: 'demo' }); }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('pixelOffice.sound')) office.post({ t: 'config', sound: config().get('sound', true), folder: '' });
    }),
  );
}
export function deactivate() {}
