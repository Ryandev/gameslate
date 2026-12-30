#!/usr/bin/env node
/*
 * Moves the gaming PC's GameSlate to Mabel's names, once: the service, the folders, the commands
 * Steam's shortcuts run, the games' start scripts and the entry in Steam. Temporary: it goes with
 * the last old name. Nothing is deleted: what is replaced is kept in `~/.local/share/move-to-mabel`.
 * Steam's own files are never written, and its config.vdf never opened.
 *
 * It runs on the PC, under the check runner's Node (GameSlate's own sits in a folder it moves):
 *
 *     scp tools/move-pc-to-mabel.mjs tools/move-pc-parts.mjs "${PC}:.cache/"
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
import {
    ASIDE,
    asideOf,
    copiedStep,
    DISK,
    FOLDERS,
    linkedStep,
    mabel,
    movedStep,
    pcAt,
    RECORD,
    rewrittenStep,
    UNFINISHED,
} from './move-pc-parts.mjs';
export { ASIDE, DISK, FOLDERS };

export const COMMANDS = [
    'gameslate',
    ...['n64', 'ps1', 'ps3', 'ngc', 'dreamcast', 'xbox360'].map(c => `${c}-gameslate`),
];
/* the test emulators' profiles: their settings name this folder in full, so a link stays there */
export const TEST_FOLDER = '.local/share/gameslate-dev';
export const START_SCRIPTS = [
    'Games/PerfectDark/pd.pal.x86_64',
    'Games/ShipOfHarkinan/soh.appimage',
    'Games/2Ship2Harkinan/2ship.appimage',
    'Games/TimeSplitters2/launch-ts2.sh',
];
const BIN = '.local/bin';
/* what a deploy writes over under the name it has: a copy is kept for the way back */
const BUILD = {
    ...Object.fromEntries(
        ['web', 'plugins', 'quickjs.wasm', 'webp_enc.wasm', 'webp_enc.LICENSE'].map(n => [
            n,
            `${FOLDERS[1]}/${n}`,
        ]),
    ),
    ...Object.fromEntries(
        ['game', 'shortcuts.mjs', 'steam-entry', 'steam-entry.mjs', 'reset-pairing'].map(n => [
            `gs-${n}`,
            `${BIN}/gs-${n}`,
        ]),
    ),
};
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
                if (is === 'inactive' || is === 'failed') return 'after';
                return `${unit} is ${is} → wait until it runs or has stopped, then run this again`;
            },
            ready: `start it (systemctl --user start ${unit})`,
            go: () => pc.systemctl(['stop', unit]),
            back: again('start'),
        },
        {
            what: 'no longer start it with the PC',
            state: () => (pc.isThere(`${STARTED}/${unit}`) ? 'before' : 'after'),
            ready: `switch it on (systemctl --user enable ${unit})`,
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
 * for them are in a file of their own, there only once one is named: whether it was is settled when
 * the move begins, or a second run would take the names typed since for the old ones. */
const NAMES = 'device-names.json';
const hasNames = pc =>
    pc.isThere(RECORD)
        ? JSON.parse(pc.read(RECORD)).hadNames === true
        : pc.isThere(`${pc.settings()}/${NAMES}`);
function pairingSteps(pc) {
    const now = name => `${pc.settings()}/${name}`;
    const kept = name => `${now(name)}.before-mabel`;
    return ['pairing.json', ...(hasNames(pc) ? [NAMES] : [])].map(name => ({
        what: `set the paired devices aside (${name}.before-mabel): all pair again, and the first to open Mabel is the main one`,
        /* a new list beside the kept one is Mabel's own, made since */
        state: () => {
            if (pc.isThere(kept(name))) return 'after';
            if (pc.isThere(now(name))) return 'before';
            return `there is no ${name} → pair a device with GameSlate, then run this again`;
        },
        go: () => pc.move(now(name), kept(name)),
        back: () => {
            if (pc.isThere(now(name))) pc.move(now(name), pc.freeName(`${now(name)}.from-mabel-`));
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
            fresh: "run GameSlate's install again, which writes it",
            kept: `if a game update put a new game there, name that ${path.basename(file)}.bin; copy ~/${asideOf(file)} there`,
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
            fresh: `run ~/${BIN}/gs-steam-entry shortcut add`,
            kept: `copy ~/${asideOf(entry.file)} there`,
            mayGo: true,
            make: make(entry),
            done: isOut,
        }),
    );
}

const stepsFor = pc => [
    ...serviceSteps(pc),
    /* before the folders move, so that on the way back they are in place when it is put back */
    copiedStep(pc, {
        what: `keep a copy of GameSlate's build in ~/${ASIDE}`,
        files: BUILD,
        needs: ['web', 'plugins'],
    }),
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
            .filter(f => !f.startsWith(UNFINISHED) && !/-\d+(\.json)?$/.test(f)),
    ].map(f => `~/${f} is already there → move it away, then run this again`);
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
        .flatMap(f =>
            strays(text(f)).map(
                n =>
                    `~/${f} names ${n}, which no link covers → take that shortcut out, or point it at a command`,
            ),
        );
    const own = `${UNITS}/gameslate.service.d`;
    if (pc.isThere(own))
        stops.push(
            `~/${own} has more settings of the service, which this leaves → move it to ~/${mabel(own)} by hand (old folders in its files, and GAMESLATE_ settings become MABEL_ ones; move it back after a --back), then run this again`,
        );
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

/** Why the run can't start, one line each with what to do; empty when it can. */
function problemsOf(pc, { steps, stands, begun, back, stops }) {
    if (back && !begun) return [`there is no move to undo (~/${RECORD})`];
    const odd = steps.flatMap(({ what, skips, ready = 'put it back as it was' }, i) => {
        const is = stands[i];
        if (is === 'before' || (is === 'after' && begun) || (back && skips)) return [];
        const why = is === 'after' ? `it is so already → ${ready}, then run this again` : is;
        return [`${what}: ${why}`];
    });
    return back ? odd : [...odd, ...stops, ...(begun ? [] : inTheWay(pc))];
}

const isOdd = state => state !== 'before' && state !== 'after';

function printSteps({ steps, stands, begun, back, say }) {
    const [due, would] = back ? ['after', 'would undo'] : ['before', 'would'];
    const wordFor = (stand, skips) => {
        if (stand === due) return would;
        if (isOdd(stand)) return back && skips ? 'would leave as it is' : 'STOPS';
        return begun ? 'done already' : 'STOPS';
    };
    const lines = steps.map(({ what, skips }, i) => `${wordFor(stands[i], skips)}: ${what}`);
    for (const line of back ? lines.reverse() : lines) say(line);
}

function goBack(pc, { steps, say }) {
    setDeployAside(pc, say);
    for (const s of [...steps].reverse()) {
        const is = s.state();
        if (is === 'before') continue;
        if (isOdd(is) && s.skips) {
            say(`left as it is: ${is}${s.skips.leave()}`);
            continue;
        }
        s.back();
        say(`undone: ${s.what}`);
    }
    pc.move(RECORD, pc.freeName(`${ASIDE}/undone-`, '.json'));
    say('GameSlate is back, with the build and the paired devices it had.');
}

function goOn(pc, { steps, begun, say }) {
    if (!begun) {
        const record = { startedAt: new Date().toISOString(), hadNames: hasNames(pc) };
        pc.disk.mkdir(pc.abs(ASIDE));
        pc.put(RECORD, `${JSON.stringify(record)}\n`, 0o600);
    }
    for (const s of steps) {
        if (s.state() === 'after' && !s.isPartway?.()) continue;
        s.go();
        say(`done: ${s.what}`);
    }
}

/* the first screen to open Mabel claims it (docs/specs/pairing.md), so nothing else may be first */
const MOVED = [
    'Moved. Now deploy Mabel.',
    'The first screen to open it becomes the main one. So until the iPad has opened it, open it',
    'nowhere else: no UI check, no `yarn pc`, no Mabel in Steam. Then `mabel pairing list` should',
    'show the iPad alone, as the main one; if not, `mabel pairing reset` starts over.',
    'After that, run `yarn runner:setup`.',
];

/* what a run stopped by a full disk, say, leaves, and the way on */
function stoppedText(pc, e) {
    const why = e instanceof Error ? e.message : String(e);
    if (!pc.isThere(RECORD)) return `${why}\nNothing was moved.`;
    return `${why}\nStopped half-way: the PC is half-moved and GameSlate is off. Once that is put right, run this again with --go to finish the move, or with --back to undo it.`;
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
        ...(await games()).map(g => `a game is running: ${g} → quit it, then run this again`),
        ...problemsOf(pc, { ...run, stops }),
    ];
    if (problems.length)
        throw new Error(`nothing changed:\n${problems.map(p => `  ${p}`).join('\n')}`);
    try {
        if (!print) (back ? goBack : goOn)(pc, run);
    } catch (e) {
        throw new Error(stoppedText(pc, e), { cause: e });
    }
    if (back) return;
    for (const note of notes) say(note);
    if (go) for (const line of MOVED) say(line);
}

/* the check runner's own rule for what is a game, as `gs-game running` asks it (gaming-pc.md) */
export async function runningGames(home) {
    const lib = ['gameslate-runner', 'mabel-runner']
        .map(d => path.join(home, d, 'lib/remote-check-games.mjs'))
        .find(f => fs.existsSync(f));
    if (!lib)
        throw new Error(
            "nothing changed: the check runner isn't here, so nothing can tell whether a game runs → run `yarn runner:setup`, then this again",
        );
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
