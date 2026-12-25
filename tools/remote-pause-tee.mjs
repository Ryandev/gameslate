#!/usr/bin/env node
/*
 * `node tools/remote-pause-tee.mjs <command> <arg>...`: runs the command with its output passed
 * on as it comes, and gives the laptop's full-check marker back while the remote check it
 * streams is paused for a game (`remote-pause-release.mjs`, REMOTE-20). Exits with the
 * command's status.
 */
import { fileURLToPath } from 'node:url';
import {
    HOLDER_ENV,
    QUIET_DIR_ENV,
    ensureMarkerDir,
    fileMarkers,
    markerDir,
    markerIsLive,
} from './wait-for-quiet.mjs';
import { pauseRelease, runTee } from './remote-pause-release.mjs';

async function main(command) {
    if (command.length === 0) {
        console.error('usage: remote-pause-tee <command> [arg...]');
        process.exit(2);
    }
    /* the folder wait-for-quiet's holder above us uses, tests' own one included */
    const dir = process.env[QUIET_DIR_ENV] || markerDir();
    /* no holder above: nothing to give back, but the output still passes through */
    const release =
        process.env[HOLDER_ENV] === undefined
            ? { onLine: () => {}, finish: () => {} }
            : (ensureMarkerDir(dir),
              pauseRelease({
                  env: process.env,
                  markers: fileMarkers(dir),
                  isLive: m => markerIsLive(m),
                  wallClock: () => Date.now(),
              }));
    process.exit(
        await runTee({
            command,
            out: text => process.stdout.write(text),
            release,
        }),
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
