#!/usr/bin/env node
/**
 * Interactive Multi-Screen Demo Simulator (`yarn demo`):
 * Starts the bundled GameSlate daemon on `:4310` (or `GAMESLATE_PORT`) and streams
 * realistic 5 Hz player movement, multi-floor room transitions, inventory, and objectives
 * so you can test Tablet Map Kiosk + Split Deck + Phone Hints side-by-side without launching a game.
 *
 * Usage:
 *   yarn demo                          # defaults to timesplitters-2 (Oblask Dam, Siberia)
 *   yarn demo perfect-dark             # Chicago — Stealth (Special Agent)
 *   yarn demo ship-of-harkinian        # Water Temple (Adult Link)
 *   yarn demo 2ship2harkinian          # Woodfall Temple
 *   yarn demo doom                     # Freedoom E1M1 (map from tools/fixtures/doom-freedoom)
 *   yarn demo super-mario-64           # a game with no written guide: counters only
 *   yarn demo wind-waker               # Dragon Roost Cavern, on the way to the temples
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeBuildRecord } from './demo-build-record.mjs';
import {
    DEMO_FRAMED_GUIDE,
    DEMO_GUIDE_GAME,
    DEMO_LOCAL_ASSETS,
    DEMO_REFUSED_GUIDE,
} from './demo-games.mjs';
import { doomFrame } from './demo-frame-doom.mjs';
import { wwFrame } from './demo-frame-wind-waker.mjs';

/* SIGUSR2 holds the demo at one moment (HOLD_T: in the Water Temple the arrow stands clear of
 * every pin, so no label hides behind it) until the next SIGUSR2, so the approved
 * screenshots see one frame whatever the machine's load: shot mid-walk, the player's arrow and
 * the pin labels that step aside for it landed somewhere else each run (2026-12-11).
 * Registered first: a signal before its handler would end the process. */
const HOLD_T = 2.4;
let held = false;
process.on('SIGUSR2', () => {
    held = !held;
});

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.GAMESLATE_PORT ?? 4310);
const gameArg = (
    process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : 'timesplitters-2'
).toLowerCase();
const onceCheck = process.argv.includes('--smoke');

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-demo-'));
const sockPath = path.join(tmpHome, 'gameslate.sock');
/* Maps come from the player's own files (local assets), which the demo has none of: it installs
 * stand-ins for the games that have them (demo-games.mjs). */
if (DEMO_LOCAL_ASSETS[gameArg]) {
    const outDir = path.join(tmpHome, '.local/share/gameslate/local-assets', gameArg);
    fs.cpSync(path.join(ROOT, DEMO_LOCAL_ASSETS[gameArg]), outDir, { recursive: true });
    writeBuildRecord(ROOT, outDir, gameArg);
}

/* the guides the demo PC has saved, where the daemon reads them at start (demo-games.mjs) */
const configDir = path.join(tmpHome, '.config/gameslate');
fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
fs.writeFileSync(
    path.join(configDir, 'guides.json'),
    JSON.stringify({ [DEMO_GUIDE_GAME]: [DEMO_FRAMED_GUIDE, DEMO_REFUSED_GUIDE] }),
);

/* The demo PC's player has already allowed every installed plugin to read its games (SETTINGS-107,
 * 108): the recorded frames stream through a wrapper, which the daemon takes nothing from until
 * an Allow is remembered. `readingOf` is the build the wrapper says it matched, per game. */
const readingOf = new Map();
{
    const entries = [];
    const pluginsDir = path.join(ROOT, 'dist/plugins');
    for (const id of fs.existsSync(pluginsDir) ? fs.readdirSync(pluginsDir) : []) {
        const file = path.join(pluginsDir, id, 'manifest.json');
        if (!fs.existsSync(file)) continue;
        const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const game of manifest.games ?? []) {
            const builds = (game.builds ?? []).map(b => b.id);
            if (builds.length === 0) continue;
            entries.push({
                pluginId: manifest.id,
                gameId: game.id,
                builds,
                listed: builds,
                answer: 'allow',
            });
            if (!readingOf.has(game.id)) readingOf.set(game.id, builds[0]);
        }
    }
    fs.writeFileSync(path.join(configDir, 'reading-consents.json'), JSON.stringify({ entries }));
}

const daemon = spawn(process.execPath, [path.join(ROOT, 'dist/gameslate-demo.mjs'), 'daemon'], {
    env: {
        ...process.env,
        HOME: tmpHome,
        GAMESLATE_PORT: String(port),
        GAMESLATE_SOCK: sockPath,
        /* hermetic: never attach to a real game running on this machine */
        GAMESLATE_DIRECT_ATTACH: '0',
        GAMESLATE_WEB_DIR: path.join(ROOT, 'packages/web/dist'),
    },
    stdio: 'inherit',
});

const cleanup = () => {
    try {
        daemon.kill('SIGTERM');
    } catch {
        /* Already exited. */
    }
    try {
        fs.rmSync(tmpHome, { recursive: true, force: true });
    } catch {
        /* Best effort: a leftover temp dir is harmless. */
    }
};
process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
});
process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
});

/* Room for a loaded machine: on 2026-12-06 the daemon took over 4 s to start beside other
 * agents' checks, and the demo connected to a socket that wasn't there yet, orphaning it. */
const DAEMON_START_LIMIT_MS = 30000;
const startedAt = Date.now();
for (;;) {
    try {
        const r = await fetch(`http://127.0.0.1:${port}/healthz`);
        if (r.ok && fs.existsSync(sockPath)) break;
    } catch {
        /* Not listening yet: keep polling. */
    }
    if (Date.now() - startedAt > DAEMON_START_LIMIT_MS) {
        cleanup();
        throw new Error(`the demo daemon did not start within ${DAEMON_START_LIMIT_MS} ms`);
    }
    await new Promise(r => setTimeout(r, 100));
}

const baseUrl = `http://localhost:${port}`;
console.log('\n================================================================');
console.log(`GameSlate Multi-Screen Demo Running (${gameArg})`);
console.log('Open two browser windows side-by-side to test live sync:');
console.log(`  1. Tablet (Map Kiosk):   ${baseUrl}/#role=map-kiosk`);
console.log(`  2. Tablet (Split Deck):  ${baseUrl}/#role=split`);
console.log(`  3. Phone  (Hints Only):  ${baseUrl}/#role=hints`);
console.log('================================================================\n');

const ipc = net.createConnection(sockPath);
await new Promise(r => ipc.once('connect', r));

let tick = 0;
function perfectDarkFrame(t) {
    return {
        type: 'bridge:state',
        gameId: 'perfect-dark',
        stateSchemaVersion: 1,
        capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            locationId: 'chicago',
            difficulty: 'special_agent',
            position: {
                x: 528 + Math.sin(t) * 650,
                y: 77,
                z: 2200 - Math.cos(t) * 900,
                headingDeg: (((t * 57.3) % 360) + 360) % 360,
                roomId: 103,
            },
            counters: { healthPct: 90, shieldPct: 50 },
            inventory: ['falcon2_scope', 'cmp150', 'reprogrammer', 'remote_mine'],
            equipped: 'reprogrammer',
            objectives: {
                obj_0: 'complete',
                obj_1: 'incomplete',
                obj_2: 'incomplete',
                obj_3: 'incomplete',
                obj_4: 'incomplete',
            },
            flags: { taxi_reprogrammed: false, diversion_created: false },
        },
    };
}

/* The Water Temple demo save: what the OoT decoder reads. */
const SOH_SAVE = {
    counters: {
        healthPct: 85,
        magicPct: 100,
        rupees: 185,
        smallKeys: 2,
        skulltulas: 24,
        heartContainers: 11,
        heartPieces: 2,
        bottlesOwned: 1,
        quiverTier: 2,
        bombBagTier: 2,
        walletTier: 1,
        bulletBagTier: 1,
        isAdult: 1,
    },
    /* Collected, as the OoT decoder streams them: Gold Skulltulas in Deku Tree x4, Kokiri Forest
     * x3, Water Temple Behind Gate + Central Pillar; Pieces of Heart from the Gerudo Fortress
     * chest, Lake Hylia freestanding and the Skull Kid (itemGetInf 22). */
    flagSets: {
        gs: [0x0f, 0, 0, 0, 0, 0x05, 0, 0, 0, 0, 0, 0, 0x07, ...Array(11).fill(0)],
        chests: Array.from({ length: 101 * 4 }, (_, i) => (i === 93 * 4 ? 0x01 : 0)),
        collect: Array.from({ length: 101 * 4 }, (_, i) => (i === 87 * 4 + 3 ? 0x40 : 0)),
        itemGetInf: [0, 0, 0x40, 0, 0, 0, 0, 0],
    },
    inventory: [
        'kokiri_sword',
        'slingshot',
        'boomerang',
        'master_sword',
        'hylian_shield',
        'zora_tunic',
        'iron_boots',
        'hookshot',
        'fairy_bow',
        'kokiri_emerald',
        'goron_ruby',
        'zora_sapphire',
        'medallion_light',
        'medallion_forest',
        'medallion_fire',
        'song_lullaby',
        'song_time',
        'song_minuet',
        'song_bolero',
        'dins_fire',
        'odd_potion',
        'bombs',
        'bottle',
    ],
};

function sohFrame(t) {
    return {
        type: 'bridge:state',
        gameId: 'ship-of-harkinian',
        stateSchemaVersion: 1,
        capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            variant: 'vanilla',
            locationId: 'water_temple',
            difficulty: 'normal',
            position: {
                x: Math.cos(t) * 280,
                y: 460,
                z: Math.sin(t) * 280,
                headingDeg: (((t * 57.3 + 90) % 360) + 360) % 360,
                roomId: 0,
            },
            ...SOH_SAVE,
            equipped: 'master_sword',
            objectives: { water_medallion: 'incomplete' },
            /* the child era behind them, as the decoder sends it in game: the guide reads these */
            flags: {
                is_adult: true,
                showed_mido: true,
                deku_tree_clear: true,
                zeldas_letter_obtained: true,
                dodongo_opened: true,
                dodongo_clear: true,
                king_zora_moved: true,
                jabu_clear: true,
            },
        },
    };
}

function twoShipFrame(t) {
    return {
        type: 'bridge:state',
        gameId: '2ship2harkinian',
        stateSchemaVersion: 1,
        capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            variant: 'vanilla',
            locationId: 'woodfall_temple',
            difficulty: 'day_1',
            position: {
                x: Math.cos(t) * 240,
                y: 0,
                z: Math.sin(t) * 240,
                headingDeg: (((t * 57.3) % 360) + 360) % 360,
                roomId: 1,
            },
            /* live actors near the middle of the map, so the live-marker checks have something to find */
            enemies: [
                {
                    id: 'enemy_deku_baba_1',
                    label: 'Deku Baba',
                    x: 120,
                    y: 0,
                    z: -80,
                    headingDeg: 90,
                    roomId: 1,
                },
            ],
            npcs: [{ id: 'npc_postman', label: 'Postman', x: -150, y: 0, z: 60, roomId: 1 }],
            counters: {
                healthPct: 75,
                magicPct: 80,
                rupees: 95,
                smallKeys: 1,
                strayFairies: 7,
                fairiesWoodfall: 7,
                fairiesSnowhead: 0,
                fairiesGreatBay: 0,
                fairiesStoneTower: 0,
                heartContainers: 4,
                heartPieces: 2,
                bottlesOwned: 1,
                walletTier: 0,
                quiverTier: 1,
                bombBagTier: 0,
                clockMinutes: 6 * 60 + (tick % 600),
            },
            flagSets: { owls: [0x10, 0x00] },
            inventory: ['ocarina_of_time', 'deku_mask', 'heros_bow', 'song_sonata', 'song_soaring'],
            equipped: 'deku_mask',
            objectives: { odolwa: 'incomplete' },
            /* people the save has met: the Notebook holds back the rest, and ui-check-facts reads its
             * first entry (Romani's) */
            flags: {
                form_deku: true,
                met_bombers: true,
                met_romani: true,
                met_grog: true,
                met_gorman_brothers: true,
            },
        },
    };
}

function ts2Frame(t) {
    return {
        type: 'bridge:state',
        gameId: 'timesplitters-2',
        stateSchemaVersion: 1,
        capabilities: ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            locationId: 'siberia',
            difficulty: 'normal',
            position: {
                x: 6 + Math.cos(t) * 18,
                y: 2.0,
                z: -6 + Math.sin(t) * 18,
                headingDeg: (((t * 57.3 + 90) % 360) + 360) % 360,
            },
            counters: { healthPct: 92, shieldPct: 60 },
            inventory: ['silenced_pistol', 'sniper_rifle', 'soviet_s47', 'temporal_uplink'],
            equipped: 'soviet_s47',
            objectives: {
                obj_0: 'complete',
                obj_1: 'incomplete',
                obj_2: 'incomplete',
                obj_3: 'incomplete',
                obj_4: 'incomplete',
                obj_5: 'incomplete',
                obj_6: 'incomplete',
                obj_7: 'incomplete',
                obj_8: 'incomplete',
                obj_9: 'incomplete',
            },
            flags: {},
        },
    };
}

/* A game with no written guide and no map in the demo (the N64 games' usual shape): counters only,
 * no objectives at its place, so Missions shows its empty objectives card on the gold. */
function sm64Frame() {
    return {
        type: 'bridge:state',
        gameId: 'super-mario-64',
        stateSchemaVersion: 1,
        capabilities: ['stats', 'objectives', 'inventory'],
        state: {
            phase: 'in_stage',
            provenance: { source: 'ram', asOf: Date.now(), frame: tick * 12 },
            locationId: 'castle_grounds',
            position: null,
            objectives: {},
            flags: {},
            counters: {
                wedges: 6,
                lives: 4,
                coins: 64,
                stars: 37,
                savedStars: 37,
                act: 2,
                coinScore: 88,
            },
        },
    };
}

/* One demo frame for the chosen game: its state at time t (seconds-ish). */
function frameFor(t) {
    if (gameArg.startsWith('perfect')) return perfectDarkFrame(t);
    if (gameArg.includes('soh') || gameArg.includes('ship-of')) return sohFrame(t);
    if (gameArg === 'doom') return doomFrame(t, tick, ROOT);
    if (gameArg.includes('2ship')) return twoShipFrame(t);
    if (gameArg === 'super-mario-64') return sm64Frame();
    if (gameArg === 'wind-waker') return wwFrame(tick);
    return ts2Frame(t);
}

let quit = false;
/* a wrapper says what it opened before it streams, again each time the game starts */
let announced = false;
const emitFrame = () => {
    if (quit) return;
    const t = held ? HOLD_T : tick * 0.12;
    if (!held) tick++;
    const frame = frameFor(t);
    if (!announced) {
        announced = true;
        const reading = {
            type: 'bridge:reading',
            gameId: frame.gameId,
            program: 'demo-game',
            pid: process.pid,
            buildId: readingOf.get(frame.gameId) ?? null,
        };
        ipc.write(JSON.stringify(reading) + '\n');
    }
    ipc.write(JSON.stringify(frame) + '\n');
};

emitFrame();
if (onceCheck) {
    await new Promise(r => setTimeout(r, 250));
    ipc.destroy();
    cleanup();
    process.exit(0);
}

setInterval(emitFrame, 200);
/* `ui:demo` checks the game quitting and starting again (SHELL-27): SIGUSR1 toggles it */
process.on('SIGUSR1', () => {
    if ((quit = !quit)) {
        announced = false;
        ipc.write(JSON.stringify({ type: 'bridge:stopped', gameId: frameFor(0).gameId }) + '\n');
    }
});
