import type { GameState, SpoilerLevel, Walkthrough as WalkthroughData } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';

const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => 'Inside the Deku Tree',
    isHere: () => false,
    ask: () => undefined,
    keyNames: [],
};

const story: WalkthroughData = {
    chapters: [
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            steps: [
                {
                    id: 'slingshot',
                    title: 'Find the Slingshot',
                    text: 'Up.',
                    done: { has: 'slingshot' },
                },
                { id: 'web', title: 'Drop through the web', text: 'Jump.' },
                {
                    id: 'way',
                    title: 'Find the way down',
                    text: 'Look.',
                    revealWhen: { flag: 'way_seen' },
                },
                { id: 'gohma', title: 'Defeat Queen Gohma', text: 'Eye.', done: { flag: 'gohma' } },
            ],
        },
        {
            id: 'dodongo',
            title: "Dodongo's Cavern",
            steps: [
                { id: 'king', title: 'Beat King Dodongo', text: 'Bombs.', done: { flag: 'kd' } },
                { id: 'walk', title: 'Walk out', text: 'Leave.' },
            ],
        },
        {
            id: 'jabu',
            title: "Jabu-Jabu's Belly",
            steps: [{ id: 'fish', title: 'Feed the fish', text: 'Fish.', done: { flag: 'fish' } }],
        },
    ],
};

function show(
    s: GameState,
    opts: { level?: SpoilerLevel; hideFinished?: boolean; walkthrough?: WalkthroughData } = {},
) {
    return render(
        underSpoilers(
            <Walkthrough
                walkthrough={opts.walkthrough ?? story}
                state={s}
                ctx={{}}
                guide={guide}
                shuffling="plain"
                hideFinished={opts.hideFinished}
            />,
            scopeAt(opts.level ?? 'all', { state: s }),
        ),
    );
}

const chapter = (r: ReturnType<typeof show>, title: string) =>
    [...r.container.querySelectorAll('.guide-chapter')].find(
        c => c.querySelector('.ref-acc-title')?.textContent === title,
    );

const passedRows = (r: ReturnType<typeof show>) =>
    [...r.container.querySelectorAll('.guide-next-passed li')].map(e =>
        e.querySelector('.unseen-row-label') ? 'Not seen yet' : e.textContent,
    );

describe('NEXT card: the steps passed over (MISSIONS-37)', () => {
    const afterSlingshot = state({
        inventory: ['slingshot'],
        flags: { gohma: false, kd: false, fish: false, way_seen: false },
    });

    it('MISSIONS-37: lists the unrecorded steps between the last done step and NEXT', () => {
        const r = show(afterSlingshot);
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe(
            'Defeat Queen Gohma',
        );
        expect(r.container.querySelector('.guide-next-passed-label')?.textContent).toBe(
            'On the way:',
        );
        expect(passedRows(r)).toEqual(['Drop through the web', 'Find the way down']);
    });

    it('MISSIONS-37: says nothing when nothing was passed over', () => {
        const r = show(state({ flags: { gohma: false } }));
        expect(r.container.querySelector('.guide-next-passed')).toBeNull();
        expect(r.text()).not.toContain('On the way');
    });

    it('MISSIONS-37: a fresh save names nothing on the way', () => {
        const fresh: WalkthroughData = {
            chapters: [
                {
                    id: 'a',
                    title: 'A',
                    steps: [
                        { id: 'intro', title: 'Intro', text: 'Start.' },
                        { id: 's2', title: 'Second', text: 'Go.', done: { flag: 'two' } },
                    ],
                },
            ],
        };
        const r = show(state({ flags: { two: false } }), { walkthrough: fresh });
        expect(r.container.querySelector('.guide-next-title')?.textContent).toBe('Second');
        expect(r.text()).not.toContain('On the way');
    });

    it('MISSIONS-37: a step passed over is one reached, so every level names it as the chapter list does', () => {
        for (const level of ['found', 'left', 'all'] as const) {
            expect(passedRows(show(afterSlingshot, { level }))).toEqual([
                'Drop through the web',
                'Find the way down',
            ]);
        }
    });
});

describe('a finished chapter with an unrecorded step (MISSIONS-38)', () => {
    const past = state({
        inventory: ['slingshot'],
        flags: { gohma: true, kd: true, fish: false },
    });

    it('MISSIONS-38: is ticked once the next step is in a later chapter, its unrecorded step still listed', () => {
        const r = show(past);
        const dodongo = chapter(r, "Dodongo's Cavern");
        expect(dodongo?.querySelector('.guide-mark.is-done')?.getAttribute('aria-label')).toBe(
            'Chapter done',
        );
        expect(dodongo?.querySelector('.ref-acc-badge')).toBeNull();
        const head = r.button(/Dodongo/);
        if (head) r.click(head);
        expect(chapter(r, "Dodongo's Cavern")?.textContent).toContain('Walk out');
    });

    it('MISSIONS-38: is not ticked while the next step is in it, or in an earlier chapter', () => {
        const inside = show(state({ inventory: ['slingshot'], flags: { gohma: true, kd: false } }));
        expect(
            chapter(inside, "Dodongo's Cavern")?.querySelector('.guide-mark.is-done'),
        ).toBeNull();
        const before = show(state({ inventory: ['slingshot'], flags: { gohma: false, kd: true } }));
        expect(
            chapter(before, "Dodongo's Cavern")?.querySelector('.guide-mark.is-done'),
        ).toBeNull();
    });

    it('MISSIONS-38: "Hide finished chapters" hides it likewise', () => {
        const titles = (r: ReturnType<typeof show>) =>
            [...r.container.querySelectorAll('.guide-chapter .ref-acc-title')].map(
                e => e.textContent,
            );
        expect(titles(show(past, { hideFinished: true }))).not.toContain("Dodongo's Cavern");
        expect(titles(show(past))).toContain("Dodongo's Cavern");
    });
});
