import type { ServedPackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { PackProblemBanner } from './PackProblemBanner.js';
import { render } from './testing/render.js';

const pack = (over: Partial<ServedPackData> = {}): ServedPackData => ({
    id: 'g',
    title: 'Game',
    world: { unitsPerMeter: 1 },
    buildsAssets: true,
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
    ...over,
});
const status = (r: ReturnType<typeof render>) =>
    r.container.querySelector('[role="status"]')?.textContent ?? null;

describe('PackProblemBanner', () => {
    it('says a pack could not be loaded, instead of showing a game without one', () => {
        const r = render(
            <PackProblemBanner load={{ pack: undefined, error: 'pack g: HTTP 500' }} />,
        );
        expect(status(r)).toBe("This game's data couldn't be loaded: pack g: HTTP 500");
    });

    it("passes on the daemon's word on labels from an old build", () => {
        const problem = 'Labels built for another version of this pack: … rebuilt.';
        const r = render(
            <PackProblemBanner
                load={{ pack: pack({ missionLabelsProblem: problem }), error: null }}
            />,
        );
        expect(status(r)).toBe(problem);
    });

    it.each([
        ['a pack with nothing wrong', { pack: pack(), error: null }],
        ['a game without a pack', { pack: undefined, error: null }],
    ])('shows nothing for %s', (_what, load) => {
        expect(status(render(<PackProblemBanner load={load} />))).toBeNull();
    });
});
