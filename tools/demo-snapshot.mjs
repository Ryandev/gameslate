#!/usr/bin/env node
/**
 * Records what the browser demo answers instead of the PC (docs/specs/demo-page.md, DEMO-03):
 * the real demo daemon, with the real Doom plugin, asked for each thing the page reads, and the
 * first messages of its live line. Written as JSON beside the demo build.
 *
 *   node tools/demo-snapshot.mjs <out.json>
 *
 * Needs `yarn build` first (the plugin and the daemon bundle). The recording is refused when it
 * carries this computer's name or paths: it is published on a public page.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoPort, startDemo, stopDemo } from './demo-daemon.mjs';

export const GAME = 'doom';
/** The one plugin the demo runs (the page lists only this one). */
export const DEMO_PLUGIN = 'idtech1';
/** The game's files the page builds the map from: read as `name`, served at `path` beside the page. */
export const DEMO_INPUTS = [{ name: 'freedoom1.wad', path: 'game/freedoom1.wad' }];
/* the placeholder the page shows for the PC's name */
const DEMO_HOSTNAME = 'demo';
/* the messages of the daemon's opening, in the order the page replays them */
const OPENING = ['hello', 'state:full', 'pack:views'];

/** The paths the page reads of the PC, for one game; `files` are the game's local assets. */
export function routePaths(gameId, files) {
    const id = encodeURIComponent(gameId);
    return [
        `/api/packs/${id}`,
        '/api/plugins',
        `/api/maps-built/${id}`,
        `/registry/games/${gameId}/manifest.json`,
        `/registry/games/${gameId}/hints.json`,
        ...files.map(f => `/local-assets/${gameId}/${f}`),
    ];
}

/** Every file under `dir`, as `/`-joined paths relative to it. */
export function listFiles(dir, rel = '') {
    return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(e => {
        const sub = path.posix.join(rel, e.name);
        return e.isDirectory() ? listFiles(dir, sub) : [sub];
    });
}

const escapeRegExp = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Folders that are the build machine's, not a URL of the page: any absolute path under one. */
const SYSTEM_PATH =
    /(?<![A-Za-z0-9._-])\/(?:Users|home|opt|srv|mnt|var|private|tmp|root|usr|etc|Volumes|media)\/|[A-Za-z]:\\\\(?:Users|Documents)/;

/**
 * What in `text` names this computer or its folders: none may reach a public page. A computer's
 * name is refused anywhere (whole words); a user name only as a path segment, since a short one
 * sits inside credits and words ("Ryan Dwyer", "stats").
 */
export function leaks(text, hostnames, homeDirs, userNames = []) {
    const found = [];
    for (const h of hostnames) {
        if (!h) continue;
        const word = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(h)}(?![A-Za-z0-9])`, 'i');
        if (word.test(text)) found.push(h);
    }
    for (const u of userNames) {
        if (!u) continue;
        const segment = new RegExp(`[/\\\\]${escapeRegExp(u)}(?![A-Za-z0-9])`, 'i');
        if (segment.test(text)) found.push(u);
    }
    for (const d of homeDirs) if (d && text.includes(d)) found.push(d);
    if (SYSTEM_PATH.test(text)) found.push('a path of the build machine');
    return found;
}

/** The local state `/api/plugins` carries: it must be empty in a recording (it is this machine's). */
const MACHINE_FIELDS = ['refused', 'hidden', 'known', 'foldersError', 'installError', 'job'];

const FIELD_TEXT_MAX = 300;
const REASON_MAX = 80;

const oneLine = (text, max) => String(text).replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * What a refused field held, for the error (DEMO-75): a refused plugin by id and the core's
 * reason only (never its version or other text), anything else as JSON; cut short.
 */
function describeField(field, value) {
    let text;
    if (field === 'refused' && Array.isArray(value)) {
        text = value
            .map(
                r =>
                    `${oneLine(r?.name ?? '?', 60)}: ${oneLine(r?.reason ?? 'no reason', REASON_MAX)}`,
            )
            .join('; ');
    } else {
        text = oneLine(JSON.stringify(value), FIELD_TEXT_MAX);
    }
    return text.length > FIELD_TEXT_MAX ? `${text.slice(0, FIELD_TEXT_MAX)}…` : text;
}

/**
 * The plugin list of the recording: the demo's plugin only (the page runs one game), and none of
 * this machine's own state (folders, refusals, a job): a recording that has some is refused.
 */
export function demoPluginList(body, pluginId = DEMO_PLUGIN) {
    /* the recording PC's home folder holds a player's name: never in the public demo (FILES-38) */
    const { home: _home, ...list } = JSON.parse(body);
    for (const field of MACHINE_FIELDS) {
        const v = list[field];
        if (v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) {
            throw new Error(
                `/api/plugins carries this machine's ${field} (${describeField(field, v)}): record on a clean daemon`,
            );
        }
    }
    /* what the player blocked is this machine's too (SETTINGS-79) */
    const b = list.blocks;
    if (b && (b.problem !== null || b.games.length > 0 || b.folders.length > 0)) {
        throw new Error("/api/plugins carries this machine's blocks: record on a clean daemon");
    }
    const plugins = list.plugins.filter(p => p.id === pluginId);
    if (plugins.length !== 1) throw new Error(`/api/plugins does not list the plugin ${pluginId}`);
    /* what is being read right now is the recording's own game, live: the page shows none of it */
    return JSON.stringify({ ...list, plugins, reading: [] });
}

/**
 * Checks the recording and writes it: nothing is written when it names this computer. `who` is
 * `{hostnames, userNames, homeDirs}`.
 */
export function writeSnapshot(data, out, who) {
    const text = JSON.stringify(data);
    const bad = leaks(text, who.hostnames, who.homeDirs, who.userNames);
    if (bad.length > 0) throw new Error(`the recording names this computer: ${bad.join(', ')}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, text);
}

const TEXT_TYPE = /^(text\/|application\/(json|xml)|image\/svg\+xml)/;
/* the daemon serves some text files as octet-stream; the file's own name says what they are */
const TEXT_FILE = /\.(txt|md|json|svg)$/i;

async function record(base, p) {
    const r = await fetch(base + p);
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    const etag = r.headers.get('etag');
    const contentType = r.headers.get('content-type') ?? 'application/octet-stream';
    /* a body goes through text: a binary one would be mangled, so it is refused, not recorded */
    if (!TEXT_TYPE.test(contentType) && !TEXT_FILE.test(p))
        throw new Error(`${p}: ${contentType} is not a text body`);
    const body = await r.text();
    return {
        status: r.status,
        contentType,
        ...(etag ? { etag } : {}),
        body: p === '/api/plugins' ? demoPluginList(body) : body,
    };
}

/** The opening messages in the order the page replays them; the PC's name replaced in `hello`. */
export function orderedOpening(seen) {
    return OPENING.map(t => {
        const m = seen.get(t);
        if (!m) throw new Error(`the daemon's opening has no ${t}`);
        return t === 'hello' ? { ...m, hostname: DEMO_HOSTNAME } : m;
    });
}

async function openingMessages(base) {
    const seen = new Map();
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws');
    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the daemon sent no opening')), 15000);
        ws.onerror = () => reject(new Error('the daemon line failed'));
        ws.onmessage = ev => {
            const m = JSON.parse(String(ev.data));
            if (OPENING.includes(m.type) && !seen.has(m.type)) seen.set(m.type, m);
            if (OPENING.every(t => seen.has(t))) {
                clearTimeout(timer);
                resolve(undefined);
            }
        };
    });
    ws.close();
    return orderedOpening(seen);
}

async function main(out) {
    const port = await demoPort();
    const child = await startDemo(GAME, port);
    try {
        const base = `http://127.0.0.1:${port}`;
        const routes = {};
        /* the map is not recorded: the page builds it from the game's WAD (DEMO-07) */
        for (const p of routePaths(GAME, [])) routes[p] = await record(base, p);
        /* which game's map the page builds, and with which plugin (DEMO-07) */
        const data = {
            gameId: GAME,
            pluginId: DEMO_PLUGIN,
            inputs: DEMO_INPUTS,
            routes,
            messages: await openingMessages(base),
        };
        writeSnapshot(data, out, {
            hostnames: [os.hostname()],
            userNames: [os.userInfo().username],
            homeDirs: [os.homedir(), os.tmpdir()],
        });
        console.log(`demo snapshot -> ${out} (${Object.keys(routes).length} routes)`);
    } finally {
        await stopDemo(child, port);
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const out = process.argv[2];
    if (!out) throw new Error('usage: node tools/demo-snapshot.mjs <out.json>');
    main(path.resolve(out)).catch(e => {
        console.error(e);
        process.exit(1);
    });
}
