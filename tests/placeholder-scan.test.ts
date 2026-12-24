import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * A placeholder left in a doc fails here (#270): on 2026-12-23 `docs/remote-check.md` went into
 * main with a literal `TIMINGS` where the measured timings belonged. `yarn check` reads code,
 * specs and traces, not whether a doc still says "to be filled in".
 *
 * Scans the docs, the rules, CLAUDE.md and the plugin skills, tracked and new files alike
 * (`testing.md` "Policy scans"). Three shapes count: a placeholder word (`TIMINGS`, `TBD`,
 * `TODO`, `FIXME`, `XXX`), an all-caps word alone on a line, and an all-caps word in angle
 * brackets. The two lists below say which of those are real, each with its reason.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const SCANNED = [
    /^docs\//,
    /^\.claude\/rules\//,
    /^CLAUDE\.md$/,
    /^packages\/sdk\/template\/claude\/skills\//,
];
/* a whole word, bare or wrapped in Markdown's `_..._` (an underscore inside `TBD_ONE` is part of a name) */
const PLACEHOLDER_WORD =
    /(?<![A-Za-z0-9_])(TIMINGS|TBD|TODO|FIXME|XXX)(?![A-Za-z0-9_])|(?<![A-Za-z0-9])_+(TIMINGS|TBD|TODO|FIXME|XXX)_+(?![A-Za-z0-9])/g;
/* an all-caps word that is the whole line, bare or as a list item (`-`, `*`, `1.`, `- [ ]`) or in
 * emphasis (`**W**`, `_W_`); one in a code span (`W`) is a mention and isn't looked for */
const ALONE_ON_LINE =
    /^\s*(?:(?:[-*+]|\d+[.)])\s+)?(?:\[[ xX]\]\s+)?[*_]*([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)[*_]*\s*$/;
const IN_ANGLE_BRACKETS = /<([A-Z][A-Z0-9_-]*)>/g;

/* `<WORD>` the docs use on purpose, as a slot the reader fills: the disc's serial, a button, a
 * process id, the Inno uninstaller's number, a game's id (`<GAME>_ROM`), a type parameter. */
const USAGE_PLACEHOLDERS = new Set([
    'SERIAL',
    'N',
    'I',
    'T',
    'NNN',
    'NNNN',
    'BUTTON',
    'PID',
    'TITLE_ID',
    'YYYY-MM-DD',
    'GAME',
    'OBJECT',
]);

/* A placeholder word a file names as its subject, or as content of its own, with why. */
const REAL_WORDS: Record<string, { words: string[]; why: string }> = {
    '.claude/rules/fail-loud.md': {
        words: ['TODO'],
        why: 'quotes the old rule that took a `// TODO` as a catch comment',
    },
    'packages/sdk/template/claude/skills/build-gameslate-plugin/ref-manuals.md': {
        words: ['TODO'],
        why: "describes the guide scaffold's `'TODO'` text and the test that fails while one is left",
    },
    'docs/specs/placeholders.md': {
        words: ['TIMINGS', 'TBD', 'TODO', 'FIXME', 'XXX'],
        why: 'the criteria name the words the check forbids',
    },
    'docs/emulator-driving.md': {
        words: ['LIST'],
        why: 'a line of the GameShark cheat file the example shows, in a code block',
    },
};

/** `file:line: text` for each tracked or new scanned line holding a placeholder nobody allowed. */
function placeholdersIn(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    const files = execFileSync(
        'git',
        ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
        { cwd: root, encoding: 'utf8', env },
    )
        .split('\0')
        .filter(f => SCANNED.some(re => re.test(f)))
        /* a file removed from the tree but not yet from the index is listed and gone */
        .filter(f => fs.existsSync(path.join(root, f)));
    const found: string[] = [];
    for (const file of files) {
        const allowed = REAL_WORDS[file]?.words ?? [];
        const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
        lines.forEach((line, i) => {
            const alone = ALONE_ON_LINE.exec(line)?.[1];
            const words = [
                ...[...line.matchAll(PLACEHOLDER_WORD)].map(m => m[1] ?? m[2]),
                ...(alone !== undefined && alone.length >= 3 ? [alone] : []),
                ...[...line.matchAll(IN_ANGLE_BRACKETS)]
                    .map(m => m[1])
                    .filter(w => w !== undefined && !USAGE_PLACEHOLDERS.has(w)),
            ].filter(w => w !== undefined && !allowed.includes(w));
            if (words.length > 0) found.push(`${file}:${i + 1}: ${line.trim()}`);
        });
    }
    return found;
}

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe('placeholders in docs', () => {
    it('PLACEHOLDER-01: flags a placeholder word, a word alone on a line and one in angle brackets, in tracked and new files', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-placeholder-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            for (const sub of ['docs', '.claude/rules', 'src']) {
                fs.mkdirSync(path.join(dir, sub), { recursive: true });
            }
            fs.writeFileSync(path.join(dir, 'docs/tracked.md'), 'Timings:\n\nTIMINGS\n');
            fs.writeFileSync(path.join(dir, 'docs/new.md'), 'Ends in <TBD> here.\nTODO: later\n');
            fs.writeFileSync(path.join(dir, '.claude/rules/new.md'), '- FIXME\nXXX\n');
            fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'Run <COMMAND> now.\n');
            fs.writeFileSync(path.join(dir, 'docs/ignored.md'), 'TBD\n');
            fs.writeFileSync(path.join(dir, '.gitignore'), 'docs/ignored.md\n');
            fs.writeFileSync(path.join(dir, 'src/code.ts'), '// TODO\n');
            execFileSync('git', ['add', 'docs/tracked.md'], { cwd: dir, env: outsideGit });
            expect(placeholdersIn(dir, outsideGit).sort()).toEqual([
                '.claude/rules/new.md:1: - FIXME',
                '.claude/rules/new.md:2: XXX',
                'CLAUDE.md:1: Run <COMMAND> now.',
                'docs/new.md:1: Ends in <TBD> here.',
                'docs/new.md:2: TODO: later',
                'docs/tracked.md:3: TIMINGS',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('PLACEHOLDER-01: finds a word in underscores or emphasis, and a lone word as a bold, numbered or checkbox item', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-placeholder-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            fs.mkdirSync(path.join(dir, 'docs'));
            const lines = [
                'took _TBD_ seconds',
                'took *TODO* seconds',
                '**PENDING**',
                '_PENDING_',
                '1. PENDING',
                '- [ ] PENDING',
                '- [x] **PENDING**',
                'plain TBD_ONE and a TBDS word',
                'GET_ALL in a sentence',
            ];
            fs.writeFileSync(path.join(dir, 'docs/shapes.md'), `${lines.join('\n')}\n`);
            expect(placeholdersIn(dir, outsideGit).map(l => l.split(':')[1])).toEqual([
                '1',
                '2',
                '3',
                '4',
                '5',
                '6',
                '7',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('PLACEHOLDER-02: spares the usage placeholders, lower case and the words a file allows for a reason', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-placeholder-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            fs.mkdirSync(path.join(dir, 'docs'));
            fs.mkdirSync(path.join(dir, '.claude/rules'), { recursive: true });
            fs.writeFileSync(
                path.join(dir, 'docs/ok.md'),
                'The `<SERIAL>.<crc>` folder, `<id>`, `<sha7>`, `<GAME>_ROM`.\ntodo and Tbd are words.\nGET and POST in a sentence.\n',
            );
            fs.writeFileSync(path.join(dir, '.claude/rules/fail-loud.md'), 'even `// TODO`\n');
            fs.writeFileSync(path.join(dir, 'docs/emulator-driving.md'), 'LIST\n');
            expect(placeholdersIn(dir, outsideGit)).toEqual([]);
            fs.writeFileSync(path.join(dir, 'docs/emulator-driving.md'), 'LIST\nTODO\n');
            expect(placeholdersIn(dir, outsideGit)).toEqual(['docs/emulator-driving.md:2: TODO']);
            /* every match on a line counts: an allowed word doesn't hide a forbidden one */
            fs.writeFileSync(path.join(dir, 'docs/emulator-driving.md'), 'LIST LIST\n');
            fs.writeFileSync(path.join(dir, '.claude/rules/fail-loud.md'), 'TODO and TODO\n');
            expect(placeholdersIn(dir, outsideGit)).toEqual([]);
            fs.writeFileSync(path.join(dir, '.claude/rules/fail-loud.md'), 'TODO then TBD\n');
            expect(placeholdersIn(dir, outsideGit)).toEqual([
                '.claude/rules/fail-loud.md:1: TODO then TBD',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('PLACEHOLDER-03: no tracked or new doc, rule, CLAUDE.md or plugin skill holds one', () => {
        expect(placeholdersIn(ROOT)).toEqual([]);
    });
    it('keeps a reason beside every word it allows', () => {
        for (const entry of Object.values(REAL_WORDS)) expect(entry.why.length).toBeGreaterThan(10);
    });
});
