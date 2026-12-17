import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * No walkthroughs, FAQs, briefings or game saves in the repo (.claude/rules/data-licensing.md): they
 * are other people's text or the game's data, read for fact-checking and kept in a scratch folder.
 * This fails on any tracked document-type or N64 save file outside a short allowlist.
 *
 * The same file is the core's `tests/tracked-documents.test.ts` and the plugin template's
 * `plugin/tracked-documents.test.ts`; the template test fails when they differ.
 */
const DOCUMENT = /\.(pdf|html?|docx?|rtf|epub|txt|eep|mpk|sra|fla|saveram)$/i;
const ALLOWED: RegExp[] = [
    /* the core web app's entry page */
    /^packages\/web\/index\.html$/,
    /* licence and notice texts, which must travel with what they cover */
    /(^|\/)(LICENSE|COPYING|THIRD_PARTY)[^/]*\.txt$/i,
    /(^|\/)OFL\.txt$/,
    /* golden test fixtures (a parser's expected text output) */
    /(^|\/)fixtures\/.*\.txt$/,
];

/* the git-ignored folder for guides and drafts: ignored isn't enough, `git add -f` gets past it */
const PRIVATE = /^private\//;

/** Tracked paths that look like a document someone else wrote, or sit in `private/`. */
export function findDocuments(paths: string[]): string[] {
    return paths.filter(
        p => PRIVATE.test(p) || (DOCUMENT.test(p) && !ALLOWED.some(allowed => allowed.test(p))),
    );
}

/*
 * The tracked paths and the new ones git doesn't ignore: a file is tracked only once it's
 * committed, so a check of `git ls-files` alone passed the core's `602cbf8`, which added a .txt
 * (2026-12-16), and CI failed it. Anything a commit could add is checked.
 */
function repoPaths(root: string, env: NodeJS.ProcessEnv = process.env): string[] {
    return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
        cwd: root,
        encoding: 'utf8',
        env,
    })
        .split('\0')
        .filter(Boolean);
}

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
}).trim();

/* a temporary repo's git calls take none of the GIT_* a pre-commit hook sets, which name the outer
 * repo (secret-check.test.ts: on 2026-12-14 a check run inside a commit's hook failed on them) */
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

describe('tracked documents', () => {
    it('flags anything tracked under private/, whatever its type', () => {
        expect(
            findDocuments(['private/oot/master.md', 'private/notes.json', 'docs/private.md']),
        ).toEqual(['private/oot/master.md', 'private/notes.json']);
    });

    it('the allowlist spares licences, fixtures and the web entry page, and nothing else', () => {
        expect(
            findDocuments([
                'packages/web/index.html',
                'LICENSE.txt',
                'tools/fixtures/doom/COPYING-freedoom.txt',
                'packages/web/public/fonts/OFL.txt',
                'dist/THIRD_PARTY_LICENSES.txt',
                'plugin/soh/fixtures/tiny/check-notes.golden.txt',
                'plugin/live.ts',
                'README.md',
            ]),
        ).toEqual([]);
        expect(
            findDocuments([
                'x.pdf',
                'docs/guide.txt',
                'plugin/ts2/siberia-faq.TXT',
                'scratch/bellaonline.htm',
                'plugin/index.html',
                'briefing.docx',
                'notes.rtf',
                'book.epub',
                'verify/game.eep',
                'saves/game.mpk',
                'game.sra',
                'game.fla',
                'Game.Movie.SaveRAM',
            ]),
        ).toHaveLength(13);
    });
    it('lists the new files git does not ignore, as well as the tracked ones', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-tracked-documents-'));
        try {
            execFileSync('git', ['init', '-q'], { cwd: dir, env: outsideGit });
            for (const name of ['.gitignore', 'tracked.pdf', 'guide.txt', 'ignored.txt'])
                fs.writeFileSync(
                    path.join(dir, name),
                    name === '.gitignore' ? 'ignored.txt\n' : '',
                );
            execFileSync('git', ['add', 'tracked.pdf'], { cwd: dir, env: outsideGit });
            expect(findDocuments(repoPaths(dir, outsideGit)).sort()).toEqual([
                'guide.txt',
                'tracked.pdf',
            ]);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });
    it('no walkthrough, FAQ or briefing is tracked or about to be', () => {
        expect(findDocuments(repoPaths(ROOT))).toEqual([]);
    });
});
