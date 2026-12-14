import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { XENIA_KEYS } from '../common/headless-buttons.js';
import {
    ensureXeniaProfile,
    headlessXeniaConfig,
    importXeniaSave,
    xeniaProfileXuid,
} from './xenia-profile.js';

const dirs: string[] = [];
afterAll(() => {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

const XUID = 'E0300000ABCDEF12';

/* the parts of Xenia Canary's config the profile changes, as Xenia writes them (padded, with
 * comments), and one bind Xenia has that GameSlate's table doesn't name */
function xeniaConfig(xuid = XUID): string {
    const binds = [...Object.values(XENIA_KEYS).map(k => k.bind), 'unknown_new_button'];
    return [
        '[HID]',
        'hid = "any"                                       \t# Input system.',
        'keyboard_mode = 0                                 \t# Allows user do specify keyboard working mode.',
        'keyboard_user_index = 2                           \t# Controller port that keyboard emulates.',
        '',
        '[HID.WinKey]',
        ...binds.map(
            b => `keybind_${b} = "^W"                          \t# List of keys to bind to ${b}`,
        ),
        '',
        '[Profiles]',
        ...[0, 1, 2, 3].map(
            s =>
                `logged_profile_slot_${s}_xuid = "${s === 0 ? xuid : ''}"   \t# XUID of the profile`,
        ),
        '',
        '[General]',
        'discord = true                                    \t# Enable Discord rich presence',
        '',
        '[Storage]',
        'cache_root = "D:\\\\cache"                         \t# Root path for files',
        'content_root = "Z:\\\\home\\\\user\\\\saves"            \t# Root path for guest content',
        'storage_root = ""                                 \t# Root path for persistent internal data',
        '',
    ].join('\n');
}

/* the player's portable Xenia: its executable, config, patches, and a profile with a game save */
function playerXenia(config = xeniaConfig()): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xenia-player-'));
    dirs.push(dir);
    fs.writeFileSync(path.join(dir, 'xenia_canary.exe'), 'MZ');
    fs.writeFileSync(path.join(dir, 'portable.txt'), '');
    fs.writeFileSync(path.join(dir, 'xenia-canary.config.toml'), config);
    fs.mkdirSync(path.join(dir, 'patches'));
    fs.writeFileSync(path.join(dir, 'patches/54455354 - Test.patch.toml'), 'title_id = "54455354"');
    const account = path.join(dir, 'content', XUID, 'FFFE07D1/00010000', XUID);
    fs.mkdirSync(account, { recursive: true });
    fs.writeFileSync(path.join(account, 'Account'), 'account');
    fs.writeFileSync(path.join(account, 'FFFE07D1.gpd'), 'dashboard');
    fs.writeFileSync(path.join(account, '54455354.gpd'), 'achievements');
    const save = path.join(dir, 'content', XUID, '54455354/00000001/SYS-DATA');
    fs.mkdirSync(save, { recursive: true });
    fs.writeFileSync(path.join(save, 'SYS-DATA'), 'the player’s save');
    return dir;
}

const newRoot = () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xenia-headless-'));
    dirs.push(d);
    return path.join(d, 'xenia-headless');
};

describe('headlessXeniaConfig', () => {
    const out = headlessXeniaConfig(xeniaConfig(), XUID);

    it('puts the keyboard on player 1’s pad, each button on its table key, the rest unbound', () => {
        expect(out).toMatch(/^keyboard_mode = 1 +\t# Allows/m);
        expect(out).toMatch(/^keyboard_user_index = 0 /m);
        expect(out).toMatch(/^keybind_start = "0x0D" +\t# List of keys to bind to start$/m);
        expect(out).toMatch(/^keybind_a = "Z" /m);
        expect(out).toMatch(/^keybind_left_thumb_up = "W" /m);
        expect(out).toMatch(/^keybind_unknown_new_button = "" /m);
        expect(out).not.toContain('"^W"');
    });

    it("keeps content, cache and storage in the profile's own folder, never the player's", () => {
        expect(out).toMatch(/^content_root = "" /m);
        expect(out).toMatch(/^cache_root = "" /m);
        expect(out).toMatch(/^storage_root = "" /m);
    });

    it('signs in the given profile in slot 0 only, or none', () => {
        expect(out).toMatch(new RegExp(`^logged_profile_slot_0_xuid = "${XUID}" `, 'm'));
        expect(headlessXeniaConfig(xeniaConfig(), null)).toMatch(
            /^logged_profile_slot_0_xuid = "" /m,
        );
    });

    it("turns Discord's presence off, and leaves a config without it as it was", () => {
        expect(out).toMatch(/^discord = false /m);
        const without = xeniaConfig().replace(/^discord = .*$/m, '');
        expect(headlessXeniaConfig(without, XUID)).not.toMatch(/discord/);
    });

    it('refuses a config without a setting it must change, or a bind its table names', () => {
        expect(() => headlessXeniaConfig('[HID]\n', null)).toThrow(/no keyboard_mode setting/);
        const noStart = xeniaConfig().replace(/^keybind_start = .*$/m, '');
        expect(() => headlessXeniaConfig(noStart, null)).toThrow(/no WinKey bind for start/);
    });
});

describe('xeniaProfileXuid', () => {
    it('reads slot 0’s XUID, null when none is signed in, and refuses one that is no XUID', () => {
        expect(xeniaProfileXuid(xeniaConfig())).toBe(XUID);
        expect(xeniaProfileXuid(xeniaConfig(''))).toBeNull();
        expect(() => xeniaProfileXuid(xeniaConfig('../../x'))).toThrow(/isn't 16 hex digits/);
    });
});

describe('ensureXeniaProfile', () => {
    it("builds a portable Xenia of its own with the player's account and none of their saves", () => {
        const player = playerXenia();
        const root = newRoot();
        expect(ensureXeniaProfile(root, { dir: player })).toBe(root);
        expect(fs.readFileSync(path.join(root, 'xenia_canary.exe'), 'utf8')).toBe('MZ');
        expect(fs.existsSync(path.join(root, 'portable.txt'))).toBe(true);
        expect(fs.existsSync(path.join(root, 'patches/54455354 - Test.patch.toml'))).toBe(true);
        const account = path.join(root, 'content', XUID, 'FFFE07D1/00010000', XUID);
        expect(fs.readdirSync(account).sort()).toEqual(['Account', 'FFFE07D1.gpd']);
        expect(fs.readdirSync(path.join(root, 'content', XUID))).toEqual(['FFFE07D1']);
        expect(fs.readFileSync(path.join(root, 'xenia-canary.config.toml'), 'utf8')).toMatch(
            /^keyboard_mode = 1 /m,
        );
        expect(fs.statSync(path.join(root, 'pfx')).isDirectory()).toBe(true);
        /* the player's folder is as it was */
        expect(fs.readFileSync(path.join(player, 'xenia-canary.config.toml'), 'utf8')).toBe(
            xeniaConfig(),
        );
    });

    it("refuses to sign in a profile whose account isn't where Xenia keeps it", () => {
        const player = playerXenia();
        fs.rmSync(path.join(player, 'content', XUID, 'FFFE07D1/00010000', XUID, 'Account'));
        expect(() => ensureXeniaProfile(newRoot(), { dir: player })).toThrow(
            new RegExp(`signs in ${XUID}, but .*Account isn't in`),
        );
    });

    it('builds once: a later call keeps what runs wrote', () => {
        const player = playerXenia();
        const root = newRoot();
        ensureXeniaProfile(root, { dir: player });
        fs.writeFileSync(path.join(root, 'content/made-by-a-run'), 'x');
        ensureXeniaProfile(root, { dir: player });
        expect(fs.existsSync(path.join(root, 'content/made-by-a-run'))).toBe(true);
    });

    it('rebuilds a profile a killed build left half made', () => {
        const player = playerXenia();
        const root = newRoot();
        fs.mkdirSync(root, { recursive: true });
        fs.writeFileSync(path.join(root, 'leftover'), 'x');
        ensureXeniaProfile(root, { dir: player });
        expect(fs.existsSync(path.join(root, 'leftover'))).toBe(false);
    });

    it("refuses a profile inside the player's folder, or the player's inside it", () => {
        const player = playerXenia();
        expect(() => ensureXeniaProfile(path.join(player, 'headless'), { dir: player })).toThrow(
            /overlaps the player's/,
        );
        expect(() => ensureXeniaProfile(path.dirname(player), { dir: player })).toThrow(
            /overlaps the player's/,
        );
    });

    it('refuses a player folder with no Xenia, and a link in what it copies', () => {
        const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'xenia-none-'));
        dirs.push(empty);
        expect(() => ensureXeniaProfile(newRoot(), { dir: empty })).toThrow(
            /no xenia_canary\.exe in/,
        );
        const player = playerXenia();
        fs.symlinkSync('/home/user', path.join(player, 'patches/out'));
        expect(() => ensureXeniaProfile(newRoot(), { dir: player })).toThrow(/it's a link/);
    });
});

describe('importXeniaSave', () => {
    /* a title's saves as shared online: the title folder, its Headers and a content folder */
    const shared = (body: string, title = '54455354') => {
        const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xenia-shared-'));
        dirs.push(d);
        const dir = path.join(d, title);
        fs.mkdirSync(path.join(dir, 'Headers/00000001'), { recursive: true });
        fs.mkdirSync(path.join(dir, '00000001/SYS-DATA'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'Headers/00000001/SYS-DATA.header'), 'header');
        fs.writeFileSync(path.join(dir, '00000001/SYS-DATA/SYS-DATA'), body);
        return dir;
    };

    it("puts a title's saves under the profile it signs in, replacing them, never the player's", () => {
        const player = playerXenia();
        const root = newRoot();
        ensureXeniaProfile(root, { dir: player });
        const saved = path.join(root, 'content', XUID, '54455354/00000001/SYS-DATA/SYS-DATA');
        expect(importXeniaSave(root, shared('save 1')).replaced).toBe(false);
        expect(fs.readFileSync(saved, 'utf8')).toBe('save 1');
        expect(importXeniaSave(root, shared('save 2')).replaced).toBe(true);
        expect(fs.readFileSync(saved, 'utf8')).toBe('save 2');
        expect(
            fs.readFileSync(
                path.join(player, 'content', XUID, '54455354/00000001/SYS-DATA/SYS-DATA'),
                'utf8',
            ),
        ).toBe('the player’s save');
    });

    it('refuses before the profile is built, a folder no title id names, and one with no Headers', () => {
        const player = playerXenia();
        const root = newRoot();
        expect(() => importXeniaSave(root, shared('x'))).toThrow(/isn't built yet/);
        ensureXeniaProfile(root, { dir: player });
        expect(() => importXeniaSave(root, shared('x', 'saves'))).toThrow(
            /isn't named by a title id/,
        );
        const noHeaders = shared('x');
        fs.rmSync(path.join(noHeaders, 'Headers'), { recursive: true });
        expect(() => importXeniaSave(root, noHeaders)).toThrow(/holds no Headers folder/);
    });

    it('refuses when the profile signs no one in, and a save holding a link', () => {
        const player = playerXenia(xeniaConfig(''));
        const root = newRoot();
        ensureXeniaProfile(root, { dir: player });
        expect(() => importXeniaSave(root, shared('x'))).toThrow(/signs in no profile/);
        const other = newRoot();
        ensureXeniaProfile(other, { dir: playerXenia() });
        const linked = shared('x');
        fs.symlinkSync('/home/user', path.join(linked, '00000001/out'));
        expect(() => importXeniaSave(other, linked)).toThrow(/link/);
    });
});
