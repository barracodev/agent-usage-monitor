import { execFile, spawn, spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';

const WINDOWS = process.platform === 'win32';
const system32 = file => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);

function isExecutable(file) {
  try { accessSync(file, constants.X_OK); return true; } catch { return false; }
}

/**
 * Resuelve un ejecutable en el PATH sin delegar en el shell, para no exponer la
 * línea de comandos a interpretación. Devuelve `null` si la herramienta no está.
 */
export function resolveExecutable(name, env = process.env) {
  if (name.includes(path.sep) || name.includes('/')) return isExecutable(name) ? name : null;
  const extensions = WINDOWS
    ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)
    : [''];
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(dir, name + extension);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Lanza una CLI local resolviendo antes su ruta real. En Windows los envoltorios
 * `.cmd`/`.bat` se ejecutan a través de ComSpec con argumentos literales, nunca
 * concatenando una cadena de shell.
 */
export function spawnCli(name, args, options = {}) {
  const env = options.env || process.env;
  const file = resolveExecutable(name, env);
  if (!file) throw new Error(`No encontré ${name} en el PATH`);
  const stdio = options.stdio || ['pipe', 'pipe', 'ignore'];
  const base = { stdio, windowsHide: true, env };
  if (WINDOWS && /\.(cmd|bat)$/i.test(file)) {
    const comspec = env.ComSpec || env.COMSPEC || 'cmd.exe';
    const quote = value => {
      const text = String(value);
      if (/[\r\n\0]/.test(text)) throw new Error('Argumento inválido para el wrapper de Windows');
      if (text.includes('%')) throw new Error('El carácter % no está soportado en rutas o argumentos del wrapper de Windows');
      return `"${text.replaceAll('"', '""')}"`;
    };
    // cmd.exe exige comillas exteriores adicionales cuando el ejecutable entre comillas sigue a /c.
    const command = `"${[file, ...args].map(quote).join(' ')}"`;
    return spawn(comspec, ['/d', '/v:off', '/s', '/c', command], { ...base, windowsVerbatimArguments: true });
  }
  return spawn(file, args, base);
}

/**
 * Termina una CLI con todos sus descendientes. En Windows `child.kill()` solo alcanza al cmd.exe
 * del envoltorio y deja viva a la CLI si no atiende el cierre de stdin. Al salir de la app hay que
 * esperar (`wait`): Windows cierra el cmd.exe con ella y taskkill ya no encontraría el árbol.
 */
export function killTree(child, wait = false) {
  if (!WINDOWS || !child.pid) { child.kill(); return; }
  if (child.exitCode !== null || child.signalCode !== null) return;
  const args = ['/pid', String(child.pid), '/t', '/f'];
  if (wait) { spawnSync(system32('taskkill.exe'), args, { stdio: 'ignore', windowsHide: true, timeout: 3000 }); return; }
  spawn(system32('taskkill.exe'), args, { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
}

/** Entradas de un valor Path de `reg query`, con sus variables expandidas. */
export function parseRegistryPath(output, env = process.env) {
  const value = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(output)?.[1].trim() || '';
  const names = new Map(Object.entries(env).map(([key, text]) => [key.toUpperCase(), text]));
  return value.replace(/%([^%]+)%/g, (match, name) => names.get(name.toUpperCase()) ?? match).split(';').filter(Boolean);
}

/**
 * Añade al PATH del proceso lo que se haya agregado en Windows desde que arrancó, para encontrar una
 * CLI recién instalada sin reiniciar la app. Devuelve si hubo entradas nuevas.
 */
export async function refreshPath() {
  if (!WINDOWS) return false;
  const keys = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'];
  const entries = await Promise.all(keys.map(key => new Promise(resolve => {
    execFile(system32('reg.exe'), ['query', key, '/v', 'Path'], { windowsHide: true, timeout: 5000 }, (error, stdout) => resolve(error ? [] : parseRegistryPath(stdout)));
  })));
  const current = (process.env.PATH || '').split(';').filter(Boolean);
  const known = new Set(current.map(entry => entry.toLowerCase()));
  const added = entries.flat().filter(entry => !known.has(entry.toLowerCase()) && known.add(entry.toLowerCase()));
  if (added.length) process.env.PATH = [...current, ...added].join(';');
  return added.length > 0;
}
