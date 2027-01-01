import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GameStateSchema, type GameState } from '@mabelguide/sdk';
import { deadlineIn } from '@mabelguide/sources';
import { describe, expect, it } from 'vitest';
import { gameFolderRoots } from '../packages/daemon/src/game-folders/game-folders.js';
import { ImageHashes } from '../packages/daemon/src/pack/image-hashes.js';
import { NetcmdAttach } from '../packages/daemon/src/attach/netcmd-attach.js';
import { loadPlugins } from '../packages/daemon/src/plugins/loader.js';
import { LoadedPluginOpener } from '../packages/daemon/src/plugins/plugin-opener.js';
import { allowingDesk } from '../packages/daemon/src/testing/consent.js';

/*
 * NETCMD-17, live: a real RetroArch running Castlevania: Symphony of the Night under pcsx_rearmed,
 * read through its network commands by the daemon's own loop and the released ps1 plugin
 * (dist/plugins, from `yarn build`). Gated: MABEL_NETCMD_LIVE=1, with RetroArch, the core and
 * the disc named by MABEL_RETROARCH, MABEL_PSX_CORE and SOTN_ROM (never printed). The
 * RetroArch it starts gets its own folders and is stopped by its process group.
 */

const LIVE = process.env.MABEL_NETCMD_LIVE === '1';
const SOTN = 'castlevania-sotn';
/* a port of its own, not the player's 55355 */
const PORT = 55_473;
/* not a budget: RetroArch's boot and the disc's first hash take seconds on a loaded machine */
const LIVE_TIMEOUT_MS = 180_000;

function required(name: string): string {
    const value = process.env[name];
    if (!value) throw new Error(`${name} isn't set: the live netcmd test needs it`);
    return value;
}

function retroArchConfig(dir: string): string {
    for (const sub of ['saves', 'states', 'shots', 'system']) fs.mkdirSync(path.join(dir, sub));
    const cfg = {
        network_cmd_enable: 'true',
        network_cmd_port: String(PORT),
        network_remote_enable: 'false',
        savefile_directory: path.join(dir, 'saves'),
        savestate_directory: path.join(dir, 'states'),
        screenshot_directory: path.join(dir, 'shots'),
        system_directory: path.join(dir, 'system'),
        core_options_path: path.join(dir, 'core-options.cfg'),
        global_core_options: 'true',
        game_specific_options: 'false',
        savestate_auto_load: 'false',
        savestate_auto_save: 'false',
        audio_driver: 'null',
        video_vsync: 'false',
        pause_nonactive: 'false',
        config_save_on_exit: 'false',
        history_list_enable: 'false',
        cheevos_enable: 'false',
    };
    const file = path.join(dir, 'retroarch.cfg');
    fs.writeFileSync(
        file,
        Object.entries(cfg)
            .map(([k, v]) => `${k} = "${v}"\n`)
            .join(''),
    );
    fs.writeFileSync(path.join(dir, 'core-options.cfg'), 'pcsx_rearmed_bios = "HLE"\n');
    return file;
}

describe.runIf(LIVE)('reading RetroArch over its network commands, live', () => {
    it(
        'NETCMD-17: the SotN plugin streams a decoded state from RetroArch running SotN',
        async () => {
            const retroArch = required('MABEL_RETROARCH');
            const core = required('MABEL_PSX_CORE');
            const disc = required('SOTN_ROM');
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-netcmd-live-'));
            const child = spawn(retroArch, ['--config', retroArchConfig(dir), '-L', core, disc], {
                detached: true,
                stdio: 'ignore',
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
                    readingNow: { begin: () => {}, end: () => {} },
                },
                allowingDesk(),
                loaded.sources,
                {
                    settings: { disc, port: PORT },
                    opener: new LoadedPluginOpener(() => loaded),
                    hashes: new ImageHashes({ file: null, log: () => {} }),
                    problem: () => null,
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
                attach.close();
                if (child.pid) process.kill(-child.pid, 'SIGTERM');
                await new Promise(r => setTimeout(r, 2000));
                try {
                    if (child.pid) process.kill(-child.pid, 'SIGKILL');
                } catch {
                    /* it stopped on SIGTERM */
                }
                fs.rmSync(dir, { recursive: true, force: true });
            }
        },
        LIVE_TIMEOUT_MS,
    );
});
