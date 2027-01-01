import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const key = (account?: unknown, org?: unknown) => (typeof account === 'string' ? `${account}/${typeof org === 'string' ? org : ''}` : undefined);

/** Correo de la cuenta, para distinguirlas en el panel. No sale de este equipo. */
export function accountEmail(env = process.env, home = os.homedir()): string | undefined {
  try { return JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'), 'utf8')).oauthAccount?.emailAddress; } catch { return undefined; }
}

/** Entorno para una cuenta con carpeta propia. Las credenciales heredadas taparían su inicio de sesión. */
export function accountEnv(dir: string | undefined, env = process.env): NodeJS.ProcessEnv {
  if (!dir) return env;
  const e: NodeJS.ProcessEnv = { ...env, CLAUDE_CONFIG_DIR: dir };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']) delete e[k];
  return e;
}

/** Prepara la carpeta de una cuenta: inicio de sesión aparte, historial e instrucciones personales compartidos. */
export function prepareAccount(dir: string, main: string) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(main, 'projects'), { recursive: true });
  for (const name of ['projects', 'skills', 'agents', 'commands']) {
    const from = path.join(main, name), to = path.join(dir, name);
    // 'junction' permite enlazar carpetas en Windows sin ser administrador.
    if (fs.existsSync(from) && !fs.existsSync(to)) fs.symlinkSync(from, to, 'junction');
  }
  const from = path.join(main, 'CLAUDE.md'), to = path.join(dir, 'CLAUDE.md');
  if (fs.existsSync(from) && !fs.existsSync(to)) { try { fs.symlinkSync(from, to, 'file'); } catch { fs.copyFileSync(from, to); } }
}

/** Borra la carpeta de una cuenta. Primero suelta los enlaces, para no tocar nunca el historial compartido. */
export function removeAccount(dir: string) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) { const p = path.join(dir, name); if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p); }
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Cuenta con la que Claude Code tiene la sesión iniciada ahora. */
export function currentAccount(env = process.env, home = os.homedir()): string | undefined {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'), 'utf8')).oauthAccount;
    return key(o?.accountUuid, o?.organizationUuid);
  } catch { return undefined; }
}

/** Última cuenta que usó una conversación, según su transcripción local. */
export async function sessionAccount(id: string, env = process.env, home = os.homedir()): Promise<string | undefined> {
  if (!/^[\w-]+$/.test(id)) return;
  const root = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects');
  let dirs: string[];
  try { dirs = fs.readdirSync(root); } catch { return; }
  const file = dirs.map(d => path.join(root, d, `${id}.jsonl`)).find(f => fs.existsSync(f));
  if (!file) return;
  let last: string | undefined;
  for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    if (!line.includes('"accountUuid"')) continue;
    try { const a = JSON.parse(line).attachment; last = key(a?.accountUuid, a?.organizationUuid) ?? last; } catch { /* línea a medio escribir */ }
  }
  return last;
}
