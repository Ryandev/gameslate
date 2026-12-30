import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    ASIDE,
    COMMANDS,
    DISK,
    FOLDERS,
    movePc,
    runningGames,
    START_SCRIPTS,
    TEST_FOLDER,
    type Disk,
} from '../tools/move-pc-to-mabel.mjs';

/*
 * The one-off move of the gaming PC to Mabel's names (docs/specs/display-name.md, BRAND-10 to 13), on
 * a made-up home folder like the PC's and a stand-in for systemctl. It goes with the tool.
 */
const UNITS = '.config/systemd/user';
const SHORTCUTS = '.local/share/chimera/shortcuts';
const APP_ENTRY = `${SHORTCUTS}/chimera.gameslate-app.yaml`;
const RESET_ENTRY = `${SHORTCUTS}/chimera.gameslate.yaml`;
const MABEL_ENTRY = `${SHORTCUTS}/chimera.mabel-app.yaml`;
const SOH = 'Games/ShipOfHarkinan/soh.appimage';
const N64_ENTRIES = `${SHORTCUTS}/chimera.n64.yaml`;

/* what a deploy writes over, as Mabel's has the same names there */
const BUILT = [
    ...[
        'plugins/doom/live.js',
        'web/index.html',
        'quickjs.wasm',
        'webp_enc.wasm',
        'webp_enc.LICENSE',
    ].map(f => `.local/share/gameslate/${f}`),
    ...[
        'gs-game',
        'gs-shortcuts.mjs',
        'gs-steam-entry',
        'gs-steam-entry.mjs',
        'gs-reset-pairing',
    ].map(f => `.local/bin/${f}`),
];

let home = '';
let running = new Set<string>();
const at = (file: string) => path.join(home, file);
const read = (file: string) => fs.readFileSync(at(file), 'utf8');
const isThere = (file: string) => fs.lstatSync(at(file), { throwIfNoEntry: false }) !== undefined;
function put(file: string, text: string, mode = 0o644) {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), text);
    fs.chmodSync(at(file), mode);
}

/* as install-chimeraos.sh writes a native port's */
const startScript = (bin: string) => `#!/usr/bin/env bash
cd "$(dirname "$0")"
if [ -x "$HOME/.local/bin/gameslate" ] && [ -z "\${GAMESLATE_WRAPPED:-}" ]; then
  export GAMESLATE_WRAPPED=1
  exec "$HOME/.local/bin/gameslate" run -- "./${bin}.bin" "$@"
else
  exec "./${bin}.bin" "$@"
fi
`;
const entry = (name: string, command: string, last: string) =>
    `- name: ${name}\n  cmd: '"${at(`.local/bin/${command}`)}"'\n  dir: '${home}'\n  hidden: false\n  ${last}\n`;

/* systemd's side: a service runs only when its file is there, and `enable` makes the link */
function systemctl(args: string[]): string {
    const [verb, ...rest] = args;
    const unit = rest.at(-1) ?? '';
    const link = at(`${UNITS}/default.target.wants/${unit}`);
    const needsFile = () => {
        if (!isThere(`${UNITS}/${unit}`)) throw new Error(`Unit ${unit} not found.`);
    };
    switch (verb) {
        case 'show':
            return running.has(unit) ? 'active' : 'inactive';
        case 'start':
            needsFile();
            running.add(unit);
            return '';
        case 'stop':
            running.delete(unit);
            return '';
        case 'enable':
            needsFile();
            fs.symlinkSync(at(`${UNITS}/${unit}`), link);
            return '';
        case 'disable':
            needsFile();
            fs.unlinkSync(link);
            return '';
        case 'daemon-reload':
            return '';
        default:
            throw new Error(`systemctl ${args.join(' ')}`);
    }
}

beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-move-')));
    running = new Set(['gameslate.service']);
    put('.config/gameslate/pairing.json', 'old devices', 0o600);
    put('.config/gameslate/device-names.json', 'old names', 0o600);
    put('.config/gameslate/permissions.json', 'permissions', 0o600);
    put('.config/gameslate/tls/ca.pem', 'certificate', 0o600);
    put('.local/share/gameslate/local-assets/doom/map.bin', 'a map');
    put('.local/share/gameslate/installed/plugins/x/live.js', 'a plugin');
    for (const file of BUILT) put(file, `old ${path.basename(file)}`);
    put('.cache/gameslate/image-hashes.json', '{}');
    put(`${TEST_FOLDER}/retroarch-headless/run.cfg`, 'profile');
    put(`${UNITS}/gameslate.service`, '[Unit]\n');
    fs.mkdirSync(at(`${UNITS}/default.target.wants`));
    systemctl(['enable', 'gameslate.service']);
    for (const c of COMMANDS) put(`.local/bin/${c}`, `old ${c}`, 0o755);
    for (const f of START_SCRIPTS) put(f, startScript(path.basename(f)), 0o755);
    put(APP_ENTRY, entry('GameSlate', 'gs-steam-entry', "icon: '/x/icon.png'"), 0o600);
    put(RESET_ENTRY, entry('Reset GameSlate pairing', 'gs-reset-pairing', 'deleted: true'), 0o600);
    put(N64_ENTRIES, `- name: Zelda\n  cmd: '"${at('.local/bin/n64-gameslate')}" zelda.z64'\n`);
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

/** Everything in the home folder but the folder for kept things: path → what it is. */
function picture(): Record<string, string> {
    const out: Record<string, string> = { services: [...running].sort().join() };
    for (const e of fs.readdirSync(home, { recursive: true, withFileTypes: true })) {
        const full = path.join(e.parentPath, e.name);
        const file = path.relative(home, full);
        if (`${file}/`.startsWith(`${ASIDE}/`)) continue;
        const mode = (fs.lstatSync(full).mode & 0o777).toString(8);
        if (e.isSymbolicLink()) out[file] = `-> ${fs.readlinkSync(full)}`;
        else out[file] = e.isDirectory() ? `folder ${mode}` : `${mode} ${read(file)}`;
    }
    return out;
}

type How = Partial<Parameters<typeof movePc>[0]>;
const run = async (how: How = {}) => {
    const said: string[] = [];
    await movePc({
        home,
        systemctl,
        games: () => Promise.resolve([]),
        say: line => said.push(line),
        ...how,
    });
    return said;
};
/** What the deploy of Mabel after the move puts there. */
function deploy() {
    put(`${UNITS}/mabel.service`, '[Unit]\n');
    running.add('mabel.service');
    for (const c of COMMANDS)
        put(`.local/bin/${c.replace('gameslate', 'mabel')}`, `new ${c}`, 0o755);
    put(MABEL_ENTRY, entry('Mabel', 'gs-steam-entry', "icon: '/x/icon.png'"), 0o600);
    for (const file of BUILT) put(file.replace('gameslate', 'mabel'), `new ${path.basename(file)}`);
    fs.rmSync(at('.local/share/mabel/web/index.html'));
    put('.local/share/mabel/web/new.html', 'a new page');
}

describe('the move', () => {
    it('BRAND-10: a run with no word prints every step and changes nothing', async () => {
        const before = picture();
        const said = await run();
        expect(picture()).toEqual(before);
        expect(isThere(ASIDE)).toBe(false);
        for (const words of [
            'stop gameslate.service',
            ...FOLDERS,
            TEST_FOLDER,
            'paired devices',
            ...COMMANDS.map(c => `link from ${c} to`),
            ...START_SCRIPTS,
            'take "GameSlate" out of Steam',
            'start mabel.service with the PC',
        ])
            expect(said.some(line => line.startsWith('would: ') && line.includes(words))).toBe(
                true,
            );
        expect(said.filter(line => !line.startsWith('would: '))).toEqual([]);
    });

    it('BRAND-10: moves the folders whole, and leaves the old names out of them', async () => {
        await run({ go: true });
        expect(read('.config/mabel/permissions.json')).toBe('permissions');
        expect(read('.config/mabel/tls/ca.pem')).toBe('certificate');
        expect(read('.local/share/mabel/local-assets/doom/map.bin')).toBe('a map');
        expect(read('.local/share/mabel/installed/plugins/x/live.js')).toBe('a plugin');
        expect(read('.cache/mabel/image-hashes.json')).toBe('{}');
        for (const f of FOLDERS) expect(isThere(f)).toBe(false);
        /* the emulators' profiles name their folder in full */
        expect(read(`${TEST_FOLDER}/retroarch-headless/run.cfg`)).toBe('profile');
        expect(read('.local/share/mabel-dev/retroarch-headless/run.cfg')).toBe('profile');
    });

    it('BRAND-10: stops the old service, keeps its file, and has the new one start with the PC', async () => {
        await run({ go: true });
        expect([...running]).toEqual([]);
        expect(isThere(`${UNITS}/gameslate.service`)).toBe(false);
        expect(isThere(`${UNITS}/default.target.wants/gameslate.service`)).toBe(false);
        expect(read(`${ASIDE}/gameslate.service`)).toBe('[Unit]\n');
        deploy();
        expect(read(`${UNITS}/default.target.wants/mabel.service`)).toBe('[Unit]\n');
    });

    it('BRAND-10: empties the list of paired devices, and keeps the old one as private as it was', async () => {
        await run({ go: true });
        expect(isThere('.config/mabel/pairing.json')).toBe(false);
        const kept = '.config/mabel/pairing.json.before-mabel';
        expect(read(kept)).toBe('old devices');
        expect(fs.statSync(at(kept)).mode & 0o777).toBe(0o600);
        expect(read('.config/mabel/device-names.json.before-mabel')).toBe('old names');
        expect(isThere('.config/mabel/device-names.json')).toBe(false);
    });

    it.each([true, false])(
        'BRAND-10: a second run leaves the names typed since, with old names kept: %s',
        async hadNames => {
            if (!hadNames) fs.rmSync(at('.config/gameslate/device-names.json'));
            await run({ go: true });
            deploy();
            put('.config/mabel/pairing.json', 'new devices', 0o600);
            put('.config/mabel/device-names.json', 'new names', 0o600);
            const used = picture();
            await run({ go: true });
            expect(picture()).toEqual(used);
        },
    );

    it('BRAND-10: ends by saying that the first screen to open Mabel is the main one', async () => {
        const said = (await run({ go: true })).join('\n');
        for (const words of ['until the iPad', 'yarn pc', 'Steam', 'pairing list', 'pairing reset'])
            expect(said).toContain(words);
        expect(said).not.toContain('each pairs once more');
    });

    it('BRAND-10: what is kept is on the disk before the old one changes', () => {
        const file = at('kept');
        const order: string[] = [];
        const real = { fsync: fs.fsyncSync, chmod: fs.fchmodSync };
        vi.spyOn(fs, 'fsyncSync').mockImplementation(fd => {
            order.push(fs.readFileSync(file, 'utf8'));
            real.fsync(fd);
        });
        DISK.write(file, 'text', 0o640);
        expect(order).toEqual(['text']);
        expect(fs.statSync(file).mode & 0o777).toBe(0o640);
        order.length = 0;
        put('build/a/b', 'x', 0o755);
        DISK.copy(at('build'), at('copy'));
        expect(read('copy/a/b')).toBe('x');
        expect(order).toHaveLength(1);
        vi.restoreAllMocks();
    });

    it('BRAND-10: every old command runs the new one the deploy puts there, and no file of Steam’s changes', async () => {
        const shortcuts = read(N64_ENTRIES);
        await run({ go: true });
        deploy();
        for (const c of COMMANDS) {
            expect(read(`.local/bin/${c}`)).toBe(`new ${c}`);
            expect(read(`${ASIDE}/${c}`)).toBe(`old ${c}`);
        }
        expect(read(N64_ENTRIES)).toBe(shortcuts);
    });

    it('BRAND-10: names every command the deploy sends', () => {
        const sent = fs
            .readdirSync(path.resolve(import.meta.dirname, '../deploy'))
            .filter(f => /(^|-)(gameslate|mabel)$/.test(f))
            .map(f => f.replace('mabel', 'gameslate'));
        expect([...COMMANDS].sort()).toEqual(sent.sort());
    });

    it('BRAND-10: the start scripts run mabel and stay runnable', async () => {
        await run({ go: true });
        for (const f of START_SCRIPTS) {
            expect(read(f)).toContain('exec "$HOME/.local/bin/mabel" run --');
            expect(read(f)).toContain('export MABEL_WRAPPED=1');
            expect(read(f)).not.toMatch(/gameslate/i);
            expect(fs.statSync(at(f)).mode & 0o777).toBe(0o755);
        }
    });

    it('BRAND-10: marks the app’s entry deleted by its own command and name, and one already out is left', async () => {
        const reset = read(RESET_ENTRY);
        await run({ go: true });
        expect(read(APP_ENTRY)).toBe(entry('GameSlate', 'gs-steam-entry', 'deleted: true'));
        expect(read(RESET_ENTRY)).toBe(reset);
    });

    it('BRAND-10: the Reset entry goes too where it still shows', async () => {
        put(RESET_ENTRY, entry('Reset GameSlate pairing', 'gs-reset-pairing', 'x: y'));
        await run({ go: true });
        expect(read(RESET_ENTRY)).toContain('deleted: true');
    });

    it('BRAND-10: says which other services and start scripts name the old one, and leaves them', async () => {
        put(`${UNITS}/gameslate-awake.service`, 'ExecStart=gameslate\n');
        put('Games/Doom/play.sh', '#!/bin/sh\n~/.local/bin/gameslate run -- doom\n');
        const said = await run({ go: true });
        expect(said.filter(l => l.startsWith('note: '))).toEqual([
            expect.stringContaining('gameslate-awake.service'),
            expect.stringContaining('Games/Doom/play.sh'),
        ]);
        expect(read('Games/Doom/play.sh')).toContain('gameslate run');
    });

    it('a second run finds nothing left to do', async () => {
        await run({ go: true });
        const once = picture();
        await run({ go: true });
        expect(picture()).toEqual(once);
    });
});

/** The reasons a refused run gives, each ending with what to do. */
async function reasonsOf(refused: Promise<unknown>): Promise<string[]> {
    const text = await refused.then(
        () => '',
        (e: unknown) => String(e),
    );
    return text.split('\n').slice(1);
}
const REMEDY = / → .+/;
const withRemedy = expect.toSatisfy(
    (lines: string[]) => lines.length > 0 && lines.every(l => REMEDY.test(l)),
);

describe('BRAND-11: it changes nothing when something isn’t as it expects', () => {
    it.each<[string, () => void, string, How?]>([
        [
            'a game runs',
            () => undefined,
            'a game is running: retroarch (pid 9)',
            { games: () => Promise.resolve(['retroarch (pid 9)']) },
        ],
        ...FOLDERS.map((f): [string, () => void, string] => [
            `~/${f.replace('gameslate', 'mabel')} exists`,
            () => fs.mkdirSync(at(f.replace('gameslate', 'mabel'))),
            'are both there',
        ]),
        [
            'a folder is missing',
            () => fs.rmSync(at('.cache/gameslate'), { recursive: true }),
            "isn't there",
        ],
        ['the service is already stopped', () => running.clear(), 'stop gameslate.service'],
        [
            'the new service is there',
            () => put(`${UNITS}/mabel.service`, ''),
            'mabel.service is already',
        ],
        [
            'a new command is there',
            () => put('.local/bin/n64-mabel', ''),
            'n64-mabel is already there',
        ],
        [
            'a command is missing',
            () => fs.rmSync(at('.local/bin/ps1-gameslate')),
            "ps1-gameslate isn't",
        ],
        [
            'Mabel is in Steam',
            () => put(MABEL_ENTRY, "- name: Mabel\n  cmd: 'x'\n"),
            'is already there',
        ],
        [
            'a start script isn’t ours',
            () => put(START_SCRIPTS[0] ?? '', '#!/bin/sh\n'),
            "isn't a start script",
        ],
        [
            'the entry isn’t ours',
            () => put(APP_ENTRY, "- name: Other\n  cmd: 'x'\n"),
            "isn't the entry",
        ],
        [
            'nothing was paired',
            () => fs.rmSync(at('.config/gameslate/pairing.json')),
            'no pairing.json',
        ],
        [
            'the folder for kept things holds one',
            () => put(`${ASIDE}/x`, ''),
            'move-to-mabel/x is already',
        ],
        [
            'the service has settings of its own in a folder',
            () => put(`${UNITS}/gameslate.service.d/port.conf`, ''),
            'GAMESLATE_ settings become MABEL_ ones',
        ],
        [
            'a shortcut names the old folders, which no link covers',
            () => put(N64_ENTRIES, "- cmd: '/home/user/.local/share/gameslate/run.sh'\n"),
            '/home/user/.local/share/gameslate/run.sh, which no link covers',
        ],
    ])('%s', async (_, change, why, how = {}) => {
        change();
        const before = picture();
        await expect(run({ go: true, ...how })).rejects.toThrow(why);
        expect(await reasonsOf(run(how))).toEqual(withRemedy);
        expect(picture()).toEqual(before);
        expect(running.has('mabel.service')).toBe(false);
    });

    it('there is no move to undo', async () => {
        const before = picture();
        await expect(run({ back: true })).rejects.toThrow('there is no move to undo');
        expect(picture()).toEqual(before);
    });

    it('a game runs on the way back', async () => {
        await run({ go: true });
        const moved = picture();
        const games = () => Promise.resolve(['soh.elf (pid 9)']);
        await expect(run({ back: true, games })).rejects.toThrow('soh.elf (pid 9)');
        expect(picture()).toEqual(moved);
    });

    it('an old folder came back since the move', async () => {
        await run({ go: true });
        put('.cache/gameslate/headless/1.log', '');
        const moved = picture();
        for (const how of [{ back: true }, { go: true }]) {
            await expect(run(how)).rejects.toThrow('are both there');
            expect(await reasonsOf(run(how))).toEqual([
                expect.stringContaining('→ move ~/.cache/gameslate away'),
            ]);
        }
        expect(picture()).toEqual(moved);
        /* and what it says to do is enough */
        fs.renameSync(at('.cache/gameslate'), at('.cache/made-since'));
        await run({ back: true });
        expect(isThere('.cache/gameslate/image-hashes.json')).toBe(true);
    });

    it('nothing can tell whether a game runs, with no check runner there', async () => {
        const before = picture();
        const games = () => runningGames(home);
        await expect(run({ go: true, games })).rejects.toThrow("the check runner isn't here");
        expect(picture()).toEqual(before);
    });

    it('a kept file can’t be read as one of ours: the reason names the kept one', async () => {
        await run({ go: true });
        put(`${ASIDE}/soh.appimage`, 'garbled');
        await expect(run({ go: true })).rejects.toThrow(`~/${ASIDE}/soh.appimage`);
    });
});

/**
 * The disk and systemctl, stopping at the nth change: `before` it is made, `half`-way (a write that
 * leaves part of its text), or `after` it. `made` counts them.
 */
type When = 'before' | 'half' | 'after';
function stopping(nth: number, when: When) {
    const count = { made: 0 };
    const stop = new Error('stopped');
    const change = (work: () => void, half?: () => void) => {
        const isIt = ++count.made === nth;
        if (isIt && when === 'before') throw stop;
        if (isIt && when === 'half') {
            half?.();
            throw stop;
        }
        work();
        if (isIt) throw stop;
    };
    const disk: Disk = {
        mkdir: dir => change(() => DISK.mkdir(dir)),
        copy: (from, to) =>
            change(
                () => DISK.copy(from, to),
                () => fs.mkdirSync(to, { recursive: true }),
            ),
        rename: (from, to) => change(() => DISK.rename(from, to)),
        link: (to, file) => change(() => DISK.link(to, file)),
        unlink: file => change(() => DISK.unlink(file)),
        write: (file, text, mode) =>
            change(
                () => DISK.write(file, text, mode),
                () => fs.writeFileSync(file, text.slice(0, 9)),
            ),
    };
    const service = (args: string[]) => {
        if (args[0] === 'show') return systemctl(args);
        change(() => void systemctl(args));
        return '';
    };
    return { count, how: { disk, systemctl: service } };
}
const WHEN: When[] = ['before', 'half', 'after'];
/* each stop is a whole move and more on the disk: room for a loaded machine, not a budget */
const ROOM_MS = 240_000;

const nothing = () => Promise.resolve();

/** Runs `check` on the PC's home once per change a run makes and way of stopping there. */
async function atEveryStop(start: () => Promise<void>, how: How, check: () => Promise<void>) {
    const fresh = `${home}-fresh`;
    fs.cpSync(home, fresh, { recursive: true, verbatimSymlinks: true });
    const services = [...running];
    const again = async () => {
        fs.rmSync(home, { recursive: true });
        fs.cpSync(fresh, home, { recursive: true, verbatimSymlinks: true });
        running = new Set(services);
        await start();
    };
    try {
        await again();
        const whole = stopping(0, 'before');
        await run({ ...how, ...whole.how });
        expect(whole.count.made).toBeGreaterThan(20);
        for (let nth = 1; nth <= whole.count.made; nth++)
            for (const when of WHEN) {
                await again();
                await expect(run({ ...how, ...stopping(nth, when).how })).rejects.toThrow(
                    'stopped',
                );
                await check();
            }
    } finally {
        fs.rmSync(fresh, { recursive: true, force: true });
    }
}

describe('BRAND-12: the way back', () => {
    it('puts everything as it was, and the move can be made again', async () => {
        const before = picture();
        await run({ go: true });
        const moved = picture();
        await run({ back: true });
        expect(picture()).toEqual(before);
        await run({ go: true });
        expect(picture()).toEqual(moved);
    });

    it('its dry run changes nothing', async () => {
        await run({ go: true });
        const moved = picture();
        const said = await run({ back: true, dryRun: true });
        expect(said[0]).toContain('would undo: start mabel.service');
        expect(picture()).toEqual(moved);
    });

    it('works after a deploy: Mabel’s service, commands and entry step aside, and nothing is lost', async () => {
        const before = picture();
        await run({ go: true });
        deploy();
        put('.config/mabel/pairing.json', 'new devices', 0o600);
        put('.config/mabel/guides.json', 'a new guide');
        await run({ back: true });
        const after = picture();
        expect(after).toMatchObject(before);
        /* the old build whole: nothing of Mabel's pages is in with it */
        expect(isThere('.local/share/gameslate/web/new.html')).toBe(false);
        expect(Object.keys(after).filter(f => !(f in before))).toEqual(
            expect.arrayContaining([
                '.config/gameslate/guides.json',
                '.config/gameslate/pairing.json.from-mabel-1',
            ]),
        );
        expect(read(MABEL_ENTRY)).toContain('deleted: true');
        expect(isThere(`${UNITS}/mabel.service`)).toBe(false);
        expect(read(`${ASIDE}/n64-mabel.from-mabel-1`)).toBe('new n64-gameslate');
        /* and once more, both ways */
        await run({ go: true });
        deploy();
        await run({ back: true });
        expect(picture()).toMatchObject(before);
        expect(isThere(`${ASIDE}/n64-mabel.from-mabel-2`)).toBe(true);
    });

    it.each<[string, string, () => void]>([
        ['a start script a game update replaced', SOH, () => put(SOH, 'a new game', 0o755)],
        ['a start script that is gone', SOH, () => fs.rmSync(at(SOH))],
        ['an entry in Steam someone changed', APP_ENTRY, () => put(APP_ENTRY, "- cmd: 'x'\n")],
    ])('leaves %s as it is, says so, and puts the rest back', async (_, file, change) => {
        const before = picture();
        await run({ go: true });
        change();
        const { [file]: now } = picture();
        const said = await run({ back: true });
        const after = picture();
        expect(after[file]).toBe(now);
        expect({ ...after, [file]: before[file] }).toEqual(before);
        const line = said.find(l => l.startsWith('left as it is: '));
        expect(line).toContain(file);
        /* where the old one is, for doing it by hand */
        const kept = /~\/(\S+\.not-put-back-1)/.exec(line ?? '')?.[1] ?? '';
        expect(read(kept)).toMatch(/gameslate/i);
    });

    it('puts back an entry in Steam whose file is gone, and --go needs none', async () => {
        const before = picture();
        await run({ go: true });
        fs.rmSync(at(APP_ENTRY));
        await run({ go: true });
        await run({ back: true });
        expect(picture()).toEqual(before);
    });
});

describe('BRAND-13: stopped half-way', () => {
    it('while the build is put back: a new move, never undone, keeps a whole copy again', async () => {
        await run({ go: true });
        deploy();
        const whole = stopping(0, 'before');
        const start = `${home}-moved`;
        fs.cpSync(home, start, { recursive: true, verbatimSymlinks: true });
        const services = [...running];
        await run({ back: true, ...whole.how });
        const asItWas = picture();
        const odd: number[] = [];
        for (let nth = 1; nth <= whole.count.made; nth++) {
            fs.rmSync(home, { recursive: true });
            fs.cpSync(start, home, { recursive: true, verbatimSymlinks: true });
            running = new Set(services);
            await expect(run({ back: true, ...stopping(nth, 'after').how })).rejects.toThrow();
            if (isThere(`${ASIDE}/record.json`)) {
                await run({ go: true });
                deploy();
                await run({ back: true });
            }
            const now = picture();
            if (BUILT.some(file => now[file] !== asItWas[file])) odd.push(nth);
        }
        fs.rmSync(start, { recursive: true });
        expect(odd).toEqual([]);
    }, 240_000);

    it('says that it is half-moved, that GameSlate is off, and what to run', async () => {
        const HALF = /stopped[\s\S]*half-way[\s\S]*GameSlate is off[\s\S]*--go[\s\S]*--back/i;
        await expect(run({ go: true, ...stopping(12, 'after').how })).rejects.toThrow(HALF);
        await expect(run({ back: true, ...stopping(5, 'after').how })).rejects.toThrow(HALF);
        await run({ back: true });
        /* before the first change there is nothing half-done to tell of */
        await expect(run({ go: true, ...stopping(1, 'before').how })).rejects.toThrow(
            /^stopped\nnothing was moved/i,
        );
    });

    it(
        'at any change of the move, the next run finishes it',
        async () => {
            await run({ go: true });
            const moved = picture();
            await run({ back: true });
            await atEveryStop(nothing, { go: true }, async () => {
                await run({ go: true });
                expect(picture()).toEqual(moved);
            });
        },
        ROOM_MS,
    );

    it(
        'at any change of the move, --back undoes what was done',
        async () => {
            const before = picture();
            await atEveryStop(nothing, { go: true }, async () => {
                /* stopped before the record: nothing was changed yet */
                if (isThere(`${ASIDE}/record.json`)) await run({ back: true });
                expect(picture()).toEqual(before);
            });
        },
        ROOM_MS,
    );

    it(
        'at any change of the way back after a deploy, the next --back finishes it',
        async () => {
            const before = picture();
            await atEveryStop(
                async () => {
                    await run({ go: true });
                    deploy();
                },
                { back: true },
                async () => {
                    if (isThere(`${ASIDE}/record.json`)) await run({ back: true });
                    expect(picture()).toMatchObject(before);
                },
            );
        },
        ROOM_MS,
    );
});
