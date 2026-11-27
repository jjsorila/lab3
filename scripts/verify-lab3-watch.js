import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const rootEnv = fileURLToPath(new URL('../.env', import.meta.url));
const original = fs.readFileSync(rootEnv, 'utf8');
assert.match(original, /^FAQ_MODEL=.+$/m, 'FAQ_MODEL must be configured before this check.');
const port = '4402';
const env = { ...process.env, INVENTORY_MANAGER_PORT: port };
delete env.FAQ_MODEL;
const child = spawn(process.execPath, ['--watch', '--watch-path=.', '--watch-path=../.env', '--env-file=../.env', 'src/server.js'], {
  cwd: fileURLToPath(new URL('../inventory-manager', import.meta.url)), env, stdio: 'ignore', windowsHide: true
});
const expected = original.match(/^FAQ_MODEL=(.+)$/m)[1].trim().replace(/^['"]|['"]$/g, '');
async function waitForModel(model) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const health = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(500) }).then((response) => response.json());
      if (health.agents.find(({ id }) => id === 'faq_agent')?.model === model) return;
    } catch { /* A watch restart briefly closes the listener. */ }
    await delay(200);
  }
  throw new Error(`Watch did not publish FAQ_MODEL=${model}.`);
}
try {
  await waitForModel(expected);
  fs.writeFileSync(rootEnv, original.replace(/^FAQ_MODEL=.+$/m, 'FAQ_MODEL=lab3-watch-verification'));
  await waitForModel('lab3-watch-verification');
  fs.writeFileSync(rootEnv, original);
  await waitForModel(expected);
  console.log('PASS: root .env watch publishes FAQ model changes and restores the original model.');
} finally {
  fs.writeFileSync(rootEnv, original);
  if (process.platform === 'win32') {
    await new Promise((resolve) => {
      const cleanup = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      cleanup.on('exit', resolve);
    });
  } else child.kill('SIGTERM');
}
