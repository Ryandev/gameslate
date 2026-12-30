#!/usr/bin/env node
/*
 * Moves the gaming PC's GameSlate to Mabel's names, once: the service, the folders, the commands
 * Steam's shortcuts run, the games' start scripts and the entry in Steam. Temporary: it goes with
 * the last old name. Nothing is deleted: what is replaced is kept in `~/.local/share/move-to-mabel`.
 * Steam's own files are never written, and its config.vdf never opened.
 *
 * It runs on the PC, under the check runner's Node (GameSlate's own sits in a folder it moves):
 *
 *     scp tools/move-pc-to-mabel.mjs "${PC}:.cache/"
 *     ssh "$PC" 'gameslate-runner/node/bin/node .cache/move-pc-to-mabel.mjs [--go | --back]'
 *
 * With no word it only prints each step. `--go` does them, and goes on where a stopped run left
 * off. `--back` undoes them, before or after the deploy that follows (`--back --dry-run` prints
 * them). Each run looks at every step first, and changes nothing when one isn't as it expects.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const COMMANDS = [
    'gameslate',
    ...['n64', 'ps1', 'ps3', 'ngc', 'dreamcast', 'xbox360'].map(c => `${c}-gameslate`),
];
/* the settings, the data (maps and added plugins with it), the cache */
export const FOLDERS = ['.config/gameslate', '.local/share/gameslate', '.cache/gameslate'];
/* the test emulators' profiles: their settings name this folder in full, so a link stays there */
export const TEST_FOLDER = '.local/share/gameslate-dev';
export const START_SCRIPTS = [
    'Games/PerfectDark/pd.pal.x86_64',
    'Games/ShipOfHarkinan/soh.appimage',
    'Games/2Ship2Harkinan/2ship.appimage',
    'Games/TimeSplitters2/launch-ts2.sh',
];
/* what is replaced is kept here, with the record a stopped run goes on from */
export const ASIDE = '.local/share/move-to-mabel';
const RECORD = `${ASIDE}/record.json`;
const UNFINISHED = `${ASIDE}/unfinished`;

const BIN = '.local/bin';
const UNITS = '.config/systemd/user';
const STARTED = `${UNITS}/default.target.wants`;
const SHORTCUTS = '.local/share/chimera/shortcuts';
const OLD_ENTRY = `${SHORTCUTS}/chimera.gameslate-app.yaml`;
const NEW_ENTRY = `${SHORTCUTS}/chimera.mabel-app.yaml`;
const RESET_ENTRY = `${SHORTCUTS}/chimera.gameslate.yaml`;
const ENTRIES = [
    { file: OLD_ENTRY, name: 'GameSlate', command: 'gs-steam-entry' },
    { file: RESET_ENTRY, name: 'Reset GameSlate pairing', command: 'gs-reset-pairing' },
];

const mabel = text =>
    text
        .replaceAll('gameslate', 'mabel')
        .replaceAll('GAMESLATE', 'MABEL')
        .replaceAll('GameSlate', 'Mabel');

/** What changes the disk; the tests' stand-in stops at the nth of these. */
export const DISK = {
    mkdir: dir => fs.mkdirSync(dir, { recursive: true, mode: 0o700 }),
    rename: (from, to) => fs.renameSync(from, to),
    link: (to, at) => fs.symlinkSync(to, at),
    unlink: at => fs.unlinkSync(at),
    write: (file, text, mode) => {
        fs.writeFileSync(file, text);
        /* the mode as given, whatever the umask */
        fs.chmodSync(file, mode);
    },
};

/* the home folder as the steps see it: files by their path under it, and the disk's changes */
function pcAt({ home, disk, systemctl }) {
    const abs = file => path.join(home, file);
    const statOf = file => fs.lstatSync(abs(file), { throwIfNoEntry: false });
    const isThere = file => statOf(file) !== undefined;
    const move = (from, to) => disk.rename(abs(from), abs(to));
    /* a name beside `file`'s that nothing has yet */
    const freeName = (file, end = '') => {
        let n = 1;
        while (isThere(`${file}${n}${end}`)) n++;
        return `${file}${n}${end}`;
    };
    const plain = { home, disk, systemctl, abs, statOf, isThere, move, freeName };
    return {
        ...plain,
        linkAt: file => (statOf(file)?.isSymbolicLink() ? fs.readlinkSync(abs(file)) : null),
        read: file => fs.readFileSync(abs(file), 'utf8'),
        /* whole or not at all: written apart, then moved into place */
        put: (file, text, mode) => {
            disk.write(abs(UNFINISHED), text, mode);
            move(UNFINISHED, file);
        },
        /* the settings folder, wherever it is by now */
        settings: () => (isThere(mabel(FOLDERS[0])) ? mabel(FOLDERS[0]) : FOLDERS[0]),
    };
}

const asideOf = file => `${ASIDE}/${path.basename(file)}`;

/*
 * A step says what it is, does it and undoes it. Its state is read from the disk each time, so a
 * stopped run needs no notes: 'before', 'after', or else why it is neither.
 */

/* `link`: once moved, a link saying this may stand where it was */
function movedStep(pc, { what, from, to, link = null }) {
    return {
        what,
        state: () => {
            const old = pc.isThere(from) && (link === null || pc.linkAt(from) !== link);
            if (old && pc.linkAt(from) !== null) return `~/${from} is a link`;
            if (old && pc.isThere(to)) return `~/${from} and ~/${to} are both there`;
            if (!old && !pc.isThere(to)) return `~/${from} isn't there`;
            return old ? 'before' : 'after';
        },
        go: () => pc.move(from, to),
        back: () => pc.move(to, from),
    };
}

function linkedStep(pc, { what, at, to }) {
    return {
        what,
        state: () => {
            const link = pc.linkAt(at);
            if (link === to) return 'after';
            /* nothing, or the file itself, before the step above moves it */
            return link === null ? 'before' : `~/${at} is a link to something else`;
        },
        go: () => pc.disk.link(to, pc.abs(at)),
        back: () => pc.disk.unlink(pc.abs(at)),
    };
}

/* `make` gives the new text or throws why it can't; `done` knows it when it sees it */
function rewrittenStep(pc, { what, file, make, done }) {
    const aside = asideOf(file);
    return {
        what,
        state: () => {
            if (!pc.statOf(file)?.isFile()) return `~/${file} isn't there, or isn't a file`;
            const text = pc.read(file);
            const kept = pc.isThere(aside) ? pc.read(aside) : null;
            if (kept !== null && text !== kept)
                return done(text, kept) ? 'after' : `~/${file} is neither the old one nor ours`;
            try {
                make(text);
                return 'before';
            } catch (e) {
                /* Recovered: the reason is the state, and stops the run before anything changes */
                return `~/${file} ${e.message}`;
            }
        },
        go: () => {
            const mode = pc.statOf(file).mode & 0o777;
            const text = pc.read(file);
            if (!pc.isThere(aside)) pc.put(aside, text, mode);
            pc.put(file, make(text), mode);
        },
        back: () => pc.move(aside, file),
    };
}

function serviceSteps(pc) {
    const unit = 'gameslate.service';
    /* the file is back by then, and systemd hasn't read it yet */
    const again = verb => () => {
        pc.systemctl(['daemon-reload']);
        pc.systemctl([verb, unit]);
    };
    return [
        {
            what: `stop ${unit}`,
            state: () => {
                const is = pc.systemctl(['show', '-p', 'ActiveState', '--value', unit]);
                if (is === 'active') return 'before';
                return is === 'inactive' || is === 'failed' ? 'after' : `${unit} is ${is}`;
            },
            go: () => pc.systemctl(['stop', unit]),
            back: again('start'),
        },
        {
            what: 'no longer start it with the PC',
            state: () => (pc.isThere(`${STARTED}/${unit}`) ? 'before' : 'after'),
            go: () => pc.systemctl(['disable', unit]),
            back: again('enable'),
        },
        movedStep(pc, {
            what: `keep its file in ~/${ASIDE}`,
            from: `${UNITS}/${unit}`,
            to: asideOf(unit),
        }),
    ];
}

function folderSteps(pc) {
    const link = path.basename(mabel(TEST_FOLDER));
    const becomes = (from, more = {}) =>
        movedStep(pc, {
            what: `~/${from} becomes ~/${mabel(from)}`,
            from,
            to: mabel(from),
            ...more,
        });
    return [
        ...FOLDERS.map(f => becomes(f)),
        becomes(TEST_FOLDER, { link }),
        linkedStep(pc, { what: 'leave a link by its old name', at: TEST_FOLDER, to: link }),
    ];
}

/* The paired devices, set aside in the settings folder, which no plugin may read. The names typed
 * for them are in a file of their own, there only once one is named. */
function pairingSteps(pc) {
    const now = name => `${pc.settings()}/${name}`;
    const kept = name => `${now(name)}.before-mabel`;
    return ['pairing.json', 'device-names.json']
        .filter((name, i) => i === 0 || pc.isThere(now(name)) || pc.isThere(kept(name)))
        .map(name => ({
            what: `set the paired devices aside (${name}.before-mabel): each pairs once more`,
            /* a new list beside the kept one is Mabel's own, made since */
            state: () => {
                if (pc.isThere(kept(name))) return 'after';
                return pc.isThere(now(name)) ? 'before' : `there is no ${name}`;
            },
            go: () => pc.move(now(name), kept(name)),
            back: () => {
                if (pc.isThere(now(name)))
                    pc.move(now(name), pc.freeName(`${now(name)}.from-mabel-`));
                pc.move(kept(name), now(name));
            },
        }));
}

const commandSteps = pc =>
    COMMANDS.flatMap(c => [
        movedStep(pc, {
            what: `keep the command ${c} in ~/${ASIDE}`,
            from: `${BIN}/${c}`,
            to: asideOf(c),
            link: mabel(c),
        }),
        linkedStep(pc, {
            what: `leave a link from ${c} to ${mabel(c)}`,
            at: `${BIN}/${c}`,
            to: mabel(c),
        }),
    ]);

function newStartScript(text) {
    if (!text.includes('GAMESLATE_WRAPPED') || !text.includes('.local/bin/gameslate'))
        throw new Error("isn't a start script GameSlate wrote");
    const now = mabel(text);
    if (/gameslate/i.test(now)) throw new Error('names GameSlate in a way this cannot change');
    return now;
}
const startScriptSteps = pc =>
    START_SCRIPTS.map(file =>
        rewrittenStep(pc, {
            what: `~/${file} starts its game through mabel`,
            file,
            make: newStartScript,
            done: (now, kept) => now === newStartScript(kept),
        }),
    );

/* an entry in Steam, by the file ChimeraOS keeps for it: it empties one it has taken out */
const isOut = text => /^ *deleted: true$/m.test(text) || !text.includes('cmd:');
/* as deploy/gs-steam-entry writes one that is to go: ChimeraOS knows it by its command and name */
const goneEntry = (pc, { name, command }) =>
    `- name: ${name}\n  cmd: '"${pc.abs(`${BIN}/${command}`)}"'\n  dir: '${pc.home}'\n` +
    '  hidden: false\n  deleted: true\n';

function entrySteps(pc) {
    const make = entry => text => {
        const says = (key, value) =>
            new RegExp(`^[- ] ${key}: ['"]*${value}['"]*$`, 'm').test(text);
        if (/['"\n]/.test(pc.home)) throw new Error('has a home folder with a quote in it');
        if (!says('name', entry.name) || !says('cmd', pc.abs(`${BIN}/${entry.command}`)))
            throw new Error(`isn't the entry "${entry.name}" as GameSlate wrote it`);
        return goneEntry(pc, entry);
    };
    /* the "Reset" entry went when the app's own came, so it is most likely out already */
    const isDue = ({ file }) =>
        file === OLD_ENTRY ||
        pc.isThere(asideOf(file)) ||
        (pc.isThere(file) && !isOut(pc.read(file)));
    return ENTRIES.filter(isDue).map(entry =>
        rewrittenStep(pc, {
            what: `take "${entry.name}" out of Steam at its next start`,
            file: entry.file,
            make: make(entry),
            done: isOut,
        }),
    );
}

const stepsFor = pc => [
    ...serviceSteps(pc),
    ...folderSteps(pc),
    ...pairingSteps(pc),
    ...commandSteps(pc),
    ...startScriptSteps(pc),
    ...entrySteps(pc),
    /* the deploy starts mabel.service but doesn't switch it on */
    linkedStep(pc, {
        what: 'start mabel.service with the PC, once the deploy has put it there',
        at: `${STARTED}/mabel.service`,
        to: pc.abs(`${UNITS}/mabel.service`),
    }),
];

/* what only a deploy of Mabel puts there */
const DEPLOYED = [`${UNITS}/mabel.service`, ...COMMANDS.map(c => `${BIN}/${mabel(c)}`)];
const mabelShows = pc => pc.isThere(NEW_ENTRY) && !isOut(pc.read(NEW_ENTRY));

/** What stops a first run: a new name taken, or something in the folder for kept things. */
function inTheWay(pc) {
    const kept = pc.isThere(ASIDE) ? fs.readdirSync(pc.abs(ASIDE)) : [];
    return [
        ...DEPLOYED.filter(pc.isThere),
        ...(mabelShows(pc) ? [NEW_ENTRY] : []),
        /* an undone move leaves numbered things, which are in nobody's way */
        ...kept
            .map(n => `${ASIDE}/${n}`)
            .filter(f => f !== UNFINISHED && !/-\d+(\.json)?$/.test(f)),
    ].map(f => `~/${f} is already there`);
}

/* a deploy since the move: its service would hold the port, and its files the names */
function setDeployAside(pc, say) {
    for (const file of DEPLOYED.filter(pc.isThere)) {
        if (file.endsWith('.service')) pc.systemctl(['stop', 'mabel.service']);
        pc.move(file, pc.freeName(`${asideOf(file)}.from-mabel-`));
        say(`set aside ~/${file}`);
    }
    if (mabelShows(pc)) {
        pc.put(NEW_ENTRY, goneEntry(pc, { name: 'Mabel', command: 'gs-steam-entry' }), 0o600);
        say('take "Mabel" out of Steam at its next start');
    }
}

/* the names in `text` that aren't one of the linked commands: what a link wouldn't help */
const strays = text =>
    [...new Set(text.match(/[\w~$/.-]*gameslate[\w/.-]*/gi) ?? [])].filter(
        n => !COMMANDS.some(c => n.endsWith(`${BIN}/${c}`)),
    );

/** Where else the old name is: shortcuts no link covers (`stops`), and what is left alone (`notes`). */
function otherPlaces(pc) {
    const list = dir =>
        pc.isThere(dir) ? fs.readdirSync(pc.abs(dir)).map(n => `${dir}/${n}`) : [];
    const text = file => {
        const stat = pc.statOf(file);
        return stat.isFile() && stat.size < 1 << 20 ? fs.readFileSync(pc.abs(file), 'latin1') : '';
    };
    const stops = list(SHORTCUTS)
        .filter(f => f.endsWith('.yaml') && !ENTRIES.some(e => e.file === f) && f !== NEW_ENTRY)
        .flatMap(f => strays(text(f)).map(n => `~/${f} names ${n}, which no link covers`));
    const units = list(UNITS).filter(
        f => f.endsWith('.service') && !/\/(gameslate|mabel)\.service$/.test(f),
    );
    const scripts = list('Games')
        .filter(d => pc.statOf(d).isDirectory())
        .flatMap(list)
        .filter(f => !START_SCRIPTS.includes(f) && text(f).startsWith('#!'));
    const notes = [...units, ...scripts]
        .filter(f => /gameslate/i.test(text(f)))
        .map(f => `note: ~/${f} names GameSlate too, and is left alone: look at it`);
    return { stops, notes };
}

/** Why the run can't start, one line each; empty when it can. */
function problemsOf(pc, { steps, stands, begun, back, stops }) {
    const odd = steps.flatMap(({ what }, i) => {
        const is = stands[i];
        if (is === 'before' || (is === 'after' && begun)) return [];
        return [`${what}: ${is === 'after' ? "it isn't there to change" : is}`];
    });
    if (back) return begun ? odd : [`there is no move to undo (~/${RECORD})`];
    return [...odd, ...stops, ...(begun ? [] : inTheWay(pc))];
}

function printSteps({ steps, stands, begun, back, say }) {
    const [due, would] = back ? ['after', 'would undo'] : ['before', 'would'];
    const lines = steps.map(({ what }, i) => {
        const done = begun && ['before', 'after'].includes(stands[i]);
        return `${stands[i] === due ? would : done ? 'done already' : 'STOPS'}: ${what}`;
    });
    for (const line of back ? lines.reverse() : lines) say(line);
}

function goBack(pc, { steps, say }) {
    setDeployAside(pc, say);
    for (const s of [...steps].reverse()) {
        if (s.state() === 'before') continue;
        s.back();
        say(`undone: ${s.what}`);
    }
    pc.move(RECORD, pc.freeName(`${ASIDE}/undone-`, '.json'));
    say(
        'GameSlate is back. If Mabel was deployed since the move, deploy the last GameSlate build.',
    );
}

function goOn(pc, { steps, begun, say }) {
    if (!begun) {
        pc.disk.mkdir(pc.abs(ASIDE));
        pc.put(RECORD, `${JSON.stringify({ startedAt: new Date().toISOString() })}\n`, 0o600);
    }
    for (const s of steps) {
        if (s.state() === 'after') continue;
        s.go();
        say(`done: ${s.what}`);
    }
}

/**
 * Prints the steps (no `go`, or `dryRun`), does them or undoes them; throws, with nothing changed,
 * when one isn't as expected. `games()` gives what is running, `systemctl(args)` runs it for the
 * user and gives its answer.
 */
export async function movePc({ games, say, go, back, dryRun, disk = DISK, ...where }) {
    const pc = pcAt({ ...where, disk });
    const steps = stepsFor(pc);
    const { stops, notes } = otherPlaces(pc);
    const run = { steps, back, say, begun: pc.isThere(RECORD), stands: steps.map(s => s.state()) };
    const print = dryRun || !(go || back);
    if (print) printSteps(run);
    const problems = [
        ...(await games()).map(g => `a game is running: ${g}`),
        ...problemsOf(pc, { ...run, stops }),
    ];
    if (problems.length)
        throw new Error(`nothing changed:\n${problems.map(p => `  ${p}`).join('\n')}`);
    if (!print) (back ? goBack : goOn)(pc, run);
    if (back) return;
    for (const note of notes) say(note);
    if (go) say('Moved. Now deploy Mabel, then run `yarn runner:setup`.');
}

/* the check runner's own rule for what is a game, as `gs-game running` asks it (gaming-pc.md) */
async function runningGames(home) {
    const lib = ['gameslate-runner', 'mabel-runner']
        .map(d => path.join(home, d, 'lib/remote-check-games.mjs'))
        .find(f => fs.existsSync(f));
    if (!lib) return ["the check runner isn't here, so nothing can tell"];
    const g = await import(pathToFileURL(lib).href);
    const all = g.listProcesses();
    const ours = new Set(g.runnerPids(all, home));
    const records = ['gameslate', 'mabel'].flatMap(n =>
        g.readHeadlessRecords(path.join(home, '.cache', n, 'headless')),
    );
    const { player, headless } = g.classifyGames(all, ours, records);
    return [player, headless].filter(Boolean);
}

async function main(argv) {
    const known = ['--go', '--back', '--dry-run'];
    const [go, back, dryRun] = known.map(k => argv.includes(k));
    if (argv.some(a => !known.includes(a)) || (go && (back || dryRun)))
        throw new Error('usage: move-pc-to-mabel.mjs [--go | --back [--dry-run]]');
    const home = os.homedir();
    const how = { home, go, back, dryRun };
    await movePc({
        ...how,
        games: () => runningGames(home),
        systemctl: args =>
            execFileSync('systemctl', ['--user', ...args], { encoding: 'utf8' }).trim(),
        say: line => console.log(line),
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        await main(process.argv.slice(2));
    } catch (e) {
        /* the reason is the output, not a stack */
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
    }
}
