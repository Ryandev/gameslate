import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

/*
 * A listed game's README says what ships with values nobody has seen: a `## Caveats` section
 * before `## Limitations`, or, when every value read was seen on screen, the one fixed line below
 * before `## Limitations`. "(untested)", "not seen" and "no run" stand in Caveats only, or on a
 * line that links to it (`#caveats`). The README is the one in the game's folder: its `support.json`
 * names the game, or the README's own frontmatter does where the record hasn't moved there yet.
 * Why: on 2026-12-31 four games in a day (Final Fantasy IV, Secret of Mana, Super Mario RPG's
 * marks, Spyro 2) were sent back for values nobody had seen and no Caveats, and in a copy of
 * Final Fantasy IV every "(untested)" was deleted from the README with no test noticing.
 */
export const SEEN_LINE = 'Every value read was seen on screen.';

/*
 * The games of this repo that lack it, by game id (`support.json`'s `gameId`). A new repo's list
 * is empty and a game is never added to it. It only shrinks: a game here that now passes, or whose
 * README is gone, fails the test until it is taken off.
 */
const GAMES_WITHOUT_CAVEATS: readonly string[] = [];

const UNSEEN = /\(untested\)|\bnot seen\b|\bno run\b/i;

/** The README with its HTML comments and fenced code blocks emptied, line for line. */
const visibleLines = (readme: string): string[] =>
    readme
        .replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ''))
        .replace(/^```[\s\S]*?^```/gm, c => c.replace(/[^\n]/g, ''))
        .split('\n');

/** What is wrong with a README, a line each; none when it says what it must. */
export function caveatProblems(readme: string): string[] {
    const lines = visibleLines(readme);
    const heading = (name: string) => lines.findIndex(l => new RegExp(`^## ${name}\\s*$`).test(l));
    const caveats = heading('Caveats');
    const limitations = heading('Limitations');
    const nextHeading = (from: number) => {
        const next = lines.findIndex((l, i) => i > from && /^## /.test(l));
        return next === -1 ? lines.length : next;
    };
    const problems: string[] = [];
    const seenLine = lines.findIndex(l => l.trim() === SEEN_LINE);
    const before = (at: number) => limitations === -1 || at < limitations;
    if (caveats !== -1 && !before(caveats))
        problems.push('## Caveats comes after ## Limitations: put it before');
    else if (caveats === -1 && !(seenLine !== -1 && before(seenLine)))
        problems.push(`no ## Caveats before ## Limitations, and no line "${SEEN_LINE}"`);
    const inCaveats = (i: number) => caveats !== -1 && i > caveats && i < nextHeading(caveats);
    lines.forEach((line, i) => {
        const said = UNSEEN.exec(line)?.[0];
        if (said !== undefined && !inCaveats(i) && !/#caveats/i.test(line))
            problems.push(`line ${i + 1} says "${said}" outside ## Caveats: ${line.trim()}`);
    });
    return problems;
}

const SupportFileSchema = z.object({ gameId: z.string() });

/* plugin/<game>/README.md, and plugin/README.md in a plugin of one game */
function gameReadmes(plugin: string): Array<{ gameId: string; text: string }> {
    const folders = fs
        .readdirSync(plugin, { withFileTypes: true })
        .filter(d => d.isDirectory())
        .map(d => path.join(plugin, d.name, 'README.md'));
    return [path.join(plugin, 'README.md'), ...folders]
        .filter(p => fs.existsSync(p))
        .flatMap(p => {
            const text = fs.readFileSync(p, 'utf8');
            const support = path.join(path.dirname(p), 'support.json');
            const gameId = fs.existsSync(support)
                ? SupportFileSchema.parse(JSON.parse(fs.readFileSync(support, 'utf8'))).gameId
                : /^---\n[\s\S]*?^gameId: *(\S+)/m.exec(text)?.[1];
            return gameId === undefined ? [] : [{ gameId, text }];
        });
}

/** Every game's problems, and the games on `standing` that no longer belong there. */
export function gamesWithoutCaveats(plugin: string, standing: readonly string[]): string[] {
    const readmes = gameReadmes(plugin);
    return [
        ...readmes.flatMap(({ gameId, text }) => {
            const problems = caveatProblems(text);
            if (standing.includes(gameId))
                return problems.length === 0
                    ? [`${gameId}: now has its Caveats: take it off GAMES_WITHOUT_CAVEATS`]
                    : [];
            return problems.map(p => `${gameId}: ${p}`);
        }),
        ...standing
            .filter(id => !readmes.some(r => r.gameId === id))
            .map(id => `${id}: on GAMES_WITHOUT_CAVEATS but has no README here: take it off`),
    ];
}

const readme = (middle: string) =>
    `# Game\n\n## Map\n\nA map.\n\n${middle}## Limitations\n\n- none\n`;
const SEEN = readme(`${SEEN_LINE}\n\n`);

describe('a listed game says what ships unseen', () => {
    it.each([
        [
            'a Caveats section',
            readme('## Caveats\n\n- Gold: (untested), see [Limitations](#limitations).\n\n'),
        ],
        ['the one fixed line', SEEN],
        ['a link to Caveats on the line', `${SEEN}\n- Mana: not seen, see [Caveats](#caveats).\n`],
        ['a marker only in a comment', readme(`${SEEN_LINE}\n\n<!-- "(untested)" -->\n\n`)],
        ['a marker only in a code block', readme(`${SEEN_LINE}\n\n\`\`\`\n(untested)\n\`\`\`\n\n`)],
    ])('TEMPLATE-27: takes %s', (_, text) => {
        expect(caveatProblems(text)).toEqual([]);
    });

    it.each([
        ['no section and no line', readme(''), 'no ## Caveats before ## Limitations'],
        ['the line after Limitations', `${readme('')}\n${SEEN_LINE}\n`, 'no ## Caveats before'],
        [
            'Caveats after Limitations',
            `${readme('')}\n## Caveats\n\n- x\n`,
            'comes after ## Limitations',
        ],
        [
            'an "(untested)" left in Limitations',
            SEEN.replace('- none', '- Gold is (untested)'),
            'says "(untested)" outside ## Caveats',
        ],
        [
            'a "not seen" under another heading',
            readme('## Caveats\n\n- x\n\n## Verification\n\nThe boss was not seen.\n\n'),
            'says "not seen" outside',
        ],
        [
            '"no run" in the Map',
            SEEN.replace('A map.', 'No run shows it.'),
            'says "No run" outside',
        ],
    ])('TEMPLATE-27: refuses %s', (_, text, problem) => {
        expect(caveatProblems(text).join('\n')).toContain(problem);
    });

    it('TEMPLATE-27: a game on the list that passes now, or has no README, is told to come off it', () => {
        const plugin = fs.mkdtempSync(path.join(os.tmpdir(), 'caveats-'));
        try {
            const write = (game: string, text: string) => {
                fs.mkdirSync(path.join(plugin, game), { recursive: true });
                fs.writeFileSync(path.join(plugin, game, 'README.md'), text);
                fs.writeFileSync(
                    path.join(plugin, game, 'support.json'),
                    JSON.stringify({ gameId: game }),
                );
            };
            write('good', SEEN);
            write('bare', readme(''));
            write('old', readme(''));
            write('mended', SEEN);
            expect(gamesWithoutCaveats(plugin, ['old', 'mended', 'gone'])).toEqual([
                `bare: no ## Caveats before ## Limitations, and no line "${SEEN_LINE}"`,
                'mended: now has its Caveats: take it off GAMES_WITHOUT_CAVEATS',
                'gone: on GAMES_WITHOUT_CAVEATS but has no README here: take it off',
            ]);
        } finally {
            fs.rmSync(plugin, { recursive: true });
        }
    });

    it('TEMPLATE-27: every game of this plugin says what ships unseen', () => {
        /* one text, not a list: vitest's summary shortens a list to "Array(1)" and hides the game */
        expect(gamesWithoutCaveats(import.meta.dirname, GAMES_WITHOUT_CAVEATS).join('\n')).toBe('');
    });
});
