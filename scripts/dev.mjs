import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const paths = ['../api/server.mjs', '../node_modules/next/dist/bin/next'];
const argumentsByProcess = [['--watch', fileURLToPath(new URL(paths[0], import.meta.url))],
  [fileURLToPath(new URL(paths[1], import.meta.url)), 'dev', '--hostname', '127.0.0.1']];
const children = argumentsByProcess.map(args => spawn(process.execPath, args, { stdio: 'inherit' }));
let closing = false;

function stop(code) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null) child.kill();
}

for (const child of children) {
  child.once('exit', code => stop(code ?? 1));
  child.once('error', error => { console.error(error.message); stop(1); });
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => stop(0));
