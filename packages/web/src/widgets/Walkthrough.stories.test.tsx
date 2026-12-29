import type { GameState, SpoilerLevel, Walkthrough as WalkthroughData } from '@gameslate/sdk';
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
const draw = (s: GameState, level: SpoilerLevel = 'all', w = walkthrough) =>
    render(
        underSpoilers(
            <Walkthrough walkthrough={w} state={s} ctx={{}} guide={guide} shuffling="plain" />,
            scopeAt(level, { state: s }),
        ),
    );

describe('a walkthrough of several stories', () => {
    it('MISSIONS-67: draws and counts the played story’s steps only, another’s done ones neither', () => {
        const text = draw(at('first', ['bell', 'well'])).text();
        expect(text).toContain('Open the door');
        expect(text).toContain('1/2');
        for (const theirs of ['Ring the bell', 'The prison', 'Leave the cell', 'The isle'])
            expect(text).not.toContain(theirs);
    });

    it('MISSIONS-67: "Still ahead" counts the played story’s chapters only', () => {
        expect(draw(at('first'), 'found').text()).toContain('Still ahead: 1 more chapter');
        expect(draw(at('second'), 'found').text()).toContain('Still ahead: 2 more chapters');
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
