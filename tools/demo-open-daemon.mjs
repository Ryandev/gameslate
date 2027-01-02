import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { allowEveryGame, builtManifests } from './demo-consents.mjs';
import { linkProblems } from './links-in.mjs';
import { measuredEnv } from './measure-daemon-lib.mjs';

/*
 * A demo daemon that plays one game after another (DEMO-83), each as one just begun: what a released plugin
 * carries of its games is their packs, and no state to play. Its own folder and socket, and never a game
 * running on this machine.
 */

const START_LIMIT_MS = 120_000;
const POLL_MS = 100;
/* a wrapper streams several times a second; a page that opens late hears the next one */
const STREAM_MS = 200;
const LOG_KEPT = 4000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A state as a wrapper streams it, of a game just begun: in play, every counter its pack has at nothing, no
 * thing held and no flag set. A counter left out would read as one Mabel can't read, and its row be hidden.
 * It stands at the last place the game's map data names, its menus aside, and on the first difficulty:
 * a place the game doesn't have is no state of it, and its code rightly throws on one. */
export const newGameState = (gameId, { counterIds, placeIds, difficulties }) => ({
    type: 'bridge:state',
    gameId,
    stateSchemaVersion: 1,
    capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
    state: {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: Date.now(), frame: 0 },
        locationId: placeIds.filter(id => id !== 'menus').at(-1) ?? placeIds[0] ?? 'nowhere',
        position: null,
        ...(difficulties.length > 0 ? { difficulty: difficulties[0] } : {}),
        inventory: [],
        objectives: {},
        flags: {},
        counters: Object.fromEntries(counterIds.map(id => [id, 0])),
    },
});

async function jsonAt(url, what) {
    const response = await fetch(url);
    const text = await response.text();
    if (!response.ok) throw new Error(`no ${what} (${response.status} ${text.slice(0, 200)})`);
    return JSON.parse(text);
}

/* a game's pack, and what its plugin says the game has, which a state of it may name */
async function packOf(url, gameId) {
    const game = encodeURIComponent(gameId);
    const [pack, { locations, difficulties }] = await Promise.all([
        jsonAt(`${url}api/packs/${game}`, 'pack'),
        jsonAt(`${url}registry/games/${game}/manifest.json`, 'map data'),
    ]);
    const parts = {
        counterIds: pack.catalogue.counters.map(counter => counter.id),
        placeIds: Object.keys(locations),
        difficulties: Object.keys(difficulties ?? {}),
    };
    return { pack, parts };
}

async function untilUp({ daemon, url, socket, log }) {
    const startedAt = performance.now();
    for (;;) {
        if (daemon.exitCode !== null || daemon.signalCode !== null)
            throw new Error(
                `the demo daemon ended with ${daemon.exitCode ?? daemon.signalCode}:\n${log()}`,
            );
        const isUp = await fetch(`${url}healthz`).then(
            response => response.ok && fs.existsSync(socket),
            () => false /* Recovered: not listening yet */,
        );
        if (isUp) return;
        if (performance.now() - startedAt > START_LIMIT_MS)
            throw new Error(`the demo daemon did not start within ${START_LIMIT_MS} ms:\n${log()}`);
        await sleep(POLL_MS);
    }
}

/* the launch wrapper of whichever game is played, on the daemon's `socket` */
async function wrapperOn(socket, { url, readingOf, log }) {
    const wrapper = net.createConnection(socket);
    await once(wrapper, 'connect');
    /* heard here, or a daemon that ends in the middle would end the whole demo; the next game says so */
    let lost;
    wrapper.on('error', err => (lost = err));
    const write = message => {
        if (!wrapper.destroyed) wrapper.write(`${JSON.stringify(message)}\n`);
    };
    let streaming;
    let playing;
    const quit = () => {
        clearInterval(streaming);
        if (playing !== undefined) write({ type: 'bridge:stopped', gameId: playing });
        playing = undefined;
    };
    return {
        /* `frame` is the state to stream in place of a game just begun (tools/pack-show.mjs) */
        async play(gameId, frame) {
            if (lost !== undefined || wrapper.destroyed)
                throw new Error(
                    `the demo daemon is gone (${lost?.message ?? 'closed'}):\n${log()}`,
                );
            quit();
            const { pack, parts } =
                frame === undefined
                    ? await packOf(url, gameId)
                    : {
                          pack: await jsonAt(
                              `${url}api/packs/${encodeURIComponent(gameId)}`,
                              'pack',
                          ),
                      };
            playing = gameId;
            write({
                type: 'bridge:reading',
                gameId,
                program: 'demo-game',
                pid: process.pid,
                buildId: readingOf.get(gameId) ?? null,
            });
            const stream = () => write(frame ?? newGameState(gameId, parts));
            stream();
            streaming = setInterval(stream, STREAM_MS);
            return pack;
        },
        close() {
            quit();
            wrapper.destroy();
        },
    };
}

/* what Mabel's own list of problems holds (Settings → Report a problem), a plugin's words with it: a game's
 * code that throws leaves its pages without what it would have said, and no page tells */
export async function problemsAt(url) {
    const [{ problems }, { messages }] = await Promise.all(
        ['api/problems', 'api/problems/messages'].map(route => jsonAt(`${url}${route}`, route)),
    );
    return problems.map(({ id, record }) => {
        const text = messages.find(message => message.id === id)?.text ?? '';
        return {
            id,
            kind: record.problem?.kind,
            text: `${JSON.stringify(record.problem ?? record)} ${text}`.trim(),
        };
    });
}

/** The environment of an open daemon (PACKSHOW-15): nothing of the caller's `MABEL_*` or `XDG_*`, every folder it
 * uses under `home` (`measuredEnv`, shared with the measuring tool), then the folders and port this tool names. */
export function openDaemonEnv({ callers, home, port, socket, plugins, localAssetsDir, webDir }) {
    return measuredEnv(callers, home, {
        MABEL_PORT: String(port),
        MABEL_SOCK: socket,
        MABEL_PLUGINS_DIR: plugins,
        ...(localAssetsDir === undefined ? {} : { MABEL_LOCAL_ASSETS_DIR: localAssetsDir }),
        MABEL_DIRECT_ATTACH: '0',
        MABEL_WEB_DIR: webDir,
    });
}

/** The daemon over one of `root`'s built plugins (all of them take it 20 s longer to start), on `port`:
 * `{ url, play(gameId, frame?), problems(), stop() }`. `pluginDir` is a built plugin's folder elsewhere than
 * `root`'s `dist/plugins/<plugin>`, `localAssetsDir` the folder of the games' maps it reads, and `homeDir` a
 * folder of the caller's (new or empty, left in place at the end) in place of a temporary one.
 * `refuseLinks` ends the start, before any folder is made, when `pluginDir` holds a link or is one (PACKSHOW-21);
 * the demo leaves it off, as its own fixtures are the repo's. `onStarting(stop, force)` is called the moment the
 * daemon is spawned, with what stops it and what kills it at once, so a tool killed while it is still starting can stop it (PACKSHOW-22). */
export async function startOpenDaemon({
    root,
    plugin,
    port,
    pluginDir,
    localAssetsDir,
    homeDir,
    refuseLinks = false,
    onStarting,
}) {
    const links = refuseLinks && pluginDir !== undefined ? linkProblems('--plugin', pluginDir) : [];
    if (links.length > 0) throw new Error(links.join('\n'));
    const home = homeDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-opens-'));
    fs.mkdirSync(home, { recursive: true });
    const configDir = path.join(home, '.config/mabel');
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    const plugins = path.join(home, 'plugins');
    fs.cpSync(pluginDir ?? path.join(root, 'dist/plugins', plugin), path.join(plugins, plugin), {
        recursive: true,
    });
    const readingOf = allowEveryGame(builtManifests(plugins), configDir);
    const socket = path.join(home, 'mabel.sock');
    const url = `http://localhost:${port}/`;
    const daemon = spawn(process.execPath, [path.join(root, 'dist/mabel-demo.mjs'), 'daemon'], {
        env: openDaemonEnv({
            callers: process.env,
            home,
            port,
            socket,
            plugins,
            localAssetsDir,
            webDir: path.join(root, 'packages/web/dist'),
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let said = '';
    for (const stream of [daemon.stdout, daemon.stderr])
        stream.on('data', text => (said = (said + String(text)).slice(-LOG_KEPT)));
    const ended = new Promise(resolve => daemon.once('exit', resolve));
    const stopDaemon = async () => {
        daemon.kill('SIGTERM');
        if (daemon.exitCode === null && daemon.signalCode === null) await ended;
        if (homeDir === undefined) fs.rmSync(home, { recursive: true, force: true });
    };
    /* a second signal ends the daemon by its handle, and its folder goes too (DEMO-89) */
    const killDaemon = () => {
        daemon.kill('SIGKILL');
        if (homeDir === undefined) fs.rmSync(home, { recursive: true, force: true });
    };
    onStarting?.(stopDaemon, killDaemon);
    let wrapper;
    try {
        await untilUp({ daemon, url, socket, log: () => said });
        wrapper = await wrapperOn(socket, { url, readingOf, log: () => said });
    } catch (err) {
        await stopDaemon();
        throw err;
    }
    return {
        url,
        play: wrapper.play,
        problems: () => problemsAt(url),
        async stop() {
            wrapper.close();
            await stopDaemon();
        },
    };
}
