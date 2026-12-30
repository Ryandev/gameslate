import { ReferenceEntrySchema, type ReferenceEntry, type ReferenceRow } from '@mabelguide/sdk';
import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';

/* PADREF-39 to PADREF-46: what a use needs, in the box under the pad. The fixture is a
 * Castlevania-like game (swimming takes three relics, a super jump is a motion plus MP) with its
 * names made up, so nothing here is a game's. */

const NAMES: Record<string, string> = {
    'rel-wolf': 'Soul of Wolf',
    'rel-skill': 'Skill of Wolf',
    'rel-symbol': 'Holy Symbol',
    'rel-leap': 'Leap Stone',
    'rel-boots': 'Gravity Boots',
};
const entry = (id: string, rows: object[], extra: object = {}): ReferenceEntry =>
    ReferenceEntrySchema.parse({ id, title: `Title ${id}`, rows, ...extra });
const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    buttons,
    short: label,
    ...extra,
});

const MOVES = entry('moves', [
    row('Jump', ['Cross']),
    row('Jump again', ['Cross'], { when: ['pressed again', 'in the air'], needs: ['rel-leap'] }),
    row('Super jump', ['Cross'], {
        sequence: ['down', 'up'],
        needs: ['rel-boots'],
        also: ['MP'],
    }),
    row('Swim', ['Circle'], {
        when: ['in water'],
        needs: ['rel-wolf', 'rel-skill', 'rel-symbol'],
        also: ['Deep water'],
    }),
    row('Guard', ['L1'], { also: ['A shield in that hand'] }),
    row('Change back', ['Triangle'], { when: ['pressed again'] }),
]);

const shownAll = () => 'shown' as const;
const named = (id: string) => NAMES[id] ?? null;

function panel(
    over: {
        entries?: ReferenceEntry[];
        needName?: (id: string) => string | null;
        rowView?: (r: ReferenceRow, e: ReferenceEntry) => 'shown' | 'masked' | 'withheld';
        pad?: 'ps';
    } = {},
) {
    return render(
        <PadPanel
            pad={over.pad ?? 'ps'}
            entries={over.entries ?? [MOVES]}
            view={shownAll}
            rowView={over.rowView}
            needName={over.needName ?? named}
            width={820}
        />,
    );
}
const tap = (r: ReturnType<typeof panel>, key: string) =>
    act(() => {
        r.container
            .querySelector(`[data-label="${key}"]`)
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
const box = (r: ReturnType<typeof panel>) => r.container.querySelector('.pad-box');

describe('PADREF-41: a hidden need is "?", never its id or its name', () => {
    const wolf = (id: string) => (id === 'rel-wolf' ? null : named(id));

    it('prints exactly "?" for the withheld item and the others by name', () => {
        const r = panel({ needName: wolf });
        tap(r, 'Circle');
        const needs = [...(box(r)?.querySelectorAll('.pad-need') ?? [])].map(n => n.textContent);
        expect(needs).toEqual(['?', 'Skill of Wolf', 'Holy Symbol']);
    });

    it('lets neither the id nor the name out anywhere on the page, aria and titles too', () => {
        const r = panel({ needName: () => null });
        for (const key of ['Circle', 'Cross']) tap(r, key);
        const html = r.container.innerHTML;
        for (const gone of [...Object.keys(NAMES), ...Object.values(NAMES)])
            expect(html, gone).not.toContain(gone);
        expect(box(r)?.textContent).toContain('?');
    });

    it('names no stand-in when the name is hidden: the item id is never a fallback', () => {
        const r = panel({ needName: id => (id === 'rel-leap' ? 'rel-leap' : null) });
        tap(r, 'Cross');
        expect(box(r)?.textContent).not.toContain('rel-leap');
    });
});

describe('PADREF-42: a row with three needs is one row; plain needs are always shown', () => {
    it('lists the three needs on the one use, in the pack order, with the plain need beside', () => {
        const r = panel();
        tap(r, 'Circle');
        const uses = box(r)?.querySelectorAll('.pad-use') ?? [];
        expect(uses.length).toBe(1);
        const text = uses[0]?.textContent ?? '';
        for (const n of ['Soul of Wolf', 'Skill of Wolf', 'Holy Symbol', 'Deep water'])
            expect(text, n).toContain(n);
        expect(text.indexOf('Soul of Wolf')).toBeLessThan(text.indexOf('Holy Symbol'));
        expect(uses[0]?.querySelectorAll('.pad-need').length).toBe(3);
        expect(uses[0]?.querySelectorAll('.pad-also').length).toBe(1);
    });

    it('shows a shield and MP with every item need hidden', () => {
        const r = panel({ needName: () => null });
        tap(r, 'L1');
        expect(box(r)?.textContent).toContain('A shield in that hand');
        tap(r, 'L1');
        tap(r, 'Cross');
        expect(box(r)?.textContent).toContain('MP');
    });
});

describe('PADREF-43: a row held back by its reveal is neither shown nor counted', () => {
    it('drops the row from the box, the count and the more-line, however the level', () => {
        const none = (r: ReferenceRow) => (r.label === 'Jump again' ? 'withheld' : 'shown');
        const r = panel({ rowView: none });
        expect(r.container.querySelector('[data-label="Cross"]')?.textContent).toContain('+1 more');
        tap(r, 'Cross');
        expect(box(r)?.textContent).not.toContain('Jump again');
        expect(box(r)?.textContent).toContain('2 uses');
    });

    it('draws no button of a set whose every row is held back', () => {
        const r = panel({ rowView: () => 'withheld' });
        expect(r.container.querySelector('.pad-board')).toBeNull();
    });
});

describe('PADREF-40, PADREF-44: a use shows its motion as arrows before its button', () => {
    it('draws down and up as arrows ahead of the press, never as words', () => {
        const r = panel();
        tap(r, 'Cross');
        const use = [...(box(r)?.querySelectorAll('.pad-use') ?? [])].find(u =>
            u.textContent?.includes('Super jump'),
        );
        const seq = use?.querySelector('[aria-label="sequence"]');
        expect(seq?.querySelectorAll('.oca-note').length).toBe(2);
        expect(seq?.textContent?.trim()).toBe('');
        expect(use?.querySelectorAll('.pad-use-press .pad-glyph').length).toBe(1);
        const after = seq?.compareDocumentPosition(use?.querySelector('.pad-use-press') ?? seq);
        expect(Boolean((after ?? 0) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    });

    it('a use with no motion has none drawn', () => {
        const r = panel();
        tap(r, 'Circle');
        expect(box(r)?.querySelector('[aria-label="sequence"]')).toBeNull();
    });
});

describe('PADREF-45: "pressed again" is a double tap', () => {
    it('says "double tap" under two pictures for changing back, and "in the air" with it for the jump', () => {
        const r = panel();
        tap(r, 'Triangle');
        expect(box(r)?.querySelector('.pad-use-cap')?.textContent).toBe('double tap');
        expect(box(r)?.querySelectorAll('.pad-use-when .pad-glyph').length).toBe(2);
        tap(r, 'Triangle');
        tap(r, 'Cross');
        expect(box(r)?.textContent).toContain('double tap, in the air');
    });
});

describe('PADREF-46: entries with a pad of their own are sets, switched by their titles', () => {
    const forms = [
        entry('foot', [row('Slash', ['Square'])], { pad: 'ps', title: 'On foot' }),
        entry('bat', [row('Dive', ['Circle'])], { pad: 'ps', title: 'As a bat' }),
    ];

    it('lists each set by its entry title and swaps the pad on a tap', () => {
        const r = panel({ entries: forms });
        const names = [...r.container.querySelectorAll('.pad-switch-btn')].map(b => b.textContent);
        expect(names).toEqual(['On foot', 'As a bat']);
        tap(r, 'Square');
        expect(box(r)?.textContent).toContain('Slash');
        act(() => {
            r.container
                .querySelectorAll('.pad-switch-btn')[1]
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
        expect(r.container.querySelector('[data-label="Square"]')).toBeNull();
        expect(r.container.querySelector('[data-label="Circle"]')).not.toBeNull();
    });
});
