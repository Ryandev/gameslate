import { isMainThread } from 'node:worker_threads';
import { runCli } from '../packages/daemon/src/cli/run-cli.js';
import { enterDevWindows } from './dev-windows.js';

/* The entry of `dist/gameslate-dev-windows.mjs`: the daemon for a developer who checks a Windows PC
 * game, on its own list and plugin folder (WINGAME-20). Never the shipped bundle's entry
 * (`cli/main.ts`), and in no release package. Its worker threads run this file too, with no
 * command line: they go to `runCli` as they are. */
enterDevWindows(
    process.argv.slice(2),
    isMainThread,
    dev => {
        /* the command line was this entry's own: the daemon reads none of it */
        if (dev !== undefined) process.argv.length = 2;
        runCli(undefined, dev);
    },
    message => {
        console.error(message);
        process.exit(2);
    },
);
