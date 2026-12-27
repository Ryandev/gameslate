import {
    ReferenceEntrySchema,
    ReferenceSectionSchema,
    type PadUse,
    type ReferenceEntry,
} from '@gameslate/sdk';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { PadPanel } from './PadPanel.js';
import { PadUseWhen } from './PadUseWhen.js';

/* Six small leftovers from the first review of #605 (ticket #753). */

const entry = (id: string, rows: object[], extra: object = {}): ReferenceEntry =>
    ReferenceEntrySchema.parse({ id, title: `Title ${id}`, rows, ...extra });
const row = (label: string, buttons: string[], extra: object = {}) => ({
    label,
    detail: `${label} in full`,
    buttons,
    ...extra,
});
const padOf = (entries: ReferenceEntry[]) =>
    ReferenceSectionSchema.parse({ id: 'play', title: 'How to Play', pad: 'n64', entries }).pad;
const WIDE = 820;

const tap = (container: HTMLElement, sel: string) => {
    const el = container.querySelector(sel);
    expect(el, sel).not.toBeNull();
    act(() => {
        el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
};
const MOVES = [entry('moves', [row('Jump', ['A']), row('Crouch', ['Z'])])];
const board = () =>
    render(
        <PadPanel
            pad={padOf(MOVES)}
            entries={MOVES}
            view={() => 'shown'}
            needName={() => null}
            width={WIDE}
        />,
    );

describe('PADREF-92: a box taller than the screen is brought to its heading', () => {
    /* jsdom has no layout: the box's rectangle is given, so this proves what is asked of the browser
     * (scroll, aligned to the top), not where it lands the box */
    const opened = (top: number, height: number) => {
        const calls: unknown[] = [];
        Element.prototype.scrollIntoView = (arg?: boolean | ScrollIntoViewOptions) => {
            calls.push(arg);
        };
        const at = vi.spyOn(Element.prototype, 'getBoundingClientRect');
        try {
            at.mockReturnValue(new DOMRect(0, top, 300, height));
            tap(board().container, '[data-label="Z"]');
        } finally {
            at.mockRestore();
        }
        return calls;
    };
    it('aligns a tall box to the top when its top is above the screen', () => {
        const calls = opened(-300, window.innerHeight + 400);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({ block: 'start', behavior: 'smooth' });
    });
    it('jumps instead of gliding when the player asks for reduced motion', () => {
        const media = vi
            .spyOn(window, 'matchMedia')
            .mockImplementation(
                query =>
                    ({
                        matches: query.includes('reduce'),
                        media: query,
                    }) as unknown as MediaQueryList,
            );
        try {
            expect(opened(-300, window.innerHeight + 400)[0]).toMatchObject({
                block: 'start',
                behavior: 'auto',
            });
        } finally {
            media.mockRestore();
        }
    });
    it('aligns a tall box to the top when its top is past the screen foot', () => {
        const calls = opened(window.innerHeight, window.innerHeight + 400);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({ block: 'start' });
    });
    it('leaves a tall box whose top is in view, and a short one past the foot nearest', () => {
        expect(opened(100, window.innerHeight + 400)).toHaveLength(0);
        expect(opened(window.innerHeight - 50, 400)[0]).toMatchObject({ block: 'nearest' });
    });
});

describe('PADREF-95: a held press with a motion and another held button is drawn as it is said', () => {
    it('draws the press and what is held with it, then the arrows', () => {
        const use: PadUse = {
            entryId: 'e',
            entryTitle: 'E',
            label: 'x',
            detail: 'd',
            text: 'x',
            buttons: ['Cross'],
            with: ['L1'],
            sequence: ['down', 'up'],
            when: ['held'],
            needs: [],
            also: [],
        };
        const r = render(<PadUseWhen pad="ps" use={use} />);
        const lead = r.container.querySelector('.pad-lead');
        const arrows = r.container.querySelector('.oca-note');
        expect(lead?.querySelector('.pad-held-one')).not.toBeNull();
        /* the arrows come after the whole lead, held button included */
        expect(arrows).not.toBeNull();
        expect(
            Boolean(
                (lead?.compareDocumentPosition(arrows ?? lead) ?? 0) &
                Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ).toBe(true);
        expect(lead?.contains(arrows)).toBe(false);
    });
    it('draws the press (Cross) before the held button (L1) inside the lead', () => {
        const use: PadUse = {
            entryId: 'e',
            entryTitle: 'E',
            label: 'x',
            detail: 'd',
            text: 'x',
            buttons: ['Cross'],
            with: ['L1'],
            sequence: ['down', 'up'],
            when: ['held'],
            needs: [],
            also: [],
        };
        const glyphOf = (button: string) =>
            render(
                <PadUseWhen pad="ps" use={{ ...use, buttons: [button], with: [], sequence: [] }} />,
            ).container.querySelector('.pad-glyph')?.outerHTML;
        const cross = glyphOf('Cross');
        const l1 = glyphOf('L1');
        expect(cross).toBeDefined();
        expect(cross).not.toBe(l1);
        const r = render(<PadUseWhen pad="ps" use={use} />);
        const drawn = [...r.container.querySelectorAll('.pad-lead .pad-glyph')].map(
            g => g.outerHTML,
        );
        expect(drawn).toEqual([cross, l1]);
    });
});

describe('PADREF-94: the live region is there before the box, and labels say if theirs is open', () => {
    it.each([WIDE, 360])('at %i px', width => {
        const r = render(
            <PadPanel
                pad={padOf(MOVES)}
                entries={MOVES}
                view={() => 'shown'}
                needName={() => null}
                width={width}
            />,
        );
        const regions = () => r.container.querySelectorAll('[aria-live="polite"]');
        expect(regions()).toHaveLength(1);
        const region = regions()[0];
        expect(region?.textContent).toBe('');
        const label = () => r.container.querySelector('[data-label="Z"]');
        expect(label()?.getAttribute('aria-expanded')).toBe('false');
        tap(r.container, '[data-label="Z"]');
        /* the same element, now with words: that is what is announced */
        expect(regions()).toHaveLength(1);
        expect(regions()[0]).toBe(region);
        expect(region?.textContent).toBe('Z: what it does');
        expect(r.container.querySelector('.pad-box')?.hasAttribute('aria-live')).toBe(false);
        expect(label()?.getAttribute('aria-expanded')).toBe('true');
        tap(r.container, '[data-label="Z"]');
        expect(region?.textContent).toBe('');
        expect(label()?.getAttribute('aria-expanded')).toBe('false');
    });
});

describe('PADREF-93: a box closed by its rows going away stays shut when they return', () => {
    it('does not open again without a tap', () => {
        const crouch = entry('crouch', [row('Crouch', ['Z'])]);
        const jump = entry('jump', [row('Jump', ['A'])]);
        const entries = [jump, crouch];
        const drawn = (level: 'shown' | 'withheld') => (
            <PadPanel
                pad={padOf(entries)}
                entries={entries}
                view={e => (e.id === 'crouch' ? level : 'shown')}
                needName={() => null}
                width={WIDE}
            />
        );
        const r = render(drawn('shown'));
        tap(r.container, '[data-label="Z"]');
        expect(r.container.querySelector('.pad-box')).not.toBeNull();
        /* the level takes Crouch away: its button, and so its box, are gone */
        r.rerender(drawn('withheld'));
        expect(r.container.querySelector('.pad-box')).toBeNull();
        r.rerender(drawn('shown'));
        expect(r.container.querySelector('.pad-box')).toBeNull();
        expect(r.container.querySelector('[data-label="Z"]')?.getAttribute('aria-pressed')).toBe(
            'false',
        );
    });
});

describe('PADREF-91: a withheld set takes only its own moves with it', () => {
    it('draws the shared moves on the section pad when the one set with its own pad is held back', () => {
        const shared = entry('moves', [row('Jump', ['A'])]);
        const own = entry('night', [row('Claw', ['Cross'])], { pad: 'ps' });
        const entries = [shared, own];
        const r = render(
            <PadPanel
                pad={padOf(entries)}
                entries={entries}
                view={e => (e.id === 'night' ? 'withheld' : 'shown')}
                needName={() => null}
                width={WIDE}
            />,
        );
        expect(r.container.querySelector('[data-label="A"]')?.textContent).toContain('Jump');
        expect(r.container.innerHTML).not.toContain('Claw');
        /* the withheld set leaves no switch behind */
        expect(r.container.querySelector('.pad-switch')).toBeNull();
    });
});
