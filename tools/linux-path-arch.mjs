/*
 * A Linux PC that is thrown away (docs/specs/linux-install.md, LINUXINSTALL-76): systemd as the first
 * process of an Arch container on GitHub's own machine, and a player with a home and a user manager of
 * their own. It shares that machine's network, so its Mabel is this computer's to the browser here.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GITHUB_HERE, LATEST_FILE, requestsIn } from './windows-path-github.mjs';
import { waitFor } from './windows-path-ask.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
/* archlinux:base, which ChimeraOS and SteamOS are made from */
export const ARCH_IMAGE =
    'archlinux@sha256:2ae190ae22928877ca9c8c3b6f4843db3462597fea2c376958402e05715f731c';
const NAME = 'mabel-linux-path';
const PLAYER = 'player';
export const HOME = `/home/${PLAYER}`;
export const DATA = `${HOME}/.local/share/mabel`;
const UP_MS = 120_000;
const COMMAND_MS = 600_000;

/** Only a machine GitHub throws away: this changes its kernel settings and runs a privileged container. */
export function refuseOutsideLinuxActions(platform, environment) {
    if (platform !== 'linux') throw new Error('runs on Linux only');
    if (environment.GITHUB_ACTIONS !== 'true' || environment.RUNNER_ENVIRONMENT !== 'github-hosted')
        throw new Error("changes the machine it runs on: runs only on GitHub's own machines");
}

const run = (program, args, options = {}) =>
    execFileSync(program, args, { encoding: 'utf8', timeout: COMMAND_MS, ...options }).trim();
const docker = (...args) => run('docker', args);

/** As root in the container. */
export const asRoot = (...command) => docker('exec', NAME, ...command);

/** As the player, in their own session. */
export const asPlayer = (...command) =>
    docker(
        'exec',
        '--workdir',
        HOME,
        NAME,
        'runuser',
        '-u',
        PLAYER,
        '--',
        'env',
        '-i',
        `HOME=${HOME}`,
        'XDG_RUNTIME_DIR=/run/user/1000',
        'PATH=/usr/local/bin:/usr/bin',
        ...command,
    );
export const ofMabel = (...args) => asPlayer('systemctl', '--user', ...args);

/** Whether a command the player runs ends well. */
export function playerCan(...command) {
    try {
        asPlayer(...command);
        return true;
    } catch {
        /* Recovered: the command's own "no" is the answer asked for */
        return false;
    }
}

const sessionIsUp = () =>
    waitFor(
        "the player's session",
        () => playerCan('systemctl', '--user', 'is-active', '--quiet', 'default.target'),
        UP_MS,
    );

/** Puts one of this machine's files in the player's home. */
export function give(from, to) {
    docker('cp', from, `${NAME}:${HOME}/${to}`);
    asRoot('chown', '-R', `${PLAYER}:${PLAYER}`, `${HOME}/${to}`);
}

export async function startThePc() {
    /* Ubuntu, which GitHub's machines run, keeps user namespaces from ordinary programs; Arch doesn't,
     * and the service's sandbox is made of them */
    run('sudo', ['sysctl', '-w', 'kernel.apparmor_restrict_unprivileged_userns=0']);
    docker(
        ...['run', '--detach', '--name', NAME, '--privileged', '--cgroupns=private'],
        ...['--network', 'host', '--add-host', `github.com:${GITHUB_HERE}`],
        ...['--tmpfs', '/run', '--tmpfs', '/tmp', ARCH_IMAGE, '/usr/lib/systemd/systemd'],
    );
    await waitFor(
        'systemd to be up',
        () => stateOfThePc() === 'running' || stateOfThePc() === 'degraded',
        UP_MS,
    );
    asRoot('useradd', '-m', '-u', '1000', PLAYER);
    asRoot('loginctl', 'enable-linger', PLAYER);
    await sessionIsUp();
    return asRoot('systemctl', '--version').split('\n')[0];
}
function stateOfThePc() {
    try {
        return asRoot('systemctl', 'is-system-running');
    } catch (error) {
        /* Recovered: it ends with 1 for every state but "running", and says which */
        return String(error.stdout).trim();
    }
}

/** The plug is pulled, and the PC is started again. */
export async function powerCut() {
    docker('kill', '--signal', 'KILL', NAME);
    docker('start', NAME);
    await sessionIsUp();
}

/** Longer than the installer waits for an answer. */
export const ASLEEP_MS = 200_000;

/** Nearly as asleep: nothing in the PC runs while its clock goes on. Unlike in a sleep, a timer that was set goes
 * on too, so one that should have ended is over at once. */
export async function asleepFor(ms) {
    docker('pause', NAME);
    await new Promise(resolve => setTimeout(resolve, ms));
    docker('unpause', NAME);
}

/** What the player's journal and the updater have to say, for whoever reads a failed run. */
export function lastWords() {
    for (const tell of [
        () => asRoot('journalctl', '--no-pager', '-o', 'short-monotonic', '-n', '150', '_UID=1000'),
        () => asPlayer('cat', `${DATA}/update/result.json`),
        () => ofMabel('status', '--no-pager', 'mabel.service', 'mabel-update.service'),
    ])
        try {
            console.log(tell());
        } catch (error) {
            /* Recovered: what can't be read is said, and the next is still told */
            console.log(String(error.stdout ?? error.message));
        }
}

/** github.com as that PC sees it: the server the Windows run has, on an address of this machine. */
export async function githubForArch({ releases, certificates, folder }) {
    const log = path.join(folder, 'requests.log');
    run('sudo', ['ip', 'address', 'add', `${GITHUB_HERE}/32`, 'dev', 'lo']);
    run('sudo', ['sysctl', '-w', 'net.ipv4.ip_unprivileged_port_start=443']);
    const server = spawn(
        process.execPath,
        [path.join(TOOLS, 'windows-path-github.mjs'), releases, certificates, log],
        { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    await waitFor('the release server to listen', () => fs.existsSync(log), UP_MS);
    return {
        requests: () => requestsIn(fs.readFileSync(log, 'utf8')),
        lastNotes: count => fs.readFileSync(log, 'utf8').trim().split('\n').slice(-count),
        release: version => fs.writeFileSync(path.join(releases, LATEST_FILE), version),
        stop: () => server.kill(),
    };
}
