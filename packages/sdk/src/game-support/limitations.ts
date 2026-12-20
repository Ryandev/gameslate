/*
 * The per-game README's `## Limitations` section: what a player will find incomplete or wrong,
 * one labelled bullet per limitation, so every game's list reads the same way.
 */

const LIMITATIONS_HEADING = '## Limitations';

/* every top-level Limitations bullet opens with one of these, in this order (player's view first) */
const LIMITATION_LABELS = [
    '**Not tracked:**',
    '**Not shown:**',
    '**Can be wrong:**',
    '**Not supported:**',
] as const;

/* a list item: its indent, marker and the spaces before its text (numbered items count too) */
const LIST_ITEM = /^( {0,3})([-*+]|\d+[.)])( +)(.*)$/;
/* `* * *`, `---`: a divider, not a bullet */
const THEMATIC_BREAK = /^ {0,3}([-*_])( *\1){2,} *$/;
const FENCE = /^ {0,3}(```|~~~)/;
const SECTION_END = /^ {0,3}#{1,2}\s/;

/* the section's lines up to the next heading of level 1 or 2, fenced code left out; undefined
 * when there is no `## Limitations` */
function findSectionLines(body: string): string[] | undefined {
    const lines = body.split(/\r?\n/);
    const start = lines.findIndex(l => l.trimEnd() === LIMITATIONS_HEADING);
    if (start < 0) return undefined;
    const kept: string[] = [];
    let inFence = false;
    for (const line of lines.slice(start + 1)) {
        if (FENCE.test(line)) inFence = !inFence;
        else if (inFence) continue;
        else if (SECTION_END.test(line)) break;
        else kept.push(line);
    }
    return kept;
}

/* The top-level items' text. As in CommonMark, an item is nested when it is indented as far as
 * the text of the top-level item above it (2 spaces under `- `, 3 under `1. `), and top level
 * when indented less. A paragraph after a blank line ends the list. */
function topLevelItems(lines: readonly string[]): string[] {
    const items: string[] = [];
    /* where the text of the last top-level item starts; undefined outside a list */
    let textColumn: number | undefined;
    let afterBlank = false;
    for (const line of lines) {
        if (line.trim() === '') {
            afterBlank = true;
            continue;
        }
        const indent = line.length - line.trimStart().length;
        const item = THEMATIC_BREAK.test(line) ? null : LIST_ITEM.exec(line);
        const topLevel = textColumn === undefined || indent < textColumn;
        if (item && topLevel) {
            const [, lead = '', marker = '', gap = '', text = ''] = item;
            items.push(text);
            textColumn = lead.length + marker.length + gap.length;
        } else if (!item && afterBlank && topLevel) textColumn = undefined;
        afterBlank = false;
    }
    return items;
}

/** Checks the Limitations section's shape: labelled top-level bullets, labels in order. */
export function checkLimitationsSection(body: string, problems: string[]): void {
    const lines = findSectionLines(body);
    if (lines === undefined) return;
    const bullets = topLevelItems(lines);
    const labelList = LIMITATION_LABELS.join(', ');
    if (bullets.length === 0) {
        problems.push(
            `section "${LIMITATIONS_HEADING}" has no bullets: start each with ${labelList}`,
        );
        return;
    }
    let lastRank = 0;
    bullets.forEach((text, i) => {
        const rank = LIMITATION_LABELS.findIndex(label => text.startsWith(label));
        const label = LIMITATION_LABELS[rank];
        if (label === undefined) {
            problems.push(
                `"${LIMITATIONS_HEADING}" bullet ${i + 1} doesn't start with ${labelList}: "${text.slice(0, 40)}"`,
            );
        } else if (text.slice(label.length).trim() === '') {
            problems.push(
                `"${LIMITATIONS_HEADING}" bullet ${i + 1} (${label}) says nothing after its label`,
            );
        } else if (rank < lastRank) {
            problems.push(
                `"${LIMITATIONS_HEADING}" bullet ${i + 1} (${label}) comes after ${LIMITATION_LABELS[lastRank]}: keep the labels in the order ${labelList}`,
            );
        } else {
            lastRank = rank;
        }
    });
}
