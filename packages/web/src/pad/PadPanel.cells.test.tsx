import { ReferenceEntrySchema, type ReferenceEntry } from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';

/* PADREF-56 to PADREF-59: the box's left column is the button's picture and a small caption, never
 * the button's name in words. A Castlevania-like fixture (made-up names, directions included). */

const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    short: label,
    buttons,
    ...extra,
});
const MOVES: ReferenceEntry = ReferenceEntrySchema.parse({
    id: 'moves',
    title: 'Moves',
    rows: [
        row('Jump', ['Cross']),
        row('Jump higher', ['Cross'], { when: ['held'] }),
        { ...row('Plain', ['Cross'], { when: ['tapped fast'] }), detail: 'Cross' },
        row('Jump again', ['Cross'], { when: ['pressed again', 'in the air'] }),
        row('Drop', ['Cross'], { with: ['dpad'], withDirection: 'down' }),
        row('Kick', ['Cross'], { with: ['dpad'], withDirection: 'Down', when: ['in the air'] }),
        row('Float', ['Cross'], { when: ['held', 'in the air'] }),
        row('Super jump', ['Cross'], { sequence: ['down', 'up'] }),
        row('Lean', ['Cross'], { with: ['dpad'] }),
        row('Throw', ['Square', 'Circle'], { with: ['dpad'], withDirection: 'up' }),
        row('Break free', ['Cross'], { when: ['tapped fast'] }),
        row('Run', ['dpad'], { when: ['tapped twice', 'held'] }),
        row('Walk', ['dpad']),
        row('Wing smash', ['Cross'], {
            when: ['held'],
            sequence: ['up', 'right', 'down', 'left', 'forward', 'back', 'up-forward', 'down-back'],
        }),
    ],
});

function open(button = 'Cross') {
    const r = render(
        <PadPanel
            pad="ps"
            entries={[MOVES]}
            view={() => 'shown'}
            needName={() => null}
            width={820}
        />,
    );
    act(() => {
        r.container
            .querySelector(`[data-label="${button}"]`)
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    return r;
}
const cell = (r: ReturnType<typeof open>, label: string) => {
    const use = [...r.container.querySelectorAll('.pad-use')].find(u =>
        u.querySelector('.pad-use-text')?.textContent?.startsWith(label),
    );
    expect(use, label).toBeDefined();
    return use?.querySelector('.pad-use-when') as HTMLElement;
};
const caption = (c: HTMLElement) => c.querySelector('.pad-use-cap')?.textContent ?? null;
const pictures = (c: HTMLElement) => c.querySelectorAll('.pad-glyph').length;
const arrows = (c: HTMLElement) => c.querySelectorAll('.oca-note').length;

describe('PADREF-56: the left column is pictures, never a button name in words', () => {
    it('holds no button name or "D-pad" in any cell, for every kind of row', () => {
        const r = open();
        for (const u of r.container.querySelectorAll('.pad-use-when'))
            expect(u.textContent?.replace(/[+/\s]/g, ''), u.textContent ?? '').not.toMatch(
                /Cross|Square|Circle|Triangle|D-pad|L1|R1/i,
            );
    });

    it('draws the pressed button as its picture, doubled for a second press', () => {
        const r = open();
        expect(pictures(cell(r, 'Jump higher'))).toBe(1);
        expect(pictures(cell(r, 'Jump again'))).toBe(2);
    });

    it('names the buttons for a screen reader on the cell, not in its text', () => {
        const r = open();
        expect(cell(r, 'Drop').getAttribute('aria-label')).toContain('Cross');
    });
});

describe('PADREF-57: a small caption says how it is pressed', () => {
    it('says single tap, hold and double tap, and keeps the other words', () => {
        const r = open();
        expect(caption(cell(r, 'Jump'))).toBe('single tap');
        expect(caption(cell(r, 'Jump higher'))).toBe('hold');
        expect(caption(cell(r, 'Jump again'))).toBe('double tap, in the air');
        expect(caption(cell(r, 'Float'))).toBe('hold, in the air');
    });

    it('has no tap word for a press with a held direction or a motion, only its other words', () => {
        const r = open();
        expect(caption(cell(r, 'Drop'))).toBeNull();
        expect(caption(cell(r, 'Kick'))).toBe('in the air');
        expect(caption(cell(r, 'Super jump'))).toBeNull();
    });
});

describe('PADREF-58: a held D-pad is the arrow of its direction', () => {
    it('draws (X) + (down arrow), and the same in the air', () => {
        const r = open();
        for (const label of ['Drop', 'Kick']) {
            const c = cell(r, label);
            expect(pictures(c), label).toBe(1);
            expect(arrows(c), label).toBe(1);
            expect(c.querySelector('.oca-note')?.getAttribute('aria-label')).toBe('Down');
            expect(c.textContent).toContain('+');
        }
    });

    it('takes the direction lowercased and a different one for another row', () => {
        const r = open('Square');
        expect(cell(r, 'Throw').querySelector('.oca-note')?.getAttribute('aria-label')).toBe('Up');
    });

    it('draws the whole D-pad picture where the row names no direction', () => {
        const r = open();
        const c = cell(r, 'Lean');
        expect(arrows(c)).toBe(0);
        expect(pictures(c)).toBe(2);
    });

    it('draws a motion as arrows ahead of the press: (down)(up)(X)', () => {
        const c = cell(open(), 'Super jump');
        expect(arrows(c)).toBe(2);
        expect(pictures(c)).toBe(1);
        const first = c.querySelector('.oca-note');
        const glyph = c.querySelector('.pad-glyph');
        expect(Boolean((first?.compareDocumentPosition(glyph ?? first) ?? 0) & 4)).toBe(true);
    });

    it('shows either of two buttons as both pictures with a slash, then the held arrow', () => {
        const c = cell(open('Square'), 'Throw');
        expect(pictures(c)).toBe(2);
        expect(arrows(c)).toBe(1);
    });
});

describe('PADREF-59: the second-row shoulders are behind the first, their bottom edge hidden', () => {
    const svg = () => open().container.querySelector('.pad-svg');

    it('draws L2 and R2 before L1 and R1, so these are over them', () => {
        const s = svg();
        const order = (a: string, b: string) =>
            Boolean(
                (s
                    ?.querySelector(`[data-button="${a}"]`)
                    ?.compareDocumentPosition(s.querySelector(`[data-button="${b}"]`) ?? s) ?? 0) &
                4,
            );
        expect(order('L2', 'L1')).toBe(true);
        expect(order('R2', 'R1')).toBe(true);
    });

    it('strokes only the sides and the top: the stroked outline lacks its closing line', () => {
        const edge = svg()?.querySelector('[data-button="L2"] .pad-k-outline.is-edge');
        expect(edge).not.toBeNull();
        expect(edge?.getAttribute('d')).not.toMatch(/Z\s*$/i);
        const fill = svg()?.querySelector('[data-button="L2"] .pad-k-outline.is-fill');
        expect(fill?.getAttribute('d')).toMatch(/Z\s*$/i);
    });
});

describe('PADREF-61: captions say only what is true', () => {
    it('does not say single tap beside tapped fast, which is the tap word already', () => {
        expect(caption(cell(open(), 'Break free'))).toBe('tapped fast');
    });

    it('says double tap and hold for a double-tapped, held direction', () => {
        const r = open('dpad');
        expect(caption(cell(r, 'Run'))).toBe('double tap, hold');
        expect(pictures(cell(r, 'Run'))).toBe(2);
    });

    it('gives no tap word to a direction input (D-pad, stick): it is never tapped', () => {
        expect(caption(cell(open('dpad'), 'Walk'))).toBeNull();
    });
});

describe('PADREF-62: the cell is spoken in full, motions and directions too', () => {
    const spoken = (label: string, button = 'Cross') =>
        cell(open(button), label).getAttribute('aria-label');

    it('names the motion, then the press', () => {
        expect(spoken('Super jump')).toBe('Down, up, then Cross');
    });

    it('names the held direction, the repeat, the hold and the air', () => {
        expect(spoken('Drop')).toBe('Cross plus D-pad down');
        expect(spoken('Kick')).toBe('Cross plus D-pad down, in the air');
        expect(spoken('Jump again')).toBe('Cross twice, in the air');
        expect(spoken('Jump higher')).toBe('Cross, hold');
        expect(spoken('Jump')).toBe('Cross, single tap');
    });

    it('names a diagonal as its two ways', () => {
        expect(spoken('Wing smash')).toMatch(
            /^Cross, hold, then up, right.*up and forward, down and back, then let go$/,
        );
    });
});

describe('PADREF-63: a long motion wraps inside its cell', () => {
    it('lets the arrows wrap rather than run on, and the cell shrink to its column', () => {
        const c = cell(open(), 'Wing smash');
        expect(c.querySelectorAll('.oca-note').length).toBe(8);
        expect(c.className).toContain('pad-use-when');
        /* a long motion has the whole width, above the move's words */
        expect(c.closest('.pad-use')?.className).toContain('has-motion');
    });
});

describe('PADREF-68: a held button leads its motion, which ends with letting go', () => {
    it('draws the held press first, then the arrows, and says hold, then let go', () => {
        const c = cell(open(), 'Wing smash');
        const glyph = c.querySelector('.pad-glyph');
        const first = c.querySelector('.oca-note');
        expect(Boolean((glyph?.compareDocumentPosition(first ?? glyph) ?? 0) & 4)).toBe(true);
        expect(caption(c)).toBe('hold, then let go');
    });

    it('keeps a pressed-at-the-end motion as it was: arrows, then the press, no hold', () => {
        const c = cell(open(), 'Super jump');
        const glyph = c.querySelector('.pad-glyph');
        const first = c.querySelector('.oca-note');
        expect(Boolean((first?.compareDocumentPosition(glyph ?? first) ?? 0) & 4)).toBe(true);
        expect(caption(c)).toBeNull();
    });
});

describe('PADREF-69, PADREF-85: the plus stays with what follows it', () => {
    it('puts each "+" in one unit with the picture after it, so a wrap never ends a line with it', () => {
        const c = cell(open(), 'Drop');
        const units = [...c.querySelectorAll('.pad-held-one')];
        expect(units).toHaveLength(1);
        expect(units[0]?.firstElementChild?.className).toContain('pad-plus');
        expect(units[0]?.querySelector('.oca-note, .pad-glyph')).not.toBeNull();
        /* the press and its held unit are in one nowrap group */
        expect(c.querySelector('.pad-lead .pad-held-one')).not.toBeNull();
    });

    it('does the same for a held D-pad direction in the air', () => {
        const c = cell(open(), 'Kick');
        expect(c.querySelectorAll('.pad-held-one')).toHaveLength(1);
    });
});

describe('PADREF-70: a line under a use that only repeats its picture is left out', () => {
    it("hides a detail that is only the button's name, and keeps one that says more", () => {
        const r = open();
        const named = [...r.container.querySelectorAll('.pad-use')].find(u =>
            u.querySelector('.pad-use-text')?.textContent?.startsWith('Plain'),
        );
        expect(named).toBeDefined();
        expect(named?.querySelector('.pad-use-detail')).toBeNull();
        const full = [...r.container.querySelectorAll('.pad-use')].find(u =>
            u.querySelector('.pad-use-text')?.textContent?.startsWith('Jump higher'),
        );
        expect(full?.querySelector('.pad-use-detail')?.textContent).toBe('Jump higher in full');
    });
});
