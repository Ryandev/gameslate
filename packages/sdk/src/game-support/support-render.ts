import { guard } from '../guard.js';
import { renderSupportTable } from './game-support.js';
import { supportFromFile, type SupportFile } from './support-file.js';
import { partialFeatureIds } from './support-legacy.js';
import {
    supportGroupCount,
    supportGroups,
    supportStars,
    supportStarsText,
} from './support-stars.js';
import { GAME_SUPPORT_END, GAME_SUPPORT_START, markdownText } from './support-text.js';

/*
 * What a game's README shows of its `support.json`: a block between two markers, generated, so
 * the README and the record can't say different things (docs/specs/game-support.md, SUPPORT-08).
 */

export { GAME_SUPPORT_END, GAME_SUPPORT_START };

const SYSTEM_LABEL = { linux: 'Linux', windows: 'Windows' } as const;

const cell = markdownText;

function testedLines(file: SupportFile): string[] {
    if (!file.tested || file.tested.length === 0) return [];
    return [
        '',
        '**Tested**',
        '',
        '| Version | System | Runs in | How | By |',
        '|---|---|---|---|---|',
        ...file.tested.map(
            t =>
                `| ${cell(t.version)} | ${SYSTEM_LABEL[t.system]} | ${cell(t.runsIn)} | ${t.how} | ${t.testedBy} |`,
        ),
    ];
}

function linkLines(file: SupportFile): string[] {
    if (file.links.length === 0) return [];
    return [
        '',
        '**Links**',
        '',
        ...file.links.map(l => `- [${markdownText(l.label)}](${new URL(l.url).href})`),
    ];
}

function starsLines(file: SupportFile, today?: string): string[] {
    const stars = supportStars(file, today);
    /* the stars and the count of each group; the list of what is missing is the popup's */
    const counts = supportGroups(file).map(supportGroupCount).join(', ');
    const lines = ['', `**${supportStarsText({ ...stars, missing: [] })}**`, '', counts];
    if (stars.notInGame.length > 0) {
        const list = stars.notInGame.map(n => `${n.name} (${markdownText(n.reason)})`).join('; ');
        lines.push('', `Not in this game: ${list}`);
    }
    return lines;
}

/** The generated block, markers included: the game's table row, its stars, what was tested, the links. */
export function renderGameSupportBlock(file: SupportFile, today?: string): string {
    const support = { ...supportFromFile(file), title: file.displayName ?? file.title };
    return [
        GAME_SUPPORT_START,
        '',
        renderSupportTable([
            { support, readmeRelPath: 'README.md', partialIds: partialFeatureIds(file) },
        ]),
        ...starsLines(file, today),
        ...testedLines(file),
        ...linkLines(file),
        '',
        GAME_SUPPORT_END,
    ].join('\n');
}

const markerRange = (readme: string): { start: number; end: number } | undefined => {
    const start = readme.indexOf(GAME_SUPPORT_START);
    const end = readme.indexOf(GAME_SUPPORT_END);
    return start < 0 || end < start ? undefined : { start, end: end + GAME_SUPPORT_END.length };
};

/** Replaces the block between its markers; a README without them is refused. */
export function spliceGameSupportBlock(readme: string, file: SupportFile, today?: string): string {
    const range = markerRange(readme);
    guard(range, `README is missing ${GAME_SUPPORT_START} ... ${GAME_SUPPORT_END} markers`);
    return `${readme.slice(0, range.start)}${renderGameSupportBlock(file, today)}${readme.slice(range.end)}`;
}

/** The block in place when the README has its markers, else added under the README's title. */
export function insertGameSupportBlock(readme: string, file: SupportFile, today?: string): string {
    if (markerRange(readme)) return spliceGameSupportBlock(readme, file, today);
    const block = renderGameSupportBlock(file, today);
    const title = /^# .*(?:\r?\n|$)/m.exec(readme);
    if (!title) return `${block}\n\n${readme}`;
    const head = readme.slice(0, title.index + title[0].length);
    const rest = readme.slice(title.index + title[0].length).replace(/^(?:\r?\n)+/, '');
    return `${head.endsWith('\n') ? head : `${head}\n`}\n${block}\n\n${rest}`;
}

/** A README split into the YAML between its `---` lines (undefined when there is none) and the rest. */
export function splitSupportFrontmatter(readme: string): {
    yaml: string | undefined;
    body: string;
} {
    /* the closing `---` is a line of its own: after an empty YAML, or the last line of the file */
    const match =
        /^---\r?\n(?:---(?:\r?\n|$)|([\s\S]*?)\r?\n---(?:\r?\n|$))(?:\r?\n)*([\s\S]*)$/.exec(
            readme,
        );
    if (!match) return { yaml: undefined, body: readme };
    return { yaml: match[1] ?? '', body: match[2] ?? '' };
}

/** A README without its YAML. */
export const stripSupportFrontmatter = (readme: string): string =>
    splitSupportFrontmatter(readme).body;
