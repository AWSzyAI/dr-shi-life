'use strict';

const { readFileSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

// This script is sent on stdin. No desktop credentials or dynamic shell arguments.
const prepare = `set -eu
export GIT_TERMINAL_PROMPT=0
root="$HOME/dev/dr-shi-life"
url=https://github.com/AWSzyAI/dr-shi-life.git
if [ ! -e "$root" ] && [ ! -L "$root" ]; then
  git clone -- "$url" "$root" >&2
fi
cd "$root"
test -d .git || { echo "Expected a primary Git checkout at $root" >&2; exit 1; }
case "$(git remote get-url origin)" in
  "$url"|"\${url%.git}"|git@github.com:AWSzyAI/dr-shi-life.git) ;;
  *) echo "Unexpected origin at $root" >&2; exit 1 ;;
esac
git fetch origin main >&2
printf 'ORCA_REPO=%s\\n' "$(pwd -P)"
`;

function create(target) {
  const { label, host, username, port, identityFile, proxyCommand, jumpHost, identitiesOnly } = target;
  if (!label || !/^[\w.:-]+$/.test(host || '') || !/^[\w.-]+$/.test(username || '') ||
      username.startsWith('-') || !Number.isInteger(port) || port < 1 || port > 65535 ||
      (proxyCommand && jumpHost)) {
    throw new Error('Invalid SSH target. Check label, host, username, port and proxy settings.');
  }
  const args = ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=15', '-p', String(port)];
  if (identityFile) args.push('-i', identityFile);
  if (identitiesOnly) args.push('-o', 'IdentitiesOnly=yes');
  if (proxyCommand) args.push('-o', 'ProxyCommand=' + proxyCommand);
  if (jumpHost) args.push('-J', jumpHost);
  args.push(username + '@' + host, 'sh -s');
  const run = spawnSync('ssh', args, {
    input: prepare, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit']
  });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error('SSH repository preparation failed.');
  const match = /^ORCA_REPO=(\/[^\r\n]+)$/m.exec(run.stdout);
  if (!match) throw new Error('SSH did not confirm the checkout. A shell-capable POSIX account is required. Check for a tunnel-only key.');
  return { schemaVersion: 1, connection: { type: 'ssh', projectRoot: match[1],
    target: { label, host, username, port, identityFile, identitiesOnly, proxyCommand, jumpHost } } };
}

try {
  const file = join(homedir(), '.config', 'orca', 'dr-shi-life-ssh.json');
  const target = JSON.parse(readFileSync(file, 'utf8'));
  console.log(JSON.stringify(create(target)));
} catch (error) {
  console.error(error instanceof SyntaxError ? 'Invalid SSH target JSON.' : error.message);
  process.exitCode = 1;
}
