import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmodSync } from 'node:fs';
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { killTree, parseRegistryPath, resolveExecutable, spawnCli } from '../src/main/process.js';

test('resolveExecutable busca en el PATH sin usar el shell', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'usage-monitor-bin-'));
  const name = process.platform === 'win32' ? 'herramienta.cmd' : 'herramienta';
  const file = path.join(dir, name);
  await writeFile(file, '');
  chmodSync(file, 0o755);

  // La extensión sale del PATHEXT, que en Windows viene en mayúsculas y no distingue caso.
  const env = { PATH: dir, PATHEXT: '.CMD' };
  assert.equal(resolveExecutable('herramienta', env).toLowerCase(), file.toLowerCase());
  assert.equal(resolveExecutable('no-existe', env), null);
});

test('spawnCli ejecuta un wrapper cmd aunque su ruta tenga espacios', { skip: process.platform !== 'win32' }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'usage monitor bin-'));
  const file = path.join(dir, 'herramienta.cmd');
  await writeFile(file, '@echo off\r\necho %~1\r\n');

  const child = spawnCli('herramienta', ['hola mundo'], {
    env: { ...process.env, PATH: dir, PATHEXT: '.CMD' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'close');

  assert.equal(code, 0, stderr);
  assert.equal(stdout.trim(), 'hola mundo');
});

test('spawnCli rechaza con claridad porcentajes en rutas cmd sin ejecutarlos', { skip: process.platform !== 'win32' }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'usage-monitor-100%-'));
  const file = path.join(dir, 'herramienta.cmd');
  try {
    await writeFile(file, '@echo off\r\necho inesperado\r\n');
    assert.throws(() => spawnCli('herramienta', [], {
      env: { ...process.env, PATH: dir, PATHEXT: '.CMD' },
    }), /%.*wrapper de Windows/);
  } finally { await unlink(file); await rmdir(dir); }
});

test('killTree termina también a la CLI que lanzó el wrapper aunque ignore el cierre de stdin', { skip: process.platform !== 'win32' }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'usage-monitor-tree-'));
  const script = path.join(dir, 'colgada.mjs');
  const wrapper = path.join(dir, 'herramienta.cmd');
  const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
  await writeFile(script, 'console.log(process.pid); setInterval(() => {}, 1000);');
  await writeFile(wrapper, `@echo off\r\n"${process.execPath}" "%~dp0colgada.mjs"\r\n`);
  try {
    for (const wait of [false, true]) {
      const child = spawnCli('herramienta', [], { env: { ...process.env, PATH: dir, PATHEXT: '.CMD' } });
      const [chunk] = await once(child.stdout, 'data');
      const pid = Number(String(chunk));
      assert.equal(alive(pid), true);
      const closed = once(child, 'close');
      child.stdin.end();
      killTree(child, wait);
      await closed;
      for (let tries = 0; alive(pid) && tries < 50; tries++) await new Promise(resolve => setTimeout(resolve, 20));
      const survived = alive(pid);
      if (survived) process.kill(pid);
      assert.equal(survived, false, 'la CLI no debe sobrevivir a su wrapper');
    }
  } finally { await unlink(script); await unlink(wrapper); await rmdir(dir); }
});

test('parseRegistryPath expande variables y tolera una salida sin Path', () => {
  const output = '\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %UserProfile%\\bin;C:\\Program Files\\Tool;%NADA%\\x;\r\n\r\n';
  assert.deepEqual(parseRegistryPath(output, { USERPROFILE: 'C:\\Users\\test' }), ['C:\\Users\\test\\bin', 'C:\\Program Files\\Tool', '%NADA%\\x']);
  assert.deepEqual(parseRegistryPath('ERROR'), []);
});
