import { execFileSync } from 'node:child_process';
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

function trackedPaths(): string[] {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {
        cwd: import.meta.dirname,
        encoding: 'utf8',
    }).trim();
    return execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
        .split('\0')
        .filter(Boolean);
}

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
    it('no walkthrough, FAQ or briefing is tracked', () => {
        expect(findDocuments(trackedPaths())).toEqual([]);
    });
});
