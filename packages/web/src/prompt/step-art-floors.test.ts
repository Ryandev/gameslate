import { guardNotNull, type SpoilerLevel, type WalkthroughStep } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, state } from '../testing/fixtures.js';
import { drawnAt, scopeAt } from '../testing/spoilers.js';
import { guideContext, type GuideContextDeps } from './guide-context.js';
import { stepArtFor, type StepArtDeps } from './step-art.js';

/* MISSIONS-73: a step with no pin picks a floor the Map draws something on */

const base = oneLayerMap([]);
const [first] = base.layers;
guardNotNull(first, 'no layer');
const upper = { ...first, id: 'f2', name: 'f2' };
const withReveal = (revealWhen: (typeof first)['revealWhen']) => ({
    ...base,
    layers: [{ ...first, revealWhen }, upper],
});
const open = { flag: 'open' };
const noPin: WalkthroughStep = { id: 's', title: 'S', text: 't' };
const url = (id: string) => `/local-assets/oot/maps/${id}.webp?r=r7`;

const deps = (over: Partial<StepArtDeps> = {}): StepArtDeps => ({
    gameId: 'oot',
    imageExt: 'webp',
    rev: 'r7',
    localMaps: new Set(['f1', 'f2']),
    localActors: new Set(),
    actorNotes: null,
    iconFor: () => null,
    iconSrc: () => null,
    mapOf: () => withReveal(open),
    drawnIn: () => drawnAt('left', state({ flags: {} })),
    ...over,
});

describe('MISSIONS-73: a step with no pin picks a floor the Map draws', () => {
    it.each<[string, Partial<StepArtDeps>, string | null]>([
        ['the first floor, its reveal not met, is passed over', {}, 'f2'],
        [
            'its reveal met: the first floor',
            { drawnIn: () => drawnAt('left', state({ flags: { open: true } })) },
            'f1',
        ],
        [
            '"Everything" withholds no floor',
            { drawnIn: () => drawnAt('all', state({ flags: {} })) },
            'f1',
        ],
        ['no state read: no reveal holds', { drawnIn: () => drawnAt('left', null) }, 'f2'],
        ['the second floor not built', { localMaps: new Set(['f1']) }, null],
        [
            'every built floor withheld: no picture',
            { mapOf: () => ({ ...withReveal(open), layers: [{ ...first, revealWhen: open }] }) },
            null,
        ],
        ['no reveal on the first floor', { mapOf: () => withReveal(undefined) }, 'f1'],
    ])('MISSIONS-73: %s', (_, over, want) => {
        const place = stepArtFor(deps(over), noPin, 'here')?.place;
        expect(place?.url ?? null).toBe(want === null ? null : url(want));
    });
});

describe('MISSIONS-73: through the guide the app builds', () => {
    const guide = (level: SpoilerLevel) => {
        const g: GuideContextDeps = {
            catalogue: undefined,
            gameId: 'oot',
            localIcons: new Set(),
            imageExt: 'webp',
            gameState: state({ locationId: 'here', flags: {} }),
            locMap: withReveal(open),
            locationNames: undefined,
            routeTo: () => undefined,
            ask: () => undefined,
            scope: scopeAt(level),
            manualDoneForGame: undefined,
            art: { rev: 'r7', maps: new Set(['f1', 'f2']), actors: new Set(), actorNotes: null },
        };
        return guideContext(g);
    };
    it.each<[SpoilerLevel, string]>([
        ['left', 'f2'],
        ['all', 'f1'],
    ])('MISSIONS-73: at level %s the Next card’s picture is %s', (level, want) => {
        expect(guide(level).stepArt?.(noPin, 'here')?.place?.url).toBe(url(want));
    });
});
