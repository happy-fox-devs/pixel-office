import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const key = (account?: unknown, org?: unknown) => (typeof account === 'string' ? `${account}/${typeof org === 'string' ? org : ''}` : undefined);

/** Correo de la sesión iniciada en Claude Code. Solo se muestra; no sale de este equipo. */
export function accountEmail(env = process.env, home = os.homedir()): string | undefined {
  try { return JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'), 'utf8')).oauthAccount?.emailAddress; } catch { return undefined; }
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
