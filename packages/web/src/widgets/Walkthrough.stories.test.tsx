import type { GameState, SpoilerLevel, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';

/* MISSIONS-67 to 70 on the page: a made-up game of two stories. */

const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => 'Here',
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};
const FIRST = { variant: 'first' };
const SECOND = { variant: 'second' };
const step = (id: string, title: string, when?: { variant: string }) => ({
    id,
    title,
    text: 'Do it.',
    done: { flag: id },
    ...(when ? { when } : {}),
});
const walkthrough: WalkthroughData = {
    chapters: [
        {
            id: 'town',
            title: 'The town',
            steps: [
                step('bell', 'Ring the bell', SECOND),
                step('well', 'Climb the well', FIRST),
                step('door', 'Open the door', FIRST),
            ],
        },
        {
            id: 'prison',
            title: 'The prison',
            when: SECOND,
            steps: [step('cell', 'Leave the cell')],
        },
        { id: 'end', title: 'The end', steps: [step('crown', 'Take the crown', FIRST)] },
        { id: 'isle', title: 'The isle', steps: [step('boat', 'Find the boat', SECOND)] },
    ],
};
const at = (variant: string | undefined, done: string[] = []): GameState => ({
    ...state({
        flags: Object.fromEntries(
            ['bell', 'well', 'door', 'cell', 'crown', 'boat'].map(id => [id, done.includes(id)]),
        ),
    }),
    ...(variant === undefined ? {} : { variant }),
});
const page = (
    s: GameState,
    {
        level = 'all',
        w = walkthrough,
        hide = false,
    }: { level?: SpoilerLevel; w?: WalkthroughData; hide?: boolean } = {},
) =>
    underSpoilers(
        <Walkthrough
            walkthrough={w}
            state={s}
            ctx={{}}
            guide={guide}
            shuffling="plain"
            hideFinished={hide}
        />,
        scopeAt(level, { state: s }),
    );
const draw = (s: GameState, over?: Parameters<typeof page>[1]) => render(page(s, over));

describe('a walkthrough of several stories', () => {
    it('MISSIONS-67: draws and counts the played story’s steps only, another’s done ones neither', () => {
        const text = draw(at('first', ['bell', 'well'])).text();
        expect(text).toContain('Open the door');
        expect(text).toContain('1/2');
        for (const theirs of ['Ring the bell', 'The prison', 'Leave the cell', 'The isle'])
            expect(text).not.toContain(theirs);
    });

    it('MISSIONS-67: "Still ahead" counts the played story’s chapters only', () => {
        expect(draw(at('first'), { level: 'found' }).text()).toContain(
            'Still ahead: 1 more chapter',
        );
        expect(draw(at('second'), { level: 'found' }).text()).toContain(
            'Still ahead: 2 more chapters',
        );
    });

    it('MISSIONS-68: the Next card is the played story’s', () => {
        const next = (variant: string) =>
            draw(at(variant)).container.querySelector('.guide-next-title')?.textContent;
        expect(next('first')).toBe('Climb the well');
        expect(next('second')).toBe('Ring the bell');
    });

    it('MISSIONS-70: a story not read yet shows no step, and never says all is done', () => {
        const text = draw(at(undefined)).text();
        expect(text).toContain("Can't read your progress yet.");
        expect(text).not.toContain('Every step');
        for (const { title, steps } of walkthrough.chapters)
            for (const said of [title, ...steps.map(s => s.title)])
                expect(text).not.toContain(said);
    });

    it('MISSIONS-70: a story the walkthrough has nothing for says so', () => {
        const text = draw(at('third')).text();
        expect(text).toContain('isn’t one the walkthrough knows');
        expect(text).not.toContain('Every step');
    });

    it('MISSIONS-70: a story played to its end says every step is done', () => {
        const text = draw(at('first', ['well', 'door', 'crown'])).text();
        expect(text).toContain('Every step the game tracks is done.');
    });
});

/* a story's own steps between steps both stories share */
const shared: WalkthroughData = {
    chapters: [
        {
            id: 'town',
            title: 'The town',
            steps: [step('bell', 'Ring the bell'), step('well', 'Climb the well', FIRST)],
        },
        { id: 'end', title: 'The end', steps: [step('crown', 'Take the crown')] },
    ],
};
const heads = (p: ReturnType<typeof draw>) =>
    [...p.container.querySelectorAll('.guide-chapter')].map(c => ({
        title: c.querySelector('.ref-acc-title')?.textContent,
        isDone: c.classList.contains('is-done'),
        isOpen: c.classList.contains('is-open'),
        count: c.querySelector('.ref-acc-badge')?.textContent,
    }));

describe('MISSIONS-70: a story unread beside steps that both share', () => {
    it('never jumps to a later shared step, nor names its chapter', () => {
        const p = draw(at(undefined, ['bell']), { level: 'found', w: shared });
        expect(p.text()).toContain("Can't read your progress yet.");
        for (const said of ['Take the crown', 'The end', 'Still ahead'])
            expect(p.text()).not.toContain(said);
        expect(heads(p).map(h => h.title)).toEqual(['The town']);
        /* before the unread step Next holds in any story */
        expect(draw(at(undefined), { level: 'found', w: shared }).text()).toContain(
            'Ring the bell',
        );
    });

    it('lists a later chapter as ahead at the level that names them', () => {
        const text = draw(at(undefined, ['bell']), { w: shared }).text();
        expect(text).toMatch(/The town.*Still ahead.*The end/);
        expect(text).not.toContain('Still ahead:');
    });

    const [town, end] = shared.chapters;
    const cell = { id: 'prison', title: 'The prison', when: FIRST, steps: [step('cell', 'Go')] };
    it('with nothing done, every chapter that is there is still ahead', () => {
        const w = { chapters: end ? [cell, end] : [] };
        expect(draw(at(undefined), { w }).text()).toMatch(/Still ahead.*The end/);
    });

    it('says no number of chapters ahead, even beside one it may name', () => {
        const isle = { id: 'isle', title: 'The isle', steps: [step('boat', 'Find the boat')] };
        const named = end ? [{ ...end, revealWhen: { flag: 'bell' } }] : [];
        const w = { chapters: town ? [town, ...named, isle] : [] };
        const text = draw(at(undefined, ['bell']), { level: 'found', w }).text();
        expect(text).toMatch(/Still ahead.*The end/);
        expect(text).not.toContain('Still ahead:');
        expect(text).not.toContain('The isle');
    });

    it('takes the furthest chapter for passed while what comes next is unread, and no detour', () => {
        const rest = { id: 'rest', title: 'Rest', text: 'Rest.' };
        const inn = { id: 'inn', title: 'The inn', steps: [rest, step('bell', 'Ring')] };
        const isle = {
            id: 'isle',
            title: 'The isle',
            optional: true,
            steps: [step('boat', 'Find the boat'), { ...rest, id: 'nap' }],
        };
        const shown = heads(
            draw(at(undefined, ['bell', 'boat']), { w: { chapters: [inn, cell, isle] } }),
        );
        expect(shown.map(h => [h.title, h.isDone])).toEqual([
            ['The inn', true],
            ['The isle', false],
        ]);
    });

    it('a chapter with an unread story’s step is not finished: no tick, no count, not hidden', () => {
        const all = heads(draw(at(undefined, ['bell', 'crown']), { w: shared }));
        const inTown = all.find(h => h.title === 'The town');
        expect(inTown).toMatchObject({ isDone: false, count: undefined });
        const kept = heads(draw(at(undefined, ['bell', 'crown']), { w: shared, hide: true }));
        expect(kept.map(h => h.title)).toEqual(['The town']);
        const over = at('second', ['bell', 'crown']);
        expect(heads(draw(over, { w: shared })).every(h => h.isDone)).toBe(true);
        expect(heads(draw(over, { w: shared, hide: true }))).toEqual([]);
    });
});

describe('MISSIONS-70: a story unread for a moment', () => {
    const played = at('first', ['bell']);
    const moment = at(undefined, ['bell']);
    const openTitles = (p: ReturnType<typeof draw>) =>
        heads(p).flatMap(h => (h.isOpen ? [h.title] : []));

    it('leaves the chapters as the player had them', () => {
        /* every chapter is one story's, so all of them go for that moment */
        const p = draw(at('first', ['bell', 'well']));
        expect(openTitles(p)).toEqual(['The town']);
        p.click(p.button(/The town/));
        p.click(p.button(/The end/));
        p.rerender(page(at(undefined, ['bell', 'well'])));
        expect(heads(p)).toEqual([]);
        p.rerender(page(at('first', ['bell', 'well'])));
        expect(openTitles(p)).toEqual(['The end']);
    });

    it('leaves the Hint open', () => {
        const over = { level: 'found', w: shared } as const;
        const p = draw(played, over);
        p.click(p.button('Hint'));
        expect(p.button('Hint')).toBeUndefined();
        p.rerender(page(moment, over));
        p.rerender(page(played, over));
        expect(p.text()).toContain('Climb the well');
        expect(p.button('Hint')).toBeUndefined();
    });

    it('opens the current chapter once the story is read, though it was drawn before', () => {
        const p = draw(moment, { w: shared });
        expect(openTitles(p)).toEqual([]);
        p.rerender(page(played, { w: shared }));
        expect(openTitles(p)).toEqual(['The town']);
    });
});
