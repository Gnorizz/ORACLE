
import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';

function run(command, args) {
  if (isWindows) {
    return spawn('cmd.exe', ['/d', '/s', '/c', command, ...args], {
      stdio: 'inherit',
      windowsVerbatimArguments: false,
    });
  }

  return spawn(command, args, {
    stdio: 'inherit',
  });
}

const vite = run('npm', ['run', 'dev']);

const compile = run('npm', ['run', 'electron:compile']);

compile.on('close', (code) => {
  if (code !== 0) {
    vite.kill();
    process.exit(code ?? 1);
  }

  setTimeout(() => {
    const electron = run('npx', ['electron', '.']);

    electron.on('close', () => {
      vite.kill();
      process.exit(0);
    });
  }, 1800);
});

process.on('SIGINT', () => {
  vite.kill();
  process.exit(0);
});
