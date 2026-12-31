import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GAMES_WITHOUT_CAVEATS } from './held-marks.js';

/*
 * A listed game's README says what ships with values nobody has seen: a `## Caveats` section with
 * entries, before `## Limitations`, or, when every value read was seen on screen, the one fixed line
 * below before `## Limitations`; never both. The markers "(untested)", "(not seen)" and "(no run)", or
 * a bullet that starts with "not seen" or "no run" (`- Gold: not seen`), stand in Caveats only, or on a
 * line that links to a Caveats section that exists (`#caveats`). The README is the one in the game's
 * folder: its `support.json` names the game, or the README's own frontmatter does where the record
 * hasn't moved there yet, or its folder's name does.
 * Why: on 2026-12-31 four games in a day (Final Fantasy IV, Secret of Mana, Super Mario RPG's
 * marks, Spyro 2) were sent back for values nobody had seen and no Caveats, and in a copy of
 * Final Fantasy IV every "(untested)" was deleted from the README with no test noticing.
 */
export const SEEN_LINE = 'Every value read was seen on screen.';

/* the marker forms the build skill prescribes, not the same words in a sentence ("there is no run button") */
const UNSEEN =
    /\(untested\)|\((?:not seen|no run)\)|^\s*[-*]\s+(?:\*\*)?(?:[^:\n]{1,60}:\s*(?:\*\*)?\s*)?(?:not seen|no run)\b/i;

interface Visible {
    /** the README's lines with its HTML comments and fenced code blocks emptied, line for line */
    lines: string[];
    /** a comment or a code block that never ends: what follows it can't be told from what it hides */
    problems: string[];
}

function visible(readme: string): Visible {
    const lines: string[] = [];
    let fence: string | undefined;
    let comment = false;
    for (const line of readme.split(/\r?\n/)) {
        if (fence !== undefined) {
            const closes = line.trim().startsWith(fence) && /^(`+|~+)$/.test(line.trim());
            if (closes) fence = undefined;
            lines.push('');
            continue;
        }
        let rest = line;
        if (comment) {
            const end = rest.indexOf('-->');
            if (end === -1) {
                lines.push('');
                continue;
            }
            rest = rest.slice(end + 3);
            comment = false;
        } else {
            const opens = /^\s*(`{3,}|~{3,})/.exec(rest)?.[1];
            if (opens !== undefined) {
                fence = opens;
                lines.push('');
                continue;
            }
        }
        let out = '';
        for (let start = rest.indexOf('<!--'); start !== -1; start = rest.indexOf('<!--')) {
            const end = rest.indexOf('-->', start + 4);
            out += rest.slice(0, start);
            if (end === -1) {
                rest = '';
                comment = true;
                break;
            }
            rest = rest.slice(end + 3);
        }
        lines.push(out + rest);
    }
    return {
        lines,
        problems: [
            ...(fence === undefined ? [] : ['a code block is never closed: the rest is not read']),
            ...(comment ? ['an HTML comment (<!--) is never closed: the rest is not read'] : []),
        ],
    };
}

/** What is wrong with a README, a line each; none when it says what it must. */
export function caveatProblems(readme: string): string[] {
    const { lines, problems } = visible(readme);
    const heading = (name: string) => lines.findIndex(l => new RegExp(`^## ${name}\\s*$`).test(l));
    const caveats = heading('Caveats');
    const limitations = heading('Limitations');
    const nextHeading = (from: number) => {
        const next = lines.findIndex((l, i) => i > from && /^## /.test(l));
        return next === -1 ? lines.length : next;
    };
    const seenLine = lines.findIndex(l => l.trim() === SEEN_LINE);
    const before = (at: number) => limitations === -1 || at < limitations;
    const entries =
        caveats === -1
            ? 0
            : lines.slice(caveats + 1, nextHeading(caveats)).filter(l => l.trim() !== '').length;
    if (caveats !== -1 && !before(caveats))
        problems.push('## Caveats comes after ## Limitations: put it before');
    else if (caveats === -1 && !(seenLine !== -1 && before(seenLine)))
        problems.push(`no ## Caveats before ## Limitations, and no line "${SEEN_LINE}"`);
    if (caveats !== -1 && entries === 0)
        problems.push('## Caveats has no entries: list what is unseen, or take the heading off');
    if (entries > 0 && seenLine !== -1)
        problems.push(`says "${SEEN_LINE}" and lists ## Caveats: only one can be true`);
    const inCaveats = (i: number) => caveats !== -1 && i > caveats && i < nextHeading(caveats);
    lines.forEach((line, i) => {
        const said = UNSEEN.exec(line)?.[0].trim();
        const linked = entries > 0 && /#caveats/i.test(line);
        if (said !== undefined && !inCaveats(i) && !linked)
            problems.push(
                `line ${i + 1} says "${said}" outside ## Caveats: ${line.trim()} (move this line to ## Caveats)`,
            );
    });
    return problems;
}

const SupportFileSchema = z.object({ gameId: z.string() });

/* plugin/<game>/README.md, plugin/README.md, and a README in any folder below that is a game's */
function gameReadmes(plugin: string): Array<{ gameId: string; text: string }> {
    const found: Array<{ gameId: string; text: string }> = [];
    const walk = (dir: string, depth: number) => {
        const file = path.join(dir, 'README.md');
        const support = path.join(dir, 'support.json');
        if (fs.existsSync(file)) {
            const text = fs.readFileSync(file, 'utf8');
            const record = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
            const fromFrontmatter = /^gameId:\s*["']?([^\s"']+)/m.exec(record)?.[1];
            const isGame = fs.existsSync(support) || fromFrontmatter !== undefined || depth <= 1;
            if (isGame) {
                const gameId = fs.existsSync(support)
                    ? SupportFileSchema.parse(JSON.parse(fs.readFileSync(support, 'utf8'))).gameId
                    : (fromFrontmatter ?? path.basename(dir));
                found.push({ gameId, text });
            }
        }
        for (const d of fs.readdirSync(dir, { withFileTypes: true }))
            if (d.isDirectory() && d.name !== 'node_modules' && !d.name.startsWith('.'))
                walk(path.join(dir, d.name), depth + 1);
    };
    walk(plugin, 0);
    return found;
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
const CAVEATS = readme('## Caveats\n\n- Gold: (untested), see [Limitations](#limitations).\n\n');

describe('a listed game says what ships unseen', () => {
    it.each([
        ['a Caveats section', CAVEATS],
        ['the one fixed line', SEEN],
        [
            'a link to a Caveats section that has entries',
            CAVEATS.replace('A map.', 'Mana (untested), see [Caveats](#caveats).'),
        ],
        ['a marker only in a comment', readme(`${SEEN_LINE}\n\n<!-- "(untested)" -->\n\n`)],
        ['a marker only in a code block', readme(`${SEEN_LINE}\n\n\`\`\`\n(untested)\n\`\`\`\n\n`)],
        [
            'a marker only in an indented code block',
            readme(`${SEEN_LINE}\n\n- Run:\n  \`\`\`\n  (untested)\n  \`\`\`\n\n`),
        ],
        ['CRLF line ends', SEEN.replace(/\n/g, '\r\n')],
        [
            '"no run" and "not seen" in a sentence',
            SEEN.replace('A map.', 'There is no run button; enemies not seen before.'),
        ],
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
            'a "(not seen)" under another heading',
            readme('## Caveats\n\n- x\n\n## Verification\n\nThe boss was (not seen).\n\n'),
            'says "(not seen)" outside',
        ],
        [
            'a "no run" bullet in Limitations',
            SEEN.replace('- none', '- Gold: no run'),
            'says "- Gold: no run" outside',
        ],
        [
            'a link to Caveats with no Caveats section',
            SEEN.replace('A map.', 'Gold (untested), see [Caveats](#caveats).'),
            'says "(untested)" outside',
        ],
        [
            'a link to an empty Caveats section',
            readme('## Caveats\n\n').replace('A map.', 'Gold (untested), see [Caveats](#caveats).'),
            'says "(untested)" outside',
        ],
        [
            'the fixed line and a Caveats section with entries',
            readme(`${SEEN_LINE}\n\n## Caveats\n\n- Gold: (untested)\n\n`),
            'and lists ## Caveats: only one can be true',
        ],
        ['an empty Caveats heading', readme('## Caveats\n\n'), '## Caveats has no entries'],
        [
            'an HTML comment that never ends',
            SEEN.replace('A map.', '<!-- "(untested)" is not in a comment'),
            'an HTML comment (<!--) is never closed',
        ],
        [
            'a code block that never ends',
            SEEN.replace('A map.', '```\n(untested)'),
            'a code block is never closed',
        ],
    ])('TEMPLATE-27: refuses %s', (_, text, problem) => {
        expect(caveatProblems(text).join('\n')).toContain(problem);
    });

    it('TEMPLATE-27: a marker left in Limitations is told to move to ## Caveats', () => {
        expect(caveatProblems(SEEN.replace('- none', '- **Not seen**: Gold')).join('\n')).toContain(
            '(move this line to ## Caveats)',
        );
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

    it('TEMPLATE-27: a README is a game by its support.json, its frontmatter or its folder, nested ones too', () => {
        const plugin = fs.mkdtempSync(path.join(os.tmpdir(), 'caveats-'));
        try {
            const write = (dir: string, file: string, text: string) => {
                fs.mkdirSync(path.join(plugin, dir), { recursive: true });
                fs.writeFileSync(path.join(plugin, dir, file), text);
            };
            const bare = readme('');
            write('plain', 'README.md', bare);
            write('crlf', 'README.md', `---\r\ngameId: crlf-game\r\n---\r\n${bare}`);
            write('late', 'README.md', `intro\n---\ngameId: late-game\n---\n${bare}`);
            write('psx/deep', 'README.md', bare);
            write('psx/deep', 'support.json', JSON.stringify({ gameId: 'deep-game' }));
            write('psx/deep/maps', 'README.md', bare);
            expect(gamesWithoutCaveats(plugin, []).map(p => p.split(':')[0])).toEqual([
                'crlf-game',
                'late',
                'plain',
                'deep-game',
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
