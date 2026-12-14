import fs from 'node:fs';
import path from 'node:path';
import { XENIA_KEYS } from '../common/headless-buttons.js';
import { inside, ProfileWriter, realPathSoFar, refuseLinks } from '../common/profile-writer.js';

/*
 * Xenia's own copy for headless runs on the gaming PC, so a run never touches the player's
 * settings or saves (docs/emulator-driving.md, "Headless runs on the gaming PC"). EmuDeck installs
 * Xenia Canary portable (`portable.txt` beside the executable: its config, content and cache live
 * in its own folder), so the profile is a second portable Xenia: xbox360-gameslate runs the
 * profile's executable, under Proton, with its own Wine prefix (`pfx/`), when gs-game starts a
 * game headless. Built once, from copies of the player's:
 *
 * - the executable, its licence and `patches/`, and the shader cache (`cache_host/`), so the
 *   first run doesn't rebuild every shader;
 * - its config, with the keyboard as player 1's pad (WinKey binds written from
 *   headless-buttons.ts) and the content, cache and storage roots left to the profile's folder;
 * - the signed-in profile's account (`Account`, the dashboard's `FFFE07D1.gpd`), so a game can
 *   save and load as it does for the player; none of the player's game saves.
 *
 * Copies are reflinks where the filesystem can (btrfs on the PC).
 */

/* what a finished build leaves, so a half-built profile (a run killed mid-copy) is built again */
const BUILT_MARK = '.built';
const EXE = 'xenia_canary.exe';
const CONFIG = 'xenia-canary.config.toml';
const COPIED = [EXE, 'LICENSE.TXT', 'patches', 'cache_host'];
/* the dashboard's title id: a profile's own files live under it */
const DASHBOARD = 'FFFE07D1';
const PROFILE_FILES = ['Account', `${DASHBOARD}.gpd`];
const XUID = /^[0-9A-F]{16}$/;
const PROFILE_SLOTS = 4;

/* a TOML `name = value` line of Xenia's config, keeping its comment */
const setting = (name: string) => new RegExp(`^(${name}\\s*=\\s*)("[^"]*"|\\S+)`, 'm');

/** The signed-in profile's XUID in a Xenia config (slot 0); null when none is signed in. */
export function xeniaProfileXuid(config: string): string | null {
    const value = setting('logged_profile_slot_0_xuid').exec(config)?.[2]?.replace(/"/g, '');
    if (!value) return null;
    if (!XUID.test(value))
        throw new Error(`a Xenia profile XUID that isn't 16 hex digits: ${value}`);
    return value;
}

/* `config` with `name` set to `value`; throws when the config has no such setting (another
 * Xenia's config, whose keys this doesn't know) */
function set(config: string, name: string, value: string): string {
    const re = setting(name);
    if (!re.test(config)) throw new Error(`the player's Xenia config has no ${name} setting`);
    return config.replace(re, (_, head: string) => `${head}${value}`);
}

/** The player's config as the headless copy runs it: the keyboard as player 1's pad, every
 * WinKey bind from the button table (the rest unbound), the roots in the profile's folder,
 * `xuid` signed in, and Discord's presence off. */
export function headlessXeniaConfig(player: string, xuid: string | null): string {
    let out = set(player, 'keyboard_mode', '1');
    out = set(out, 'keyboard_user_index', '0');
    const binds = new Map(Object.values(XENIA_KEYS).map(k => [k.bind, k.winkey]));
    out = out.replace(/^(keybind_(\w+)\s*=\s*)"[^"]*"/gm, (_, head: string, bind: string) => {
        const key = binds.get(bind);
        binds.delete(bind);
        return `${head}"${key ?? ''}"`;
    });
    if (binds.size > 0)
        throw new Error(
            `the player's Xenia config has no WinKey bind for ${[...binds.keys()].join(', ')}`,
        );
    for (const root of ['content_root', 'cache_root', 'storage_root']) out = set(out, root, '""');
    for (let slot = 0; slot < PROFILE_SLOTS; slot++)
        out = set(out, `logged_profile_slot_${slot}_xuid`, `"${slot === 0 ? (xuid ?? '') : ''}"`);
    /* a run signed in as the player says nothing outside the PC: Discord's presence shows the
     * game being played (not in every Xenia's config, so only where it is) */
    if (setting('discord').test(out)) out = set(out, 'discord', 'false');
    return out;
}

/** Where the player's Xenia is (EmuDeck's portable install): read from, never written. */
export interface XeniaPlayerFolder {
    dir: string;
}

/**
 * Builds the profile at `root` unless it's built; its folder (holding the executable Proton runs).
 * Throws when `root` overlaps the player's folder, or the player's Xenia has no executable or
 * config to start from.
 */
export function ensureXeniaProfile(root: string, player: XeniaPlayerFolder): string {
    const roots = [root, realPathSoFar(root)];
    for (const dir of [player.dir, realPathSoFar(player.dir)])
        if (roots.some(r => inside(r, dir) || inside(dir, r)))
            throw new Error(`the headless profile ${root} overlaps the player's ${dir}`);
    if (fs.existsSync(path.join(root, BUILT_MARK))) return root;
    for (const name of [EXE, CONFIG])
        if (!fs.existsSync(path.join(player.dir, name)))
            throw new Error(`no ${name} in ${player.dir} to build the headless Xenia profile from`);

    const config = fs.readFileSync(path.join(player.dir, CONFIG), 'utf8');
    const xuid = xeniaProfileXuid(config);
    const out = new ProfileWriter(root);
    out.removeAll();
    for (const name of COPIED) out.copyIfThere(path.join(player.dir, name), name);
    out.write('portable.txt', '');
    out.write(CONFIG, headlessXeniaConfig(config, xuid));
    out.mkdir('content');
    if (xuid !== null) {
        const account = path.join('content', xuid, DASHBOARD, '00010000', xuid);
        /* signed in with no account behind it, Xenia would make up a profile: the account
         * must be there */
        if (!fs.existsSync(path.join(player.dir, account, 'Account')))
            throw new Error(
                `the player's Xenia signs in ${xuid}, but ${path.join(account, 'Account')} isn't in ${player.dir}`,
            );
        for (const name of PROFILE_FILES)
            out.copyIfThere(path.join(player.dir, account, name), path.join(account, name));
    }
    out.mkdir('pfx');
    out.write(BUILT_MARK, `${new Date().toISOString()}\n`);
    return root;
}

/* a title's content folder, as Xenia keeps it under a profile: the title id */
const TITLE_FOLDER = /^[0-9A-F]{8}$/i;

/**
 * Puts a title's saves (a folder named by its title id, holding `Headers/` and the content
 * folders, as Xenia keeps them under a profile) into the headless profile's content, under the
 * profile it signs in, replacing that title's saves there; where they went. The player's
 * content is never touched.
 */
export function importXeniaSave(
    root: string,
    titleDir: string,
): { dest: string; replaced: boolean } {
    if (!fs.existsSync(path.join(root, BUILT_MARK)))
        throw new Error(
            "the headless Xenia profile isn't built yet: start an Xbox 360 game with gs-game headless first",
        );
    const title = path.basename(path.resolve(titleDir));
    if (!TITLE_FOLDER.test(title))
        throw new Error(`${titleDir} isn't named by a title id (8 hex digits): not Xenia's saves`);
    if (!fs.statSync(path.join(titleDir, 'Headers'), { throwIfNoEntry: false })?.isDirectory())
        throw new Error(`${titleDir} holds no Headers folder: not Xenia's saves`);
    const xuid = xeniaProfileXuid(fs.readFileSync(path.join(root, CONFIG), 'utf8'));
    if (xuid === null)
        throw new Error('the headless Xenia profile signs in no profile to hold the saves');
    const rel = path.join('content', xuid, title.toUpperCase());
    /* before the old saves go: a refused import leaves them as they were */
    refuseLinks(titleDir);
    const out = new ProfileWriter(root);
    const replaced = out.exists(rel);
    out.remove(rel);
    out.copy(titleDir, rel);
    return { dest: path.join(root, rel), replaced };
}
