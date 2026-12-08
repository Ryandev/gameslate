import type { GameState, MapLandmark, Walkthrough as WalkthroughData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import type { GuideContext } from '../guide-context.js';
import { pin, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { Walkthrough } from './Walkthrough.js';

const walkthrough: WalkthroughData = {
    chapters: [
        {
            id: 'forest',
            title: 'Kokiri Forest',
            steps: [
                {
                    id: 'sword',
                    title: 'Get the sword',
                    text: 'Crawl through.',
                    done: { has: 'sword' },
                },
            ],
        },
        {
            id: 'deku',
            title: 'Inside the Deku Tree',
            locationId: 'deku_tree',
            steps: [
                {
                    id: 'slingshot',
                    title: 'Find the Slingshot',
                    text: 'It is in a chest upstairs.',
                    done: { has: 'slingshot' },
                    needs: ['sword'],
                    pinId: 'chest_1',
                },
                { id: 'gohma', title: 'Beat Gohma', text: 'Go down.', done: { flag: 'gohma' } },
            ],
        },
    ],
};

function guide(over: Partial<GuideContext> = {}, routed: MapLandmark[] = [], asked: string[] = []) {
    const g: GuideContext = {
        iconFor: () => null,
        itemLabel: id => id,
        pinHere: () => null,
        routeTo: lm => routed.push(lm),
        locationName: () => 'Inside the Deku Tree',
        isHere: () => false,
        ask: p => asked.push(p),
        ...over,
    };
    return g;
}

function renderWalkthrough(s: GameState, g: GuideContext) {
    return render(
        <Walkthrough walkthrough={walkthrough} state={s} ctx={{}} guide={g} shuffling="plain" />,
    );
}

const midway = state({ inventory: ['sword'], flags: { gohma: false } });

describe('Walkthrough', () => {
    it('keeps the next step behind a tap, then shows the first one not done', () => {
        const r = renderWalkthrough(midway, guide());
        expect(r.text()).toContain('Next · Inside the Deku Tree');
        expect(r.text()).not.toContain('It is in a chest upstairs.');
        r.click(r.button('Show next step'));
        expect(r.text()).toContain('Find the Slingshot');
        expect(r.text()).toContain('It is in a chest upstairs.');
    });

    it('opens the chapter the player is in, marked, and counts its tracked steps', () => {
        const r = renderWalkthrough(midway, guide());
        expect(r.text()).toContain('You are here');
        expect(r.text()).toContain('0/2');
        expect(r.text()).toContain('Beat Gohma');
    });

    it('routes to a step pin on this map', () => {
        const routed: MapLandmark[] = [];
        const chest = pin('chest_1');
        const r = renderWalkthrough(midway, guide({ pinHere: () => chest }, routed));
        r.click(r.button('Show next step'));
        r.click(r.button(/Show on map/));
        expect(routed).toEqual([chest]);
    });

    it("names the area when the step's pin is on another map", () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Show next step'));
        expect(r.button(/Show on map/)).toBeUndefined();
        expect(r.text()).toContain('On the map in Inside the Deku Tree');
    });

    it("names no area when the player is already in it and the pin isn't on the map", () => {
        const r = renderWalkthrough(midway, guide({ isHere: () => true }));
        r.click(r.button('Show next step'));
        expect(r.text()).not.toContain('On the map in');
        expect(r.button(/Show on map/)).toBeUndefined();
    });

    it('asks the chat about the step as the guide wrote it', () => {
        const asked: string[] = [];
        const r = renderWalkthrough(midway, guide({}, [], asked));
        r.click(r.button('Show next step'));
        r.click(r.button(/Ask about this/));
        expect(asked[0]).toContain('"Find the Slingshot"');
        expect(asked[0]).toContain('It is in a chest upstairs.');
    });

    it('hides the next step again once the player reaches a new one', () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Show next step'));
        expect(r.text()).toContain('It is in a chest upstairs.');
        r.rerender(
            <Walkthrough
                walkthrough={walkthrough}
                state={state({ inventory: ['sword', 'slingshot'], flags: { gohma: false } })}
                ctx={{}}
                guide={guide()}
                shuffling="plain"
            />,
        );
        expect(r.text()).toContain('Next · Inside the Deku Tree');
        expect(r.button('Show next step')).toBeDefined();
        expect(r.text()).not.toContain('Go down.');
    });

    it('strikes a need through once the player has it', () => {
        const r = renderWalkthrough(midway, guide());
        r.click(r.button('Show next step'));
        expect(r.container.querySelector('.guide-need')?.className).toContain('is-done');
    });

    it.each<['shuffled' | 'unknown', string]>([
        ['shuffled', 'Items are shuffled in this run'],
        ['unknown', 'stays hidden'],
    ])('withholds the steps in a %s run, and says why', (shuffling, says) => {
        const r = render(
            <Walkthrough
                walkthrough={walkthrough}
                state={midway}
                ctx={{}}
                guide={guide()}
                shuffling={shuffling}
            />,
        );
        expect(r.text()).toContain(says);
        expect(r.text()).not.toContain('Inside the Deku Tree');
        expect(r.button('Show next step')).toBeUndefined();
    });

    /* fail-loud: an unread flag isn't "not done", so it can't be named as the next step */
    it("doesn't offer a step whose state isn't read as the next one", () => {
        const r = renderWalkthrough(state({ inventory: ['sword', 'slingshot'] }), guide());
        expect(r.text()).toContain('Every step the game tracks is done.');
    });
});
