// Abre un editor de verdad con la extensión y un Claude Code de mentira.
// PIXEL_EDITOR: ruta de un editor ya instalado; si falta, se descarga VS Code. VSCODE_VERSION elige cuál.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';
const root = path.resolve(import.meta.dirname, '../..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-')), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const executablePath = process.env.PIXEL_EDITOR || await (await import('@vscode/test-electron')).downloadAndUnzipVSCode(process.env.VSCODE_VERSION || 'stable');
// Se instala como lo haría el editor; en modo de desarrollo se permitirían API que al publicar no existen.
const ext = path.join(tmp, 'ext', `${pkg.publisher}.${pkg.name}-${pkg.version}`), work = path.join(tmp, 'proyecto'), user = path.join(tmp, 'datos/User');
for (const d of [ext, work, user]) fs.mkdirSync(d, { recursive: true });
for (const f of ['package.json', 'dist', 'media']) fs.cpSync(path.join(root, f), path.join(ext, f), { recursive: true });
fs.writeFileSync(path.join(work, 'hola.txt'), 'hola');
fs.writeFileSync(path.join(user, 'settings.json'), JSON.stringify({ 'pixelOffice.claudePath': path.join(root, 'test/e2e/fake-claude.mjs'), 'pixelOffice.sound': false, 'pixelOffice.side': process.env.PIXEL_SIDE || 'left', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'workbench.startupEditor': 'none', 'window.titleBarStyle': 'custom', 'extensions.autoCheckUpdates': false }));
const app = await _electron.launch({ executablePath, timeout: 60000, env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(tmp, 'claude') }, args: ['--no-sandbox', '--disable-gpu', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', `--user-data-dir=${path.join(tmp, 'datos')}`, `--extensions-dir=${path.join(tmp, 'ext')}`, work] });
const errors = [], known = /contribSecondarySidebar/; // Antes de 1.106 la barra derecha era experimental.
let w, f;
const until = async (what, get, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await Promise.resolve().then(get).catch(() => undefined); if (v) return v; if (Date.now() > end) throw new Error(`No llegó: ${what}`); await new Promise(r => setTimeout(r, 150)); } };
try {
  w = await app.firstWindow();
  w.on('console', m => { if (m.type() === 'error' && /dist\/webview\.js|Content Security|happy-fox-devs/i.test(m.text()) && !known.test(m.text())) errors.push(m.text()); });
  await w.waitForSelector('.activitybar', { timeout: 60000 });
  const panel = async () => { for (const x of w.frames()) if (x !== w.mainFrame() && await x.$('#office, #text').catch(() => null)) return x; };
  // El botón de la cabecera abre la oficina en cualquiera de los dos lados.
  const icon = w.locator('[aria-label*="Pixel Office"], [aria-label*="Oficina"]').first(); await icon.waitFor({ timeout: 40000 });
  // Un segundo clic la cerraría: solo se repite si pasa un rato sin abrirse.
  for (let i = 0; i < 4 && !(await panel()); i++) { await icon.click().catch(() => {}); await until('oficina', panel, 8000).catch(() => {}); }
  f = await until('panel', panel);
  const see = s => f.evaluate(q => document.querySelector(q)?.textContent, s);
  // Se escribe cuanto antes: lo que se teclea mientras carga no debe perderse.
  await f.fill('#text', 'hola'); await until('chat abierto', () => f.$('#chats [role=tab], #chats .tab, #chats button')); await new Promise(r => setTimeout(r, 1000));
  assert.equal(await f.inputValue('#text'), 'hola'); await f.press('#text', 'Enter');
  await until('animación de la lectura', async () => /Leyendo|Correo/.test(await see('#caption')));
  await until('permiso', () => f.$('.ask .allow')); await f.click('.ask .allow');
  await until('respuesta', async () => /Respuesta de prueba: allow/.test(await see('#log')));
  // Un bloque que crece de golpe no debe dejar el chat a medias.
  await f.evaluate(() => { const d = document.createElement('div'); d.style.height = '900px'; document.querySelector('#log .talk').append(d); });
  await until('seguir lo último', () => f.evaluate(() => { const l = document.querySelector('#log'); return l.scrollTop > 100 && l.scrollHeight - l.scrollTop - l.clientHeight < 4; }), 4000);
  await until('botón de tareas', async () => /1/.test(await see('#crew'))); await f.click('#crew'); await f.click('.jobs .seat');
  await until('salida de la tarea', async () => /caso 2 ok/.test(await see('#joutput'))); await f.click('#leave');
  await until('aviso de fin', async () => /Terminó «Vigilar cambios»/.test(await see('#log')));
  // Control remoto: enlace, mensaje que llega de fuera y desconexión.
  await f.fill('#text', '/rc'); await f.press('#text', 'Escape'); await f.press('#text', 'Enter');
  await until('enlace remoto', () => f.$('#farbox .qr a[href="https://claude.ai/code/session_prueba"]'));
  await until('mensaje del móvil', async () => /hola desde el móvil.*Por control remoto/.test(await see('#log'))); await until('respuesta al móvil', async () => /Recibido en el equipo/.test(await see('#log')));
  if (process.env.PIXEL_SHOT) await w.screenshot({ path: process.env.PIXEL_SHOT });
  await f.click('#farbox .btns button:last-child'); await until('remoto apagado', async () => /Control remoto desactivado/.test(await see('#log')));
  assert.deepEqual(errors, []); console.log(`Editor ${await app.evaluate(({ app: a }) => a.getVersion())}: todo bien`);
} catch (e) {
  fs.mkdirSync(path.join(root, 'test-results'), { recursive: true }); await w?.screenshot({ path: path.join(root, 'test-results/fallo.png') }).catch(() => {}); console.error(errors.join('\n')); console.error('PANEL', JSON.stringify(await f?.evaluate(() => ({ caption: document.querySelector('#caption')?.textContent, log: document.querySelector('#log')?.innerText.slice(0, 1500), text: document.querySelector('#text')?.value, ask: document.querySelector('.ask')?.textContent.slice(0, 300), visible: document.visibilityState })).catch(String))); for (const x of w?.frames() ?? []) console.error('marco', x.url().slice(0, 120), await x.evaluate(() => [...document.querySelectorAll('[id]')].slice(0, 12).map(n => n.id).join(' ')).catch(() => '?')); console.error(e); process.exitCode = 1;
} finally { await app.close().catch(() => {}); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
