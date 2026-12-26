/* The checks of tools/ui-check-manual.mjs that belong to one page kind. */

import { contrast } from './css-colour.mjs';

/** REFMAN-48, REFMAN-50: a note's size and colour, and the Castle row's words on a phone. */
function notesAndWords({ m, save, where, width }, ok) {
    ok(m.note?.size === '15px', `REFMAN-48: ${where}: a note is ${m.note?.size}, not 15px`);
    ok(m.note?.color === 'rgb(42, 35, 22)', `REFMAN-48: ${where}: a note is ${m.note?.color}`);
    if (save === 'full' && width < 600)
        ok(
            m.openWords && m.openWords.w <= 1 && m.openWords.titleH < 30,
            `REFMAN-50: ${where}: "Open to you" is drawn beside the title (${m.openWords?.w} px, title ${m.openWords?.titleH} px)`,
        );
}

/** The checks that are one kind's own: its cards, what is held back, what it never names. */
const KIND_CHECKS = {
    obstacles({ m, save, where, width }, ok) {
        notesAndWords({ m, save, where, width }, ok);
        ok(m.obstacles === 4, `REFMAN-34: ${where} has ${m.obstacles} cards, not 4`);
        ok(
            m.obstaclesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-34: ${where} has ${m.obstaclesHeld} held-back cards`,
        );
        ok(
            m.open === (save === 'new' ? 0 : 3),
            `REFMAN-11: ${where} says "Open to you" on ${m.open} cards`,
        );
        ok(
            save === 'new' || (m.text.includes('Brass Key') && !m.text.includes('?')),
            `REFMAN-34: ${where} does not name an owned item`,
        );
        ok(
            save === 'full' || !m.text.includes('The Vault'),
            `REFMAN-34: ${where} names the held-back obstacle`,
        );
    },
    bestiary({ m, save, where }, ok) {
        ok(m.lede === 'italic', `REFMAN-44: ${where}: the intro is ${m.lede}, not italic`);
        ok(
            m.chip === 'rgb(217, 203, 166)',
            `REFMAN-44: ${where}: the chosen chip is ${m.chip}, not the paper's`,
        );
        ok(m.tiles === 3, `REFMAN-33: ${where} has ${m.tiles} tiles, not 3`);
        ok(
            m.tilesHeld === (save === 'new' ? 2 : 0),
            `REFMAN-33: ${where} has ${m.tilesHeld} held-back tiles`,
        );
        ok(
            save === 'full' || !/Ghoul|Skeleton/.test(m.text),
            `REFMAN-33: ${where} names a held-back enemy`,
        );
    },
    story({ m, where }, ok) {
        ok(
            m.note && m.note.size === m.note.paragraph,
            `REFMAN-48: ${where}: a note is ${m.note?.size}, the paragraph ${m.note?.paragraph}`,
        );
    },
    people({ m, save, where }, ok) {
        ok(m.cards === 2, `REFMAN-28: ${where} has ${m.cards} cards, not 2`);
        ok(
            m.held === (save === 'new' ? 1 : 0),
            `REFMAN-28: ${where} has ${m.held} held-back cards`,
        );
        ok(m.heldHasImage === 0, `REFMAN-28: ${where}: a held-back card has a picture`);
        ok(
            save === 'full' || !m.text.includes('pale duke'),
            `REFMAN-28: ${where} names the held-back person`,
        );
    },
    controls({ m, save, where, width }, ok) {
        ok(
            m.arrow && m.arrow.content !== 'none' && m.arrow.closed !== m.arrow.open,
            `REFMAN-49: ${where}: the folded card has no indicator that turns when open`,
        );
        ok(m.ctl === 2, `REFMAN-29: ${where} has ${m.ctl} text cards under the pad, not 2`);
        ok(
            m.ctlHeld === (save === 'new' ? 1 : 0),
            `REFMAN-29: ${where} has ${m.ctlHeld} held-back text cards`,
        );
        ok(
            save === 'full' || !m.text.includes('Poison'),
            `REFMAN-29: ${where} names the held-back text`,
        );
        /* REFMAN-36: the iPad's page is wide enough for the labelled pad (696 px), a phone's draws it narrow */
        ok(
            m.lines > 0 === width >= 700,
            `REFMAN-36: ${where}: ${m.lines} label lines on a ${m.pageWidth} px page`,
        );
    },
    onScreen({ m, where }, ok) {
        ok(
            m.marks.length === 4 && m.marks.every(Boolean),
            `REFMAN-30: ${where}: ${m.marks.length} marks, not all on the picture`,
        );
        const { disc, ring, figure } = m.markColours;
        ok(
            contrast(disc, ring) >= 3 && contrast(disc, figure) >= 4.5,
            `REFMAN-30: ${where}: a mark is ${figure} on ${disc} in a ring of ${ring}: too little contrast`,
        );
        ok(
            Math.abs(m.pictureShape - 1024 / 960) < 0.02,
            `REFMAN-30: ${where}: the picture is ${m.pictureShape.toFixed(2)} wide to tall, not its own 1.07`,
        );
        ok(m.unnumbered === 1, `REFMAN-30: ${where}: ${m.unnumbered} unnumbered callouts, not 1`);
    },
    items({ m, save, where }, ok) {
        ok(m.tiles === 2, `REFMAN-31: ${where} has ${m.tiles} tiles, not 2`);
        ok(
            m.tilesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-31: ${where} has ${m.tilesHeld} held-back tiles`,
        );
        ok(
            save === 'full' || !m.text.includes('The Crown'),
            `REFMAN-31: ${where} names the held-back relic`,
        );
    },
    weapons({ m, where }, ok) {
        const broken = m.names.filter(n => n.lines > 1).map(n => n.word);
        ok(m.names.length >= 4, `REFMAN-43: ${where}: only ${m.names.length} one-word names`);
        ok(broken.length === 0, `REFMAN-43: ${where}: broken words ${broken.join(', ')}`);
        ok(m.tiles === 63, `REFMAN-31: ${where} has ${m.tiles} tiles, not 63`);
        ok(m.pageHeight < 3400, `REFMAN-31: ${where}: 63 weapons are ${m.pageHeight} px tall`);
    },
    moves({ m, save, where }, ok) {
        ok(m.moves === 2, `REFMAN-32: ${where} has ${m.moves} cards, not 2`);
        ok(
            m.movesHeld === (save === 'new' ? 1 : 0),
            `REFMAN-32: ${where} has ${m.movesHeld} held-back cards`,
        );
        ok(
            m.arrows === 2 - m.movesHeld,
            `REFMAN-32: ${where}: ${m.arrows} arrows, a held-back card must have none`,
        );
        ok(
            save === 'full' || !m.text.includes('Gale'),
            `REFMAN-32: ${where} names the held-back spell`,
        );
    },
};

export const kindChecks = (c, ok) => KIND_CHECKS[c.kind]?.(c, ok);
