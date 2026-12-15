import fs from 'node:fs';
import path from 'node:path';
import { RPCS3_KEYS } from '../common/headless-buttons.js';
import { inside, ProfileWriter, realPathSoFar, refuseLinks } from '../common/profile-writer.js';

/*
 * RPCS3's own settings for headless runs on the gaming PC, so a run never touches the player's
 * (docs/emulator-driving.md, "Headless runs on the gaming PC"). RPCS3 keeps everything under
 * $XDG_CONFIG_HOME/rpcs3 and $XDG_CACHE_HOME/rpcs3; ps3-gameslate points both into the profile
 * when gs-game starts a game headless. Built once, from copies of the player's:
 *
 * - config.yml and custom_configs/ as they are (a game's own settings, such as Write Color Buffers
 *   for Demon's Souls' 3D, come with them), and games.yml;
 * - dev_flash* (the firmware), copied, since RPCS3 may write there;
 * - dev_hdd0, copied into the profile and vfs.yml pointed at it, so saves a run makes or a
 *   `save-import` puts in stay in the profile;
 * - the compiled PPU/SPU caches (not the logs), so the first run doesn't recompile everything;
 * - a Keyboard pad for player 1, written from headless-buttons.ts, where the player has a controller
 *   (written again on every start, so a key added to the table reaches a profile already built).
 *
 * Copies are reflinks where the filesystem can (btrfs on the PC: no extra space).
 */

/** Where the player's RPCS3 keeps its things: read from, never written. */
export interface Rpcs3PlayerFolders {
    config: string;
    cache: string;
    hdd0: string;
}

/** The profile's folders: what ps3-gameslate sets XDG_CONFIG_HOME and XDG_CACHE_HOME to. */
export interface Rpcs3Profile {
    configHome: string;
    cacheHome: string;
}

/* what a finished build leaves, so a half-built profile (a run killed mid-copy) is built again */
const BUILT_MARK = '.built';
const FROM_CONFIG = [
    'config.yml',
    'games.yml',
    'custom_configs',
    'dev_flash',
    'dev_flash2',
    'dev_flash3',
];
const FROM_CACHE = ['cache', 'ppu_progs', 'spu_progs'];
/* RPCS3's first user; a save lives in dev_hdd0/home/<user>/savedata/<save folder> */
export const RPCS3_USER = '00000001';

export function rpcs3ProfileFolders(root: string): Rpcs3Profile {
    return { configHome: path.join(root, 'config'), cacheHome: path.join(root, 'cache') };
}

/** RPCS3's pad settings: player 1 on the keyboard, the keys from headless-buttons.ts. */
export function keyboardPadYaml(): string {
    const lines = Object.entries(RPCS3_KEYS).map(
        ([button, key]) => `    ${key.setting ?? button}: ${key.qt}`,
    );
    return [
        'Player 1 Input:',
        '  Handler: Keyboard',
        '  Device: Keyboard',
        '  Config:',
        ...lines,
        '',
    ].join('\n');
}

/* dev_hdd0 in the profile; every other device keeps RPCS3's default, under the profile */
const VFS_YML = '$(EmulatorDir): ""\n/dev_hdd0/: $(EmulatorDir)dev_hdd0/\n';
const ACTIVE_PROFILES_YML = 'Active Profiles:\n  global: Default\n';
const PAD_YML = path.join('config', 'rpcs3', 'input_configs', 'global', 'Default.yml');

/**
 * Builds the profile at `root` unless it's built; its folders. Throws when `root` overlaps a
 * folder of the player's, or the player has no config.yml to start from.
 */
export function ensureRpcs3Profile(root: string, player: Rpcs3PlayerFolders): Rpcs3Profile {
    const folders = rpcs3ProfileFolders(root);
    const playerDirs = [player.config, player.cache, player.hdd0];
    const roots = [root, realPathSoFar(root)];
    for (const dir of playerDirs.flatMap(d => [d, realPathSoFar(d)]))
        if (roots.some(r => inside(r, dir) || inside(dir, r)))
            throw new Error(`the headless profile ${root} overlaps the player's ${dir}`);
    if (fs.existsSync(path.join(root, BUILT_MARK))) {
        /* the pad is the button table's alone: a profile built before a key was added gets it */
        new ProfileWriter(root).write(PAD_YML, keyboardPadYaml());
        return folders;
    }
    /* the firmware: a player whose vfs.yml moved it elsewhere gets told, not a profile that can't boot */
    if (!fs.existsSync(path.join(player.config, 'dev_flash')))
        throw new Error(
            `no RPCS3 firmware (dev_flash) in ${player.config} to build the headless profile from`,
        );
    if (!fs.existsSync(path.join(player.config, 'config.yml')))
        throw new Error(
            `no RPCS3 config.yml in ${player.config} to build the headless profile from`,
        );

    const out = new ProfileWriter(root);
    out.removeAll();
    const config = path.join('config', 'rpcs3');
    for (const name of FROM_CONFIG)
        out.copyIfThere(path.join(player.config, name), path.join(config, name));
    out.copyIfThere(player.hdd0, path.join(config, 'dev_hdd0'));
    out.mkdir(path.join(config, 'dev_hdd0', 'home', RPCS3_USER, 'savedata'));
    for (const name of FROM_CACHE)
        out.copyIfThere(path.join(player.cache, name), path.join('cache', 'rpcs3', name));
    out.write(path.join(config, 'vfs.yml'), VFS_YML);
    out.write(PAD_YML, keyboardPadYaml());
    out.write(path.join(config, 'input_configs', 'active_profiles.yml'), ACTIVE_PROFILES_YML);
    out.write(BUILT_MARK, `${new Date().toISOString()}\n`);
    return folders;
}

/**
 * Puts a PS3 save (a folder holding PARAM.SFO, as RPCS3 keeps one) into the profile's own
 * dev_hdd0, replacing one of the same name; where it went. The player's saves are never touched.
 */
export function importRpcs3Save(
    root: string,
    saveDir: string,
): { dest: string; replaced: boolean } {
    if (!fs.existsSync(path.join(root, BUILT_MARK)))
        throw new Error(
            `the headless RPCS3 profile isn't built yet: start a PS3 game with gs-game headless first`,
        );
    if (!fs.statSync(path.join(saveDir, 'PARAM.SFO'), { throwIfNoEntry: false })?.isFile())
        throw new Error(`${saveDir} holds no PARAM.SFO: not a PS3 save folder`);
    const name = path.basename(path.resolve(saveDir));
    if (name === '' || name === '.' || name === '..')
        throw new Error(`${saveDir} names no save folder`);
    const rel = path.join('config', 'rpcs3', 'dev_hdd0', 'home', RPCS3_USER, 'savedata', name);
    /* before the old save goes: a refused one leaves it as it was */
    refuseLinks(saveDir);
    const out = new ProfileWriter(root);
    const replaced = out.exists(rel);
    out.remove(rel);
    out.copy(saveDir, rel);
    return { dest: path.join(root, rel), replaced };
}
