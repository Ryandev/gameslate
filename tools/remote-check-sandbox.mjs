/*
 * What a remote check can reach on the gaming PC. It runs the tree's own code (its tests, and
 * the install scripts of its dependencies) as the player's user, on the machine that holds their
 * Steam login and GameSlate's paired devices, so it runs in a bubblewrap sandbox (ChimeraOS ships
 * `bwrap`, unprivileged) that starts from nothing: the system's /usr and /etc read-only, an empty
 * /tmp, the runner's tools read-only and the run's own folders, and namespaces of its own for
 * processes, IPC and (but for the one step that fetches packages) the network. So it can't read
 * the player's files by another mount (ChimeraOS mounts the btrfs top level, homes included, at
 * /frzr_root), signal or trace their processes, read their games' shared memory, or reach the
 * PC's loopback services: the GameSlate daemon treats a loopback caller as the player. Why: the
 * security reviews of 2026-12-23 (a home of its own kept out only code that asked politely; then
 * a root bound whole, the network shared).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const COMMIT_PATHS_ENV = 'GAMESLATE_COMMIT_PATHS';
/* a demo job's: the socket the laptop's WebKit answers on, and its endpoint's token path
 * (demo-webkit.mjs reads them; not imported, as the runner's files are copied alone) */
export const WEBKIT_SOCKET_ENV = 'GAMESLATE_DEMO_WEBKIT_SOCKET';
export const WEBKIT_PATH_ENV = 'GAMESLATE_DEMO_WEBKIT_PATH';

/**
 * What a demo job's demo step adds to checkEnv, and that step alone (not the install before it,
 * whose packages' scripts never learn the token): the browsers, the laptop's WebKit socket and
 * its token, and the releases the runner fetched (PRESETS_DIR_ENV, scripts/fetch-presets.mjs).
 */
export function demoEnv(layout, { runId, wsPath }) {
    return {
        PLAYWRIGHT_BROWSERS_PATH: layout.browsers,
        [WEBKIT_SOCKET_ENV]: layout.socket(runId),
        [WEBKIT_PATH_ENV]: wsPath,
        GAMESLATE_PRESETS_DIR: layout.runPresets(runId),
    };
}

/**
 * The environment a check runs in: nothing from the ssh session but what's named here. Its own
 * home and temp folders, the runner's node and yarn, and the paths being committed.
 */
export function checkEnv(layout, { runId, commitPaths }) {
    const home = layout.home(runId);
    return {
        HOME: home,
        TMPDIR: layout.tmp(runId),
        XDG_RUNTIME_DIR: path.join(home, 'run'),
        XDG_CONFIG_HOME: path.join(home, '.config'),
        XDG_CACHE_HOME: path.join(home, '.cache'),
        XDG_DATA_HOME: path.join(home, '.local', 'share'),
        XDG_STATE_HOME: path.join(home, '.local', 'state'),
        PATH: [layout.shims, layout.node, '/usr/local/bin', '/usr/bin', '/bin'].join(':'),
        LANG: 'C.UTF-8',
        TERM: 'dumb',
        COREPACK_HOME: layout.corepack,
        COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
        /* yarn was installed by the setup: corepack fetches nothing, and most steps have no network */
        COREPACK_ENABLE_NETWORK: '0',
        YARN_GLOBAL_FOLDER: layout.yarnGlobal,
        YARN_ENABLE_TELEMETRY: '0',
        GIT_CONFIG_GLOBAL: layout.gitconfig,
        GIT_CONFIG_NOSYSTEM: '1',
        [COMMIT_PATHS_ENV]: commitPaths,
    };
}

/* The system's top-level links (`/bin -> usr/bin` on ChimeraOS), each as it is on the host. */
export const SYSTEM_LINKS = ['/bin', '/sbin', '/lib', '/lib64'];

function readEntry(dir) {
    try {
        const stat = fs.lstatSync(dir);
        if (stat.isSymbolicLink()) return { kind: 'link', target: fs.readlinkSync(dir) };
        return { kind: stat.isDirectory() ? 'dir' : 'other' };
    } catch (e) {
        /* Recovered: a system without that folder (no /lib64) binds nothing for it */
        if (e.code === 'ENOENT') return { kind: 'none' };
        throw e;
    }
}

/*
 * The offline steps' network: their own loopback, and one made-up address that isn't loopback
 * (192.0.2.1, kept for documentation by RFC 5737), because some tests need an address "on the
 * network" (the daemon's LAN checks). It reaches nothing.
 */
export const SANDBOX_LAN = '192.0.2.1';
const shellQuote = word => `'${word.replaceAll("'", `'\\''`)}'`;
const MAKE_LAN = [
    'ip link add gs0 type dummy',
    `ip addr add ${SANDBOX_LAN}/24 dev gs0`,
    'ip link set gs0 up',
].join(' && ');

/**
 * `command` inside the sandbox of run `runId` of `repo`. Read-write: the run's folder, home and
 * temp folder; yarn's package cache only when `network` (the step that fetches packages, which
 * runs no package's scripts), read-only otherwise, so no package's code can poison it for the
 * next check (yarn skips the checksum of an optional package found in its cache). Read-only:
 * Node, yarn, the runner's git identity, the repo's mirror (the run's clone borrows its objects).
 *
 * Offline, it is two sandboxes: the outer one is root of a user namespace of its own, only to
 * make the dummy address in its own network namespace; the inner one, inside it, runs `command`
 * as the player's uid with no capabilities. Root of its own namespace owns nothing of the host's.
 */
export function sandboxed(layout, { repo, runId }, command, options = {}) {
    const {
        network = false,
        demo = false,
        entry = readEntry,
        uid = process.getuid(),
        gid = process.getgid(),
    } = options;
    const ro = dir => ['--ro-bind', dir, dir];
    const rw = dir => ['--bind', dir, dir];
    const system = SYSTEM_LINKS.flatMap(dir => {
        const found = entry(dir);
        if (found.kind === 'link') return ['--symlink', found.target, dir];
        if (found.kind === 'dir') return ro(dir);
        return [];
    });
    /* all of Node, not only its bin: corepack's yarn shim links into its lib (2026-12-23) */
    const readOnly = [
        path.dirname(layout.node),
        layout.shims,
        layout.corepack,
        layout.gitconfig,
        layout.mirror(repo),
        ...(network ? [] : [layout.yarnGlobal]),
        /* the setup installed Chromium (runner-setup.mjs) and the runner the releases: no
         * tree's code writes there */
        ...(demo ? [layout.browsers, layout.runPresets(runId)] : []),
    ];
    /* a demo's offline steps reach the laptop's WebKit only through the run's socket, which the
     * laptop's ssh forwards for this run alone */
    const readWrite = [
        ...(network ? [layout.yarnGlobal] : []),
        ...(demo && !network ? [layout.socket(runId)] : []),
        layout.run(runId),
        layout.home(runId),
        layout.tmp(runId),
    ];
    const run = layout.run(runId);
    const view = [
        ...['--ro-bind', '/usr', '/usr', '--ro-bind', '/etc', '/etc', ...system],
        ...['--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp'],
        ...readOnly.flatMap(ro),
        ...readWrite.flatMap(rw),
        ...['--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try'],
        ...['--die-with-parent', '--chdir', run],
    ];
    if (network) return ['bwrap', ...view, '--', ...command];
    const inner = [
        /* its own /dev: the outer one's device nodes, bound again from inside a second user
         * namespace, can't be opened, so /dev/null was "Permission denied" (2026-12-23) */
        ...['bwrap', '--bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--unshare-user'],
        ...['--uid', String(uid), '--gid', String(gid), '--unshare-pid'],
        ...['--die-with-parent', '--chdir', run, '--'],
    ];
    return [
        'bwrap',
        ...view,
        ...['--unshare-net', '--unshare-user', '--uid', '0', '--gid', '0', '--cap-add', 'ALL'],
        '--',
        ...[
            'sh',
            '-c',
            `${MAKE_LAN} && exec ${inner.map(shellQuote).join(' ')} "$@"`,
            'sh',
            ...command,
        ],
    ];
}

export const PROBE_RUN = '0000000000000000';
const PROBE_REPO = 'sandbox-probe';
/* what the probe prints from inside the offline sandbox, one fact per line */
const PROBE_SCRIPT = [
    'id -u',
    "grep '^CapEff' /proc/self/status | tr -d ' \\t'",
    `ip -o addr | grep -c ' ${SANDBOX_LAN}/'`,
    'echo $(ls -A /)',
    'touch /usr/.gs-probe 2>/dev/null && echo usr-writable || echo usr-read-only',
    '(echo x > /dev/null) 2>/dev/null && echo dev-null-ok || echo dev-null-denied',
].join('; ');

/**
 * Runs a probe in the offline sandbox, as a check would: undefined when it is what REMOTE-06
 * says (the player's uid, no capabilities, the made-up address, nothing of the host's root but
 * what's bound, the system read-only), or what differs. `yarn runner:setup` fails on it.
 */
export function probeSandbox(layout, spawn = spawnSync) {
    const args = { repo: PROBE_REPO, runId: PROBE_RUN };
    const dirs = [
        layout.mirror(PROBE_REPO),
        layout.run(PROBE_RUN),
        layout.home(PROBE_RUN),
        layout.tmp(PROBE_RUN),
    ];
    for (const dir of dirs) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
        const [cmd, ...rest] = sandboxed(layout, args, ['sh', '-c', PROBE_SCRIPT]);
        const r = spawn(cmd, rest, {
            encoding: 'utf8',
            env: checkEnv(layout, { runId: PROBE_RUN, commitPaths: '' }),
        });
        if (r.status !== 0)
            return `the sandbox didn't start (${r.status ?? r.signal}): ${String(r.stderr).trim()}`;
        return probeVerdict(String(r.stdout), process.getuid(), layout);
    } finally {
        for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** The probe's output judged: undefined, or what differs from the sandbox REMOTE-06 describes. */
export function probeVerdict(stdout, uid, layout) {
    const [id, caps, lan, root, usr, devNull] = stdout.trim().split('\n');
    const top = path.parse(layout.node).root + layout.node.split(path.sep)[1];
    const allowed = new Set([
        'usr',
        'etc',
        'dev',
        'proc',
        'tmp',
        ...SYSTEM_LINKS.map(d => d.slice(1)),
        path.basename(top),
    ]);
    const extra = (root ?? '').split(' ').filter(e => e !== '' && !allowed.has(e));
    if (id !== String(uid)) return `it runs as uid ${id}, not ${uid}`;
    if (caps !== 'CapEff:0000000000000000') return `it holds capabilities (${caps})`;
    if (lan !== '1') return `it has no ${SANDBOX_LAN}`;
    if (extra.length > 0) return `it sees ${extra.map(e => `/${e}`).join(', ')} of the host's root`;
    if (usr !== 'usr-read-only') return 'it can write /usr';
    if (devNull !== 'dev-null-ok') return "it can't write /dev/null";
    return undefined;
}
