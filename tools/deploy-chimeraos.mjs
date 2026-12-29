#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pluginRsyncs } from './deploy-plugins.mjs';
import { requireLocalEnv } from './local-env.mjs';
import { treeKey, unverifiedReason } from './verify-stamp.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const host = requireLocalEnv(
    'GAMESLATE_PC',
    'the gaming PC as an ssh target, e.g. gamer@gaming-pc.local',
);

/* Only a tree `yarn verify` passed on (check, build, ui:demo) goes to the PC (issue #10). */
const unverified = unverifiedReason(repoRoot, treeKey(repoRoot));
if (unverified) {
    console.error(`Refusing to deploy: ${unverified}. Run yarn verify, then deploy.`);
    process.exit(1);
}

console.log(`Syncing GameSlate daemon, web UI & plugins to ${host}...`);
execFileSync(
    'rsync',
    [
        '-az',
        path.join(repoRoot, 'dist/gameslate.mjs'),
        /* the developer tool `gameslate drive` (gs-game's headless, press and recipe flows): the
         * gaming PC is the developer's test machine, so it gets the file no player build ships
         * (PRINCIPLES-14, #337) */
        path.join(repoRoot, 'dist/gameslate-drive.mjs'),
        /* names a crash's frames (docs/specs/reports.md, REPORTS-22) */
        path.join(repoRoot, 'dist/gameslate.mjs.map'),
        path.join(repoRoot, 'dist/quickjs.wasm'),
        path.join(repoRoot, 'dist/webp_enc.wasm'),
        path.join(repoRoot, 'dist/webp_enc.LICENSE'),
        `${host}:~/.local/share/gameslate/`,
    ],
    { stdio: 'inherit' },
);
/* the preset plugins built with this core, each into its own folder with its games' registry
 * data (deploy-plugins.mjs) */
for (const args of pluginRsyncs(
    path.join(repoRoot, 'dist/plugins'),
    `${host}:~/.local/share/gameslate/plugins`,
)) {
    execFileSync('rsync', args, { stdio: 'inherit' });
}
/* the console launch wrappers the Steam shortcuts run, and the agents' test launcher with its
 * shortcuts reader (gaming-pc.md) */
execFileSync(
    'rsync',
    [
        '-az',
        ...[
            'gameslate',
            'n64-gameslate',
            'ps1-gameslate',
            'ngc-gameslate',
            'dreamcast-gameslate',
            'ps3-gameslate',
            'xbox360-gameslate',
            'gs-game',
            'gs-shortcuts.mjs',
            /* the entry in Steam (STEAMENTRY-01), and the command of the one it replaced */
            'gs-steam-entry',
            'gs-steam-entry.mjs',
            'gs-reset-pairing',
        ].map(name => path.join(repoRoot, 'deploy', name)),
        `${host}:~/.local/bin/`,
    ],
    { stdio: 'inherit' },
);
execFileSync(
    'rsync',
    [
        '-az',
        '--delete',
        `${path.join(repoRoot, 'packages/web/dist')}/`,
        `${host}:~/.local/share/gameslate/web/`,
    ],
    { stdio: 'inherit' },
);

/* the unit and its sandbox (security audit L9): the folders it may write must exist before it
 * starts, or systemd refuses it (226/NAMESPACE) */
execFileSync(
    'rsync',
    ['-az', path.join(repoRoot, 'deploy/gameslate.service'), `${host}:~/.config/systemd/user/`],
    { stdio: 'inherit' },
);
execFileSync(
    'ssh',
    [
        host,
        'mkdir -p ~/.local/share/gameslate/installed ~/.local/share/gameslate/local-assets ~/.local/share/gameslate/downloads ~/.cache/gameslate/gs-xtools' +
            ' && systemctl --user daemon-reload && systemctl --user restart gameslate.service' +
            /* the entry in Steam (STEAMENTRY-01), as install-chimeraos.sh adds it */
            ' && ~/.local/bin/gs-steam-entry shortcut add',
    ],
    { stdio: 'inherit' },
);
console.log('Restarted gameslate.service on remote host.');

/* gs-game shot's X tools for headless games, a user-level podman image; built every deploy, so
 * a changed Containerfile reaches the PC (an unchanged one is podman's layer cache) */
execFileSync(
    'rsync',
    [
        '-az',
        path.join(repoRoot, 'deploy/gs-xtools.Containerfile'),
        `${host}:~/.cache/gameslate/gs-xtools/Containerfile`,
    ],
    { stdio: 'inherit' },
);
execFileSync('ssh', [host, 'podman build -q -t gs-xtools ~/.cache/gameslate/gs-xtools'], {
    stdio: 'inherit',
});
