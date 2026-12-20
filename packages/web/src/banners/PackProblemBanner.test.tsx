import type { ServedPackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { PackProblemBanner } from './PackProblemBanner.js';
import { render } from '../testing/render.js';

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
            <PackProblemBanner
                load={{ pack: undefined, error: 'pack g: HTTP 500', loading: false }}
                assetProblems={[null, null]}
            />,
        );
        expect(status(r)).toBe("This game's data couldn't be loaded: pack g: HTTP 500");
    });

    it("passes on the daemon's word on labels from an old build", () => {
        const problem = 'Labels built for another version of this pack: … rebuilt.';
        const r = render(
            <PackProblemBanner
                load={{
                    pack: pack({ missionLabelsProblem: problem }),
                    error: null,
                    loading: false,
                }}
                assetProblems={[null, null]}
            />,
        );
        expect(status(r)).toBe(problem);
    });

    it('says when the maps were built by an older plugin', () => {
        const problem = "This game's maps were built by an older plugin: rebuild them.";
        const r = render(
            <PackProblemBanner
                load={{ pack: pack(), error: null, loading: false }}
                assetProblems={[problem, null]}
            />,
        );
        expect(status(r)).toBe(problem);
    });

    /* Regression: the maps' problem was hidden while the labels had one */
    it('shows each problem there is', () => {
        const labels = 'Labels built for another version of this pack: … rebuilt.';
        const maps = "This game's maps were built by an older plugin: rebuild them.";
        const r = render(
            <PackProblemBanner
                load={{ pack: pack({ missionLabelsProblem: labels }), error: null, loading: false }}
                assetProblems={[maps, null]}
            />,
        );
        expect(status(r)).toBe(labels + maps);
        const failed = render(
            <PackProblemBanner
                load={{ pack: undefined, error: 'HTTP 500', loading: false }}
                assetProblems={[maps, null]}
            />,
        );
        expect(status(failed)).toBe(`This game's data couldn't be loaded: HTTP 500${maps}`);
    });

    it('says when the pin notes were built by an older plugin, beside the maps', () => {
        const maps = "This game's maps were built by an older plugin: rebuild them.";
        const notes = "This game's pin notes were built by an older GameSlate: rebuild them.";
        const r = render(
            <PackProblemBanner
                load={{ pack: pack(), error: null, loading: false }}
                assetProblems={[maps, notes]}
            />,
        );
        expect(status(r)).toBe(maps + notes);
    });

    it.each([
        ['a pack with nothing wrong', { pack: pack(), error: null, loading: false }],
        ['a game without a pack', { pack: undefined, error: null, loading: false }],
        ['a pack still loading', { pack: undefined, error: null, loading: true }],
    ])('shows nothing for %s', (_what, load) => {
        expect(
            status(render(<PackProblemBanner load={load} assetProblems={[null, null]} />)),
        ).toBeNull();
    });
});
