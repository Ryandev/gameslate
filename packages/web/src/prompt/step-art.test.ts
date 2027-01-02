import type { WalkthroughStep } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin } from '../testing/fixtures.js';
import { drawnAt } from '../testing/spoilers.js';
import { pinPlaceOf, stepArtFor, subjectsOf, type StepArtDeps } from './step-art.js';

const boss = pin('boss_pin', { label: 'Gohma', kind: 'enemy', world: [25, 0, 50] });
const map = oneLayerMap([boss]);

const deps = (over: Partial<StepArtDeps> = {}): StepArtDeps => ({
    gameId: 'oot',
    imageExt: 'webp',
    rev: 'r7',
    localMaps: new Set(['f1']),
    localActors: new Set(['gohma_pic', 'ganon_pic']),
    actorNotes: {
        gohma: { picture: 'gohma_pic' },
        ganon: { picture: 'ganon_pic' },
        ghost: { picture: 'never_built' },
    },
    iconFor: id => (id === 'sling' ? '/icons/sling.webp' : null),
    iconSrc: icon => (icon === 'maria' ? '/icons/maria.webp' : null),
    mapOf: () => map,
    drawnIn: () => drawnAt('left'),
    ...over,
});
const step = (over: Partial<WalkthroughStep> = {}): WalkthroughStep => ({
    id: 's',
    title: 'S',
    text: 't',
    pinId: 'boss_pin',
    ...over,
});

/* MISSIONS-75: where a whole place's picture reads what of it is drawn */
const outline = { planUrl: expect.stringMatching(/x\.svg$/), viewBox: [100, 100] };

describe('MISSIONS-42: the place of a step', () => {
    it("MISSIONS-42: the pin's spot in its floor's built picture", () => {
        expect(stepArtFor(deps(), step(), 'here')?.place).toEqual({
            url: '/local-assets/oot/maps/f1.webp?r=r7',
            at: { fu: 0.25, fv: 0.25 },
            outline,
        });
    });

    it('MISSIONS-42: a step with no pin, or one not on the map, gets the whole place, no spot', () => {
        const whole = { url: '/local-assets/oot/maps/f1.webp?r=r7', at: null, outline };
        expect(stepArtFor(deps(), step({ pinId: undefined }), 'here')?.place).toEqual(whole);
        expect(stepArtFor(deps(), step({ pinId: 'gone' }), 'here')?.place).toEqual(whole);
    });

    it('MISSIONS-50: none while no floor has a built picture, or the place has no map', () => {
        expect(stepArtFor(deps({ localMaps: new Set() }), step(), 'here')).toBeNull();
        expect(stepArtFor(deps({ mapOf: () => undefined }), step(), 'here')).toBeNull();
    });
});

describe('MAP-645: a step picture asks for no drawing from another origin', () => {
    it.each(['//host/x.svg', '/\\host/x.svg', 'https://host/x.svg', 'data:image/svg+xml,<svg/>'])(
        'leaves out %s',
        svg => {
            const floor = oneLayerMap([boss]);
            const [layer] = floor.layers;
            if (!layer) throw new Error('no layer');
            const place = stepArtFor(
                deps({ mapOf: () => ({ ...floor, layers: [{ ...layer, svg }] }) }),
                step(),
                'here',
            )?.place;
            expect(place?.outline?.planUrl).toBe('/registry/no-such-floor.svg');
        },
    );
});

describe('MISSIONS-44: who or what a step shows', () => {
    it("MISSIONS-44: `shows` in order: an actor's picture, an item's icon, an icon of the pack", () => {
        const s = step({ shows: [{ item: 'sling' }, { actor: 'ganon' }] });
        expect(stepArtFor(deps(), s, 'here')?.subjects).toEqual([
            '/icons/sling.webp',
            '/local-assets/oot/actors/ganon_pic.webp?r=r7',
        ]);
        expect(stepArtFor(deps(), step({ shows: [{ icon: 'maria' }] }), 'here')?.subjects).toEqual([
            '/icons/maria.webp',
        ]);
    });

    it("MISSIONS-44: an actor the notes don't list is the picture of its own id, when built", () => {
        const s = step({ shows: [{ actor: 'ganon_pic' }] });
        expect(stepArtFor(deps(), s, 'here')?.subjects).toEqual([
            '/local-assets/oot/actors/ganon_pic.webp?r=r7',
        ]);
    });

    it('MISSIONS-44: a picture the assets have not built is none, never a broken image', () => {
        const s = step({
            shows: [{ actor: 'ghost' }, { actor: 'nobody' }, { item: 'gone' }, { icon: 'x' }],
        });
        expect(stepArtFor(deps(), s, 'here')?.subjects).toEqual([]);
    });

    it("MISSIONS-44: with no `shows` nobody is shown, even where the pin is a boss's", () => {
        expect(stepArtFor(deps(), step(), 'here')?.subjects).toEqual([]);
    });
});

describe("MISSIONS-51: the pictures of a timeline entry's shows", () => {
    it("MISSIONS-51: resolved as a step's are, in order, a built one only", () => {
        expect(
            subjectsOf(deps(), [{ icon: 'maria' }, { actor: 'ghost' }, { actor: 'ganon' }]),
        ).toEqual(['/icons/maria.webp', '/local-assets/oot/actors/ganon_pic.webp?r=r7']);
        expect(subjectsOf(deps(), undefined)).toEqual([]);
    });
});

describe("MISSIONS-59: the piece of map around a row's pin", () => {
    it("MISSIONS-59: the pin's spot in its floor's built picture, none with no built map", () => {
        const row = { pinId: 'boss_pin', locationId: 'here' };
        const drawn = () => false;
        expect(pinPlaceOf(deps(), row, drawn)).toEqual({
            url: '/local-assets/oot/maps/f1.webp?r=r7',
            at: { fu: 0.25, fv: 0.25 },
            outline,
        });
        expect(pinPlaceOf(deps({ localMaps: new Set() }), row, drawn)).toBeNull();
        expect(pinPlaceOf(deps({ mapOf: () => undefined }), row, drawn)).toBeNull();
        /* MISSIONS-61: no whole floor for a pin the map lacks, and none where it is kept back */
        expect(pinPlaceOf(deps(), { ...row, pinId: 'gone' }, drawn)).toBeNull();
        expect(pinPlaceOf(deps(), row, () => true)).toBeNull();
    });
});
