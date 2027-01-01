import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Env { platform: NodeJS.Platform; home: string; env: NodeJS.ProcessEnv; isFile: (p: string) => boolean; realpath: (p: string) => string }
const real: Env = {
  platform: process.platform, home: os.homedir(), env: process.env,
  isFile: p => { try { return fs.statSync(p).isFile(); } catch { return false; } },
  realpath: p => { try { return fs.realpathSync(p); } catch { return p; } },
};

/** Busca `claude`. Devuelve un binario o un .js que el SDK pueda lanzar directamente. */
export function locateClaude(configured: string, officialExtension: string | undefined, e: Env = real): string | undefined {
  const win = e.platform === 'win32', p = win ? path.win32 : path.posix;
  const usable = (file: string): string | undefined => {
    if (!e.isFile(file)) return;
    // npm en Windows instala un .cmd, que no se puede lanzar sin shell: se busca lo que envuelve.
    if (win && !/\.(exe|[cm]?js)$/i.test(file)) {
      const pkg = p.join(p.dirname(file), 'node_modules', '@anthropic-ai', 'claude-code');
      return [p.join(pkg, 'bin', 'claude.exe'), p.join(pkg, 'cli.js')].find(e.isFile);
    }
    return e.realpath(file);
  };
  if (configured.trim()) return usable(configured.trim().replace(/^~(?=[\\/])/, e.home));

  const names = win ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const PATH = e.env.PATH ?? e.env.Path ?? '';
  const dirs = [
    ...PATH.split(p.delimiter).filter(Boolean),
    p.join(e.home, '.local', 'bin'), p.join(e.home, '.claude', 'local'),
    ...(win ? [p.join(e.env.APPDATA ?? p.join(e.home, 'AppData', 'Roaming'), 'npm')]
      : ['/opt/homebrew/bin', '/usr/local/bin', p.join(e.home, '.npm-global', 'bin')]),
  ];
  for (const d of dirs) for (const n of names) { const hit = usable(p.join(d, n)); if (hit) return hit; }
  if (officialExtension) return usable(p.join(officialExtension, 'resources', 'native-binary', names[0]));
  return undefined;
}
