/*
 * Criterion ids across main and the open pull requests (docs/specs/spec-next-id.md, SPECID-06 to 09).
 * Reuses spec-next-id.mjs for reading ids off git refs; adds what it lacks: open pull requests
 * by number, and saying when GitHub did not answer.
 *
 *   node tools/criterion-ids.mjs free <AREA> [count]      the next id(s) main and no open PR uses
 *   node tools/criterion-ids.mjs check [--own <branch>]   ids this branch adds that main or another open PR adds
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ID_PREFIX } from './spec-trace.mjs';
import { collisions, gather, nextIds } from './spec-next-id.mjs';

const PREFIX = new RegExp(`^${ID_PREFIX}$`);
const MAIN = 'origin/main';
const PR_FIELDS = 'number,headRefName,isCrossRepository';
const PR_LIMIT = '500';
const ASK_TIMEOUT_MS = 60_000;

/** Asks GitHub for the open pull requests (the real fetcher; tests pass their own). */
export function askGitHub() {
    return execFileSync(
        'gh',
        ['pr', 'list', '--state', 'open', '--limit', PR_LIMIT, '--json', PR_FIELDS],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: ASK_TIMEOUT_MS },
    );
}

const isPr = pr =>
    Number.isInteger(pr?.number) &&
    typeof pr?.headRefName === 'string' &&
    typeof pr?.isCrossRepository === 'boolean';

/**
 * The open pull requests from a fetcher, or `{ kind: 'silent', why }` when GitHub did not answer
 * with a list: never an empty answer taken as "no pull requests".
 */
export function listOpenPrs(ask) {
    let text;
    try {
        text = ask();
    } catch (error) {
        /* Recovers by saying so: the caller reports "silent" and gives no id */
        return {
            kind: 'silent',
            why: `the fetcher failed: ${String(error.message ?? error).trim()}`,
        };
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        /* Recovers by saying so: the caller reports "silent" and gives no id */
        return { kind: 'silent', why: 'the answer was not JSON' };
    }
    if (!Array.isArray(parsed) || !parsed.every(isPr))
        return { kind: 'silent', why: 'the answer was not a list of pull requests' };
    return {
        kind: 'answered',
        prs: parsed.map(pr => ({
            number: pr.number,
            branch: pr.headRefName,
            cross: pr.isCrossRepository,
        })),
    };
}

export const prLabel = pr => `#${pr.number} (${pr.branch})`;

/**
 * The ids each open PR defines, by its head branch's `origin` ref: Map<label, ids>. A PR from a
 * fork, or whose branch is not fetched, cannot be read and goes in `unreadable`, never counted as
 * adding nothing.
 */
export function prIds(prs, byRef) {
    const read = new Map();
    const unreadable = [];
    for (const pr of prs) {
        const ids = pr.cross ? undefined : byRef.get(`origin/${pr.branch}`);
        if (ids) read.set(prLabel(pr), ids);
        else unreadable.push(pr);
    }
    return { read, unreadable };
}

/** What a branch's ids are compared with: main's tip, then each readable open PR. */
const sourcesFor = (byRef, read) => new Map([[MAIN, byRef.get(MAIN) ?? new Map()], ...read]);

/** The next ids that main, the working tree and no open PR uses. */
export function freeIds({ area, count, mine, byRef, read }) {
    return nextIds(area, count, [mine, ...sourcesFor(byRef, read).values()]);
}

/** Ids this branch adds that main's tip or another open PR defines: [{ id, refs }]. */
export function prClashes({ mine, base, byRef, read, own }) {
    const skip = [...read.keys()].filter(label => label.endsWith(`(${own})`));
    return collisions(mine, base, sourcesFor(byRef, read), skip);
}

const unreadableLines = unreadable =>
    unreadable.map(
        pr => `  ${prLabel(pr)}: ${pr.cross ? 'from a fork' : `origin/${pr.branch} not fetched`}`,
    );

const silentLines = why => [
    `criterion-ids: GitHub did not answer (${why}), so the open pull requests are unknown.`,
    'No id is given or cleared on that: try again, or `yarn spec:next-id` reads the branches git already has.',
];

const USAGE = 'usage: criterion-ids.mjs free <AREA> [count] | check [--own <branch>]';

/** The command's arguments, or `undefined` when they are not a usable `free` or `check`. */
function parseArgs(argv) {
    const [command, ...rest] = argv;
    if (command === 'check') {
        const at = rest.indexOf('--own');
        return { command, own: at >= 0 ? rest[at + 1] : undefined };
    }
    const [area, countArg = '1'] = rest;
    const count = Number(countArg);
    const usable = PREFIX.test(area ?? '') && Number.isInteger(count) && count >= 1;
    return command === 'free' && usable ? { command, area, count } : undefined;
}

const currentBranch = root =>
    execFileSync('git', ['-C', root, 'branch', '--show-current'], { encoding: 'utf8' }).trim();

/** One run: `{ status, stdout, stderr }`. `ask` returns `gh pr list`'s JSON; `root` is a checkout with `origin`. */
export function run(argv, { root, ask = askGitHub }) {
    const args = parseArgs(argv);
    if (!args) return { status: 2, stdout: '', stderr: USAGE };
    const found = listOpenPrs(ask);
    if (found.kind === 'silent')
        return { status: 1, stdout: '', stderr: silentLines(found.why).join('\n') };
    const { byRef, mine, base } = gather(root);
    const { read, unreadable } = prIds(found.prs, byRef);
    if (unreadable.length > 0) {
        const lines = [
            'criterion-ids: these open pull requests cannot be read here (git fetch origin; a fork is never readable):',
            ...unreadableLines(unreadable),
        ];
        return { status: 1, stdout: '', stderr: lines.join('\n') };
    }
    if (args.command === 'free') {
        const { area, count } = args;
        return {
            status: 0,
            stdout: freeIds({ area, count, mine, byRef, read }).join('\n'),
            stderr: '',
        };
    }
    const own = args.own ?? currentBranch(root);
    const clashes = prClashes({ mine, base, byRef, read, own });
    if (clashes.length === 0) return { status: 0, stdout: '', stderr: '' };
    const lines = [
        ...clashes.map(({ id, refs }) => `${id} is also added by ${refs.join(', ')}`),
        'criterion-ids: renumber the ones above (node tools/criterion-ids.mjs free <AREA>).',
    ];
    return { status: 1, stdout: '', stderr: lines.join('\n') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    const result = run(process.argv.slice(2), { root });
    if (result.stdout) console.log(result.stdout);
    if (result.stderr) console.error(result.stderr);
    process.exit(result.status);
}
