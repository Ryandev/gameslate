import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RPCS3_KEYS } from '../common/headless-buttons.js';
import { inside } from '../common/profile-writer.js';
import {
    ensureRpcs3Profile,
    importRpcs3Save,
    keyboardPadYaml,
    RPCS3_USER,
} from './rpcs3-profile.js';

/* every file and link under `dir`, with its bytes (or target) and mtime: what "untouched" means */
function snapshot(dir: string): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (d: string) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const p = path.join(d, e.name);
            const st = fs.lstatSync(p);
            if (e.isDirectory()) walk(p);
            const body = e.isSymbolicLink()
                ? fs.readlinkSync(p)
                : e.isFile()
                  ? fs.readFileSync(p, 'hex')
                  : 'dir';
            out[path.relative(dir, p)] = `${body} ${st.mtimeMs}`;
        }
    };
    walk(dir);
    return out;
}

let home: string;
let player: { config: string; cache: string; hdd0: string };
let root: string;

beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcs3-profile-'));
    player = {
        config: path.join(home, '.config/rpcs3'),
        cache: path.join(home, '.cache/rpcs3'),
        hdd0: path.join(home, 'Emulation/storage/rpcs3/dev_hdd0'),
    };
    const files: Record<string, string> = {
        '.config/rpcs3/config.yml': 'Video:\n  Renderer: Vulkan\n',
        '.config/rpcs3/games.yml': 'TEST00000: /home/user/games/test/\n',
        '.config/rpcs3/vfs.yml': '/dev_hdd0/: /home/user/Emulation/storage/rpcs3/dev_hdd0/\n',
        '.config/rpcs3/custom_configs/config_TEST00000.yml':
            'Video:\n  Write Color Buffers: true\n',
        '.config/rpcs3/dev_flash/sys/internal/firmware.bin': 'firmware',
        '.config/rpcs3/input_configs/global/Default.yml': 'Player 1 Input:\n  Handler: Evdev\n',
        '.cache/rpcs3/cache/module.obj': 'compiled',
        '.cache/rpcs3/RPCS3.log': 'log',
        'Emulation/storage/rpcs3/dev_hdd0/home/00000001/savedata/TEST00000-SAVE/PARAM.SFO':
            'player save',
    };
    for (const [rel, body] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(home, rel)), { recursive: true });
        fs.writeFileSync(path.join(home, rel), body);
    }
    root = path.join(home, '.local/share/gameslate-dev/rpcs3-headless');
});

afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const profileFile = (rel: string) => fs.readFileSync(path.join(root, 'config/rpcs3', rel), 'utf8');

describe('ensureRpcs3Profile', () => {
    it("builds from copies and never writes the player's folders", () => {
        const before = snapshot(home);
        const folders = ensureRpcs3Profile(root, player);
        const after = snapshot(home);
        for (const [rel, state] of Object.entries(before)) expect(after[rel], rel).toBe(state);
        const written = Object.keys(after).filter(rel => !(rel in before));
        expect(written.length).toBeGreaterThan(0);
        /* the profile, and the folders made to hold it */
        for (const rel of written) {
            const abs = path.join(home, rel);
            expect(inside(abs, root) || inside(root, abs), rel).toBe(true);
        }
        expect(folders).toEqual({
            configHome: path.join(root, 'config'),
            cacheHome: path.join(root, 'cache'),
        });
    });

    it("keeps a game's own settings, the firmware and the compiled caches, not the logs", () => {
        ensureRpcs3Profile(root, player);
        expect(profileFile('custom_configs/config_TEST00000.yml')).toContain(
            'Write Color Buffers: true',
        );
        expect(profileFile('config.yml')).toContain('Renderer: Vulkan');
        expect(profileFile('dev_flash/sys/internal/firmware.bin')).toBe('firmware');
        expect(fs.existsSync(path.join(root, 'cache/rpcs3/cache/module.obj'))).toBe(true);
        expect(fs.existsSync(path.join(root, 'cache/rpcs3/RPCS3.log'))).toBe(false);
    });

    it("gives the profile its own dev_hdd0, a copy of the player's", () => {
        ensureRpcs3Profile(root, player);
        expect(profileFile('vfs.yml')).toBe(
            '$(EmulatorDir): ""\n/dev_hdd0/: $(EmulatorDir)dev_hdd0/\n',
        );
        expect(profileFile(`dev_hdd0/home/${RPCS3_USER}/savedata/TEST00000-SAVE/PARAM.SFO`)).toBe(
            'player save',
        );
    });

    it('puts player 1 on the keyboard, with the keys gs-game presses', () => {
        ensureRpcs3Profile(root, player);
        const pad = profileFile('input_configs/global/Default.yml');
        expect(pad).toBe(keyboardPadYaml());
        expect(pad).toMatch(
            /^Player 1 Input:\n {2}Handler: Keyboard\n {2}Device: Keyboard\n {2}Config:\n/,
        );
        expect(pad).toContain(`    Cross: ${RPCS3_KEYS.Cross?.qt}\n`);
        expect(pad).toContain('    PS Button: Backspace\n');
        /* RPCS3's own names for the sticks' directions */
        expect(pad).toContain('    Left Stick Up: W\n');
        expect(pad).toContain('    Right Stick Right: L\n');
        expect(pad).not.toMatch(/^ {4}Stick /m);
        expect(profileFile('input_configs/active_profiles.yml')).toContain('global: Default');
    });

    /* the PC's profile was built before the sticks were in the table (2026-12-14) */
    it('writes the pad again for a profile built with an older table, and nothing else', () => {
        ensureRpcs3Profile(root, player);
        const padFile = path.join(root, 'config/rpcs3/input_configs/global/Default.yml');
        fs.writeFileSync(
            padFile,
            'Player 1 Input:\n  Handler: Keyboard\n  Config:\n    Cross: X\n',
        );
        fs.writeFileSync(path.join(root, 'config/rpcs3/games.yml'), 'written by a run');
        const pad = 'config/rpcs3/input_configs/global/Default.yml';
        const { [pad]: _, ...before } = snapshot(root);
        ensureRpcs3Profile(root, player);
        expect(profileFile('input_configs/global/Default.yml')).toBe(keyboardPadYaml());
        const { [pad]: __, ...after } = snapshot(root);
        expect(after).toEqual(before);
    });

    it("refuses to write the pad through a link into the player's config", () => {
        ensureRpcs3Profile(root, player);
        const padFile = path.join(root, 'config/rpcs3/input_configs/global/Default.yml');
        const players = path.join(player.config, 'input_configs/global/Default.yml');
        fs.rmSync(padFile);
        fs.symlinkSync(players, padFile);
        const before = snapshot(player.config);
        expect(() => ensureRpcs3Profile(root, player)).toThrow(/it's a link/);
        expect(snapshot(player.config)).toEqual(before);
    });

    it('builds once: a second call leaves what runs wrote', () => {
        ensureRpcs3Profile(root, player);
        fs.writeFileSync(path.join(root, 'config/rpcs3/games.yml'), 'written by a run');
        ensureRpcs3Profile(root, player);
        expect(profileFile('games.yml')).toBe('written by a run');
    });

    it('rebuilds a profile a killed build left half done', () => {
        fs.mkdirSync(path.join(root, 'config/rpcs3'), { recursive: true });
        fs.writeFileSync(path.join(root, 'config/rpcs3/stale.yml'), 'half');
        ensureRpcs3Profile(root, player);
        expect(fs.existsSync(path.join(root, 'config/rpcs3/stale.yml'))).toBe(false);
        expect(profileFile('config.yml')).toContain('Vulkan');
    });

    it.each([
        ["inside the player's config", () => path.join(player.config, 'headless')],
        ["the player's cache itself", () => player.cache],
        ["holding the player's dev_hdd0", () => path.join(home, 'Emulation')],
    ])('refuses a profile %s, writing nothing', (_, where) => {
        const before = snapshot(home);
        expect(() => ensureRpcs3Profile(where(), player)).toThrow(/overlaps the player's/);
        expect(snapshot(home)).toEqual(before);
    });

    it("refuses a profile whose folder is a link into the player's config", () => {
        fs.mkdirSync(path.dirname(root), { recursive: true });
        fs.symlinkSync(player.config, root);
        const before = snapshot(player.config);
        expect(() => ensureRpcs3Profile(root, player)).toThrow(/overlaps the player's/);
        expect(snapshot(player.config)).toEqual(before);
    });

    it("refuses to build without the player's firmware, rather than a profile that can't boot", () => {
        fs.rmSync(path.join(player.config, 'dev_flash'), { recursive: true });
        expect(() => ensureRpcs3Profile(root, player)).toThrow(/no RPCS3 firmware \(dev_flash\)/);
        expect(fs.existsSync(path.join(root, '.built'))).toBe(false);
    });

    it('refuses to start without a player config.yml', () => {
        fs.rmSync(path.join(player.config, 'config.yml'));
        expect(() => ensureRpcs3Profile(root, player)).toThrow(/no RPCS3 config.yml/);
    });
});

describe('importRpcs3Save', () => {
    const save = (name: string, body: string) => {
        const dir = path.join(home, 'downloads', name);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'PARAM.SFO'), body);
        fs.writeFileSync(path.join(dir, 'USR-DATA'), body);
        return dir;
    };
    const imported = (name: string) =>
        profileFile(`dev_hdd0/home/${RPCS3_USER}/savedata/${name}/USR-DATA`);

    it("puts a save in the profile's dev_hdd0 and replaces one of the same name, never the player's", () => {
        ensureRpcs3Profile(root, player);
        const before = snapshot(player.hdd0);
        expect(importRpcs3Save(root, save('TEST00000-SAVE', 'shared 1')).replaced).toBe(true);
        expect(imported('TEST00000-SAVE')).toBe('shared 1');
        expect(importRpcs3Save(root, save('OTHER-SAVE', 'shared 2')).replaced).toBe(false);
        expect(imported('OTHER-SAVE')).toBe('shared 2');
        expect(snapshot(player.hdd0)).toEqual(before);
    });

    it("refuses a folder that isn't a save, and a profile not built yet", () => {
        expect(() => importRpcs3Save(root, save('A', 'x'))).toThrow(/isn't built yet/);
        ensureRpcs3Profile(root, player);
        fs.mkdirSync(path.join(home, 'empty'));
        expect(() => importRpcs3Save(root, path.join(home, 'empty'))).toThrow(/no PARAM.SFO/);
    });

    it("refuses when the profile's savedata is a link to the player's", () => {
        ensureRpcs3Profile(root, player);
        const savedata = path.join(root, `config/rpcs3/dev_hdd0/home/${RPCS3_USER}/savedata`);
        fs.rmSync(savedata, { recursive: true });
        fs.symlinkSync(path.join(player.hdd0, `home/${RPCS3_USER}/savedata`), savedata);
        const before = snapshot(player.hdd0);
        expect(() => importRpcs3Save(root, save('TEST00000-SAVE', 'shared'))).toThrow(
            /a symlink takes it outside/,
        );
        expect(snapshot(player.hdd0)).toEqual(before);
    });

    it("refuses a shared save holding a link (to the player's saves, say), copying nothing", () => {
        ensureRpcs3Profile(root, player);
        const dir = save('TEST00000-SAVE', 'shared');
        fs.rmSync(path.join(dir, 'USR-DATA'));
        fs.symlinkSync(
            path.join(player.hdd0, `home/${RPCS3_USER}/savedata/TEST00000-SAVE/PARAM.SFO`),
            path.join(dir, 'USR-DATA'),
        );
        expect(() => importRpcs3Save(root, dir)).toThrow(/it's a link/);
        expect(profileFile(`dev_hdd0/home/${RPCS3_USER}/savedata/TEST00000-SAVE/PARAM.SFO`)).toBe(
            'player save',
        );
    });
});

describe("ensureRpcs3Profile with links in the player's folders", () => {
    it("refuses a dev_hdd0 holding a link, rather than copy a way back to the player's data", () => {
        fs.symlinkSync(home, path.join(player.hdd0, 'game-link'));
        expect(() => ensureRpcs3Profile(root, player)).toThrow(/game-link: it's a link/);
        expect(fs.existsSync(path.join(root, '.built'))).toBe(false);
    });
});
