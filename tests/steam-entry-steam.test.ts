import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBinaryVdf, readShortcuts } from '../deploy/gs-shortcuts.mjs';
import {
    changeFile,
    checkOthersKept,
    scanShortcuts,
    setAsideDamagedRecord,
    steamRuns,
    withEntry,
} from '../deploy/gs-steam-entry.mjs';

/*
 * The entry in Steam's own shortcuts.vdf (docs/specs/steam-entry.md, STEAMENTRY-07, 08), which holds
 * the player's other games: made-up files in a scratch home, and a made-up /proc for whether Steam
 * runs. What is written is read back by gs-shortcuts.mjs, a parser of its own.
 */

const SCRIPT = fileURLToPath(new URL('../deploy/gs-steam-entry', import.meta.url));
const NO_BROWSER =
    "This PC has no browser GameSlate can use, so it can't be opened from Steam here.\n";

const z = (text: string) => Buffer.from(`${text}\0`);
const i32 = (value: number) => {
    const bytes = Buffer.alloc(4);
    bytes.writeUInt32LE(value);
    return bytes;
};
/* another game, with fields no version of ours writes: every kind of value, a nested map, bytes
 * that are no valid text, and values that only look like the end of a map */
const game = (name: string, exe = `"/games/${name}"`, appid = 0x80000808) =>
    Buffer.concat([
        Buffer.from([2]),
        z('AppId'),
        i32(appid),
        Buffer.from([1]),
        z('appname'),
        z(name),
        Buffer.from([1]),
        z('exe'),
        z(exe),
        Buffer.from([1]),
        z('odd'),
        Buffer.from([0xff, 0xfe, 8, 8, 0]),
        Buffer.from([3]),
        z('ratio'),
        Buffer.from([0, 0, 0x80, 0x3f]),
        Buffer.from([7]),
        z('played'),
        Buffer.from([8, 8, 8, 8, 0, 0, 0, 1]),
        Buffer.from([0]),
        z('tags'),
        Buffer.from([1]),
        z('0'),
        z('favorite'),
        Buffer.from([8, 8]),
    ]);
const listOf = (...games: Buffer[]) =>
    Buffer.concat([
        Buffer.from([0]),
        z('shortcuts'),
        ...games.flatMap((g, i) => [Buffer.from([0]), z(String(i)), g]),
        Buffer.from([8, 8]),
    ]);
const TWO = listOf(game('One'), game('Two'));

let root = '';
const home = () => path.join(root, 'home');
const config = (user = '1234') => path.join(home(), '.local/share/Steam/userdata', user, 'config');
const file = (user?: string) => path.join(config(user), 'shortcuts.vdf');
const backup = () => `${file()}.gameslate-backup`;
const proc = () => path.join(root, 'proc');
const art = () => path.join(home(), '.local/share/gameslate/web/steam');

const makeSteam = (bytes: Buffer | null = TWO, user?: string) => {
    fs.mkdirSync(config(user), { recursive: true });
    if (bytes !== null) fs.writeFileSync(file(user), bytes);
};
const startProgram = (name: string) => {
    fs.mkdirSync(path.join(proc(), '77'), { recursive: true });
    fs.writeFileSync(path.join(proc(), '77/comm'), `${name}\n`);
};

function run(args: string, options: { browser?: boolean; os?: string } = {}) {
    const node = path.join(home(), '.local/share/gameslate/node/bin/node');
    if (!fs.existsSync(node)) {
        fs.mkdirSync(path.dirname(node), { recursive: true });
        fs.symlinkSync(process.execPath, node);
    }
    const release = path.join(root, 'os-release');
    fs.writeFileSync(release, `ID=${options.os ?? 'debian'}\n`);
    return spawnSync('bash', [SCRIPT, ...args.split(' ')], {
        encoding: 'utf8',
        env: {
            PATH: process.env.PATH ?? '',
            HOME: home(),
            GS_STEAM_MINIBROWSER: options.browser === false ? '' : '/bin/sh',
            GS_STEAM_EPIPHANY: '',
            GS_STEAM_OS_RELEASE: release,
            GS_STEAM_PROC: proc(),
            GS_STEAM_TTY: path.join(root, 'tty'),
        },
    });
}
const add = () => run('shortcut add');
const remove = () => run('shortcut remove');

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-steam-vdf-'));
    fs.mkdirSync(home());
    fs.mkdirSync(path.join(proc(), '5'), { recursive: true });
    fs.writeFileSync(path.join(proc(), '5/comm'), 'bash\n');
    fs.writeFileSync(path.join(proc(), 'uptime'), '1\n');
    fs.mkdirSync(art(), { recursive: true });
    for (const kind of ['icon', 'banner', 'poster', 'background', 'logo'])
        fs.writeFileSync(path.join(art(), `${kind}.png`), `our ${kind}`);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe("adding it to Steam's list", () => {
    it('STEAMENTRY-07: the entry comes last, every other byte of the file kept, the file before copied beside it', () => {
        makeSteam();
        fs.chmodSync(file(), 0o640);
        const added = add();
        expect(added.stderr).toBe('');
        expect(added.stdout).toContain('Added GameSlate to Steam');
        const now = fs.readFileSync(file());
        /* the old file but for its two closing bytes, then our entry, then the closing bytes */
        expect(now.subarray(0, TWO.length - 2).equals(TWO.subarray(0, -2))).toBe(true);
        expect([...now.subarray(-2)]).toEqual([8, 8]);
        expect(readShortcuts(now).map(s => s.name)).toEqual(['One', 'Two', 'GameSlate']);
        expect(readShortcuts(now)[2]).toMatchObject({
            exe: `"${SCRIPT}"`,
            startDir: `"${home()}"`,
            launchOptions: '',
        });
        expect(fs.readFileSync(backup()).equals(TWO)).toBe(true);
        expect(fs.statSync(file()).mode & 0o777).toBe(0o640);
        expect(fs.readdirSync(config()).sort()).toEqual([
            'grid',
            'shortcuts.vdf',
            'shortcuts.vdf.gameslate-backup',
        ]);
    });

    it('STEAMENTRY-07: added twice it is there once, and the second run writes nothing', () => {
        makeSteam();
        add();
        const once = fs.readFileSync(file());
        const again = add();
        expect(again.stdout).toContain('in Steam already');
        expect(fs.readFileSync(file()).equals(once)).toBe(true);
        expect(fs.readFileSync(backup()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-07: renamed in Steam it is still ours: not added again, and taken out', () => {
        makeSteam(listOf(game('One'), game('My companion', `"${SCRIPT}"`)));
        expect(add().stdout).toContain('in Steam already');
        remove();
        expect(readShortcuts(fs.readFileSync(file())).map(s => s.name)).toEqual(['One']);
    });

    it('STEAMENTRY-07: an account with no list yet gets one; every account that signed in here gets the entry', () => {
        makeSteam(null);
        makeSteam(TWO, '99');
        fs.mkdirSync(config('0'), { recursive: true });
        add();
        expect(readShortcuts(fs.readFileSync(file())).map(s => s.name)).toEqual(['GameSlate']);
        expect(readShortcuts(fs.readFileSync(file('99')))).toHaveLength(3);
        expect(fs.existsSync(file('0'))).toBe(false);
        expect(fs.existsSync(backup())).toBe(false);
    });

    it('STEAMENTRY-07: a list that is a link stays a link', () => {
        makeSteam(null);
        const real = path.join(root, 'real.vdf');
        fs.writeFileSync(real, TWO);
        fs.symlinkSync(real, file());
        add();
        expect(fs.lstatSync(file()).isSymbolicLink()).toBe(true);
        expect(readShortcuts(fs.readFileSync(real))).toHaveLength(3);
    });

    it('STEAMENTRY-07: a link whose file is not there is left alone: the list may come back', () => {
        makeSteam(null);
        fs.symlinkSync(path.join(root, 'unplugged/real.vdf'), file());
        const refused = add();
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain('a link to a file that is not there');
        expect(fs.lstatSync(file()).isSymbolicLink()).toBe(true);
    });

    it.each([
        ['offer', 0],
        ['shortcut add', 1],
    ])(
        'STEAMENTRY-07: with a good list beside such a link, `%s` says so and no account is changed',
        (command, status) => {
            makeSteam();
            makeSteam(null, '99');
            fs.symlinkSync(path.join(root, 'unplugged/real.vdf'), file('99'));
            fs.writeFileSync(path.join(root, 'tty'), 'y\n');
            const refused = run(command);
            expect(refused.status).toBe(status);
            expect(refused.stdout + refused.stderr).toContain('a link to a file that is not there');
            expect(refused.stdout).not.toContain('[y/N]');
            expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
            expect(fs.existsSync(backup())).toBe(false);
        },
    );
});

describe('taking it out', () => {
    it('STEAMENTRY-07: added then removed, the file is as it was, byte for byte', () => {
        makeSteam();
        add();
        expect(remove().stdout).toContain('Took GameSlate out of Steam');
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
        expect(remove().stdout).toContain("isn't in Steam");
    });

    it('STEAMENTRY-07: from the middle, the others keep their bytes and their order, numbered as Steam does', () => {
        const alike = game('GameSlate', '"/games/other/gs-steam-entry"');
        makeSteam(listOf(game('One'), game('GameSlate', `"${SCRIPT}"`), alike, game('Two')));
        remove();
        const now = fs.readFileSync(file());
        expect(now.equals(listOf(game('One'), alike, game('Two')))).toBe(true);
        expect(Object.keys(parseBinaryVdf(now).shortcuts ?? {})).toEqual(['0', '1', '2']);
    });
});

describe("the entry's pictures", () => {
    const grid = (user?: string) => path.join(config(user), 'grid');
    const inGrid = (name: string, user?: string) => path.join(grid(user), name);
    const record = () => path.join(home(), '.local/share/gameslate/steam-pictures.json');
    /* each file there and what it holds; a link shows as one */
    const pictures = (user?: string) =>
        Object.fromEntries(
            fs
                .readdirSync(grid(user))
                .map(name => [
                    name,
                    fs.lstatSync(inGrid(name, user)).isSymbolicLink()
                        ? 'a link'
                        : fs.readFileSync(inGrid(name, user), 'utf8'),
                ]),
        );
    /* what Steam looks for by an entry's number, written out here from ChimeraOS's shortcuts.py */
    const four = (id: number, of = 'our') => ({
        [`${(BigInt(id) << 32n) | 0x02000000n}.png`]: `${of} banner`,
        [`${id}.png`]: `${of} banner`,
        [`${id}p.png`]: `${of} poster`,
        [`${id}_hero.png`]: `${of} background`,
        [`${id}_logo.png`]: `${of} logo`,
    });
    /* our entry's number as the list has it, by a parser of its own */
    const listed = (user?: string) => {
        const entries = Object.values(parseBinaryVdf(fs.readFileSync(file(user))).shortcuts ?? {});
        return Number(Reflect.get(Object(entries.at(-1)), 'appid')) >>> 0;
    };
    const ID = 0x80000999;
    const withOurs = (user?: string) =>
        makeSteam(listOf(game('One'), game('Renamed by hand', `"${SCRIPT}"`, ID)), user);
    const newArt = () => {
        for (const kind of fs.readdirSync(art()))
            fs.writeFileSync(path.join(art(), kind), `new ${path.parse(kind).name}`);
    };

    it("STEAMENTRY-23: added with its icon, and copies of the others under the number in each account's list", () => {
        makeSteam();
        makeSteam(TWO, '99');
        expect(add().stderr).toBe('');
        expect(
            Object.values(parseBinaryVdf(fs.readFileSync(file())).shortcuts ?? {}).at(-1),
        ).toMatchObject({ icon: path.join(art(), 'icon.png') });
        expect(pictures()).toEqual(four(listed()));
        expect(pictures('99')).toEqual(four(listed('99')));
    });

    it('STEAMENTRY-23: an entry renamed since gets them under the number the list has, Steam open or not', () => {
        withOurs();
        startProgram('steam');
        expect(add().stdout).toContain('in Steam already');
        expect(pictures()).toEqual(four(ID));
    });

    it("STEAMENTRY-23: on ChimeraOS they are copied under the number its shortcuts.py will give, and the list isn't touched", () => {
        makeSteam();
        startProgram('steam');
        /* shortcuts.py: crc32(cmd + name) | 0x80000000 */
        const id = (crc32(`"${SCRIPT}"GameSlate`) | 0x80000000) >>> 0;
        const added = run('shortcut add', { os: 'chimeraos' });
        expect([added.status, added.stderr]).toEqual([0, '']);
        expect(pictures()).toEqual(four(id));
        expect(run('shortcut remove', { os: 'chimeraos' }).stderr).toBe('');
        expect(fs.readdirSync(grid())).toEqual([]);
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-23: a picture the player chose stays, whatever its kind; where they moved the logo is no picture', () => {
        withOurs();
        fs.mkdirSync(grid());
        fs.writeFileSync(inGrid(`${ID}p.JPG`), 'mine');
        fs.symlinkSync('/games/art/one.png', inGrid(`${ID}_hero.png`));
        fs.writeFileSync(inGrid(`${ID}.json`), 'where the logo is');
        fs.writeFileSync(inGrid('123.png'), 'another game');
        add();
        const theirs = {
            [`${ID}p.JPG`]: 'mine',
            [`${ID}_hero.png`]: 'a link',
            [`${ID}.json`]: 'where the logo is',
            '123.png': 'another game',
        };
        const { [`${ID}p.png`]: _, ...ours } = four(ID);
        expect(pictures()).toEqual({ ...ours, ...theirs });
        remove();
        expect(pictures()).toEqual(theirs);
    });

    it('STEAMENTRY-23: one the player put over ours is theirs from then on, and ours beside another of theirs goes', () => {
        withOurs();
        add();
        fs.writeFileSync(inGrid(`${ID}p.png`), 'mine');
        fs.writeFileSync(inGrid(`${ID}_logo.jpg`), 'mine too');
        newArt();
        add();
        const { [`${ID}_logo.png`]: _, ...ours } = four(ID, 'new');
        const theirs = { [`${ID}p.png`]: 'mine', [`${ID}_logo.jpg`]: 'mine too' };
        expect(pictures()).toEqual({ ...ours, ...theirs });
        remove();
        expect(pictures()).toEqual(theirs);
        expect(JSON.parse(fs.readFileSync(record(), 'utf8'))).toEqual({});
    });

    it.each(['debian', 'chimeraos'])(
        "STEAMENTRY-23: on %s the links an earlier build left are replaced, the app's own pictures unharmed",
        name => {
            withOurs();
            fs.mkdirSync(grid());
            const id = name === 'debian' ? ID : (crc32(`"${SCRIPT}"GameSlate`) | 0x80000000) >>> 0;
            fs.symlinkSync(path.join(art(), 'poster.png'), inGrid(`${id}p.png`));
            fs.symlinkSync(path.join(art(), 'poster.png'), inGrid('7p.png'));
            run('shortcut add', { os: name });
            expect(pictures()).toEqual(four(id));
            fs.writeFileSync(inGrid(`${id}p.png`), 'Steam wrote here');
            expect(fs.readFileSync(path.join(art(), 'poster.png'), 'utf8')).toBe('our poster');
        },
    );

    it.each(['debian', 'chimeraos'])(
        "STEAMENTRY-23: on %s an update brings the new version's pictures, asking nothing",
        name => {
            withOurs();
            fs.writeFileSync(path.join(root, 'tty'), 'n\n');
            run('shortcut add', { os: name });
            const before = fs.readdirSync(grid());
            newArt();
            const updated = run('offer', { os: name });
            expect([updated.status, updated.stdout, updated.stderr]).toEqual([0, '', '']);
            expect(fs.readdirSync(grid())).toEqual(before);
            expect(new Set(Object.values(pictures()))).toEqual(
                new Set(['new banner', 'new poster', 'new background', 'new logo']),
            );
        },
    );

    it('STEAMENTRY-23: an update that is refused or not answered puts no picture in: there is no entry', () => {
        makeSteam();
        fs.writeFileSync(path.join(root, 'tty'), 'n\n');
        expect(run('offer').stdout).toContain('Not added');
        expect(run('offer', { os: 'chimeraos' }).stdout).toContain('Not added');
        expect(fs.existsSync(grid())).toBe(false);
        expect(fs.existsSync(record())).toBe(false);
    });

    it.each(['debian', 'chimeraos'])(
        "STEAMENTRY-23: on %s a folder that can't be used is said, and neither the add, the other account nor the uninstall stops",
        name => {
            makeSteam();
            makeSteam(TWO, '99');
            fs.writeFileSync(grid(), 'not a folder');
            const added = run('shortcut add', { os: name });
            expect([added.status, added.stderr]).toEqual([0, '']);
            expect(added.stdout).toContain(
                "GameSlate's pictures were left as they are for the Steam account 1234: ",
            );
            expect(Object.keys(pictures('99'))).toHaveLength(5);
            const removed = run('shortcut remove', { os: name });
            expect([removed.status, removed.stderr]).toEqual([0, '']);
            expect(removed.stdout).toContain('the Steam account 1234: ');
            expect(pictures('99')).toEqual({});
        },
    );

    it.each(['not json', '[1]', '{"/grid":{"1p.png":"x"}}'])(
        'STEAMENTRY-25: a damaged record (%s) is named once and moved aside; ours go, the player’s stay',
        text => {
            withOurs();
            add();
            fs.writeFileSync(inGrid(`${ID}p.png`), 'mine');
            fs.writeFileSync(inGrid(`${ID}_hero.JPG`), 'mine too');
            fs.writeFileSync(record(), text);
            const removed = remove();
            expect([removed.status, removed.stderr]).toEqual([0, '']);
            expect(removed.stdout).toContain(`${record()}, the record of them, is damaged`);
            expect(pictures()).toEqual({ [`${ID}p.png`]: 'mine', [`${ID}_hero.JPG`]: 'mine too' });
            expect(fs.readFileSync(`${record()}.damaged`, 'utf8')).toBe(text);
            expect(fs.existsSync(record())).toBe(false);
            const again = remove();
            expect(again.stdout).not.toContain('damaged');
        },
    );

    it('STEAMENTRY-25: a newer damaged record replaces an older one beside it, and a rename that fails loses neither', () => {
        fs.mkdirSync(path.dirname(record()), { recursive: true });
        fs.writeFileSync(record(), 'newer damage');
        fs.writeFileSync(`${record()}.damaged`, 'older damage');
        const said: string[] = [];
        const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
            throw new Error('rename refused');
        });
        try {
            expect(() => setAsideDamagedRecord(record(), m => said.push(m))).toThrow(
                'rename refused',
            );
        } finally {
            rename.mockRestore();
        }
        /* the older damage is still there, and so is the record that could not be moved */
        expect(fs.readFileSync(`${record()}.damaged`, 'utf8')).toBe('older damage');
        expect(fs.readFileSync(record(), 'utf8')).toBe('newer damage');
        setAsideDamagedRecord(record(), m => said.push(m));
        expect(fs.readFileSync(`${record()}.damaged`, 'utf8')).toBe('newer damage');
        expect(fs.existsSync(record())).toBe(false);
    });

    it('STEAMENTRY-25: a record that cannot be moved aside never fails an add: the entry is written, the reason said, exit 0', () => {
        makeSteam();
        /* a folder where the record is: it reads as damaged, and it cannot be renamed over a full folder */
        fs.mkdirSync(record(), { recursive: true });
        fs.mkdirSync(`${record()}.damaged`, { recursive: true });
        fs.writeFileSync(path.join(`${record()}.damaged`, 'keep'), 'x');
        const added = add();
        expect([added.status, added.stderr]).toEqual([0, '']);
        expect(added.stdout).toContain("GameSlate's pictures were left as they are: ");
        expect(readShortcuts(fs.readFileSync(file())).map(x => x.name)).toContain('GameSlate');
    });

    it('STEAMENTRY-25: a damaged record is replaced by the next update, which writes a good one', () => {
        withOurs();
        fs.writeFileSync(path.join(root, 'tty'), 'n\n');
        add();
        fs.writeFileSync(record(), 'not json');
        const updated = run('offer');
        expect(updated.stdout).toContain('is damaged');
        expect(fs.readFileSync(`${record()}.damaged`, 'utf8')).toBe('not json');
        const written: Record<string, Record<string, unknown>> = JSON.parse(
            fs.readFileSync(record(), 'utf8'),
        );
        expect(Object.values(written).map(files => Object.keys(files).length)).toEqual([5]);
        newArt();
        run('offer');
        expect(pictures()).toEqual(four(ID, 'new'));
    });

    it('STEAMENTRY-24: with the record lost, a removal takes ours out and the player’s stay', () => {
        withOurs();
        add();
        fs.rmSync(record());
        fs.writeFileSync(inGrid(`${ID}p.png`), 'mine');
        fs.writeFileSync(inGrid('123.png'), 'our banner');
        remove();
        /* 123.png holds our bytes but is another game's number: still under the five names' shape,
         * so it is ours by bytes; the player's own bytes under our name stay */
        expect(pictures()).toEqual({ [`${ID}p.png`]: 'mine' });
    });

    it('STEAMENTRY-24: with the record lost, an update writes it again, and the next replaces ours', () => {
        withOurs();
        add();
        fs.rmSync(record());
        add();
        expect(fs.existsSync(record())).toBe(true);
        newArt();
        add();
        expect(pictures()).toEqual(four(ID, 'new'));
        fs.writeFileSync(inGrid(`${ID}p.png`), 'mine');
        remove();
        expect(pictures()).toEqual({ [`${ID}p.png`]: 'mine' });
    });

    it('STEAMENTRY-26: on ChimeraOS an uninstall whose Node can’t run still takes ours out, and not the player’s', () => {
        makeSteam();
        run('shortcut add', { os: 'chimeraos' });
        const id = (crc32(`"${SCRIPT}"GameSlate`) | 0x80000000) >>> 0;
        fs.writeFileSync(inGrid(`${id}p.png`), 'mine');
        fs.writeFileSync(inGrid('77_logo.jpg'), 'our logo');
        fs.writeFileSync(inGrid('notes.png'), 'our logo');
        const node = path.join(home(), '.local/share/gameslate/node/bin/node');
        fs.rmSync(node);
        fs.writeFileSync(node, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
        const removed = run('shortcut remove', { os: 'chimeraos' });
        expect(removed.status).toBe(0);
        expect(pictures()).toEqual({
            [`${id}p.png`]: 'mine',
            '77_logo.jpg': 'our logo',
            'notes.png': 'our logo',
        });
    });

    it('STEAMENTRY-23: on ChimeraOS an uninstall with no program left to do it with still ends well', () => {
        run('shortcut add', { os: 'chimeraos' });
        const node = path.join(home(), '.local/share/gameslate/node/bin/node');
        fs.rmSync(node);
        fs.writeFileSync(node, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
        const removed = run('shortcut remove', { os: 'chimeraos' });
        expect(removed.status).toBe(0);
        expect(removed.stdout).toContain("GameSlate's pictures in Steam were left as they are.");
        expect(removed.stdout).toContain('goes from Steam');
    });

    it('STEAMENTRY-23: a run cut short leaves no picture of ours taken for the player’s', () => {
        withOurs();
        add();
        newArt();
        /* the third picture can't be written: two are new, three old */
        fs.mkdirSync(`${inGrid(`${ID}p.png`)}.gameslate-new`);
        expect(add().stdout).toContain('left as they are');
        expect(
            new Set(Object.values(four(ID))).has(fs.readFileSync(inGrid(`${ID}_logo.png`), 'utf8')),
        ).toBe(true);
        expect(fs.readFileSync(inGrid(`${ID}.png`), 'utf8')).toBe('new banner');
        fs.rmdirSync(`${inGrid(`${ID}p.png`)}.gameslate-new`);
        remove();
        expect(pictures()).toEqual({});
    });
});

describe('when the list is left alone', () => {
    it.each(['steam', 'steam.sh', 'steamwebhelper'])(
        'STEAMENTRY-07: with %s running nothing is added or removed, and it says to close Steam',
        name => {
            makeSteam();
            startProgram(name);
            const refused = add();
            expect(refused.status).toBe(1);
            expect(refused.stderr).toBe(
                `Steam is open. Close it, then run: ${SCRIPT} shortcut add\n`,
            );
            expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
            expect(fs.readdirSync(config())).toEqual(['shortcuts.vdf']);
            const ours = listOf(game('One'), game('GameSlate', `"${SCRIPT}"`));
            fs.writeFileSync(file(), ours);
            expect(remove().stderr).toContain('shortcut remove');
            expect(fs.readFileSync(file()).equals(ours)).toBe(true);
        },
    );

    it.each(['steam_notif_dae', 'steamos-manager', 'notsteam'])(
        'STEAMENTRY-07: %s is not Steam',
        name => {
            makeSteam();
            startProgram(name);
            expect(add().status).toBe(0);
        },
    );

    it("STEAMENTRY-07: another user's Steam doesn't count: it writes its own list", () => {
        startProgram('steam');
        const { uid } = os.userInfo();
        expect(steamRuns(proc(), uid)).toBe(true);
        expect(steamRuns(proc(), uid + 1)).toBe(false);
    });

    it.each<[string, string, Buffer]>([
        ['empty', 'it ends early', Buffer.alloc(0)],
        ['cut short', 'it ends early', TWO.subarray(0, -1)],
        ['cut inside a name', 'it ends early', TWO.subarray(0, 32)],
        ['cut inside a number', 'it ends early', TWO.subarray(0, 23)],
        [
            'followed by something more',
            'goes on past its end',
            Buffer.concat([TWO, Buffer.from([0])]),
        ],
        [
            'of another kind',
            'no list of shortcuts',
            Buffer.concat([Buffer.from([0]), z('games'), Buffer.from([8, 8])]),
        ],
        ['text', 'no list of shortcuts', Buffer.from('"shortcuts"\n{\n}\n')],
        [
            'holding an unknown kind of value',
            'unknown kind, 5',
            listOf(Buffer.concat([Buffer.from([5]), z('x'), i32(1), Buffer.from([8])])),
        ],
        [
            'holding something that is no entry',
            "isn't a shortcut",
            Buffer.concat([
                Buffer.from([0]),
                z('shortcuts'),
                Buffer.from([1]),
                z('0'),
                z('x'),
                Buffer.from([8, 8]),
            ]),
        ],
    ])('STEAMENTRY-07: a list that is %s is not changed, and it says why', (_, why, bytes) => {
        makeSteam(bytes);
        /* one account's unreadable list stops the other's too: all or nothing */
        makeSteam(TWO, '99');
        const refused = add();
        expect(refused.status).toBe(1);
        expect(refused.stderr).toContain("Steam's list of games can't be read");
        expect(refused.stderr).toContain(why);
        expect(fs.readFileSync(file()).equals(bytes)).toBe(true);
        expect(fs.readFileSync(file('99')).equals(TWO)).toBe(true);
        expect(fs.readdirSync(config())).toEqual(['shortcuts.vdf']);
    });

    const change = (buf: Buffer) =>
        withEntry(buf, { command: '/c', name: 'n', home: '/h', art: '/a' });

    it('STEAMENTRY-07: Steam starting while it works stops it before the list is replaced', () => {
        makeSteam();
        const assertSteamClosed = () => {
            /* the copy is made by now, the list not yet touched */
            expect(fs.existsSync(backup())).toBe(true);
            throw new Error('Steam is open');
        };
        expect(() => changeFile(file(), change, { command: '/c', assertSteamClosed })).toThrow(
            'Steam is open',
        );
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-07: a list Steam wrote meanwhile is not overwritten', () => {
        makeSteam();
        const theirs = listOf(game('Three'));
        const assertSteamClosed = () => fs.writeFileSync(file(), theirs);
        expect(() => changeFile(file(), change, { command: '/c', assertSteamClosed })).toThrow(
            'changed while this ran',
        );
        expect(fs.readFileSync(file()).equals(theirs)).toBe(true);
    });

    it('STEAMENTRY-07: a new list that lost, changed or moved another game is refused', () => {
        const [one, two] = [game('One'), game('Two')];
        for (const wrong of [listOf(one), listOf(one, game('Twp')), listOf(two, one)])
            expect(() => checkOthersKept(TWO, wrong, '/c')).toThrow("wouldn't keep");
        expect(() => checkOthersKept(TWO, listOf(one, game('x', '"/c"'), two), '/c')).not.toThrow();
        /* and the change itself is put to it */
        makeSteam();
        const assertSteamClosed = () => undefined;
        expect(() =>
            changeFile(file(), () => listOf(one), { command: '/c', assertSteamClosed }),
        ).toThrow("wouldn't keep");
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-07: with no Steam, or only its Flatpak, nothing is made and it says which', () => {
        expect(add().stdout).toContain('No one has signed in to Steam');
        fs.mkdirSync(path.join(home(), '.var/app/com.valvesoftware.Steam'), { recursive: true });
        expect(add().stdout).toContain('Steam here is a Flatpak');
        expect(fs.existsSync(path.join(home(), '.local/share/Steam'))).toBe(false);
    });
});

describe("the Linux install's offer", () => {
    const answer = (text: string) => fs.writeFileSync(path.join(root, 'tty'), text);

    it.each(['debian', 'steamos'])(
        'STEAMENTRY-07, 08: on %s with a browser it asks, adds on yes, and asks no more once it is there',
        name => {
            makeSteam();
            answer('y\n');
            expect(run('offer', { os: name }).stdout).toContain('Add GameSlate to Steam');
            expect(scanShortcuts(fs.readFileSync(file())).entries).toHaveLength(3);
            expect(run('offer', { os: name }).stdout).toBe('');
        },
    );

    it("STEAMENTRY-07: with Steam open it doesn't ask, and says to close it", () => {
        makeSteam();
        answer('y\n');
        startProgram('steam');
        const offered = run('offer');
        expect(offered.status).toBe(0);
        expect(offered.stdout).toBe(`Steam is open. Close it, then run: ${SCRIPT} shortcut add\n`);
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-08: SteamOS with no browser gets the sentence and nothing is written, Steam open or not', () => {
        makeSteam();
        answer('y\n');
        expect(run('offer', { os: 'steamos', browser: false }).stdout).toBe(NO_BROWSER);
        startProgram('steam');
        expect(run('offer', { os: 'steamos', browser: false }).stdout).toBe(NO_BROWSER);
        expect(fs.readFileSync(file()).equals(TWO)).toBe(true);
    });

    it('STEAMENTRY-07: a PC without Steam is asked and told nothing', () => {
        answer('y\n');
        const offered = run('offer');
        expect([offered.status, offered.stdout, offered.stderr]).toEqual([0, '', '']);
    });
});
