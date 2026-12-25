import { ReferenceEntrySchema, ReferenceSectionSchema, type ReferenceEntry } from '@gameslate/sdk';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { PadBoard } from './PadBoard.js';
import { conditionOf } from './padPhrase.js';

const entry = (id: string, rows: object[], extra: object = {}): ReferenceEntry =>
    ReferenceEntrySchema.parse({ id, title: `Title ${id}`, rows, ...extra });
const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    buttons,
    ...extra,
});
const section = (pad: string | undefined, entries: ReferenceEntry[]) =>
    ReferenceSectionSchema.parse({
        id: 'play',
        title: 'How to Play',
        ...(pad ? { pad } : {}),
        entries,
    });
const shown = () => 'shown' as const;

const MOVES = [
    entry('moves', [
        row('Attack', ['B'], { short: 'Attack' }),
        row('Roll', ['B'], { when: ['running'] }),
        row('Rat-a-tat', ['B'], { when: ['in the air'] }),
        row('Jump', ['A']),
        row('Look', ['cup']),
        row('Turn', ['cleft', 'cright']),
        row('Crouch', ['Z']),
    ]),
];
const WIDE = 820;
const PHONE = 360;

function board(
    entries = MOVES,
    opts: {
        width?: number;
        view?: (e: ReferenceEntry) => 'shown' | 'masked' | 'withheld';
        pad?: string | undefined;
    } = {},
) {
    const { width = WIDE, view = shown } = opts;
    const pad = 'pad' in opts ? opts.pad : 'n64';
    return render(<PadBoard section={section(pad, entries)} view={view} width={width} />);
}
const tap = (r: ReturnType<typeof board>, sel: string) => {
    const el = r.container.querySelector(sel);
    expect(el, sel).not.toBeNull();
    act(() => {
        el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
};
const label = (r: ReturnType<typeof board>, key: string) =>
    r.container.querySelector<HTMLElement>(`[data-label="${key}"]`);
const box = (r: ReturnType<typeof board>) => r.container.querySelector('.pad-box');

describe('PADREF-02: a tap on a button lights it and opens all its uses in one box under the pad', () => {
    it('opens on its label, and shows every use of the button', () => {
        const r = board();
        expect(box(r)).toBeNull();
        tap(r, '[data-label="B"]');
        const b = box(r);
        expect(b?.textContent).toContain('Attack');
        expect(b?.textContent).toContain('Roll in full');
        expect(b?.textContent).toContain('Rat-a-tat in full');
        expect(b?.textContent).not.toContain('Jump');
        expect(label(r, 'B')?.getAttribute('aria-pressed')).toBe('true');
        /* right under the pad: the next thing after the drawing */
        expect(b?.previousElementSibling?.className).toContain('pad-figure');
    });

    it('opens on the pad itself, and a second tap closes it', () => {
        const r = board();
        tap(r, '[data-tap="A"]');
        expect(box(r)?.textContent).toContain('Jump in full');
        expect(r.container.querySelector('[data-button="A"]')?.getAttribute('class')).toContain(
            'is-lit',
        );
        tap(r, '[data-tap="A"]');
        expect(box(r)).toBeNull();
    });

    it('opens on a phone row, with the pad above and the box between pad and list', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        const r = board(MOVES, { width: PHONE });
        expect(label(r, 'B')?.className).toContain('pad-row');
        tap(r, '[data-label="Z"]');
        expect(box(r)?.textContent).toContain('Crouch in full');
        expect(box(r)?.nextElementSibling?.className).toContain('pad-rows');
        expect(scroll).toHaveBeenCalled();
    });

    it('fades the other labels while one is tapped, in the muted ink', () => {
        const r = board();
        tap(r, '[data-label="A"]');
        expect(label(r, 'B')?.className).toContain('is-faded');
        expect(label(r, 'A')?.className).toContain('is-lit');
        tap(r, '[data-label="A"]');
        expect(label(r, 'B')?.className).toContain('is-rest');
    });
});

describe('PADREF-14: the N64 C buttons open together, each with its own words', () => {
    it('a tap on one C, on the pad or its label, opens all four', () => {
        const r = board();
        tap(r, '[data-tap="C"]');
        const heads = [...(box(r)?.querySelectorAll('.pad-box-head') ?? [])].map(
            h => h.textContent,
        );
        expect(heads.map(h => h?.replace(/\d+ uses?/, '').trim())).toEqual([
            'Top C',
            'Left C',
            'Right C',
        ]);
        expect(box(r)?.textContent).toContain('Look in full');
        expect(box(r)?.textContent).toContain('Turn in full');
        tap(r, '[data-tap="C"]');
        tap(r, '[data-label="cup"]');
        expect(box(r)?.textContent).toContain('Turn in full');
    });

    it('PADREF-30: two C buttons on one line share one label, "Left and right C"', () => {
        const r = board();
        expect(label(r, 'cleft')?.textContent).toContain('Left and right C');
        expect(label(r, 'cright')).toBeNull();
    });
});

describe('PADREF-06: a button with several uses shows its plain use and a count', () => {
    it('says the plain use and "+2 more"; a button with one use has no count', () => {
        const r = board();
        expect(label(r, 'B')?.textContent).toContain('Attack');
        expect(label(r, 'B')?.textContent).toContain('+2 more');
        expect(label(r, 'A')?.textContent).not.toContain('more');
        expect(label(r, 'B')?.getAttribute('aria-label')).toBe('B: Attack, 3 uses');
    });
});

describe('PADREF-07: a use the spoiler level withholds is neither shown nor counted', () => {
    it('leaves a withheld entry off the labels, the count and the box', () => {
        const hidden = entry('secret', [
            row('Spin', ['B'], { when: ['held'] }),
            row('Dash', ['start']),
        ]);
        const view = (e: ReferenceEntry) => (e.id === 'secret' ? ('masked' as const) : 'shown');
        const r = board([...MOVES, hidden], { view });
        expect(label(r, 'B')?.textContent).toContain('+2 more');
        expect(label(r, 'start')).toBeNull();
        tap(r, '[data-label="B"]');
        expect(box(r)?.textContent).not.toContain('Spin');
        expect(r.container.querySelector('[data-tap="start"]')).toBeNull();
    });

    it('shows the use once its entry is shown', () => {
        const hidden = entry('secret', [row('Dash', ['start'])]);
        const r = board([hidden], { view: () => 'shown' });
        expect(label(r, 'start')?.textContent).toContain('Dash');
        const r2 = board([hidden], { view: () => 'withheld' });
        expect(label(r2, 'Start')).toBeNull();
    });
});

describe('PADREF-08: several sets of moves get a switch above the pad', () => {
    const day = entry('day', [row('Boost', ['Circle'])], { pad: 'ps' });
    const night = entry('night', [row('Claw', ['Cross'])], { pad: 'ps' });

    it('switches between the sets, never merging them', () => {
        const r = board([day, night], { pad: undefined });
        const switchEl = r.container.querySelector('.pad-switch');
        expect(switchEl?.nextElementSibling?.className).toContain('pad-set');
        expect([...(switchEl?.querySelectorAll('button') ?? [])].map(b => b.textContent)).toEqual([
            'Title day',
            'Title night',
        ]);
        expect(label(r, 'Circle')?.textContent).toContain('Boost');
        expect(label(r, 'Cross')).toBeNull();
        expect(
            r.container.querySelector('.pad-switch button[aria-pressed="true"]')?.textContent,
        ).toBe('Title day');
        r.click(r.button('Title night'));
        expect(label(r, 'Cross')?.textContent).toContain('Claw');
        expect(label(r, 'Circle')).toBeNull();
        r.click(r.button('Title day'));
        expect(label(r, 'Circle')?.textContent).toContain('Boost');
    });

    it('has no switch for one set', () => {
        expect(board().container.querySelector('.pad-switch')).toBeNull();
    });
});

describe('PADREF-09: a button underneath is dashed and says so', () => {
    it("labels the N64's Z 'Z, underneath' and dashes its line", () => {
        const r = board();
        expect(label(r, 'Z')?.textContent).toContain('Z, underneath');
        expect(r.container.querySelector('[data-line="Z"]')?.getAttribute('class')).toContain(
            'is-underneath',
        );
    });
});

describe('PADREF-10: a screen reader and the keyboard reach each button', () => {
    it('every label is a button in the tab order, named by its button and use; the drawing is hidden', () => {
        const r = board();
        const labels = [...r.container.querySelectorAll<HTMLButtonElement>('.pad-label')];
        expect(labels.length).toBeGreaterThan(4);
        for (const l of labels) {
            expect(l.tagName).toBe('BUTTON');
            expect(l.getAttribute('tabindex')).toBeNull();
            expect(l.getAttribute('aria-label')).toMatch(/^[^:]+: .+/);
        }
        expect(r.container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('a phone has a button row for each, and the box is a polite region', () => {
        const r = board(MOVES, { width: PHONE });
        const rows = [...r.container.querySelectorAll('.pad-row')];
        expect(rows.map(x => x.getAttribute('data-label'))).toContain('Z');
        tap(r, '[data-label="Z"]');
        expect(box(r)?.getAttribute('aria-live')).toBe('polite');
    });
});

describe('PADREF-05: the drawn letters are at least 14 px at any width', () => {
    it('sizes each letter so it comes to 14 px or more once the pad is scaled', () => {
        for (const width of [PHONE, 390, WIDE]) {
            const r = board(MOVES, { width });
            const g = r.container.querySelector('.pad-svg > g');
            const scale = Number(/scale\(([\d.]+)\)/.exec(g?.getAttribute('transform') ?? '')?.[1]);
            const sizes = [...(g?.querySelectorAll('text') ?? [])].map(t =>
                Number(t.getAttribute('font-size')),
            );
            expect(sizes.length).toBeGreaterThan(0);
            for (const s of sizes) expect(s * scale, `${width}`).toBeGreaterThanOrEqual(13.99);
        }
    });
});

describe('PADREF-18: no pad, nothing drawn', () => {
    it('a section naming no pad draws nothing', () => {
        const r = board(MOVES, { pad: undefined });
        expect(r.container.innerHTML).toBe('');
    });
});

describe('PADREF-28: buttons pressed together read "L1 + R1", not "L1 while holding R1"', () => {
    const use = (extra: object) => ({
        entryId: 'e',
        entryTitle: 'E',
        label: 'x',
        detail: 'd',
        text: 'x',
        buttons: ['L1'],
        with: ['R1'],
        ...extra,
    });
    it('says "L1 + R1" for with, and "holding R1" only when the row says held', () => {
        expect(conditionOf('ps', use({}))).toBe('L1 + R1');
        expect(conditionOf('ps', use({ when: ['in battle'] }))).toBe('L1 + R1, in battle');
        expect(conditionOf('ps', use({ when: ['held'] }))).toBe('Holding R1');
        expect(conditionOf('ps', use({ with: [], buttons: ['L1', 'R1'] }))).toBe('L1 or R1');
        expect(conditionOf('ps', use({ with: [] }))).toBe('By itself');
    });
});
