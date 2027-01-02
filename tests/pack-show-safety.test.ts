import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { portPicker } from '../tools/demo-daemon.mjs';
import { startOpenDaemon } from '../tools/demo-open-daemon.mjs';
import { linkProblems, linksIn } from '../tools/links-in.mjs';
import { makeHome } from '../tools/pack-show-home.mjs';
import { outGitProblem } from '../tools/pack-show-git.mjs';
import { stageMaps } from '../tools/pack-show-maps.mjs';
import { EXIT_CODES, stopOnSignals } from '../tools/stop-on-signals.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = path.join(ROOT, 'tests/fixtures/pack-show');
const PACK_SHOW = path.join(ROOT, 'tools/pack-show.mjs');
const WAIT_MS = 20_000;

const madeFolders: string[] = [];
afterEach(() => {
    for (const dir of madeFolders.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
const madeFolder = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-safety-test-'));
    madeFolders.push(dir);
    return dir;
};

/* a made-up maps folder: a file, a folder with a file, and (when asked) a link two folders down */
function mapsWithLink(root: string) {
    const maps = path.join(root, 'maps');
    fs.mkdirSync(path.join(maps, 'a', 'b'), { recursive: true });
    fs.writeFileSync(path.join(maps, 'top.svg'), '<svg/>');
    fs.writeFileSync(path.join(maps, 'a', 'one.svg'), '<svg/>');
    const players = path.join(root, 'players-local-assets');
    fs.mkdirSync(players);
    fs.writeFileSync(path.join(players, 'theirs.svg'), '<svg/>');
    const link = path.join(maps, 'a', 'b', 'theirs');
    fs.symlinkSync(players, link);
    return { maps, players, link };
}

const MANIFEST = {
    id: 'stand-in',
    name: 'Stand-in',
    version: '1.0.0',
    games: [{ id: 'game-one' }],
};

/* a built-plugin folder, a states file and a maps folder that pass every check before the folders' */
function askedThings(root: string) {
    const plugin = path.join(root, 'plugin');
    fs.mkdirSync(plugin);
    fs.writeFileSync(path.join(plugin, 'manifest.json'), JSON.stringify(MANIFEST));
    const states = path.join(root, 'states.json');
    const state = { phase: 'in_stage', provenance: { source: 'ram', asOf: 1, frame: 0 } };
    fs.writeFileSync(
        states,
        JSON.stringify({ gameId: 'game-one', states: [{ label: 'Start', state }] }),
    );
    const maps = path.join(root, 'maps');
    fs.mkdirSync(maps);
    return { plugin, states, maps };
}

/* the command as a player's shell runs it, with `home` as the home folder */
function runCommand(args: string[], home: string) {
    const env = { ...process.env, HOME: home, USERPROFILE: home };
    return spawnSync(process.execPath, [PACK_SHOW, ...args], {
        env,
        encoding: 'utf8',
        timeout: WAIT_MS,
    });
}

const commandWith = (things: ReturnType<typeof askedThings>, out: string) => [
    '--plugin',
    things.plugin,
    '--states',
    things.states,
    '--maps',
    things.maps,
    '--tabs',
    'map',
    '--spoilers',
    'found',
    '--out',
    out,
];

describe('pack-show: no link in what it copies', () => {
    it('PACKSHOW-21: a link at any depth is found, and one folder holding none says none', () => {
        const { maps, link } = mapsWithLink(madeFolder());
        expect(linksIn(maps)).toEqual([link]);
        expect(linksIn(path.join(maps, 'a', 'one.svg'))).toEqual([]);
        expect(linksIn(path.join(maps, 'nowhere'))).toEqual([]);
        fs.unlinkSync(link);
        expect(linksIn(maps)).toEqual([]);
    });

    it('PACKSHOW-21: a folder that is itself a link is the link found', () => {
        const root = madeFolder();
        const { maps } = mapsWithLink(root);
        const asLink = path.join(root, 'maps-link');
        fs.symlinkSync(maps, asLink);
        expect(linksIn(asLink)).toEqual([asLink]);
    });

    it('PACKSHOW-21: a link is named with the flag it came from', () => {
        const { maps, link } = mapsWithLink(madeFolder());
        const [line, ...rest] = linkProblems('--maps', maps);
        expect(rest).toEqual([]);
        expect(line).toContain(`--maps: ${link} is a link`);
    });

    it('PACKSHOW-21: the maps are not copied when a link is in them, and what it led to is as it was', () => {
        const root = madeFolder();
        const { maps, players, link } = mapsWithLink(root);
        const staged = path.join(root, 'staged');
        const stage = () =>
            stageMaps({
                maps,
                assetsDir: staged,
                gameId: 'game-one',
                manifest: MANIFEST,
                builtAt: '2027-01-02T10:00:00.000Z',
            });
        expect(stage).toThrow(`${link} is a link`);
        expect(fs.existsSync(staged)).toBe(false);
        expect(fs.readdirSync(players)).toEqual(['theirs.svg']);
    });

    it('PACKSHOW-21: a record that is a link, and a folder that is a link, are refused too', () => {
        const root = madeFolder();
        const { maps } = mapsWithLink(root);
        fs.unlinkSync(path.join(maps, 'a', 'b', 'theirs'));
        const outside = path.join(root, 'outside.json');
        fs.writeFileSync(outside, '{"keep":1}');
        fs.symlinkSync(outside, path.join(maps, '.last-build.json'));
        const asLink = path.join(root, 'maps-link');
        fs.symlinkSync(maps, asLink);
        for (const given of [maps, asLink])
            expect(() =>
                stageMaps({
                    maps: given,
                    assetsDir: path.join(root, 'staged'),
                    gameId: 'game-one',
                    manifest: MANIFEST,
                }),
            ).toThrow('is a link');
        expect(fs.readFileSync(outside, 'utf8')).toBe('{"keep":1}');
    });

    it('PACKSHOW-21: the command lists a link in --maps and in --plugin with the other problems, and starts nothing', () => {
        const root = madeFolder();
        const things = askedThings(root);
        const { link: mapsLink } = mapsWithLink(root);
        fs.unlinkSync(mapsLink);
        const players = path.join(root, 'players');
        fs.mkdirSync(players);
        const inMaps = path.join(things.maps, 'theirs');
        const inPlugin = path.join(things.plugin, 'theirs');
        fs.symlinkSync(players, inMaps);
        fs.symlinkSync(players, inPlugin);
        const out = path.join(root, 'sheets');
        const run = runCommand(commandWith(things, out), madeFolder());
        expect(run.status).toBe(1);
        expect(run.stderr).toContain(`--maps: ${inMaps} is a link`);
        expect(run.stderr).toContain(`--plugin: ${inPlugin} is a link`);
        expect(fs.existsSync(out)).toBe(false);
    });
});

/* a stand-in for the daemon's bundle, in a made-up root, and where it writes what it was given */
function standInRoot(root: string) {
    fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
    fs.copyFileSync(
        path.join(FIXTURES, 'stand-in-daemon.mjs'),
        path.join(root, 'dist', 'mabel-demo.mjs'),
    );
    const plugin = path.join(root, 'plugin');
    fs.mkdirSync(plugin);
    fs.writeFileSync(path.join(plugin, 'manifest.json'), JSON.stringify({ id: 'stand-in' }));
    return { plugin, note: path.join(root, 'daemon-note.json') };
}

/* what the stand-in daemon wrote about itself */
const noteOf = (file: string) =>
    JSON.parse(fs.readFileSync(file, 'utf8')) as { pid: number; env: Record<string, string> };

const isListening = (port: number) =>
    new Promise<boolean>(resolve => {
        const client = net.connect(port, '127.0.0.1');
        client.once('connect', () => {
            client.destroy();
            resolve(true);
        });
        client.once('error', () => resolve(false));
    });

const isRunning = (pid: number) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false; /* Recovered: no such process is what was asked */
    }
};

async function until(what: string, check: () => boolean | Promise<boolean>) {
    const startedAt = Date.now();
    while (!(await check())) {
        if (Date.now() - startedAt > WAIT_MS) throw new Error(`gave up waiting for ${what}`);
        await new Promise(resolve => setTimeout(resolve, 50));
    }
}

describe('pack-show: the plugin is not copied through a link', () => {
    it('PACKSHOW-21: with refuseLinks a link in the plugin ends it before any folder is made', async () => {
        const root = madeFolder();
        const { plugin } = standInRoot(root);
        const players = path.join(root, 'players');
        fs.mkdirSync(players);
        const link = path.join(plugin, 'theirs');
        fs.symlinkSync(players, link);
        const homeDir = path.join(root, 'home');
        const start = startOpenDaemon({
            root,
            plugin: 'stand-in',
            port: await portPicker()(),
            pluginDir: plugin,
            homeDir,
            refuseLinks: true,
        });
        await expect(start).rejects.toThrow(`${link} is a link`);
        expect(fs.existsSync(homeDir)).toBe(false);
    });

    it('PACKSHOW-21: without it (the demo’s own) the same folder is copied and the daemon starts', async () => {
        const root = madeFolder();
        const { plugin, note } = standInRoot(root);
        fs.symlinkSync(root, path.join(plugin, 'theirs'));
        process.env.STAND_IN_NOTE = note;
        try {
            const demo = await startOpenDaemon({
                root,
                plugin: 'stand-in',
                port: await portPicker()(),
                pluginDir: plugin,
                homeDir: path.join(root, 'home'),
            });
            await demo.stop();
        } finally {
            delete process.env.STAND_IN_NOTE;
        }
        expect(fs.existsSync(path.join(root, 'home', 'plugins', 'stand-in', 'theirs'))).toBe(true);
    });
});

describe('pack-show: stopped when it is killed', () => {
    const asked = (name: string) => {
        const target = new EventEmitter();
        const codes: number[] = [];
        const said: string[] = [];
        const signals = stopOnSignals({
            target,
            exit: code => codes.push(code),
            say: text => said.push(text),
        });
        return { target, codes, said, signals, name };
    };
    const settled = () => new Promise(resolve => setImmediate(resolve));

    it.each(['SIGINT', 'SIGTERM', 'SIGHUP'])(
        'PACKSHOW-22: %s runs every stop, the last added first, then ends with the shell’s code',
        async signal => {
            const { target, codes, signals } = asked(signal);
            const order: string[] = [];
            signals.add(() => void order.push('home'));
            signals.add(async () => {
                await settled();
                order.push('daemon');
            });
            target.emit(signal);
            await settled();
            expect(order).toEqual(['daemon', 'home']);
            expect(codes).toEqual([EXIT_CODES[signal]]);
        },
    );

    it('PACKSHOW-22: a stop that fails is said, and the next still runs', async () => {
        const { target, codes, said, signals } = asked('x');
        const order: string[] = [];
        signals.add(() => void order.push('home'));
        signals.add(() => {
            throw new Error('daemon would not stop');
        });
        target.emit('SIGTERM');
        await settled();
        expect(order).toEqual(['home']);
        expect(said).toEqual(['a stop failed after SIGTERM: daemon would not stop']);
        expect(codes).toEqual([143]);
    });

    it('PACKSHOW-22: a second signal while the first is answered changes nothing', async () => {
        const { target, codes, signals } = asked('x');
        let ran = 0;
        signals.add(async () => {
            ran++;
            await settled();
        });
        target.emit('SIGINT');
        target.emit('SIGTERM');
        await settled();
        await settled();
        expect(ran).toBe(1);
        expect(codes).toEqual([130]);
    });

    it('PACKSHOW-22: a stop that was dropped does not run, and remove takes the handlers off', async () => {
        const { target, codes, signals } = asked('x');
        let ran = 0;
        const drop = signals.add(() => void ran++);
        drop();
        target.emit('SIGHUP');
        await settled();
        expect(ran).toBe(0);
        expect(codes).toEqual([129]);
        signals.remove();
        expect(['SIGINT', 'SIGTERM', 'SIGHUP'].map(name => target.listenerCount(name))).toEqual([
            0, 0, 0,
        ]);
    });

    it('PACKSHOW-22: its own temporary home is removed by a signal or by release, and a --data folder never', async () => {
        const tmp = madeFolder();
        const data = path.join(madeFolder(), 'given');
        fs.mkdirSync(data);
        const { target, signals } = asked('x');
        const made = makeHome({ data: undefined, signals, tmp });
        expect(fs.existsSync(made.home)).toBe(true);
        const given = makeHome({ data, signals, tmp });
        expect(given.home).toBe(data);
        target.emit('SIGTERM');
        await settled();
        expect(fs.existsSync(made.home)).toBe(false);
        expect(fs.existsSync(data)).toBe(true);
        const { signals: later } = asked('y');
        const released = makeHome({ data: undefined, signals: later, tmp });
        released.release();
        expect(fs.existsSync(released.home)).toBe(false);
        makeHome({ data, signals: later, tmp }).release();
        expect(fs.existsSync(data)).toBe(true);
    });

    it('PACKSHOW-22: a tool killed with SIGTERM leaves no daemon, no port and no temporary home', async () => {
        const root = madeFolder();
        const { plugin, note } = standInRoot(root);
        const port = await portPicker()();
        const tool = spawn(
            process.execPath,
            [path.join(FIXTURES, 'stand-in-tool.mjs'), root, plugin, String(port)],
            { env: { ...process.env, STAND_IN_NOTE: note }, stdio: ['ignore', 'pipe', 'inherit'] },
        );
        let said = '';
        tool.stdout.on('data', text => (said += String(text)));
        const ended = new Promise<number | null>(resolve => tool.once('exit', resolve));
        try {
            await until('the stand-in tool to be ready', () => said.includes('ready '));
            const home = said.trim().split('\n').at(-1)?.slice('ready '.length) ?? '';
            const { pid } = noteOf(note);
            expect(fs.existsSync(home)).toBe(true);
            expect(isRunning(pid)).toBe(true);
            expect(await isListening(port)).toBe(true);
            tool.kill('SIGTERM');
            expect(await ended).toBe(EXIT_CODES.SIGTERM);
            await until('the daemon to be gone', () => !isRunning(pid));
            expect(fs.existsSync(home)).toBe(false);
            expect(await isListening(port)).toBe(false);
        } finally {
            if (tool.exitCode === null) tool.kill('SIGKILL');
        }
    });
});

describe('pack-show: the daemon’s own environment, as it was given', () => {
    it('PACKSHOW-26: a stand-in daemon started as the command starts it holds none of the caller’s MABEL_ or XDG_ settings', async () => {
        const root = madeFolder();
        const { plugin, note } = standInRoot(root);
        const home = path.join(root, 'home');
        const callers = {
            MABEL_PLAYERS_PROBE: 'players-value',
            XDG_DATA_HOME: '/players/data',
            STAND_IN_NOTE: note,
        };
        const before = { ...process.env };
        Object.assign(process.env, callers);
        try {
            const demo = await startOpenDaemon({
                root,
                plugin: 'stand-in',
                port: await portPicker()(),
                pluginDir: plugin,
                homeDir: home,
            });
            await demo.stop();
        } finally {
            for (const key of Object.keys(callers)) {
                if (before[key] === undefined) delete process.env[key];
                else process.env[key] = before[key];
            }
        }
        const { env } = noteOf(note);
        expect(env.MABEL_PLAYERS_PROBE).toBeUndefined();
        expect(env.XDG_DATA_HOME).toBe(`${home}/.local/share`);
        for (const key of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'MABEL_LOCAL_ASSETS_DIR'])
            expect(env[key], key).toMatch(new RegExp(`^${home}(/|$)`));
        for (const key of Object.keys(env).filter(name => /^(MABEL|XDG)_/.test(name)))
            expect(env[key], key).not.toContain('/players/');
    });
});

describe('pack-show: the command as a whole', () => {
    it('PACKSHOW-25: --out in the player’s config folder ends with exit 1, names it, and writes nothing', () => {
        const root = madeFolder();
        const things = askedThings(root);
        const home = madeFolder();
        const out = path.join(home, '.config', 'mabel');
        const run = runCommand(commandWith(things, out), home);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('--out:');
        expect(run.stderr).toContain(`${out} is the player’s own folder`);
        expect(fs.existsSync(out)).toBe(false);
    });

    it('PACKSHOW-24: the usage text says the sheets are made from the player’s game files', () => {
        const run = runCommand([], madeFolder());
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('game files');
    });

    it('PACKSHOW-24: --out in a git work tree that does not ignore it ends with exit 1', () => {
        const root = madeFolder();
        const things = askedThings(root);
        spawnSync('git', ['init', '-q', root]);
        const out = path.join(root, 'sheets');
        const run = runCommand(commandWith(things, out), madeFolder());
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('inside a git work tree');
        expect(fs.existsSync(out)).toBe(false);
    });
});

describe('pack-show: --out and git', () => {
    const files = ['/repo/sheets/game-phone-found.png', '/repo/sheets/game-ipad-found.png'];
    const there = () => true;
    const runWith = (answers: Record<string, { status: number | null; stdout: string }>) => {
        const asked: { args: string[]; cwd: string }[] = [];
        const run = (args: string[], cwd: string) => {
            asked.push({ args, cwd });
            const key = args[0] === 'check-ignore' ? `${args[0]} ${args.at(-1)}` : args[0];
            return answers[key] ?? { status: 1, stdout: '' };
        };
        return { run, asked };
    };
    const INSIDE = { status: 0, stdout: 'true\nfalse\n' };

    it('PACKSHOW-24: outside any work tree, or with no git, nothing is said', () => {
        for (const answer of [
            { status: 128, stdout: '' },
            { status: null, stdout: '' },
        ]) {
            const { run } = runWith({ 'rev-parse': answer });
            const problem = outGitProblem({ out: '/repo/sheets', files, run, exists: there });
            expect(problem).toBeUndefined();
        }
    });

    it('PACKSHOW-24: in a work tree with every sheet ignored, nothing is said', () => {
        const { run } = runWith({
            'rev-parse': INSIDE,
            [`check-ignore ${files[0]}`]: { status: 0, stdout: '' },
            [`check-ignore ${files[1]}`]: { status: 0, stdout: '' },
        });
        expect(outGitProblem({ out: '/repo/sheets', files, run, exists: there })).toBeUndefined();
    });

    it('PACKSHOW-24: in a work tree with one sheet not ignored, that sheet is named', () => {
        const { run } = runWith({
            'rev-parse': INSIDE,
            [`check-ignore ${files[0]}`]: { status: 0, stdout: '' },
            [`check-ignore ${files[1]}`]: { status: 1, stdout: '' },
        });
        const problem = outGitProblem({ out: '/repo/sheets', files, run, exists: there });
        expect(problem).toContain('/repo/sheets is inside a git work tree');
        expect(problem).toContain(files[1]);
        expect(problem).not.toContain(files[0]);
    });

    it('PACKSHOW-24: git is asked from the nearest folder that is there', () => {
        const { run, asked } = runWith({ 'rev-parse': { status: 128, stdout: '' } });
        const exists = (folder: string) => folder === '/repo';
        outGitProblem({ out: '/repo/a/b/sheets', files, run, exists });
        expect(asked.map(question => question.cwd)).toEqual(['/repo']);
    });

    it('PACKSHOW-24: inside git’s own folder is refused whatever it ignores', () => {
        const { run } = runWith({ 'rev-parse': { status: 0, stdout: 'false\ntrue\n' } });
        const problem = outGitProblem({ out: '/repo/.git/x', files, run, exists: there });
        expect(problem).toContain('inside a git folder');
    });

    it('PACKSHOW-24: with a real repo, a folder its .gitignore names is allowed and another is not', () => {
        const repo = madeFolder();
        spawnSync('git', ['init', '-q', repo]);
        fs.writeFileSync(path.join(repo, '.gitignore'), 'sheets/\n');
        const run = (args: string[], cwd: string) => {
            const done = spawnSync('git', args, { cwd, encoding: 'utf8' });
            return { status: done.status, stdout: done.stdout };
        };
        const ask = (name: string) => {
            const out = path.join(repo, name);
            const sheets = [path.join(out, 'game-phone-found.png')];
            return outGitProblem({ out, files: sheets, run, exists: fs.existsSync });
        };
        expect(ask('sheets')).toBeUndefined();
        expect(ask('other')).toContain('git does not ignore');
    });
});
