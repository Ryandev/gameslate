import {
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    type PadUse,
    type ReferenceEntry,
} from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';
import { PadUseWhen } from './PadUseWhen.js';
import { spokenOf } from './padPhrase.js';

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
    return render(
        <PadPanel
            pad={section(pad, entries).pad}
            entries={entries}
            view={view}
            needName={() => null}
            width={width}
        />,
    );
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
        /* jsdom's box is at the top of the screen, in view: nothing to scroll to */
        expect(scroll).not.toHaveBeenCalled();
    });

    it('PADREF-52: the lines are drawn before the front buttons, so none runs over a symbol', () => {
        const r = board();
        const svg = r.container.querySelector('.pad-svg');
        const first = svg?.querySelector('.pad-line');
        const front = svg?.querySelector('[data-button="A"]');
        expect(first).not.toBeNull();
        expect(Boolean((first?.compareDocumentPosition(front ?? first) ?? 0) & 4)).toBe(true);
    });

    it('PADREF-52: scrolls to a box that opens below the fold, and not to one already in view', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
        try {
            at.mockReturnValue(new DOMRect(0, 5000, 300, 200));
            const r = board(MOVES, { width: PHONE });
            tap(r, '[data-label="Z"]');
            expect(scroll).toHaveBeenCalledTimes(1);
        } finally {
            at.mockRestore();
        }
    });

    it('PADREF-74: scrolls to a box whose top is in view but whose end is below the screen', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
        try {
            const h = window.innerHeight;
            at.mockReturnValue(new DOMRect(0, h - 300, 300, 400));
            const r = board(MOVES, { width: PHONE });
            tap(r, '[data-label="Z"]');
            expect(scroll).toHaveBeenCalledTimes(1);
        } finally {
            at.mockRestore();
        }
    });

    it('PADREF-74: leaves a box taller than the screen with its top where it is', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
        try {
            const h = window.innerHeight;
            at.mockReturnValue(new DOMRect(0, 100, 300, h + 400));
            const r = board(MOVES, { width: PHONE });
            tap(r, '[data-label="Z"]');
            expect(scroll).not.toHaveBeenCalled();
        } finally {
            at.mockRestore();
        }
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

    it('PADREF-30, PADREF-90: two C buttons on one line share one label, with both pictures', () => {
        for (const [width, sel] of [
            [WIDE, '.pad-label'],
            [PHONE, '.pad-row'],
        ] as const) {
            const l = board(MOVES, { width }).container.querySelector(`${sel}[data-label="cleft"]`);
            expect(l?.querySelectorAll('.pad-glyph')).toHaveLength(2);
            expect(l?.getAttribute('aria-label')).toBe('Left and right C: Turn');
        }
        expect(label(board(), 'cright')).toBeNull();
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
        /* what a screen reader is told leaves the hidden use out too */
        expect(label(r, 'B')?.getAttribute('aria-label')).toBe('B: Attack, 3 uses');
        expect(r.container.innerHTML).not.toContain('Spin');
        expect(label(r, 'start')).toBeNull();
        tap(r, '[data-label="B"]');
        expect(box(r)?.textContent).not.toContain('Spin');
        expect(r.container.querySelector('[data-tap="start"]')).toBeNull();
    });

    it('shows the use once its entry is shown', () => {
        const hidden = entry('secret', [row('Dash', ['start'])]);
        const r = board([hidden], { view: () => 'shown' });
        expect(label(r, 'start')?.textContent).toContain('Dash');
        /* hidden among shown rows (the board stays): the button is off the pad */
        const r2 = board([MOVES[0] as ReferenceEntry, hidden], {
            view: e => (e.id === 'secret' ? 'withheld' : 'shown'),
        });
        expect(label(r2, 'B')).not.toBeNull();
        expect(label(r2, 'start')).toBeNull();
        expect(r2.container.querySelector('[data-tap="start"]')).toBeNull();
        expect(r2.container.innerHTML).not.toContain('Dash');
    });

    it('PADREF-08: a set the level withholds has no switch button, no title and no faint pad', () => {
        const day = entry('day', [row('Boost', ['Circle'])], { pad: 'ps' });
        const night = entry('night', [row('Claw', ['Cross'])], { pad: 'ps' });
        const gated = (e: ReferenceEntry) => (e.id === 'night' ? ('masked' as const) : 'shown');
        const r = board([day, night], { pad: undefined, view: gated });
        expect(r.container.querySelector('.pad-switch')).toBeNull();
        expect(r.container.innerHTML).not.toContain('Title night');
        expect(r.container.innerHTML).not.toContain('Claw');
        expect(label(r, 'Circle')?.textContent).toContain('Boost');
        /* all withheld: no pad at all, not one with every button faint */
        const none = board([day, night], { pad: undefined, view: () => 'withheld' });
        expect(none.container.innerHTML).toBe('');
        /* a set shown again brings its switch back */
        const both = board([day, night], { pad: undefined });
        expect(both.container.querySelector('.pad-switch')).not.toBeNull();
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
    it("says 'Underneath' on the N64's Z and dashes its line", () => {
        const r = board();
        expect(label(r, 'Z')?.textContent).toBe('UnderneathCrouch');
        expect(label(r, 'Z')?.getAttribute('aria-label')).toBe('Z, underneath: Crouch');
        expect(r.container.querySelector('[data-line="Z"]')?.getAttribute('class')).toContain(
            'is-underneath',
        );
    });
});

describe("PADREF-90: a button's name isn't written beside its picture or its line", () => {
    const uses = (...ids: string[]) => [
        entry(
            'all',
            ids.map((id, i) => row(`Move ${i}`, [id])),
        ),
    ];
    const words = (pad: string, width: number, ...ids: string[]) =>
        [
            ...board(uses(...ids), { pad, width }).container.querySelectorAll(
                width === PHONE ? '.pad-row' : '.pad-label',
            ),
        ].map(l => [l.getAttribute('data-label'), l.querySelector('.pad-label-name')?.textContent]);

    it('neither beside the pad nor in the list, and still says it to a screen reader', () => {
        for (const width of [WIDE, PHONE]) {
            const r = board(uses('Cross', 'L1', 'dpad'), { pad: 'ps', width });
            const l = r.container.querySelector(
                '.pad-label[data-label="Cross"], .pad-row[data-label="Cross"]',
            );
            expect(l?.textContent).toBe('Move 0');
            expect(l?.getAttribute('aria-label')).toBe('Cross: Move 0');
        }
    });

    it('but keeps it in the list where two pictures look alike, or one is a plain circle', () => {
        expect(words('ps', PHONE, 'L3', 'R3', 'start', 'select').sort()).toEqual([
            ['L3', 'Left stick'],
            ['R3', 'Right stick'],
            ['select', undefined],
            ['start', undefined],
        ]);
        expect(words('n64', PHONE, 'start', 'stick', 'cup')).toEqual([
            ['start', 'Start'],
            ['stick', undefined],
            ['cup', undefined],
        ]);
        expect(words('xbox', PHONE, 'view', 'menu', 'A').map(w => w[1])).toEqual([
            'View',
            'Menu',
            undefined,
        ]);
        expect(words('ps', WIDE, 'L3', 'R3').map(w => w[1])).toEqual([undefined, undefined]);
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
        /* the polite region is its own, there before the box (PADREF-94) */
        expect(r.container.querySelector('[aria-live="polite"]')?.textContent).toContain(
            'what it does',
        );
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

describe('PADREF-60: a tap on another label of the open group moves on, it does not close', () => {
    it('keeps the C buttons box open when the next C label is tapped, and closes on its own second tap', () => {
        const r = board();
        const keys = [...r.container.querySelectorAll('.pad-label')]
            .map(l => l.getAttribute('data-label') ?? '')
            .filter(k => k.startsWith('c'));
        expect(keys.length).toBeGreaterThan(1);
        tap(r, `[data-label="${keys[0]}"]`);
        expect(box(r)).not.toBeNull();
        tap(r, `[data-label="${keys[1]}"]`);
        expect(box(r)).not.toBeNull();
        tap(r, `[data-label="${keys[1]}"]`);
        expect(box(r)).toBeNull();
    });
});

describe('PADREF-74: a second label of the open group brings the box into view too', () => {
    it('scrolls again when the next C label is tapped and the box is off the screen', () => {
        const scroll = vi.fn();
        Element.prototype.scrollIntoView = scroll;
        const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
        try {
            at.mockReturnValue(new DOMRect(0, 5000, 300, 200));
            const r = board();
            const keys = [...r.container.querySelectorAll('.pad-label')]
                .map(l => l.getAttribute('data-label') ?? '')
                .filter(k => k.startsWith('c'));
            tap(r, `[data-label="${keys[0]}"]`);
            tap(r, `[data-label="${keys[1]}"]`);
            expect(scroll).toHaveBeenCalledTimes(2);
        } finally {
            at.mockRestore();
        }
    });
});

describe('PADREF-88: the lines leave the outline whole', () => {
    it('keeps the halos inside the body and draws the edge again over them, under the lines', () => {
        const r = board();
        const halo = r.container.querySelector('.pad-halo');
        const edge = r.container.querySelector('.pad-body.is-edge');
        const line = r.container.querySelector('.pad-line');
        const clip = /^url\(#([\w-]+)\)$/.exec(halo?.closest('g')?.getAttribute('clip-path') ?? '');
        expect(clip).not.toBeNull();
        const inside = r.container.querySelector(`#${clip?.[1]} path`);
        const body = r.container.querySelector('.pad-body')?.getAttribute('d');
        expect(body).toBeTruthy();
        expect(inside?.getAttribute('d')).toBe(body);
        expect(edge?.getAttribute('d')).toBe(body);
        expect(Boolean((halo?.compareDocumentPosition(edge as Node) ?? 0) & 4)).toBe(true);
        expect(Boolean((edge?.compareDocumentPosition(line as Node) ?? 0) & 4)).toBe(true);
    });
});

describe('PADREF-64: each line has a halo, so it shows where it crosses the dark pad', () => {
    it('draws one halo under every line, over the same points', () => {
        const r = board();
        const lines = [...r.container.querySelectorAll('.pad-line')];
        const halos = [...r.container.querySelectorAll('.pad-halo')];
        expect(lines.length).toBeGreaterThan(0);
        expect(halos.map(h => h.getAttribute('points'))).toEqual(
            lines.map(l => l.getAttribute('points')),
        );
        for (const [i, l] of lines.entries())
            expect(Boolean((halos[i]?.compareDocumentPosition(l) ?? 0) & 4)).toBe(true);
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
        needs: [],
        also: [],
        ...extra,
    });
    const drawn = (u: PadUse) => {
        const r = render(<PadUseWhen pad="ps" use={u} />);
        const q = (s: string) => r.container.querySelectorAll(s).length;
        return { plus: q('.pad-plus'), or: q('.pad-or'), said: spokenOf('ps', u) };
    };
    it('PADREF-80: a held button is drawn after a "+", and said as "plus"; no held button has none', () => {
        expect(drawn(use({}))).toMatchObject({ plus: 1, or: 0, said: 'L1 plus R1' });
        expect(drawn(use({ when: ['in battle'] })).said).toBe('L1 plus R1, in battle');
        expect(drawn(use({ with: [] }))).toMatchObject({ plus: 0, or: 0, said: 'L1, single tap' });
    });

    it('PADREF-97: a C button in a motion is said "C-Up", not "c and up"', () => {
        const said = drawn(use({ with: [], sequence: ['c-up', 'down-back'] })).said;
        expect(said).toBe('C-Up, down and back, then L1');
    });

    it('PADREF-51: either of two buttons with a held one is "(A or B) + held", not all three', () => {
        expect(drawn(use({ buttons: ['L1', 'R1'], with: ['L2'] }))).toMatchObject({
            plus: 1,
            or: 1,
        });
        expect(drawn(use({ buttons: ['L1'], with: ['L2', 'R2'] }))).toMatchObject({
            plus: 2,
            or: 0,
        });
        expect(drawn(use({ with: [], buttons: ['L1', 'R1'] }))).toMatchObject({ plus: 0, or: 1 });
    });
});

describe('PADREF-11: the drawing is valid React SVG', () => {
    it('renders every pad without a React warning (no hyphenated attributes)', () => {
        const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            for (const pad of ['n64', 'ps', 'xbox', 'gamecube', 'dreamcast']) {
                board([entry('e', [row('Go', ['A'])])], { pad });
                board([entry('e', [row('Go', ['A'])])], { pad, width: PHONE });
            }
            expect(warn.mock.calls).toEqual([]);
        } finally {
            warn.mockRestore();
        }
    });
});
