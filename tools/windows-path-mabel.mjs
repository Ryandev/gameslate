/*
 * An installed Mabel on a throwaway Windows machine, handled as its player does
 * (docs/specs/windows.md, WINDOWS-29): installed by its Setup.exe into the folder every player gets,
 * started as the last page and the Start menu start it, quit from the tray, uninstalled.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
const SETUP_MS = 300_000;
const REQUEST_MS = 20_000;
const POLL_MS = 1000;
const UNINSTALL_KEY =
    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{D2D3C5E2-4180-4A75-84D4-E2C3676AC77C}_is1';
const SILENT = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];

export const PORT = 4310;
export const PAGE = `http://localhost:${PORT}/`;

/** Only a machine GitHub throws away: this installs Mabel for the account it runs as. */
export function refuseOutsideActions(platform, environment) {
    if (platform !== 'win32') throw new Error('runs on Windows only');
    if (environment.GITHUB_ACTIONS !== 'true' || environment.RUNNER_ENVIRONMENT !== 'github-hosted')
        throw new Error("installs Mabel for this account: runs only on GitHub's own machines");
}

const needed = name => {
    const value = process.env[name];
    if (!value) throw new Error(`no ${name} in the environment`);
    return value;
};

/** Where everything of Mabel's is for this account. */
export function placesOfMabel() {
    const app = path.join(needed('LOCALAPPDATA'), 'Programs', 'Mabel');
    const home = os.homedir();
    return {
        app,
        home,
        config: path.join(home, '.config', 'mabel'),
        data: path.join(home, '.local', 'share', 'mabel'),
        shortcut: path.join(
            needed('APPDATA'),
            'Microsoft',
            'Windows',
            'Start Menu',
            'Programs',
            'Mabel.lnk',
        ),
    };
}

export async function waitFor(what, check, budgetMs) {
    const started = performance.now();
    for (;;) {
        const found = await check();
        if (found) return found;
        if (performance.now() - started > budgetMs)
            throw new Error(`${what}: not within ${budgetMs / 1000} s`);
        await new Promise(resolve => setTimeout(resolve, POLL_MS));
    }
}

/** Asks Mabel as its own page on this computer does; throws on any answer but a 2xx. Each time over a
 * connection of its own: one kept from before may be closing just as it is used, which Windows answers
 * with a reset. */
export function askMabel(route, body) {
    const text = body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
        const request = http.request(
            {
                host: '127.0.0.1',
                port: PORT,
                path: route,
                method: text === undefined ? 'GET' : 'POST',
                headers: text === undefined ? {} : { 'Content-Type': 'application/json' },
                timeout: REQUEST_MS,
                agent: false,
            },
            answer => {
                let said = '';
                answer.setEncoding('utf8');
                answer.on('data', chunk => (said += chunk));
                answer.on('error', reject);
                answer.on('end', () => {
                    if (answer.statusCode >= 200 && answer.statusCode < 300)
                        resolve(JSON.parse(said));
                    else
                        reject(
                            new Error(
                                `${route} answered ${answer.statusCode}: ${said.slice(0, 300)}`,
                            ),
                        );
                });
            },
        );
        request.on('timeout', () => request.destroy(new Error(`${route}: no answer`)));
        request.on('error', reject);
        request.end(text);
    });
}

/** `askMabel`, or null while Mabel is stopped, starting or swapping itself. */
export async function askIfThere(route) {
    try {
        return await askMabel(route);
    } catch {
        /* Recovered: not listening at this moment; the caller asks again within its own budget */
        return null;
    }
}

/** What a page is told when it opens its live link. */
export function helloOf(send) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
        const timer = setTimeout(() => {
            socket.terminate();
            reject(new Error('the live link said no hello'));
        }, REQUEST_MS);
        socket.on('error', reject);
        socket.on('message', data => {
            const message = JSON.parse(data.toString());
            const done = send ? message.type === 'ui:completedPins' : message.type === 'hello';
            if (send && message.type === 'hello') socket.send(JSON.stringify(send));
            if (!done) return;
            clearTimeout(timer);
            socket.close();
            resolve(message);
        });
    });
}

/** Every process run from Mabel's folder, or from its uninstaller's copy in TEMP: "<pid> <path>". */
export function processesOf(app) {
    const script =
        "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and ($_.ExecutablePath.StartsWith($env:WINPATH_APP + '\\', 'OrdinalIgnoreCase') -or $_.ExecutablePath -like '*-uninstall.tmp*') } | ForEach-Object { '{0} {1}' -f $_.ProcessId, $_.ExecutablePath }";
    const said = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
        encoding: 'utf8',
        env: { ...process.env, WINPATH_APP: app },
    });
    return said.split(/\r?\n/).filter(line => line !== '');
}

/* a text Setup left at Windows' Apps list entry, or null when Mabel isn't in the list */
function appsListText(name) {
    const asked = spawnSync('reg.exe', ['query', UNINSTALL_KEY, '/v', name], { encoding: 'utf8' });
    if (asked.status !== 0) return null;
    const text = /\sREG_SZ(?:[ \t]+([^\r\n]*))?/.exec(asked.stdout);
    if (!text) throw new Error(`the Apps list entry's ${name} is no text: ${asked.stdout}`);
    return (text[1] ?? '').trim();
}

/** The version Windows' Apps list shows, or null when Mabel isn't in it. */
export function versionInAppsList() {
    const version = appsListText('DisplayVersion');
    if (version === '') throw new Error('the Apps list entry names no version');
    return version;
}

/** The boxes ticked when Setup last ran, as Setup itself wrote them down. */
export function tickedInSetup() {
    const tasks = appsListText('Inno Setup: Selected Tasks');
    if (tasks === null) throw new Error('Setup wrote down no boxes');
    return tasks.split(',').filter(task => task !== '');
}

const runToEnd = (program, extra) => {
    const ended = spawnSync(program, [...SILENT, ...extra], { stdio: 'ignore', timeout: SETUP_MS });
    if (ended.status !== 0)
        throw new Error(`${path.basename(program)} ended with ${ended.status ?? ended.signal}`);
};

/** `extra`: what an Advanced install would have chosen, as Setup's own arguments. */
export const installMabel = (setup, extra = []) => runToEnd(setup, extra);
export const uninstallMabel = places => runToEnd(path.join(places.app, 'unins000.exe'), []);

/** As "Run Mabel now" on Setup's last page: Setup is 32-bit, so through the 32-bit cmd. */
export function startAsFinishDoes(places) {
    const command = path.join(needed('SystemRoot'), 'SysWOW64', 'cmd.exe');
    spawn(command, ['/d', '/c', path.join(places.app, 'Mabel.cmd'), '--open'], {
        cwd: places.app,
        stdio: 'ignore',
        detached: true,
    }).unref();
}

/** As a click on Mabel in the Start menu: the shortcut itself is opened. */
export function startFromStartMenu(places) {
    execFileSync(
        path.join(needed('SystemRoot'), 'System32', 'cmd.exe'),
        ['/d', '/s', '/c', `"start "" "${places.shortcut}""`],
        { windowsVerbatimArguments: true, stdio: 'ignore' },
    );
}

/** The steps of tools/windows-tray-check.mjs on the running Mabel's own tray icon; what it said. */
export function throughTray(places, steps) {
    return execFileSync(
        process.execPath,
        [
            path.join(TOOLS, 'windows-tray-check.mjs'),
            '--koffi',
            path.join(places.app, 'app', 'koffi.node'),
            '--port',
            String(PORT),
            ...steps,
        ],
        { encoding: 'utf8' },
    ).trim();
}

const sha256Of = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Every file under a folder with its sha256, by its path inside it. */
export function filesUnder(folder) {
    const entries = fs.existsSync(folder)
        ? fs.readdirSync(folder, { recursive: true, withFileTypes: true })
        : [];
    return Object.fromEntries(
        entries
            .filter(entry => entry.isFile())
            .map(entry => path.join(entry.parentPath, entry.name))
            .sort()
            .map(file => [path.relative(folder, file).replaceAll('\\', '/'), sha256Of(file)]),
    );
}
