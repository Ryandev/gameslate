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

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GAME = 'doom';
const FIXTURE = path.join(ROOT, 'tools/fixtures/doom-freedoom');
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

/** What in `text` names this computer or its folders: none may reach a public page. */
export function leaks(text, hostnames, homeDirs) {
    const found = [];
    /* whole words only: a short user name sits inside words like "stats" */
    for (const h of hostnames) {
        if (!h) continue;
        const word = new RegExp(
            `(?<![A-Za-z0-9])${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`,
            'i',
        );
        if (word.test(text)) found.push(h);
    }
    for (const d of homeDirs) if (d && text.includes(d)) found.push(d);
    if (/\/Users\/|\/home\/[a-z]|[A-Z]:\\\\Users|\/private\/var|\/var\/folders/.test(text)) {
        found.push('a user folder path');
    }
    return found;
}

async function record(base, p) {
    const r = await fetch(base + p);
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    const etag = r.headers.get('etag');
    return {
        status: r.status,
        contentType: r.headers.get('content-type') ?? 'application/octet-stream',
        ...(etag ? { etag } : {}),
        body: await r.text(),
    };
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
    return OPENING.map(t => {
        const m = seen.get(t);
        return t === 'hello' ? { ...m, hostname: DEMO_HOSTNAME } : m;
    });
}

async function main(out) {
    const port = await demoPort();
    const child = await startDemo(GAME, port);
    try {
        const base = `http://127.0.0.1:${port}`;
        const routes = {};
        for (const p of routePaths(GAME, listFiles(FIXTURE))) routes[p] = await record(base, p);
        const data = { routes, messages: await openingMessages(base) };
        const text = JSON.stringify(data);
        const bad = leaks(
            text,
            [os.hostname(), os.userInfo().username],
            [os.homedir(), os.tmpdir()],
        );
        if (bad.length > 0) throw new Error(`the recording names this computer: ${bad.join(', ')}`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text);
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
