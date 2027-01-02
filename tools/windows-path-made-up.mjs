/*
 * A game Mabel can read on a Windows machine with no game on it (docs/specs/windows.md, WINDOWS-35):
 * a PlayStation disc whose every byte is made here, a plugin for it, and a copy of Node named as
 * RetroArch that holds the console's memory. Nothing in it is, or is from, a real game.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { zipEntries } from '../packages/sdk/build/zip.mjs';
import { REMOVE_AFTER_EXIT } from './remove-after-exit.mjs';

const TOOLS = path.dirname(fileURLToPath(import.meta.url));
/* four letters no PlayStation disc's number opens with */
const BOOT_FILE = 'MABL_000.01;1';
const EMULATOR = 'retroarch.exe';
export const MADE_UP = {
    plugin: 'made-up',
    name: 'Made-up plugin',
    game: 'made-up-game',
    title: 'Made-up Game',
    folder: '~/Games/Made up',
    disc: 'made-up.bin',
};

/** The packages' own fakes, which are TypeScript: bundled into a new folder, loaded, and the folder
 * removed. */
export async function madeUpParts(root = os.tmpdir()) {
    const folder = fs.mkdtempSync(path.join(root, 'mabel-made-up-parts-'));
    try {
        const outfile = path.join(folder, 'parts.mjs');
        await esbuild.build({
            entryPoints: [path.join(TOOLS, 'windows-path-made-up-parts.ts')],
            outfile,
            bundle: true,
            platform: 'node',
            format: 'esm',
            logLevel: 'warning',
        });
        return await import(pathToFileURL(outfile).href);
    } finally {
        fs.rmSync(folder, REMOVE_AFTER_EXIT);
    }
}

/** The disc, its game's code, and how Mabel knows it: its build id and its whole file's sha1. */
export function makeDisc({ fakePsxImage, readPsxDisc, psxBuildId, sliceReaderOf }) {
    const { image, exe } = fakePsxImage({ bootPath: BOOT_FILE });
    const disc = readPsxDisc(sliceReaderOf(image));
    if (disc === null) throw new Error("the made-up disc isn't one Mabel reads");
    return {
        image,
        exe,
        loadAddress: disc.loadAddress,
        buildId: psxBuildId(disc),
        sha1: createHash('sha1').update(image).digest('hex'),
    };
}

/** The plugin's code, as its sandbox runs it: a state only while the game's first bytes are read. */
function liveCode({ buildId, exe, loadAddress }, headerBytes) {
    const pack = {
        id: MADE_UP.game,
        title: MADE_UP.title,
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        },
    };
    const source = {
        gameId: MADE_UP.game,
        stateSchemaVersion: 2,
        capabilities: ['location'],
        supportedBuildIds: [[buildId, { region: 'any' }]],
        executableHints: [],
    };
    const described = JSON.stringify({ id: MADE_UP.plugin, packs: [pack], sources: [source] });
    const state = {
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'made-up-place',
        position: null,
        objectives: {},
        flags: {},
    };
    const first = [...exe.subarray(headerBytes, headerBytes + 8)].join(',');
    return `globalThis.__gs = {
        describe: () => ${JSON.stringify(described)},
        createSession: () => true,
        poll: handle => {
            const bytes = __gsHost.read(handle, '${loadAddress}', 8);
            if (bytes === null || new Uint8Array(bytes).join(',') !== '${first}') return null;
            return ${JSON.stringify(JSON.stringify(state))};
        },
        closeSession: () => undefined,
        views: () => JSON.stringify({ facts: [], statusStrip: null, timelines: [] }),
    };\n`;
}

const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');

/** A release of the plugin as `mabel-plugin build --release` makes one: the zip, and the published
 * manifest naming it. Every version asks for the same. */
export function makePlugin({ SDK_API, PSX_EXE_HEADER_BYTES }, disc, version) {
    const live = liveCode(disc, PSX_EXE_HEADER_BYTES);
    const manifest = {
        id: MADE_UP.plugin,
        name: MADE_UP.name,
        version,
        sdkApi: SDK_API,
        minSdk: '0.59.0',
        testedWith: [],
        code: { file: 'live.js', sha256: sha256Of(live) },
        games: [
            {
                id: MADE_UP.game,
                title: MADE_UP.title,
                inputs: [{ label: 'The disc', folders: [MADE_UP.folder], files: ['*.bin'] }],
                downloads: [],
                builds: [{ id: disc.buildId, name: MADE_UP.disc, kind: 'image', sha1: disc.sha1 }],
            },
        ],
    };
    const zip = zipEntries([
        { name: `${MADE_UP.plugin}/manifest.json`, data: Buffer.from(JSON.stringify(manifest)) },
        { name: `${MADE_UP.plugin}/live.js`, data: Buffer.from(live) },
    ]);
    const bundle = { url: `${MADE_UP.plugin}-${version}.zip`, sha256: sha256Of(zip) };
    return { manifest, zip, published: { ...manifest, bundle } };
}

/** Puts a release in the folder the stand-in for GitHub serves, and makes it the plugin's newest. */
export function publishPlugin(folder, { manifest, published, zip }) {
    const at = path.join(folder, manifest.version);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'manifest.json'), JSON.stringify(published));
    fs.writeFileSync(path.join(at, published.bundle.url), zip);
    fs.writeFileSync(path.join(folder, 'latest'), manifest.version);
}

/** Puts the disc where the plugin looks for it. */
export function placeDisc(home, { image }) {
    const folder = path.join(home, ...MADE_UP.folder.split('/').slice(1));
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, MADE_UP.disc), image);
}

/** Node, copied to the name of an emulator Mabel opens, holding a PlayStation's memory with the game
 * in it. It reads no disc and draws nothing. `close` ends it and removes the copy, over 100 MB. */
export function startEmulator(parts, { exe }, root = os.tmpdir()) {
    const folder = fs.mkdtempSync(path.join(root, 'mabel-made-up-emulator-'));
    const program = path.join(folder, EMULATOR);
    fs.copyFileSync(process.execPath, program);
    fs.writeFileSync(path.join(folder, 'memory.bin'), parts.fakePsxEmulator(exe).ram);
    const script =
        "globalThis.memory = require('node:fs').readFileSync('memory.bin'); console.log('ready'); setInterval(() => globalThis.memory[0], 1000);";
    const child = spawn(program, ['-e', script], {
        cwd: folder,
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    const ready = new Promise((resolve, reject) => {
        child.stdout.once('data', () => resolve());
        child.once('error', reject);
        child.once('exit', code => reject(new Error(`the emulator ended by itself: ${code}`)));
    });
    return {
        ready,
        pid: child.pid,
        close: async () => {
            child.removeAllListeners('error');
            /* one that ended by itself says so no more: waited for, it would never come */
            if (child.exitCode === null && child.signalCode === null) {
                const gone = new Promise(resolve => child.once('exit', resolve));
                child.kill();
                await gone;
            }
            fs.rmSync(folder, REMOVE_AFTER_EXIT);
        },
    };
}
