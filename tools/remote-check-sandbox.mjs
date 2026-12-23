/*
 * What a remote check can reach on the gaming PC. It runs the tree's own code (its tests, and
 * the install scripts of its dependencies) as the player's user, on the machine that holds their
 * Steam login and GameSlate's paired devices, so it runs in a bubblewrap sandbox (ChimeraOS ships
 * `bwrap`, unprivileged): all of /home hidden but the run's own folders and the runner's tools
 * (read-only), /tmp and /run/user empty, and a pid namespace of its own, so it can't signal or
 * trace the player's processes. The network stays: yarn fetches packages, and loopback still
 * reaches the PC's own services, which check their callers themselves. Why: the security review
 * of 2026-12-23 found that a home of its own (HOME, XDG_*) kept out only code that asked politely.
 */
import path from 'node:path';

export const COMMIT_PATHS_ENV = 'GAMESLATE_COMMIT_PATHS';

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
        YARN_GLOBAL_FOLDER: layout.yarnGlobal,
        YARN_ENABLE_TELEMETRY: '0',
        GIT_CONFIG_GLOBAL: layout.gitconfig,
        GIT_CONFIG_NOSYSTEM: '1',
        [COMMIT_PATHS_ENV]: commitPaths,
    };
}

/**
 * `command` inside the sandbox of run `runId` of `repo`. Read-write: the run's folder, home and
 * temp folder, and yarn's package cache (whose archives yarn checks against the lockfile's
 * checksums, so one check can't poison it for the next). Read-only: Node, yarn, the runner's git
 * identity, and the repo's mirror (the run's clone borrows its objects).
 */
export function sandboxed(layout, { repo, runId }, command) {
    const ro = dir => ['--ro-bind', dir, dir];
    const rw = dir => ['--bind', dir, dir];
    /* all of Node, not only its bin: corepack's yarn shim links into its lib (2026-12-23) */
    const readOnly = [
        path.dirname(layout.node),
        layout.shims,
        layout.corepack,
        layout.gitconfig,
        layout.mirror(repo),
    ];
    const readWrite = [layout.yarnGlobal, layout.run(runId), layout.home(runId), layout.tmp(runId)];
    return [
        'bwrap',
        ...['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc'],
        ...['--tmpfs', '/home', '--tmpfs', '/tmp', '--tmpfs', '/run/user'],
        ...readOnly.flatMap(ro),
        ...readWrite.flatMap(rw),
        ...['--unshare-pid', '--die-with-parent', '--chdir', layout.run(runId)],
        '--',
        ...command,
    ];
}
