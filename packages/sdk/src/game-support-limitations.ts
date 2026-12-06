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

/* Markdown's top level: up to 3 spaces before the marker; numbered items count too */
const TOP_LEVEL_BULLET = /^ {0,3}(?:[-*+]|\d+[.)])\s+(.*)$/;
/* `* * *`, `---`: a divider, not a bullet */
const THEMATIC_BREAK = /^ {0,3}([-*_])( *\1){2,} *$/;
const FENCE = /^ {0,3}(```|~~~)/;
const SECTION_END = /^ {0,3}#{1,2}\s/;

/* the top-level bullets between `## Limitations` and the next heading of level 1 or 2, outside
 * code fences; undefined when there is no such section */
function findLimitationsBullets(body: string): string[] | undefined {
    const lines = body.split(/\r?\n/);
    const start = lines.findIndex(l => l.trimEnd() === LIMITATIONS_HEADING);
    if (start < 0) return undefined;
    const bullets: string[] = [];
    let inFence = false;
    for (const line of lines.slice(start + 1)) {
        if (FENCE.test(line)) inFence = !inFence;
        else if (inFence) continue;
        else if (SECTION_END.test(line)) break;
        else if (!THEMATIC_BREAK.test(line)) {
            const text = TOP_LEVEL_BULLET.exec(line)?.[1];
            if (text !== undefined) bullets.push(text);
        }
    }
    return bullets;
}

/** Checks the Limitations section's shape: labelled top-level bullets, labels in order. */
export function checkLimitationsSection(body: string, problems: string[]): void {
    const bullets = findLimitationsBullets(body);
    if (bullets === undefined) return;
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
