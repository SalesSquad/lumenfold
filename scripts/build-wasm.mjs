import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
const root = fileURLToPath(new URL('../', import.meta.url));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit' });
const version = execFileSync('wasm-bindgen', ['--version'], { encoding: 'utf8' }).trim();
if (version !== 'wasm-bindgen 0.2.130') throw new Error(`Expected wasm-bindgen 0.2.130, found ${version}`);
run('cargo', ['build', '--locked', '--release', '--target', 'wasm32-unknown-unknown', '-p', 'lumenfold-core']);
mkdirSync(new URL('../src/lib/core/wasm/', import.meta.url), { recursive: true });
run('wasm-bindgen', ['target/wasm32-unknown-unknown/release/lumenfold_core.wasm', '--target', 'web', '--out-dir', 'src/lib/core/wasm', '--out-name', 'lumenfold_core', '--no-demangle']);
// wasm-bindgen ships declarations, but its generated JS is not checkJs-compatible.
const glue = new URL('../src/lib/core/wasm/lumenfold_core.js', import.meta.url);
writeFileSync(glue, '// @ts-nocheck -- generated wasm-bindgen glue; public types are in the adjacent .d.ts.\n' + readFileSync(glue, 'utf8'));
const size = statSync(new URL('../src/lib/core/wasm/lumenfold_core_bg.wasm', import.meta.url)).size;
if (size > 128 * 1024) throw new Error(`WASM size budget exceeded: ${size}`);
console.log(`lumenfold_core_bg.wasm: ${size} bytes (budget 128 KiB)`);
