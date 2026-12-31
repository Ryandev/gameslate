import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/*
 * A game whose `support.json` calls a build `shared_save` names, in its README's `## Verification`,
 * a save anybody can fetch and check: where it was found and its sha1, together in one paragraph or
 * list entry (a nested entry belongs to the one it hangs from). The disc's own sha1 is no save's.
 * Why: the rule stood in memory-offsets.md alone, and by 2026-12-31 six of the ten games with
 * the label named no save's sha1, or not where it came from, so nobody could load the same file again.
 */
const SHA1 = /\b[0-9a-f]{40}\b/gi;
const DISC_LINE = /drive (?:sha1|disc-check)|run\.json/i;
const SAVE = /\bsaves?\b|\bmemory[- ]cards?\b/i;
const FOUND_AT = /https?:\/\/|\b[a-z0-9-]+\.(?:com|org|net|io|gg|info)\b|\b(?:GitHub|GameFAQs)\b/i;

const sha1sIn = (text: string): string[] => (text.match(SHA1) ?? []).map(s => s.toLowerCase());

/** The text under `## Verification`, up to the next heading of that level. */
function verificationOf(readme: string): string {
    const [, after = ''] = readme.split(/^## Verification[^\n]*$/m);
    return after.split(/^## /m)[0] ?? '';
}

/** Paragraphs and top-level list entries, each with what is nested under it. */
const entriesOf = (section: string): string[] => section.split(/\n(?=[-*] |\d+\. |#|\s*\n\S)/);

/** What is missing, or undefined when some entry names a save, where it was found and its sha1. */
export function evidenceProblem(readme: string, discSha1s: readonly string[]): string | undefined {
    const discs = new Set([
        ...discSha1s.map(s => s.toLowerCase()),
        ...readme.split('\n').flatMap(line => (DISC_LINE.test(line) ? sha1sIn(line) : [])),
    ]);
    const named = entriesOf(verificationOf(readme)).filter(
        entry => SAVE.test(entry) && sha1sIn(entry).some(sha1 => !discs.has(sha1)),
    );
    if (named.length === 0) return 'Verification names no save with its sha1';
    if (!named.some(entry => FOUND_AT.test(entry)))
        return 'Verification names a save and its sha1, but not where it was found';
    return undefined;
}

const SupportSchema = z.object({
    gameId: z.string(),
    builds: z.array(z.object({ verification: z.string() })),
});

/** The game's id when a build of it is `shared_save`: by its record, or its README's own where that hasn't moved. */
function sharedSaveGame(dir: string, readme: string): string | undefined {
    const file = path.join(dir, 'support.json');
    if (fs.existsSync(file)) {
        const support = SupportSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
        const labelled = support.builds.some(b => b.verification === 'shared_save');
        return labelled ? support.gameId : undefined;
    }
    const record = /^---\n([\s\S]*?)\n---\n/.exec(readme)?.[1] ?? '';
    if (!/^\s*(?:- )?verification: *shared_save\s*$/m.test(record)) return undefined;
    return /^gameId: *(\S+)/m.exec(record)?.[1] ?? path.basename(dir);
}

/** Every `shared_save` game under a plugin folder whose README lacks the evidence. */
export function gamesWithoutEvidence(plugin: string): string[] {
    const discs = sha1sIn(fs.readFileSync(path.join(plugin, 'manifest.json'), 'utf8'));
    const folders = fs
        .readdirSync(plugin, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => path.join(plugin, d.name));
    return [plugin, ...folders].flatMap(dir => {
        const file = path.join(dir, 'README.md');
        const readme = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        const game = sharedSaveGame(dir, readme);
        const problem = game === undefined ? undefined : evidenceProblem(readme, discs);
        return problem === undefined ? [] : [`${game}: ${problem}`];
    });
}

const DISC = '1'.repeat(40);
const CARD = 'a'.repeat(40);
const readmeWith = (verification: string) =>
    `# Game\n\n## Limitations\n\n- none\n\n## Verification\n\n${verification}\n`;
const NO_SHA1 = 'Verification names no save with its sha1';
const NO_PLACE = 'Verification names a save and its sha1, but not where it was found';

describe('a shared_save label names its save', () => {
    it.each([
        [
            'a save, its place and sha1',
            `- A save from https://example.org/a.zip (sha1 \`${CARD}\`)`,
        ],
        ['in capitals', `- A save from example.org (sha1 ${CARD.toUpperCase()})`],
        ['the file nested', `- Shared saves from GitHub:\n  - \`late.gci\` (sha1 ${CARD})`],
        ['a paragraph over lines', `One shared save, from GameFAQs,\nsha1 ${CARD}, loaded.`],
        ['beside the disc', `- Disc ${DISC}; the save (example.org) is ${CARD}`],
    ])('takes %s', (_, verification) => {
        expect(evidenceProblem(readmeWith(verification), [DISC])).toBeUndefined();
    });

    it.each([
        ['nothing but words', '- Eight shared saves from example.org were read.', NO_SHA1],
        ['a sha1 cut short', '- A save from example.org (sha1 aaaaaaaa…)', NO_SHA1],
        ["the pinned disc's sha1", `- Saves from example.org, on the disc ${DISC}`, NO_SHA1],
        [
            "a disc's sha1 no build pins",
            `- Saves from example.org, on ${CARD} (\`mabel drive sha1\`)`,
            NO_SHA1,
        ],
        [
            "TEMPLATE-26: a disc's sha1 by drive disc-check",
            `- Saves from example.org, on ${CARD} (\`mabel drive disc-check\`)`,
            NO_SHA1,
        ],
        ['a sha1 of something else', `- The program from example.org is ${CARD}`, NO_SHA1],
        ['no place', `- A shared save (sha1 ${CARD})`, NO_PLACE],
        [
            'the place in another entry',
            `- Shared saves, sha1 ${CARD}\n- The guide is at example.org`,
            NO_PLACE,
        ],
        [
            'the place in another paragraph',
            `A shared save, sha1 ${CARD}.\n\nThe guide is at example.org.`,
            NO_PLACE,
        ],
    ])('refuses %s', (_, verification, problem) => {
        expect(evidenceProblem(readmeWith(verification), [DISC])).toBe(problem);
    });

    it('refuses a save named outside Verification', () => {
        const save = `- A save from example.org (sha1 ${CARD})`;
        const before = `# Game\n\n## Map\n\n${save}\n\n## Verification\n\n- Played.\n`;
        expect(evidenceProblem(before, [])).toBe(NO_SHA1);
        expect(evidenceProblem(`${readmeWith('- Played.')}\n## Sources\n\n${save}\n`, [])).toBe(
            NO_SHA1,
        );
    });

    it('finds the games by their support.json, or by a README that still holds the record', () => {
        const plugin = fs.mkdtempSync(path.join(os.tmpdir(), 'verification-evidence-'));
        try {
            const write = (file: string, text: string) => {
                fs.mkdirSync(path.dirname(path.join(plugin, file)), { recursive: true });
                fs.writeFileSync(path.join(plugin, file), text);
            };
            const record = (gameId: string, verification: string) =>
                JSON.stringify({
                    gameId,
                    builds: [{ verification: 'unit_only' }, { verification }],
                });
            const older =
                '---\ngameId: g4\nbuilds:\n  - id: x\n    verification: shared_save\n---\n';
            write('manifest.json', JSON.stringify({ sha1: DISC }));
            write('good/support.json', record('g1', 'shared_save'));
            write('good/README.md', readmeWith(`- A save from example.org (sha1 ${CARD})`));
            write('bare/support.json', record('g2', 'shared_save'));
            write('bare/README.md', readmeWith(`- Saves from example.org, on ${DISC}`));
            write('played/support.json', record('g3', 'live_played'));
            write('played/README.md', readmeWith('- Played.'));
            write('older/README.md', `${older}${readmeWith('- Saves from example.org.')}`);
            expect(gamesWithoutEvidence(plugin)).toEqual([`g2: ${NO_SHA1}`, `g4: ${NO_SHA1}`]);
        } finally {
            fs.rmSync(plugin, { recursive: true });
        }
    });

    it('every shared_save game of this plugin names one', () => {
        /* one text, not a list: vitest's summary shortens a list to "Array(1)" and hides the game */
        expect(gamesWithoutEvidence(import.meta.dirname).join('\n')).toBe('');
    });
});
