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
  assert.equal(config.NODE_ENV, undefined);
});

test('local files override earlier values but cannot opt into AWS', async t => {
  const dir = await fixture(t);
  await writeFile(join(dir, '.env'), 'PORT=3100\nGOOGLE_CLIENT_ID=from-file\nNODE_ENV=production\nGMAIL_VIEWER_SECRET_NAME=/demo');
  await writeFile(join(dir, '.env.local'), 'PORT=3200\nSESSION_SECRET="quoted # value"\nNODE_ENV=test');
  const config = await loadConfig({ APP_ENV: 'test', NODE_ENV: 'development', GOOGLE_CLIENT_ID: 'from-env' }, dir, noAws);
  assert.equal(config.PORT, 3200);
  assert.equal(config.GOOGLE_CLIENT_ID, 'from-file');
  assert.equal(config.SESSION_SECRET, 'quoted # value');
  assert.equal(config.NODE_ENV, 'test');
  assert.ok(!('GMAIL_VIEWER_SECRET_NAME' in config));
});

test('local mode and blank secret names skip AWS', async t => {
  const dir = await fixture(t);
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
      return JSON.stringify({ GOOGLE_CLIENT_SECRET: 'from-secret', NODE_ENV: 'test' });
    });
    assert.equal(config.GOOGLE_CLIENT_SECRET, 'from-secret');
    assert.equal(config.PORT, 3500);
    assert.equal(config.NODE_ENV, 'test');
  }
});

test('production mode from .env secures cookies and disables the OAuth debug endpoint', { timeout: 10000 }, async t => {
  const dir = await fixture(t);
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  await writeFile(join(dir, '.env'), `NODE_ENV=production\nPORT=${port}`);

  const env = { ...process.env };
  delete env.NODE_ENV;
  delete env.APP_ENV;
  delete env.GMAIL_VIEWER_SECRET_NAME;
  delete env.BASE_URL;
  const server = spawn(process.execPath, [fileURLToPath(new URL('../dist/server.js', import.meta.url))], {
    cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => server.kill());
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(([code]) => { throw new Error(`Server exited with ${code}`); }),
  ]);

  const base = `http://127.0.0.1:${port}`;
  const response = await fetch(`${base}/debug/oauth`);
  assert.equal(response.status, 404);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /;\s*Secure/i);
  assert.match(cookie, /;\s*SameSite=None/i);

  const logout = await fetch(`${base}/logout`, { headers: { cookie }, redirect: 'manual' });
  assert.match(logout.headers.get('set-cookie'), /;\s*Secure/i);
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
