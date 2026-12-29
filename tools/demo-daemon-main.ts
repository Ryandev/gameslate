import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../packages/daemon/src/cli/run-cli.js';
import { demoOs } from './demo-os.js';

/* The entry of `dist/gameslate-demo.mjs`, which `tools/demo-session.mjs` starts: the daemon on the
 * demo's own OS (OSPROC-14, #181). Never the shipped bundle's entry (`cli/main.ts`, OSPROC-16). */
/* A bundle holds no plugins (PLUGINS-70): the demo's are the built ones beside it, `dist/plugins`. */
process.env.GAMESLATE_PLUGINS_DIR ??= path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    'plugins',
);
runCli(demoOs);
