#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
# Original sandbox preview owner discovery uses /proc. Native QA owns its
# preview process explicitly and must not signal another checkout's server.
if [ -d /proc/self ]; then node scripts/preview.mjs stop || true; fi
if curl -sf -o /dev/null --max-time 2 http://127.0.0.1:8080/; then
  exit 0
fi
node --input-type=module <<'JS'
import { spawn } from 'node:child_process';
import { openSync, closeSync } from 'node:fs';
const log = openSync('app-startup.log', 'a');
const child = spawn('npm', ['run', 'dev'], { detached: true, stdio: ['ignore', log, log] });
child.unref();
closeSync(log);
JS
