/*
 * The next free criterion id, and a check for ids two branches both took (docs/specs/spec-next-id.md).
 * `tests/spec-trace.test.ts` sees only the tree it runs on, so two open PRs that add the same id
 * both pass CI. This reads the ids defined in docs/specs/*.md on the working tree and on every
 * `origin` remote ref, without checking anything out. `git fetch origin` is the caller's job; the
 * tool prints how old each ref is so a stale one shows.
 *
 *   node tools/spec-next-id.mjs ITEMS [count]   the next id(s) no ref uses
 *   node tools/spec-next-id.mjs --check          ids this branch adds that another ref defines
 */
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criteriaIn } from './spec-trace.mjs';

const BASE = 'origin/main';
const REMOTE_REFS = 'refs/remotes/origin';
/* a criterion line, bold (built) or italic (promised: its id is taken too, README "A promise not built yet") */
const GREP_LINE = '^- (\\*\\*|_)[A-Z]+-[0-9]{2}';
const PLANNED_LINE = /^- _([A-Z]+-\d{2,})\b/;
const SPEC_FILE = /^docs\/specs\/(?!README)[\w-]+\.md$/;

const git = (root, args) =>
    execFileSync('git', ['-C', root, ...args], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
    });

/** `git grep`: no match (exit 1) is an empty result, not an error. */
const grep = (root, args) => {
    try {
        return git(root, ['grep', ...args]);
    } catch (e) {
        if (e.status === 1) return '';
        throw e;
    }
};

/** Ids in spec text: the bold ones spec-trace reads, plus the italic planned ones. */
export function idsIn(text) {
    const planned = text
        .split('\n')
        .map(line => PLANNED_LINE.exec(line)?.[1])
        .filter(id => id !== undefined);
    return [...criteriaIn(text), ...planned];
}

/** `git grep` output ("<ref>:<path>:<n>:<text>"; a ref name has no colon) as Map<ref, Map<id, file>>. */
export function parseGrep(output, labelOf = ref => ref) {
    const byRef = new Map();
    for (const line of output.split('\n')) {
        const [ref, file, , ...rest] = line.split(':');
        if (!ref || !file || !SPEC_FILE.test(file)) continue;
        const label = labelOf(ref);
        const ids = byRef.get(label) ?? new Map();
        byRef.set(label, ids);
        for (const id of idsIn(rest.join(':'))) if (!ids.has(id)) ids.set(id, file);
    }
    return byRef;
}

/** Ids defined by the working tree (tracked and new files, unstaged edits included). */
export function worktreeIds(root) {
    const out = grep(root, ['-n', '-E', '--untracked', GREP_LINE, '--', 'docs/specs']).trim();
    return parseGrep(out.replace(/^/gm, 'worktree:'), r => r).get('worktree') ?? new Map();
}

/** The remote refs worth reading, with the commit date of each (ISO). `origin/HEAD` is an alias. */
export function remoteRefs(root) {
    const out = git(root, [
        'for-each-ref',
        '--format=%(refname)%09%(committerdate:iso-strict)',
        REMOTE_REFS,
    ]);
    return out
        .split('\n')
        .filter(Boolean)
        .map(l => l.split('\t'))
        .filter(([ref]) => ref !== `${REMOTE_REFS}/HEAD`)
        .map(([ref, date]) => ({ ref, name: ref.slice('refs/remotes/'.length), date }));
}

/* trees read per `git grep`: a batch bounds one call's output well below maxBuffer */
const REFS_PER_GREP = 25;

/** Refs grouped by the tree of their docs/specs: Map<tree sha, refs>. A ref without the folder is left out. */
export function refsBySpecTree(root, refs) {
    const input = refs.map(r => `${r.ref}:docs/specs\n`).join('');
    const out = execFileSync('git', ['-C', root, 'cat-file', '--batch-check'], {
        encoding: 'utf8',
        input,
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'ignore'],
    });
    const groups = new Map();
    out.split('\n')
        .filter(Boolean)
        .forEach((line, i) => {
            const [sha, type] = line.split(' ');
            if (type !== 'tree') return;
            groups.set(sha, [...(groups.get(sha) ?? []), refs[i]]);
        });
    return groups;
}

/**
 * Ids defined on each remote ref: Map<"origin/name", Map<id, file>>. Refs whose docs/specs is the
 * same tree (most of them: branches that never touched a spec) share one read. `perGrep` is how
 * many trees one `git grep` reads (a test makes it small to cross a batch).
 */
export function remoteIds(root, refs, perGrep = REFS_PER_GREP) {
    const groups = [...refsBySpecTree(root, refs).values()];
    const byRef = new Map();
    for (let i = 0; i < groups.length; i += perGrep) {
        const batch = groups.slice(i, i + perGrep);
        const out = grep(root, [
            '-n',
            '-E',
            GREP_LINE,
            ...batch.map(g => g[0].ref),
            '--',
            'docs/specs',
        ]);
        const read = parseGrep(out, ref => ref.slice('refs/remotes/'.length));
        for (const group of batch) {
            const ids = read.get(group[0].name) ?? new Map();
            for (const r of group) byRef.set(r.name, ids);
        }
    }
    return byRef;
}

/**
 * Ids on the commit this branch forked from `origin/main`, not on main's tip: an id the branch
 * added is not "already on main" because main has since taken it too. No fork point (no
 * `origin/main`): none, so every id counts as the branch's.
 */
export function forkIds(root) {
    let sha;
    try {
        sha = git(root, ['merge-base', 'HEAD', BASE]).trim();
    } catch {
        return new Map();
    }
    return (
        parseGrep(grep(root, ['-n', '-E', GREP_LINE, sha, '--', 'docs/specs']), () => 'fork').get(
            'fork',
        ) ?? new Map()
    );
}

/** The next `count` ids for a prefix: above every number any source uses (never reuse a retired one). */
export function nextIds(prefix, count, sources) {
    let top = 0;
    for (const ids of sources)
        for (const id of ids.keys())
            if (id.startsWith(`${prefix}-`))
                top = Math.max(top, Number(id.slice(prefix.length + 1)));
    return Array.from(
        { length: count },
        (_, i) => `${prefix}-${String(top + i + 1).padStart(2, '0')}`,
    );
}

/**
 * ids the branch adds (in `mine`, not in `base`, the commit it forked from main) that another ref
 * defines, main's tip included:
 * [{ id, refs: string[] }]. `skip` names refs that don't count (the branch's own remote ref).
 */
export function collisions(mine, base, byRef, skip = []) {
    const found = [];
    for (const id of mine.keys()) {
        if (base.has(id)) continue;
        const refs = [...byRef]
            .filter(([n, ids]) => !skip.includes(n) && ids.has(id))
            .map(([n]) => n);
        if (refs.length > 0) found.push({ id, refs });
    }
    return found;
}

const age = (date, now) => {
    const days = Math.floor((now - Date.parse(date)) / 86_400_000);
    return days < 1 ? 'today' : `${days}d ago`;
};

/** Lines saying how fresh the remote refs are: when `git fetch` last ran, and the oldest tip. */
export function freshness(root, refs, now = Date.now()) {
    let fetched = 'never (no FETCH_HEAD)';
    try {
        const gitDir = path.resolve(root, git(root, ['rev-parse', '--git-common-dir']).trim());
        fetched = new Date(statSync(path.join(gitDir, 'FETCH_HEAD')).mtimeMs).toISOString();
    } catch {
        /* Reported: no FETCH_HEAD means no fetch was recorded, which the line says */
    }
    const lines = [
        `remote refs read: ${refs.length}; last fetch: ${fetched}. Run git fetch origin first.`,
    ];
    const base = refs.find(r => r.name === BASE);
    if (base) lines.push(`${BASE} tip: ${age(base.date, now)} (${base.date})`);
    return lines;
}

function currentBranch(root) {
    return git(root, ['branch', '--show-current']).trim();
}

/** Everything one run needs: mine (worktree), base, and the other refs' ids. */
export function gather(root) {
    const refs = remoteRefs(root);
    const byRef = remoteIds(root, refs);
    return { refs, byRef, mine: worktreeIds(root), base: forkIds(root) };
}

function main(argv) {
    const root = git('.', ['rev-parse', '--show-toplevel']).trim();
    const { refs, byRef, mine, base } = gather(root);
    for (const line of freshness(root, refs)) console.error(line);
    if (argv[0] === '--check') {
        const own = `origin/${currentBranch(root)}`;
        const found = collisions(mine, base, byRef, [own]);
        if (found.length === 0) return;
        for (const { id, refs: on } of found)
            console.error(`${id} is also defined on ${on.join(', ')}`);
        console.error(
            'spec ids: renumber the ones above (yarn spec:next-id <PREFIX>); main and other PRs hold them.',
        );
        process.exit(1);
    }
    const [prefix, countArg = '1'] = argv;
    const count = Number(countArg);
    if (!/^[A-Z]+$/.test(prefix ?? '') || !Number.isInteger(count) || count < 1) {
        console.error('usage: spec-next-id.mjs <PREFIX> [count] | --check');
        process.exit(2);
    }
    console.log(nextIds(prefix, count, [mine, ...byRef.values()]).join('\n'));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
