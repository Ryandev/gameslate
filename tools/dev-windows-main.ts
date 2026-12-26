import { runCli } from '../packages/daemon/src/cli/run-cli.js';
import { devWindowsFrom } from './dev-windows.js';

/* The entry of `dist/gameslate-dev-windows.mjs`: the daemon for a developer who checks a Windows PC
 * game, on its own list and plugin folder (WINGAME-20). Never the shipped bundle's entry
 * (`cli/main.ts`), and in no release package. */
const dev = devWindowsFrom(process.argv.slice(2));
if ('error' in dev) {
    console.error(dev.error);
    process.exit(2);
}
/* the command line was this entry's own: the daemon reads none of it */
process.argv.length = 2;
runCli(undefined, dev);
