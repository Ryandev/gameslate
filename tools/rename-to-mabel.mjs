#!/usr/bin/env node
/*
 * Renames the project from GameSlate to Mabel in a checkout, this repo's or a plugin repo's: what
 * files say and what they are called. One table (RULES) holds every old shape and its new one, and
 * a place none of them knows stops the run, naming the file and line, with nothing written.
 *
 *     node tools/rename-to-mabel.mjs [--dry-run | --finish] [<repo folder>]
 *
 * It refuses a checkout with anything not committed, and never moves a file over another. A run that
 * was stopped half-way leaves such a checkout: `--finish` goes on from there. After a run, do
 * `yarn install` (the lock file names our packages, and yarn is the one to write it) and
 * `git add -A` before any check: several tests list the index, which still has the old file names.
 * A second run, once that is committed, changes nothing. What stays is
 * `tools/old-name-allowed.json`: whole files, and quoted words. Temporary: it goes with the last
 * old name.
 * It reads text only: an archive a test unpacks (gameslate-shipofharkinian's `o2r-small.zip`) keeps
 * the old name inside, and that repo's tests say so.
 *
 * An open pull request crosses the rename in this order; a plain merge conflicts on every line both
 * sides touched, though they agree:
 *   1. merge the last `main` before the rename's commit R (its parent)
 *   2. run this, `yarn install`, `git add -A`, commit
 *   3. `git merge -s ours R`: this branch already is R plus its own change (never for another commit)
 *   4. `git merge origin/main`, as always
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { format, getFileInfo, resolveConfig } from 'prettier';
import {
    ALLOWED_FILE,
    excusedPlaces,
    placesIn,
    readAllowed,
    repoFiles,
    spansOf,
} from './old-name.mjs';
import { CORE_COPIES } from './plugin-core-copies.mjs';

const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* the plugin repos, two names from their past, and the made-up ones the tests use */
const REPOS = String.raw`n64|ps1|ps2|ps3|psx|idtech1|xbox360|gamecube|dreamcast|shipofharkinian|perfectdark|timesplitters2|blasphemous|registry|dolphin|core|wt|badge|who|nightly|claim|mygame|other|a|b|x|<id>|<name>|<system>|\{\{id\}\}|\$\{id\}|\*`;

/* what follows `gameslate-` where it is the app's own: a file, a folder, a message, a key */
const OWN_NAMES =
    'app|asset-builder|asset-job|attract|backup|cert|codes|demo|dev|device|dir|drive|engine|' +
    'find|full-checks|harness|headless|install|keys|linux-test-evil|listing-look|m64|manual|' +
    'monorepo|movie|netcmd|new|no-such-command|node|notes|opener|own-licence|place|plugin|policy|' +
    'remote-demo|reset|run|runner|runs|sdk|series|sha1|source|status|strict-reload|svg|tags|' +
    'third-party-licences|token|tray|version|wintester|zip';

/* the command's own words, and those our text says beside it */
const COMMANDS =
    'run|drive|status|open|connect|certificate|daemon|extract-assets|enable|capture|bench|' +
    'headless|pairing|pair|install-open|installer-offer|doctor|serve|plugin validate';

const VERSION_NEXT = String.raw`\$\{?(?:version|VERSION|v|m|release|manifest|here)\b|<(?:version|x|date|uid|user)|X\.Y|\d|\*\.tar|….tar`;

/* a shape from its pieces: ^^ is the start of a word (`@` before it makes it a package's), $$ its
 * end. A slash may be escaped, in a pattern a test or a lint rule searches with. */
const shape = (pattern, flags = '') =>
    new RegExp(
        pattern.replaceAll('^^', '(?<![A-Za-z0-9@])').replaceAll('$$', '(?![A-Za-z0-9])'),
        `g${flags}`,
    );
const raw = String.raw;

/**
 * `[kind, old shape, new]`; the first that takes a place wins. The kinds are what the summary
 * counts. A shape is as narrow as what it was seen in: one nobody has seen stops the run, and is
 * added here by someone who has looked at it.
 */
export const RULES = [
    /* addresses: the owner goes with the repo */
    [
        'address',
        shape(raw`Ryandev(\\?/|%2F)gameslate-(?=(?:${REPOS})$$)`),
        'mabelguide$1mabelguide-',
    ],
    ['address', shape(raw`Ryandev(\\?/|%2F)gameslate(?![A-Za-z0-9-])`), 'mabelguide$1mabelguide'],
    [
        'address',
        shape(raw`ryandev\.github\.io/gameslate(?![A-Za-z0-9-])`),
        'mabelguide.github.io/mabelguide',
    ],
    /* the installer's own check of whose addresses it may name */
    ['address', shape(raw`(?<=github\\\.com\\/\()Ryandev(?=\|jrsoftware\))`), 'mabelguide'],

    /* packages, the one on npm and the private ones */
    ['package', shape(raw`@gameslate(?=\\*/|%2f)`, 'i'), '@mabelguide'],

    /* the labels a signature covers, and the product ids beside them */
    [
        'signature label',
        shape(
            raw`^^gameslate-(?=(?:release-key|update-manifest|linux-manifest)-v|windows-tester$$)`,
        ),
        'mabel-',
    ],
    ['signature label', shape(raw`(?<=['\x60])gameslate-(?=linux['\x60])`), 'mabel-'],

    /* the PC's own .local name */
    ['host name', shape(raw`^^gameslate-(?=[^\s'"\x60/:]*\.local$$)`), 'mabel-'],
    ['host name', shape(raw`^^GAMESLATE-(?=chimera\.LOCAL)`), 'MABEL-'],
    ['host name', shape(raw`^^GameSlate-(?=X\.Local)`), 'Mabel-'],

    /* repos, and the folders they are cloned into */
    ['file name', shape(raw`^^gameslate-(?=${VERSION_NEXT})`), 'mabel-'],
    /* a PS1's BIOS as the emulator is given it, and the tests' folders, before the repo once so called */
    ['file name', shape(raw`^^gameslate-(?=psx-)`), 'mabel-'],
    ['repo', shape(raw`^^gameslate-(?=(?:${REPOS})$$)`), 'mabelguide-'],
    [
        'repo',
        shape(
            raw`(?<=(?<!\.)\.\./|/path/to/|/src/|/user/wt/|\b(?:Owner|owner|sam)/)gameslate(?![\w-]|\.\w)`,
        ),
        'mabelguide',
    ],
    ['repo', shape(raw`^^gameslate(?=#\d)`), 'mabelguide'],
    ['repo', shape(raw`(?<=\bowner/)GAMESLATE(?![\w-])`), 'MABELGUIDE'],
    ['repo', shape(raw`(?<=\x60)gameslate(?=\x60 repo)`), 'mabelguide'],
    /* as the remote check, the sync and the release tool say one in their tests */
    ['repo', shape(raw`(?<=repo: '|/home/user/wt', '|join\(top, ')gameslate(?=')`), 'mabelguide'],
    ['repo', shape(raw`(?<=['\x60^])gameslate(?=: (?:git|node|yarn|gh) )`), 'mabelguide'],
    ['repo', shape(raw`gameslate-(?= prefix|\[a-z0-9\]\+\\\])`), 'mabelguide-'],

    /* variables, on this machine, the player's and in the shell scripts */
    ['variable', shape(raw`GAMESLATE(?=_[A-Z*(])`), 'MABEL'],
    ['variable', shape(raw`(?<=["$]|\$\{|')GAMESLATE(?=["}' ])`), 'MABEL'],
    ['variable', shape(raw`(?<=^|\bexport )GAMESLATE(?==)`, 'm'), 'MABEL'],

    /* what a person reads, and the files and code named after it */
    [
        'file name',
        shape(
            raw`^^GameSlate(?=\.(?:cmd|exe|EXE|log|iss|ps1|previous)$$|-(?:Setup|RetroArch|certificate|koffi|Phone|${VERSION_NEXT}|\*|\{|<first|…))`,
        ),
        'Mabel',
    ],
    ['folder', shape(raw`(?<=\\)GAMESLATE(?=\\)`), 'MABEL'],
    ['name in code', shape(raw`GameSlate(?=[A-Z][a-z])|(?<=[a-z])GameSlate(?=s?$$)`), 'Mabel'],
    ['name in code', shape(raw`^^gameSlate(?=[A-Z])|^^gameslate(?=[A-Z][a-z])`), 'mabel'],
    ['what a person reads', shape(raw`^^GameSlate(?=s?$$)`), 'Mabel'],

    /* the command, the consoles' launchers, and what is named after them */
    ['command', shape(raw`(?<=\b(?:n64|ps1|ps3|ngc|dreamcast|xbox360)-)gameslate$$`), 'mabel'],
    ['command', shape(raw`(?<=[\]+>}'*]-)gameslate$$`), 'mabel'],
    ['command', shape(raw`(?<=\b(?:build|verify)-)gameslate(?=-plugin$$)`), 'mabel'],
    ['command', shape(raw`(?<=\bthrough-|\beslint-plugin-)gameslate$$`), 'mabel'],
    ['command', shape(raw`(?<=--user (?:-u|enable --now) )gameslate$$`), 'mabel'],
    ['command', shape(raw`^^gameslate(?=[ \n]+(?:\* )?(?:${COMMANDS})$$)`), 'mabel'],
    ['command', shape(raw`(?<=\x60|Usage: |')gameslate(?=\x60| [<[])`), 'mabel'],
    [
        'command',
        shape(
            raw`(?<=[Tt]he |old |Proton, |the-token-)gameslate(?= commands?\b| and gamescope|-prints-)`,
        ),
        'mabel',
    ],
    ['command', shape(raw`^^gameslate(?=(?:-|\\?\.)(?:${OWN_NAMES})$$)`), 'mabel'],

    /* folders and files on a PC: a piece of a path, or a file of ours */
    ['folder', shape(raw`(?<=[/\\]\.?)(?<!Ryandev\\?/)gameslate(?![\w-])`), 'mabel'],
    ['folder', shape(raw`^^gameslate(?=[/\\])`), 'mabel'],
    ['folder', shape(raw`(?<='\.?)gameslate(?=')`), 'mabel'],
    [
        'folder',
        shape(raw`(?<=Directory=|path: |working-directory: |Checkout )gameslate(?![\w-])`),
        'mabel',
    ],
    [
        'file name',
        shape(
            raw`^^gameslate(?=\\?\.(?:mjs|cjs|service|sock|ico|patch|crt|exe|EXE|yaml|log|new|back|git)$$)`,
        ),
        'mabel',
    ],
    [
        'file name',
        shape(raw`^^gameslate-(?=(?:<pc>|\$\{(?:facts|hostIdentity)[^\x60]*)\.crt)`),
        'mabel-',
    ],
    ['file name', shape(raw`(?<=#)gameslate-(?=\})`), 'mabel-'],

    /* what a browser, a page, a file or the log is keyed by */
    ['key', shape(raw`^^gameslate(?=[.:][A-Za-z*<$])`), 'mabel'],
    ['key', shape(raw`(?<=['\x60]|every )gameslate(?=[.:](?:['\x60]| key\b))`), 'mabel'],
    ['key', shape(raw`(?<=\[)gameslate(?=\])`), 'mabel'],
    ['key', shape(raw`(?<=")gameslate(?=")`), 'mabel'],

    /* the lint plugin's import, and the field of a `verify` spec */
    ['name in code', shape(raw`(?<=import |plugins: \{ )gameslate(?= from| \})`), 'mabel'],
    ['name in code', shape(raw`(?<=\bspec\.|<|<spec\.)gameslate(?=[ \x60)>,])`), 'mabel'],
    ['name in code', shape(raw`(?<=^ +|\(|, )gameslate(?=: string|: z\.| !== |,)`, 'm'), 'mabel'],
    ['name in code', shape(raw`(?<=')gameslate(?=: /opt/)`), 'mabel'],
];

/** `[kind, start, end, new text]` for every place in `text`, and the places nothing fits. */
export function sortPlaces(text, kept = new Set()) {
    const taken = [];
    const free = (start, end) => taken.every(t => end <= t.start || start >= t.end);
    for (const [kind, old, to] of RULES)
        for (const m of text.matchAll(old)) {
            const start = m.index;
            const end = start + m[0].length;
            const held = placesIn(m[0]).some(p => kept.has(start + p));
            if (held || !free(start, end)) continue;
            taken.push({ kind, start, end, to: to.replace('$1', m[1] ?? '') });
        }
    const unknown = placesIn(text).filter(
        p => !kept.has(p) && !taken.some(t => p >= t.start && p < t.end),
    );
    return { taken: taken.sort((a, b) => a.start - b.start), unknown };
}

/* a word of another length moves the right side of a box drawn in text: spaces before it make up
 * for the difference, or as many of them go as there are */
function sideOf(text, t) {
    const rest = text.slice(t.end).split('\n', 1)[0] ?? '';
    const side = rest.indexOf('│');
    const lost = t.end - t.start - t.to.length;
    if (side < 0 || lost === 0) return [];
    const at = t.end + side;
    const free = / *$/.exec(rest.slice(0, side))?.[0].length ?? 0;
    if (lost > 0) return [{ start: at, end: at, to: ' '.repeat(lost) }];
    return [{ start: at - Math.min(-lost, free), end: at, to: '' }];
}

/** `text` with every place in `taken` written the new way. */
function rewrite(text, taken) {
    const edits = [...taken, ...taken.flatMap(t => sideOf(text, t))];
    let out = '';
    let at = 0;
    for (const e of edits.sort((x, y) => x.start - y.start)) {
        out += text.slice(at, e.start) + e.to;
        at = e.end;
    }
    return out + text.slice(at);
}

const placeOf = (file, text, at) => {
    const before = text.slice(0, at).split('\n');
    const line = text.split('\n')[before.length - 1] ?? '';
    const col = before.at(-1)?.length ?? 0;
    return `${file}:${before.length}: ${line.slice(Math.max(0, col - 50), col + 60).trim()}`;
};
/* words the maintainer said, dated and quoted, are never changed: an entry in the allowed list
 * keeps them. Lower-case ones stop the run by themselves, as our own prose never writes it so. */
const SAID = /maintainer,?\s+(?:on\s+)?20\d\d-\d\d-\d\d[^"“”_.]{0,40}(?<=[\s(])["“]([^"”]*)/gi;
/* quoted beside the maintainer's name, and a spec's own words */
const OURS = [/^on Windows the process reader only/];

/** The places inside a dated quote of the maintainer's that nothing keeps. */
export function unkeptQuotes(text, kept = new Set()) {
    const quotes = [...text.matchAll(SAID)]
        .filter(m => !OURS.some(o => o.test(m[1] ?? '')))
        .map(m => {
            const end = m.index + m[0].length;
            return { start: end - (m[1] ?? '').length, end };
        });
    return placesIn(text).filter(p => !kept.has(p) && quotes.some(q => p >= q.start && p < q.end));
}

/* the text an entry of the list keeps: its quotes, or all of it */
function keptSpans(text, entry) {
    if (!entry) return [];
    if (!entry.words) return [{ start: 0, end: text.length }];
    return entry.words.flatMap(w => spansOf(text, w));
}

/* what is in the way of a move to `to`, as it is written on disk: the file, or a file where one of
 * its folders goes. Capitals don't tell two names apart, as they don't on a Mac's disk or Windows'.
 * Ignored files count: git couldn't bring one back. */
function inTheWay(root, to) {
    const parts = to.split('/');
    let folders = [''];
    for (const [i, part] of parts.entries()) {
        const found = folders.flatMap(dir =>
            fs
                .readdirSync(path.join(root, dir), { withFileTypes: true })
                .filter(e => e.name.toLowerCase() === part.toLowerCase())
                .map(e => ({ at: path.posix.join(dir, e.name), folder: e.isDirectory() })),
        );
        const stop = found.find(e => i === parts.length - 1 || !e.folder);
        if (stop) return stop.at;
        folders = found.map(e => e.at);
    }
    return undefined;
}

/** One line per move that would land on a file, on disk or moved there before it. */
function clashesOf(root, moves) {
    const taken = [];
    return moves.flatMap(({ from, to }) => {
        const there = inTheWay(root, to);
        const at = to.toLowerCase();
        /* the same name, or a file where the other needs a folder */
        const other = taken.find(
            t => `${t.at}/`.startsWith(`${at}/`) || `${at}/`.startsWith(`${t.at}/`),
        );
        taken.push({ from, to, at });
        return [
            ...(there === undefined ? [] : [`${from}: ${there} is already there`]),
            ...(other ? [`${from}: ${other.from} is moved to ${other.to} too`] : []),
        ];
    });
}

/* where the old owner of the repos is the maintainer's own account, which keeps its name */
const OWNER_STAYS = [
    /"author": "Ryandev"/g,
    /\+Ryandev@users\.noreply/g,
    /const OWNER = 'Ryandev'|said\(review\(HEAD\)\.body, 'ryandev'\)/g,
    /not\.toContain\('Ryandev'\)/g,
    /gh repo list Ryandev /g,
    /Ryandev\/Game_Slate\//g,
];

/** Where the repos' old owner is still named once `taken` is rewritten, but for the account's own
 * places and those inside `spans`: half an address, which would no longer fit its other half. */
export function ownersLeft(text, taken, spans = []) {
    const own = OWNER_STAYS.flatMap(o => [...text.matchAll(o)]).map(m => ({
        start: m.index,
        end: m.index + m[0].length,
    }));
    const settled = [...taken, ...spans, ...own];
    return [...text.matchAll(/ryandev/gi)]
        .map(m => m.index)
        .filter(p => !settled.some(s => p >= s.start && p < s.end));
}

/** What renaming `root` would do, with nothing written: the edits, the moves, and what stops it. */
export function planRename(root, env = process.env) {
    const { stays } = readAllowed(root);
    const plan = { edits: [], moves: [], counts: {}, unknown: [] };
    const count = taken => {
        for (const t of taken) plan.counts[t.kind] = (plan.counts[t.kind] ?? 0) + 1;
    };
    const files = repoFiles(root, env).filter(f => f !== ALLOWED_FILE);
    for (const file of files) {
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        const entry = stays.find(s => s.file === file);
        const name = sortPlaces(file);
        const kept = new Set(entry ? excusedPlaces(text, entry) : []);
        const spans = keptSpans(text, entry);
        const said = sortPlaces(text, kept);
        /* a place that names only the old owner is kept by where it stands */
        said.taken = said.taken.filter(t => !spans.some(k => t.start >= k.start && t.end <= k.end));
        plan.unknown.push(
            ...name.unknown.map(() => `${file}: the file's own name`),
            ...said.unknown.map(at => placeOf(file, text, at)),
            ...ownersLeft(text, said.taken, spans).map(
                at => `the old owner: ${placeOf(file, text, at)}`,
            ),
            ...unkeptQuotes(text, kept).map(at => `a dated quote: ${placeOf(file, text, at)}`),
        );
        count(name.taken);
        count(said.taken);
        if (said.taken.length && text.includes('\uFFFD'))
            plan.unknown.push(`${file}: holds the old name, and isn't text`);
        const to = rewrite(file, name.taken);
        if (to !== file) plan.moves.push({ from: file, to });
        if (said.taken.length) plan.edits.push({ file, to, text: rewrite(text, said.taken) });
    }
    plan.unknown.push(...clashesOf(root, plan.moves));
    return plan;
}

/*
 * A shorter name lets lines join, so what changed is laid out again, by the core's prettier and
 * its settings. A plugin repo has no prettier of its own: there only the files that are copies of
 * the core's are laid out, or the sync would take them for edited ones.
 */
async function laidOut(root, edit) {
    const copyOf = CORE_COPIES.find(([inPlugin]) => inPlugin === edit.to)?.[1];
    const own = fs.existsSync(path.join(root, '.prettierrc'));
    if (!own && copyOf === undefined) return edit.text;
    const [base, file] = own ? [root, edit.to] : [CORE, copyOf];
    const filePath = path.join(base, file);
    const info = await getFileInfo(filePath, { ignorePath: path.join(base, '.prettierignore') });
    if (info.ignored || info.inferredParser === null) return edit.text;
    return format(edit.text, { ...(await resolveConfig(filePath)), filepath: filePath });
}

/* what isn't committed can't be brought back, so a run doesn't write over it */
function refuseUncommitted(root, env) {
    const changed = execFileSync(
        'git',
        ['-C', root, 'status', '--porcelain', '--untracked-files=normal'],
        {
            encoding: 'utf8',
            env,
            maxBuffer: 1 << 28,
        },
    );
    if (changed)
        throw new Error(
            `nothing changed: ${root} has changes that are not committed (--finish goes on with a run that was stopped):\n${changed}`,
        );
}

/**
 * Renames `root`, or throws with every place that stops it and nothing written. `finish` goes on
 * with a run that was stopped half-way, in the checkout as it left it.
 */
export async function renameRepo(root, { env = process.env, dryRun = false, finish = false } = {}) {
    if (!dryRun && !finish) refuseUncommitted(root, env);
    const plan = planRename(root, env);
    if (plan.unknown.length)
        throw new Error(
            `nothing changed: ${plan.unknown.length} places fit no rule or have no room (tools/rename-to-mabel.mjs, RULES; or ${ALLOWED_FILE}, for one that stays):\n${plan.unknown.join('\n')}`,
        );
    const texts = [];
    for (const edit of plan.edits) texts.push({ ...edit, text: await laidOut(root, edit) });
    if (dryRun) return plan;
    for (const { file, text } of texts) fs.writeFileSync(path.join(root, file), text);
    for (const { from, to } of plan.moves) {
        fs.mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
        fs.renameSync(path.join(root, from), path.join(root, to));
        /* the folders a move emptied: rmdir refuses one that still holds something */
        for (let dir = path.dirname(from); dir !== '.'; dir = path.dirname(dir)) {
            if (fs.readdirSync(path.join(root, dir)).length) break;
            fs.rmdirSync(path.join(root, dir));
        }
    }
    return plan;
}

async function main(argv) {
    const dryRun = argv.includes('--dry-run');
    const finish = argv.includes('--finish');
    const targets = argv.filter(a => a !== '--dry-run' && a !== '--finish');
    if (targets.length > 1 || targets.some(t => t.startsWith('-')) || (dryRun && finish))
        throw new Error(
            'usage: node tools/rename-to-mabel.mjs [--dry-run | --finish] [<repo folder>]',
        );
    const root = path.resolve(targets[0] ?? CORE);
    const plan = await renameRepo(root, { dryRun, finish });
    for (const [kind, n] of Object.entries(plan.counts).sort((a, b) => b[1] - a[1]))
        console.log(`${String(n).padStart(6)}  ${kind}`);
    console.log(
        `${dryRun ? 'would change' : 'changed'} ${plan.edits.length} files, ` +
            `${dryRun ? 'would move' : 'moved'} ${plan.moves.length}` +
            (plan.edits.length && !dryRun ? '; now run `yarn install`' : ''),
    );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        await main(process.argv.slice(2));
    } catch (e) {
        /* the reason is the output: a list of places, not a stack */
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
    }
}
