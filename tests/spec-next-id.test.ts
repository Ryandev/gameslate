import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
    collisions,
    idsIn,
    nextIds,
    parseGrep,
    refsBySpecTree,
    remoteIds,
    remoteRefs,
} from '../tools/spec-next-id.mjs';

/* `tools/spec-next-id.mjs`, SPECID-01 to SPECID-04: ids across open branches. */

const TOOL = fileURLToPath(new URL('../tools/spec-next-id.mjs', import.meta.url));
/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets (testing.md, "Policy scans") */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);
const identity = {
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const git = (dir: string, ...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], {
        encoding: 'utf8',
        env: { ...outsideGit, ...identity },
        stdio: ['ignore', 'pipe', 'pipe'],
    });

const spec = (...lines: string[]) => `# Demo\n\n${lines.join('\n')}\n`;

/** A bare origin and a clone on main holding ITEMS-01; returns the clone. */
function repo(): string {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-specid-')));
    dirs.push(root);
    const origin = path.join(root, 'origin.git');
    const clone = path.join(root, 'clone');
    git(root, 'init', '-q', '--bare', '-b', 'main', origin);
    git(root, 'clone', '-q', origin, clone);
    expect(git(clone, 'rev-parse', '--show-toplevel').trim()).toBe(clone);
    git(clone, 'checkout', '-q', '-B', 'main');
    write(clone, 'items.md', spec('- **ITEMS-01** Base.'));
    commit(clone, 'base');
    git(clone, 'push', '-q', 'origin', 'main');
    return clone;
}

const write = (clone: string, file: string, text: string) => {
    fs.mkdirSync(path.join(clone, 'docs/specs'), { recursive: true });
    fs.writeFileSync(path.join(clone, 'docs/specs', file), text);
};
const commit = (clone: string, message: string) => {
    git(clone, 'add', '-A');
    git(clone, 'commit', '-q', '-m', message);
};
/** A branch off main adding the lines to items.md, pushed to origin. */
function pushBranch(clone: string, name: string, ...lines: string[]) {
    git(clone, 'checkout', '-q', '-B', name, 'origin/main');
    write(clone, 'items.md', spec('- **ITEMS-01** Base.', ...lines));
    commit(clone, name);
    git(clone, 'push', '-q', 'origin', name);
}
const run = (clone: string, ...args: string[]) =>
    spawnSync('node', [TOOL, ...args], { cwd: clone, encoding: 'utf8', env: outsideGit });

describe('spec-next-id', () => {
    it('SPECID-01: skips ids another branch took, and ones only promised', () => {
        const clone = repo();
        pushBranch(clone, 'other', '- **ITEMS-02** Two.', '- _ITEMS-03 (not built: later) Three._');
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        git(clone, 'fetch', '-q', 'origin');
        const r = run(clone, 'ITEMS', '2');
        expect(r.status).toBe(0);
        expect(r.stdout.split('\n').filter(Boolean)).toEqual(['ITEMS-04', 'ITEMS-05']);
        expect(run(clone, 'NEW').stdout.trim()).toBe('NEW-01');
    });

    it('SPECID-01: a prefix may hold digits after its first letter, built and promised', () => {
        const clone = repo();
        pushBranch(
            clone,
            'other',
            '- **RE4-02** Built.',
            '- _RE4-03 (not built: later) Promised._',
        );
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        git(clone, 'fetch', '-q', 'origin');
        const run = (prefix: string) =>
            spawnSync(process.execPath, [TOOL, prefix], {
                cwd: clone,
                encoding: 'utf8',
                env: outsideGit,
            });
        expect(run('RE4').stdout.trim()).toBe('RE4-04');
        expect(run('4RE').status).toBe(2);
        expect(run('re4').status).toBe(2);
    });

    it('SPECID-02: --check names an added id another branch defines', () => {
        const clone = repo();
        pushBranch(clone, 'other', '- **ITEMS-02** Their two.');
        pushBranch(clone, 'mine', '- **ITEMS-02** My two, other words.', '- **ITEMS-03** Fine.');
        const r = run(clone, '--check');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('ITEMS-02 is also defined on origin/other');
        expect(r.stderr).not.toContain('ITEMS-03 is also');
    });

    it('SPECID-02: --check still names an id this branch added when another branch took it and merged first', () => {
        const clone = repo();
        /* mine forks from main, then branch B adds the same id and reaches main: mine is behind */
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        write(clone, 'items.md', spec('- **ITEMS-01** Base.', '- **ITEMS-02** My two.'));
        commit(clone, 'mine');
        pushBranch(clone, 'other', '- **ITEMS-02** Their two.');
        git(clone, 'push', '-q', 'origin', 'other:main');
        git(clone, 'checkout', '-q', 'mine');
        git(clone, 'fetch', '-q', 'origin');
        const r = run(clone, '--check');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('ITEMS-02 is also defined on origin/main');
        /* an id the branch inherited from main is not its own */
        expect(r.stderr).not.toContain('ITEMS-01 is also');
    });

    it('SPECID-03: --check passes without a clash, own remote ref not counting', () => {
        const clone = repo();
        pushBranch(clone, 'other', '- **ITEMS-02** Their two.');
        /* mine is pushed too (origin/mine holds ITEMS-03) and still passes */
        pushBranch(clone, 'mine', '- **ITEMS-03** Mine.');
        const r = run(clone, '--check');
        expect(r.stderr).not.toContain('is also defined');
        expect(r.status).toBe(0);
    });

    it('SPECID-04: says how many remote refs it read and when it last fetched', () => {
        const clone = repo();
        git(clone, 'fetch', '-q', 'origin');
        const r = run(clone, 'ITEMS');
        expect(r.stderr).toMatch(/remote refs read: \d+; last fetch: \d{4}-\d\d-\d\dT/);
        expect(r.stderr).toContain('origin/main tip: today');
    });

    it('SPECID-01: a promised id of three digits is read, and the next id goes above it', () => {
        expect(idsIn('- _A-100 (not built: later) Hundred._')).toEqual(['A-100']);
        const byRef = parseGrep('o/x:docs/specs/a.md:3:- _A-100 (not built: later) x_\n');
        expect(nextIds('A', 1, [byRef.get('o/x') ?? new Map()])).toEqual(['A-101']);
    });

    it('SPECID-01: a tree with no spec lines at all gives the first id, not a stack trace', () => {
        const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-specid-')));
        dirs.push(root);
        const origin = path.join(root, 'origin.git');
        const clone = path.join(root, 'clone');
        git(root, 'init', '-q', '--bare', '-b', 'main', origin);
        git(root, 'clone', '-q', origin, clone);
        git(clone, 'checkout', '-q', '-B', 'main');
        fs.writeFileSync(path.join(clone, 'README.md'), 'nothing here\n');
        commit(clone, 'base');
        git(clone, 'push', '-q', 'origin', 'main');
        const r = run(clone, 'ITEMS');
        expect(r.status).toBe(0);
        expect(r.stdout.trim()).toBe('ITEMS-01');
        expect(r.stderr).not.toContain('Error');
        expect(run(clone, '--check').status).toBe(0);
    });

    it('SPECID-05: 400 refs sharing a spec tree still give the answer, and an identical tree is read once', () => {
        const clone = repo();
        const lines = Array.from(
            { length: 9 },
            (_, i) => `- **ITEMS-${String(i + 1).padStart(2, '0')}** Same.`,
        );
        git(clone, 'checkout', '-q', '-B', 'big', 'origin/main');
        write(clone, 'items.md', spec(...lines));
        commit(clone, 'big');
        const refspecs = Array.from({ length: 400 }, (_, i) => `HEAD:refs/heads/same-${i}`);
        git(clone, 'push', '-q', 'origin', ...refspecs);
        /* one more branch whose spec tree differs by a single id */
        write(clone, 'items.md', spec(...lines, `- **ITEMS-${lines.length + 1}** Extra.`));
        commit(clone, 'extra');
        git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/extra');
        git(clone, 'fetch', '-q', 'origin');
        const groups = [...refsBySpecTree(clone, remoteRefs(clone)).values()];
        const sizes = groups.map(g => g.length).sort((a, b) => a - b);
        /* main's tree, the extra branch's tree, and 400 same-* refs sharing one (big's own ref is not pushed) */
        expect(sizes).toEqual([1, 1, 400]);
        const r = run(clone, 'ITEMS');
        expect(r.status).toBe(0);
        expect(r.stdout.trim()).toBe(`ITEMS-${lines.length + 2}`);
    }, 60_000);

    it('SPECID-05: refs read in batches each give their own ids, the last ref of a batch and a batch of one included', () => {
        const clone = repo();
        /* seven branches, each adding one id of its own: seven trees, plus main's */
        for (let n = 1; n <= 7; n++) pushBranch(clone, `b${n}`, `- **ITEMS-1${n}** Own ${n}.`);
        git(clone, 'fetch', '-q', 'origin');
        const refs = remoteRefs(clone);
        expect(refsBySpecTree(clone, refs).size).toBe(8);
        /* 8 trees, two to a git grep: four batches, the last of one */
        const byRef = remoteIds(clone, refs, 2);
        for (let n = 1; n <= 7; n++) {
            const own = [...(byRef.get(`origin/b${n}`)?.keys() ?? [])].sort();
            expect(own, `origin/b${n}`).toEqual(['ITEMS-01', `ITEMS-1${n}`]);
        }
        expect([...(byRef.get('origin/main')?.keys() ?? [])]).toEqual(['ITEMS-01']);
        /* the same answer with everything in one grep */
        expect(remoteIds(clone, refs, 100)).toEqual(byRef);
    });

    it('SPECID-05: --check names every ref that shares a tree in a clash, and skips only the branch\u2019s own', () => {
        const clone = repo();
        git(clone, 'checkout', '-q', '-B', 'mine', 'origin/main');
        write(clone, 'items.md', spec('- **ITEMS-01** Base.', '- **ITEMS-02** Mine.'));
        commit(clone, 'mine');
        /* three twins and the branch's own remote ref all hold this very tree */
        git(
            clone,
            'push',
            '-q',
            'origin',
            'HEAD:refs/heads/mine',
            'HEAD:refs/heads/twin-1',
            'HEAD:refs/heads/twin-2',
            'HEAD:refs/heads/twin-3',
        );
        git(clone, 'fetch', '-q', 'origin');
        expect(
            [...refsBySpecTree(clone, remoteRefs(clone)).values()].map(g => g.length).sort(),
        ).toEqual([1, 4]);
        const r = run(clone, '--check');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain(
            'ITEMS-02 is also defined on origin/twin-1, origin/twin-2, origin/twin-3',
        );
        expect(r.stderr).not.toContain('origin/mine');
    });

    it('reads bold and italic ids from grep output, and finds clashes by id', () => {
        expect(idsIn('- **A-01** x\n- _A-02 (not built: y) z_\nA-03')).toEqual(['A-01', 'A-02']);
        const grep =
            'o/x:docs/specs/a.md:3:- **A-01** x\no/x:docs/specs/README.md:1:- **A-09** y\n';
        const byRef = parseGrep(grep);
        expect([...(byRef.get('o/x') ?? []).keys()]).toEqual(['A-01']);
        expect(nextIds('A', 1, [byRef.get('o/x') ?? new Map()])).toEqual(['A-02']);
        expect(collisions(new Map([['A-01', 'a.md']]), new Map(), byRef)).toEqual([
            { id: 'A-01', refs: ['o/x'] },
        ]);
    });
});
