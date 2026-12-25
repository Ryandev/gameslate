import type { GameState, SpoilerLevel, Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../prompt/guide-context.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { Walkthrough } from './Walkthrough.js';

const asked: string[] = [];
const guide: GuideContext = {
    iconFor: () => null,
    iconSrc: () => null,
    itemLabel: id => id,
    pinHere: () => null,
    routeTo: () => undefined,
    locationName: () => undefined,
    isHere: () => false,
    ask: p => asked.push(p),
    keyNames: [],
};

/* the next step names a twist the pack gates; the step before it is done */
const twist: WalkthroughData = {
    chapters: [
        {
            id: 'ch',
            title: 'The road',
            steps: [
                { id: 'a', title: 'Leave town', text: 'Walk.', done: { flag: 'left' } },
                {
                    id: 'b',
                    title: 'Face the traitor',
                    text: 'The mayor is the traitor.',
                    done: { flag: 'faced' },
                    revealWhen: { flag: 'twist_seen' },
                },
            ],
        },
    ],
};
const plain: WalkthroughData = {
    chapters: [
        {
            id: 'ch',
            title: 'The road',
            steps: [
                { id: 'a', title: 'Leave town', text: 'Walk.', done: { flag: 'left' } },
                { id: 'b', title: 'Cross the bridge', text: 'Over.', done: { flag: 'faced' } },
            ],
        },
    ],
};

function show(
    walkthrough: WalkthroughData,
    flags: Record<string, boolean>,
    level: SpoilerLevel,
    reveals: string[] = [],
) {
    const s: GameState = state({ flags: { left: true, faced: false, ...flags } });
    return render(
        underSpoilers(
            <Walkthrough
                walkthrough={walkthrough}
                state={s}
                ctx={{}}
                guide={guide}
                shuffling="plain"
            />,
            scopeAt(level, { state: s, reveals }),
        ),
    );
}

const card = (r: ReturnType<typeof show>) => r.container.querySelector('.guide-next');

describe('NEXT card: a gated step is masked (SPOILERS-48, SPOILERS-49)', () => {
    for (const level of ['found', 'left'] as const) {
        it(`SPOILERS-48: level ${level}: a next step whose revealWhen doesn't hold is a "Not seen yet" row, with no title, Hint, text or Ask`, () => {
            const r = show(twist, { twist_seen: false }, level);
            expect(card(r)?.querySelector('.unseen-row')).not.toBeNull();
            expect(card(r)?.querySelector('.guide-next-title')).toBeNull();
            expect(card(r)?.textContent).not.toContain('traitor');
            expect(r.container.textContent).not.toContain('Face the traitor');
            expect(card(r)?.querySelector('.guide-hint')).toBeNull();
            expect(r.text()).not.toContain('Ask about this');
        });
    }

    it('SPOILERS-48: an unknown revealWhen (flag unread) stays masked below level 3', () => {
        const r = show(twist, {}, 'left');
        expect(card(r)?.querySelector('.unseen-row')).not.toBeNull();
        expect(card(r)?.textContent).not.toContain('traitor');
    });

    it('SPOILERS-48: a revealWhen that holds draws the title, behind the Hint tap', () => {
        for (const level of ['found', 'left'] as const) {
            const r = show(twist, { twist_seen: true }, level);
            expect(card(r)?.querySelector('.guide-next-title')?.textContent).toBe(
                'Face the traitor',
            );
            expect(card(r)?.querySelector('.guide-hint')).not.toBeNull();
        }
    });

    it('SPOILERS-48: level 3 draws a gated next step as before', () => {
        const r = show(twist, { twist_seen: false }, 'all');
        expect(card(r)?.querySelector('.guide-next-title')?.textContent).toBe('Face the traitor');
        expect(card(r)?.querySelector('.unseen-row')).toBeNull();
    });

    it('SPOILERS-48, SPOILERS-13: the player’s Reveal on the row draws the step', () => {
        const r = show(twist, { twist_seen: false }, 'left', ['step:b']);
        expect(card(r)?.querySelector('.guide-next-title')?.textContent).toBe('Face the traitor');
    });

    it('SPOILERS-48: an ungated next step is unchanged at every level', () => {
        for (const level of ['found', 'left', 'all'] as const) {
            const r = show(plain, {}, level);
            expect(card(r)?.querySelector('.guide-next-title')?.textContent).toBe(
                'Cross the bridge',
            );
            expect(card(r)?.querySelector('.unseen-row')).toBeNull();
            expect(card(r)?.querySelector('.guide-hint')).not.toBeNull();
        }
    });

    it('SPOILERS-49: the question about a masked step is never offered, so it never carries its title', () => {
        asked.length = 0;
        const r = show(twist, { twist_seen: false }, 'left');
        expect(r.text()).not.toContain('Ask about this');
        expect(asked).toEqual([]);
        const shown = show(twist, { twist_seen: true }, 'left');
        shown.click(shown.container.querySelector<HTMLElement>('.guide-hint') ?? undefined);
        shown.click(
            [...shown.container.querySelectorAll<HTMLElement>('.guide-act')].find(b =>
                b.textContent?.includes('Ask about this'),
            ),
        );
        expect(asked).toHaveLength(1);
        expect(asked[0]).toContain('Face the traitor');
    });
});
