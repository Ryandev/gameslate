import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GameStateSchema, type GameState } from '@gameslate/sdk';
import { deadlineIn } from '@gameslate/sources';
import { describe, expect, it } from 'vitest';
import { gameFolderRoots } from '../packages/daemon/src/game-folders.js';
import { ImageHashes } from '../packages/daemon/src/image-hashes.js';
import { DUCKSTATION, NetcmdAttach } from '../packages/daemon/src/netcmd-attach.js';
import { loadPlugins } from '../packages/daemon/src/plugin-loader.js';

/*
 * DUCK-12, live: a real DuckStation running Castlevania: Symphony of the Night, read through its
 * GDB server by the daemon's own loop and the released ps1 plugin (dist/plugins, from
 * `yarn build`). Gated: GAMESLATE_DUCKSTATION_LIVE=1, with DuckStation (a Linux AppImage, which
 * refuses to run extracted, so it needs FUSE: not under WSL), the
 * player's BIOS and the disc named by GAMESLATE_DUCKSTATION, PSX_BIOS and SOTN_ROM (never
 * printed). The DuckStation it starts gets its own settings folder (XDG_CONFIG_HOME), its GDB
 * server on a port of its own, and is stopped by its process group.
 */

const LIVE = process.env.GAMESLATE_DUCKSTATION_LIVE === '1';
const SOTN = 'castlevania-sotn';
/* a port of its own, not the player's 2345 */
const PORT = 23_473;
/* not a budget: DuckStation's BIOS boot and the disc's first hash take seconds on a loaded
 * machine */
const LIVE_TIMEOUT_MS = 180_000;

function required(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} isn't set: the live DuckStation test needs it`);
    return value;
}

/* DuckStation's settings in `dir/duckstation`, with the BIOS in its bios folder */
function duckStationConfig(dir: string, bios: string): void {
    const root = path.join(dir, 'duckstation');
    fs.mkdirSync(path.join(root, 'bios'), { recursive: true });
    fs.copyFileSync(bios, path.join(root, 'bios', path.basename(bios)));
    const ini = [
        '[Main]',
        'SetupWizardIncomplete = false',
        'ConfirmPowerOff = false',
        '[AutoUpdater]',
        'CheckAtStartup = false',
        '[Debug]',
        'EnableGDBServer = true',
        `GDBServerPort = ${PORT}`,
        '[Audio]',
        'Backend = Null',
        '[MemoryCards]',
        'Card1Type = None',
        'Card2Type = None',
    ];
    fs.writeFileSync(path.join(root, 'settings.ini'), `${ini.join('\n')}\n`);
}

describe.runIf(LIVE)('reading DuckStation through its GDB server, live', () => {
    it(
        'DUCK-12: the SotN plugin streams a decoded state from DuckStation running SotN',
        async () => {
            const duckStation = required('GAMESLATE_DUCKSTATION');
            const bios = required('PSX_BIOS');
            const disc = required('SOTN_ROM');
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-duckstation-live-'));
            duckStationConfig(dir, bios);
            const child = spawn(duckStation, ['-batch', '--', disc], {
                detached: true,
                stdio: 'ignore',
                env: { ...process.env, XDG_CONFIG_HOME: dir },
            });
            const states: Array<{ gameId: string; state: GameState }> = [];
            const stopped: string[] = [];
            const loaded = await loadPlugins([path.resolve('dist/plugins')], {
                coreVersion: 'dev',
                log: () => {},
                gameFolders: gameFolderRoots(os.homedir(), () => {}),
            });
            const attach = new NetcmdAttach(
                {
                    hasIpcBridge: () => false,
                    hasUnintroducedWrapper: () => false,
                    reportUnsupported: () => {},
                    ingestGameState: (gameId, _v, _c, state) => states.push({ gameId, state }),
                    ingestGameStopped: gameId => stopped.push(gameId),
                },
                loaded.sources,
                {
                    settings: { disc, emulator: DUCKSTATION, port: PORT },
                    hashes: new ImageHashes({ file: null, log: () => {} }),
                    log: () => {},
                },
            );
            try {
                const passed = deadlineIn(LIVE_TIMEOUT_MS - 10_000);
                while (states.length < 5 && !passed()) {
                    await attach.tick();
                    await new Promise(r => setTimeout(r, 200));
                }
                expect(states.length).toBeGreaterThanOrEqual(5);
                for (const { gameId, state } of states) {
                    expect(gameId).toBe(SOTN);
                    expect(GameStateSchema.safeParse(state).success).toBe(true);
                }
                expect(stopped).toEqual([]);
            } finally {
                try {
                    attach.close();
                    /* DuckStation may have exited already (no FUSE, a bad BIOS): ESRCH then */
                    const signal = (name: NodeJS.Signals) => {
                        try {
                            if (child.pid) process.kill(-child.pid, name);
                        } catch {
                            /* it isn't running */
                        }
                    };
                    signal('SIGTERM');
                    await new Promise(r => setTimeout(r, 2000));
                    signal('SIGKILL');
                } finally {
                    /* the BIOS copy never stays behind */
                    fs.rmSync(dir, { recursive: true, force: true });
                }
            }
        },
        LIVE_TIMEOUT_MS,
    );
});
