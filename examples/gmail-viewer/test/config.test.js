import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../dist/config.js';

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'gmail-viewer-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const noAws = async () => assert.fail('Unexpected AWS request');

test('starts in setup mode with no credentials or files', async t => {
  const config = await loadConfig({}, await fixture(t), noAws);
  assert.equal(config.PORT, 3000);
  assert.equal(config.GOOGLE_CLIENT_ID, '');
  assert.equal(config.GOOGLE_CLIENT_SECRET, '');
  assert.equal(config.NODE_ENV, 'development');
});

test('local files override earlier values but cannot opt into AWS', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, '.env'), 'PORT=3100\nGOOGLE_CLIENT_ID=from-file\nGMAIL_VIEWER_SECRET_NAME=/demo\nNODE_ENV=production');
  await writeFile(join(dir, '.env.local'), 'PORT=3200\nSESSION_SECRET="quoted # value"');
  const config = await loadConfig({ APP_ENV: 'test', NODE_ENV: 'development', GOOGLE_CLIENT_ID: 'from-env' }, dir, noAws);
  assert.equal(config.PORT, 3200);
  assert.equal(config.GOOGLE_CLIENT_ID, 'from-file');
  assert.equal(config.SESSION_SECRET, 'quoted # value');
  assert.equal(config.NODE_ENV, 'production');
  assert.ok(!('GMAIL_VIEWER_SECRET_NAME' in config));
});

test('local overrides and secrets determine the effective mode without changing the AWS stage', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, '.env'), 'NODE_ENV=production\nGMAIL_VIEWER_SECRET_NAME=/file');
  await writeFile(join(dir, '.env.local'), 'NODE_ENV=test');
  assert.equal((await loadConfig({}, dir, noAws)).NODE_ENV, 'test');
  const config = await loadConfig(
    { NODE_ENV: 'development', GMAIL_VIEWER_SECRET_NAME: '/demo' },
    dir,
    async id => {
      assert.equal(id, '/dev/demo');
      return JSON.stringify({ NODE_ENV: 'production' });
    },
  );
  assert.equal(config.NODE_ENV, 'production');
});

test('local mode and blank secret names skip AWS', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, '.env'), 'NODE_ENV=production');
  await loadConfig({ GMAIL_VIEWER_SECRET_NAME: '/demo' }, dir, noAws);
  await loadConfig({ APP_ENV: 'local', NODE_ENV: 'production', GMAIL_VIEWER_SECRET_NAME: '/demo' }, dir, noAws);
  await loadConfig({ NODE_ENV: 'production', GMAIL_VIEWER_SECRET_NAME: ' ' }, dir, noAws);
});

test('explicit secret overrides local settings under the existing environment prefix', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, '.env.local'), 'GOOGLE_CLIENT_SECRET=from-file\nPORT=3500');
  const env = { GMAIL_VIEWER_SECRET_NAME: '/demo', NODE_ENV: 'production' };
  for (const [stage, prefix] of [['development', '/dev'], ['test', '/test'], [undefined, '/production']]) {
    const config = await loadConfig({ ...env, APP_ENV: stage }, dir, async id => {
      assert.equal(id, prefix + '/demo');
      return JSON.stringify({ GOOGLE_CLIENT_SECRET: 'from-secret' });
    });
    assert.equal(config.GOOGLE_CLIENT_SECRET, 'from-secret');
    assert.equal(config.PORT, 3500);
  }
});

test('rejects invalid ports and malformed secrets without exposing their contents', async t => {
  const dir = await fixture(t);
  await assert.rejects(loadConfig({ PORT: '65536' }, dir, noAws), /PORT/);
  const env = { APP_ENV: 'test', GMAIL_VIEWER_SECRET_NAME: '/demo' };
  for (const raw of [undefined, 'private value', 'null', '[]']) {
    await assert.rejects(loadConfig(env, dir, async () => raw), {
      message: 'Expected a JSON object in the Gmail viewer secret',
    });
  }
});

test('server uses the local mode for cookies and the OAuth debug endpoint', async t => {
  for (const mode of ['production', 'development']) {
    const dir = await fixture(t);
    const listener = createServer();
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
    await writeFile(join(dir, '.env'), `NODE_ENV=${mode}\nPORT=${port}`);
    const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
      cwd: dir,
      env: { PATH: process.env.PATH },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await once(child, 'exit');
      }
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server did not start')), 10000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Server exited before starting')); });
      child.stdout.on('data', data => {
        if (data.toString().includes('Gmail Viewer running')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const url = `http://127.0.0.1:${port}`;
    const login = await fetch(`${url}/login`);
    const cookie = login.headers.get('set-cookie');
    assert.ok(cookie);
    assert.equal(/;\s*secure/i.test(cookie), mode === 'production');
    assert.match(cookie, mode === 'production' ? /SameSite=None/i : /SameSite=Lax/i);
    const debug = await fetch(`${url}/debug/oauth`);
    assert.equal(debug.status, mode === 'production' ? 404 : 200);
    const logout = await fetch(`${url}/logout`, { redirect: 'manual' });
    const clearedCookie = logout.headers.get('set-cookie');
    assert.ok(clearedCookie);
    assert.equal(/;\s*secure/i.test(clearedCookie), mode === 'production');
  }
});
