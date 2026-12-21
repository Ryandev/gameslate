import { runCli } from '../packages/daemon/src/cli/run-cli.js';
import { demoOs } from './demo-os.js';

/* The entry of `dist/gameslate-demo.mjs`, which `tools/demo-session.mjs` starts: the daemon on the
 * demo's own OS (OSPROC-14, #181). Never the shipped bundle's entry (`cli/main.ts`, OSPROC-16). */
runCli(demoOs);
