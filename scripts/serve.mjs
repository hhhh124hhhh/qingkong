import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const URL = 'http://127.0.0.1:5199/';

export function startDev({ quiet = false } = {}) {
  const child = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5199'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const log = [];
  const onData = (d) => {
    const s = String(d);
    log.push(s);
    if (!quiet) process.stdout.write(s);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const stop = () => { try { child.kill('SIGTERM'); } catch { /* gone */ } };
  child.on('exit', stop);
  return {
    child, log, stop, url: URL,
    ready: new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = setInterval(async () => {
        if (child.exitCode !== null) { clearInterval(tick); reject(new Error('vite exited: ' + log.join(''))); return; }
        try {
          const r = await fetch(URL, { signal: AbortSignal.timeout(1500) });
          if (r.ok) { clearInterval(tick); resolve(); }
        } catch { /* not up yet */ }
        if (Date.now() - t0 > 60000) { clearInterval(tick); reject(new Error('vite did not come up')); }
      }, 300);
    }),
  };
}

if (process.argv[1] && process.argv[1].endsWith('serve.mjs')) {
  const s = startDev();
  await s.ready;
  process.stdout.write(`\n《清空》 dev server: ${s.url}\n`);
  process.on('SIGINT', () => { s.stop(); process.exit(0); });
  await new Promise(() => {});
}
