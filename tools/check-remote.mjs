#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localGit, remoteCheckFromEnv } from './remote-check.mjs';
import { releasingSpawn } from './remote-pause-release.mjs';

/*
 * The full check of what is committed here, run on the gaming PC (`remote-check.mjs`): the check
 * half of `yarn verify --remote`. It sends HEAD's own tree, so a checkout with any change or new
 * file is checked here instead: the PC would pass a tree that isn't the one on disk.
 */

/* the runner takes the paths a commit names and refuses none at all: one already in HEAD's tree
 * adds nothing to what the check covers */
const NOTHING_NEW = ['package.json'];

/** Passes when `remote` (check-and-commit's remote check) or, for an unclean tree, `local` does. */
export function checkHead({ git, remote, local, log }) {
    const status = git(['status', '--porcelain']);
    const head = git(['rev-parse', 'HEAD']);
    const tree = git(['rev-parse', 'HEAD^{tree}']);
    const failed = [status, head, tree].find(r => r.status !== 0);
    if (failed) return { passed: false, reason: `git couldn't say what is here (${failed.why})` };
    if (status.stdout.trim() !== '') {
        log('check-remote: files here differ from HEAD, so the check runs here');
        return local({ paths: [] });
    }
    return remote({ paths: NOTHING_NEW, head: head.stdout.trim(), tree: tree.stdout.trim() });
}

const TEE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'remote-pause-tee.mjs');

function main() {
    const local = () => {
        const { status } = spawnSync('yarn', ['run', 'check'], { stdio: 'inherit' });
        return { passed: status === 0, reason: `yarn check exited ${status}` };
    };
    const result = checkHead({
        git: localGit(),
        /* a check paused for a game gives the laptop's marker back meanwhile (REMOTE-20) */
        remote: remoteCheckFromEnv(local, { spawn: releasingSpawn(spawnSync, TEE) }),
        local,
        log: line => console.error(line),
    });
    if (!result.passed) {
        console.error(`check-remote: ${result.reason}`);
        process.exit(1);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
