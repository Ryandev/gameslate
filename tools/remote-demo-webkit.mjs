/*
 * The WebKit this laptop serves for a remote demo (remote-demo.mjs, REMOTE-12): webkit-server.mjs in a
 * namespace with no network and none of this user's files, on a unix socket ssh forwards to the run.
 */
import { spawn as spawnChild } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_SOCKET_PATH_BYTES = 107;
/* emptied in WebKit's namespace beside /home, /tmp and /mnt */
export const HIDDEN_TOO = ['/var/tmp', '/dev/shm', '/run', '/opt', '/srv', '/media', '/snap'];
export const DROP_CAPS = [
    'setpriv',
    '--bounding-set=-all',
    '--inh-caps=-all',
    '--ambient-caps=-all',
    '--no-new-privs',
];

/**
 * How webkit-server.mjs runs here: in new user, mount, network and process namespaces, with
 * empty folders over /home, /tmp and /mnt (WSL's Windows drives) and only `binds` put back,
 * read-only but for the socket's folder; its network is its own loopback. The argv.
 */
export function webkitNamespace({ node, binds, socketDir, script, args, browsers }) {
    const all = [...binds.map(dir => ({ dir, rw: false })), { dir: socketDir, rw: true }];
    const q = word => `'${String(word).replaceAll("'", `'\\''`)}'`;
    const lines = [
        'set -e',
        'ip link set lo up',
        'mount -t tmpfs gs /mnt',
        ...all.flatMap(({ dir }, i) => [`mkdir -p /mnt/${i}`, `mount --rbind ${q(dir)} /mnt/${i}`]),
        'mount -t tmpfs gs /home',
        'mount -t tmpfs gs /tmp',
        ...all.flatMap(({ dir, rw }, i) => [
            `mkdir -p ${q(dir)}`,
            `mount --rbind /mnt/${i} ${q(dir)}`,
            ...(rw ? [] : [`mount -o remount,bind,ro ${q(dir)}`]),
        ]),
        'mount -t tmpfs gs /mnt',
        /* the other places a user's files can sit, emptied too (fresh /dev/shm for WebKit) */
        `for d in ${HIDDEN_TOO.join(' ')}; do if [ -d "$d" ]; then mount -t tmpfs gs "$d"; fi; done`,
        'mkdir -p /tmp/home',
        /* no capabilities from here: root in this namespace could otherwise unmount the tmpfs
         * over /home, or remount a read-only bind read-write */
        `exec ${DROP_CAPS.join(' ')} env -i HOME=/tmp/home PATH=/usr/bin:/bin PLAYWRIGHT_BROWSERS_PATH=${q(browsers)} ${q(node)} ${q(script)} ${args.map(q).join(' ')}`,
    ];
    return [
        'unshare',
        ...['--user', '--map-root-user', '--net', '--mount', '--pid', '--fork', '--mount-proc'],
        '--kill-child',
        'sh',
        '-c',
        lines.join('\n'),
    ];
}

/** This laptop's WebKit, gated (webkit-server.mjs), in its namespace; `{ socket, close }`. */
export function serveWebkit(root, tmpDir, spawn = spawnChild) {
    return token =>
        new Promise((resolve, reject) => {
            const socketDir = fs.mkdtempSync(path.join(tmpDir, 'webkit-'));
            fs.chmodSync(socketDir, 0o700);
            const socket = path.join(socketDir, 'webkit.sock');
            /* a unix socket's path holds at most 107 bytes (sun_path): a long TMPDIR can't */
            if (Buffer.byteLength(socket) > MAX_SOCKET_PATH_BYTES)
                return reject(
                    new Error(`the WebKit socket's path ${socket} is too long: set TMPDIR shorter`),
                );
            const browsers =
                process.env.PLAYWRIGHT_BROWSERS_PATH ??
                path.join(os.homedir(), '.cache', 'ms-playwright');
            const argv = webkitNamespace({
                node: process.execPath,
                binds: [
                    path.dirname(path.dirname(process.execPath)),
                    path.join(root, 'node_modules'),
                    path.join(root, 'tools'),
                    browsers,
                ],
                socketDir,
                browsers,
                script: path.join(root, 'tools/webkit-server.mjs'),
                args: [socket, token, path.join(root, 'node_modules/playwright/cli.js')],
            });
            const child = spawn(argv[0], argv.slice(1), {
                stdio: ['ignore', 'pipe', 'inherit'],
            });
            let out = '';
            child.stdout.on('data', chunk => {
                out += chunk;
                /* SIGKILL: unshare holds SIGTERM while it waits, so the namespace outlived a
                 * finished demo by 41 minutes (2026-12-23); its --kill-child then ends all inside */
                if (out.includes('ready\n'))
                    resolve({ socket, close: () => child.kill('SIGKILL') });
            });
            child.once('error', reject);
            child.once('exit', code =>
                reject(new Error(`the WebKit server exited ${code} before it listened`)),
            );
        });
}
