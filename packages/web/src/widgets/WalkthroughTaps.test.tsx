import {
    guardNotNull,
    type SpoilerLevel,
    type Walkthrough as WalkthroughData,
} from '@mabelguide/sdk';
import { act, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';
import type { StepArt } from './step-art.js';

/* the bridge is done, the bell is next, the clock after it; the last step the game never records */
const wt: WalkthroughData = {
    chapters: [
        {
            id: 'keep',
            title: 'The Keep',
            locationId: 'keep',
            steps: [
                { id: 'bridge', title: 'Cross the bridge', text: 'Run.', done: { flag: 'bridge' } },
                { id: 'bell', title: 'Ring the bell', text: 'Pull it.', done: { flag: 'bell' } },
                { id: 'clock', title: 'Reach the clock', text: 'Go up.', done: { flag: 'clock' } },
                { id: 'last', title: 'Beat the king', text: 'Hit him.' },
            ],
        },
    ],
};
const at = (bell: boolean, clock = false) => state({ flags: { bridge: true, bell, clock } });

/* each step's own place and person, so a picture says whose it is */
const artOf = (id: string): StepArt => ({
    place: { url: `/${id}-place.png`, at: { fu: 0.5, fv: 0.5 } },
    subjects: [`/${id}.png`],
});

const page = (
    s: ReturnType<typeof at>,
    level: SpoilerLevel,
    {
        walkthrough = wt,
        art = artOf,
    }: { walkthrough?: WalkthroughData; art?: (id: string) => StepArt | null } = {},
) =>
    underSpoilers(
        <Walkthrough
            walkthrough={walkthrough}
            state={s}
            ctx={{}}
            guide={stubGuide({
                stepArt: step => art(step.id),
                hasStepArt: step => art(step.id) !== null,
            })}
            shuffling="plain"
        />,
        scopeAt(level, { state: s, here: 'elsewhere' }),
    );

afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
});

const screen = (wide: boolean) =>
    vi.stubGlobal('matchMedia', () => ({
        matches: wide,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
    }));

const LAYOUTS = [
    ['an iPad', true],
    ['a phone', false],
] as const;
const nextButton = (box: HTMLElement) =>
    box.querySelector<HTMLElement>('.guide-chapter .is-next button') ?? undefined;
const nextPictures = (box: HTMLElement) =>
    [...(nextButton(box)?.querySelectorAll('.step-pic img') ?? [])].map(i => i.getAttribute('src'));

describe('SPOILERS-59: Hint draws the picture on the step’s own card too', () => {
    it.each(LAYOUTS)('SPOILERS-59: on %s, what the big card shows', (_what, wide) => {
        screen(wide);
        const r = render(page(at(false), 'found'));
        expect(nextButton(r.container)?.querySelector('.is-unseen')).not.toBeNull();
        expect(nextPictures(r.container)).toEqual([]);
        r.click(r.button('Hint'));
        expect(nextPictures(r.container)).toEqual(['/bell-place.png', '/bell.png']);
        expect(nextButton(r.container)?.querySelector('.is-unseen')).toBeNull();
        /* the steps after it stay held back */
        expect(r.container.querySelectorAll('.guide-chapter .step-pic.is-unseen').length).toBe(2);
    });

    it('SPOILERS-59: an earlier save, the same step Next again, waits for Hint again', () => {
        screen(true);
        const r = render(page(at(false), 'found'));
        r.click(r.button('Hint'));
        expect(r.text()).toContain('Pull it.');
        r.rerender(page(at(true), 'found'));
        r.rerender(page(at(false), 'found'));
        expect(r.button('Hint')).toBeDefined();
        expect(r.text()).not.toContain('Pull it.');
        expect(nextPictures(r.container)).toEqual([]);
    });

    const first: WalkthroughData = {
        chapters: [{ id: 'c', title: 'The Yard', steps: wt.chapters[0]?.steps.slice(1) ?? [] }],
    };
    it.each(LAYOUTS)(
        'SPOILERS-59: on %s a chapter whose first step waits is laid out as after Hint',
        (_what, wide) => {
            screen(wide);
            const layout = (box: HTMLElement) =>
                box.querySelector('.step-grid, .step-trail')?.classList.value;
            const r = render(page(at(false), 'found', { walkthrough: first }));
            const before = layout(r.container);
            expect(before).toContain(wide ? 'step-grid' : 'step-trail');
            expect(nextButton(r.container)?.querySelector('.is-unseen')).not.toBeNull();
            r.click(r.button('Hint'));
            expect(layout(r.container)).toBe(before);
            /* no picture to wait for: the plain list, as ever (MISSIONS-50) */
            const none = render(page(at(false), 'found', { walkthrough: first, art: () => null }));
            expect(layout(none.container)).toBeUndefined();
        },
    );

    it('SPOILERS-59: the step after it starts at its own Hint', () => {
        screen(true);
        const r = render(page(at(false), 'found'));
        r.click(r.button('Hint'));
        r.rerender(page(at(true), 'found'));
        expect(nextButton(r.container)?.textContent).toContain('Reach the clock');
        expect(r.button('Hint')).toBeDefined();
        expect(nextPictures(r.container)).toEqual([]);
    });
});

describe('MISSIONS-53: the next step’s own card brings the big card into view', () => {
    it.each(LAYOUTS)('MISSIONS-53: on %s it opens nothing and moves the focus', (_what, wide) => {
        screen(wide);
        const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
        const r = inDocument(page(at(false), 'found'));
        const big = r.container.querySelector('.guide-next');
        expect(big?.classList.contains('is-called')).toBe(false);
        r.click(nextButton(r.container));
        expect(scrolled.mock.contexts).toEqual([big]);
        expect(document.activeElement).toBe(big);
        expect(big?.classList.contains('is-called')).toBe(true);
        /* before Hint its directions stay behind Hint */
        expect(r.text()).not.toContain('Pull it.');
        expect(nextButton(r.container)?.hasAttribute('aria-expanded')).toBe(false);
        scrolled.mockRestore();
    });

    it.each([
        ['taller than its page, by its top', 900, 'start'],
        ['no taller, by the nearest edge', 400, 'nearest'],
    ])('MISSIONS-53: a card %s', (_what, height, block) => {
        screen(true);
        vi.stubGlobal('innerHeight', 800);
        const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView');
        const r = inDocument(page(at(false), 'found'));
        const big = r.container.querySelector('.guide-next');
        guardNotNull(big, 'no Next card');
        vi.spyOn(big, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, height));
        r.click(nextButton(r.container));
        expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ block }));
        scrolled.mockRestore();
    });

    it('MISSIONS-53: the outline goes when the focus moves on', () => {
        screen(true);
        const r = inDocument(page(at(false), 'found'));
        r.click(nextButton(r.container));
        expect(r.container.querySelector('.guide-next.is-called')).not.toBeNull();
        const hint = r.button('Hint');
        act(() => hint?.focus());
        expect(r.container.querySelector('.guide-next.is-called')).toBeNull();
    });

    it.each(LAYOUTS)(
        'MISSIONS-53: on %s a step open when it becomes the next one closes',
        (_what, wide) => {
            screen(wide);
            const r = render(page(at(false), 'all'));
            r.click(r.button(/Reach the clock/));
            expect(r.container.querySelector('.guide-chapter .guide-step-text')?.textContent).toBe(
                'Go up.',
            );
            r.rerender(page(at(true), 'all'));
            expect(r.container.querySelector('.guide-chapter .guide-step-text')).toBeNull();
            /* and once it is done it doesn't open again by itself */
            r.rerender(page(at(true, true), 'all'));
            expect(r.container.querySelector('.guide-chapter .guide-step-text')).toBeNull();
        },
    );
});

/** Drawn in the document: an element outside it can't take the focus. */
const inDocument = (ui: ReactElement) => {
    const r = render(ui);
    document.body.append(r.container);
    return r;
};

const badge = (box: HTMLElement) => box.querySelector('.guide-chapter .ref-acc-badge');

describe('MISSIONS-14: the next step is counted, recorded or not', () => {
    it('MISSIONS-14: an untracked step that is Next is in the total, with no mark aside', () => {
        const r = render(page(at(true, true), 'all'));
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe('Beat the king');
        expect(badge(r.container)?.textContent).toBe('3/4');
        expect(badge(r.container)?.querySelector('.unknown-mark')).toBeNull();
    });

    it('MISSIONS-14: a chapter with no recorded step keeps no count, though Next is in it', () => {
        const unread: WalkthroughData = {
            chapters: [
                { id: 'keep', title: 'The Keep', steps: wt.chapters[0]?.steps.slice(0, 1) ?? [] },
                {
                    id: 'end',
                    title: 'The End',
                    steps: ['a', 'b'].map(id => ({ id, title: id, text: id })),
                },
            ],
        };
        const r = render(page(at(true), 'all', { walkthrough: unread }));
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe('a');
        expect(badge(r.container)).toBeNull();
    });

    it('MISSIONS-14: a step the game does not record is counted in the total, with no mark aside (#765)', () => {
        const r = render(page(at(true), 'all'));
        expect(badge(r.container)?.textContent).toBe('2/4');
        expect(badge(r.container)?.querySelector('.unknown-mark')).toBeNull();
    });
});

describe('MISSIONS-48: a finished chapter shows the last of its steps about someone', () => {
    const [keep] = wt.chapters;
    const finished: WalkthroughData = {
        chapters: [
            { id: 'done', title: 'The Gate', steps: keep?.steps.slice(0, 3) ?? [] },
            {
                id: 'after',
                title: 'The Yard',
                steps: [{ id: 'yard', title: 'Dig', text: 'Dig.', done: { flag: 'yard' } }],
            },
        ],
    };
    const mini = (named: string[]) => {
        const s = state({ flags: { bridge: true, bell: true, clock: true, yard: false } });
        const art = (id: string): StepArt => ({
            ...artOf(id),
            subjects: named.includes(id) ? [`/${id}.png`] : [],
        });
        const r = render(page(s, 'left', { walkthrough: finished, art }));
        return [...r.container.querySelectorAll('.step-pic.is-mini img')].map(i =>
            i.getAttribute('src'),
        );
    };
    it.each<[string, string[], string[]]>([
        ['the last step has a subject', ['bridge', 'clock'], ['/clock-place.png', '/clock.png']],
        ['the last is a tally', ['bridge', 'bell'], ['/bell-place.png', '/bell.png']],
        ['nobody in any step', [], ['/clock-place.png']],
    ])('MISSIONS-48: %s', (_what, named, expected) => {
        expect(mini(named)).toEqual(expected);
    });
});
