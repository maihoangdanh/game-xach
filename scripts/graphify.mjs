import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const environment = path.join(root, '.tools', 'graphify');
const python = path.join(environment, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const [command, ...args] = process.argv.slice(2);
function run(executable, argv) {
  const result = spawnSync(executable, argv, {
    cwd: root, stdio: 'inherit', shell: false,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  if (result.error) { console.error(result.error.message); process.exit(1); }
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (command === 'setup') {
  const hostPython = process.env.GRAPHIFY_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  if (!existsSync(python)) run(hostPython, ['-m', 'venv', environment]);
  run(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '-r', 'scripts/graphify-requirements.txt']);
  run(python, ['-m', 'graphify', '--version']);
} else {
  if (!existsSync(python)) { console.error('Run npm run graph:setup first (Python 3.11.5–3.14 required).'); process.exit(1); }
  const exclusions = ['node_modules/**', '**/dist/**', '.tools/**', '.agents/**', '.codex/**', '.npm-cache/**', '.test-data/**', 'coverage/**', 'graphify-out/**', '.env', '.env.*', 'package-lock.json'];
  const cliArgs = command === 'build'
    ? ['extract', '.', '--code-only', '--max-workers', '2', ...exclusions.flatMap(value => ['--exclude', value]), ...args]
    : command ? [command, ...args] : ['--help'];
  run(python, ['-m', 'graphify', ...cliArgs]);
  if (command === 'build') run(python, ['-m', 'graphify', 'cluster-only', '.', '--no-label']);
}
