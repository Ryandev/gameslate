import { guardNotNull, type MapLayer, type WalkthroughStep } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin, pos, state } from '../testing/fixtures.js';
import { guideContext, type GuideContextDeps } from './guide-context.js';
import { pinPlaceOf, stepArtFor, type StepArtDeps } from './step-art.js';

/* ITEMS-110, ITEMS-112: two pins with one id on two floors, the first one hidden */

const hiddenRing = pin('ring', { hiddenWhen: { flag: 'grown' } });
const shownRing = pin('ring');
const base = oneLayerMap([hiddenRing]);
const [lower] = base.layers;
guardNotNull(lower, 'no layer');
const calibration = lower.landmarks.filter(lm => lm.kind === 'calibration');
const upperFloor = (over: Partial<MapLayer> = {}): MapLayer => ({
    ...lower,
    id: 'f2',
    landmarks: [...calibration, shownRing],
    ...over,
});
const mapWith = (over: Partial<MapLayer> = {}) => ({
    ...base,
    layers: [lower, upperFloor(over)],
});
const step: WalkthroughStep = { id: 's', title: 'S', text: 't', pinId: 'ring' };
const url = (id: string) => `/local-assets/oot/maps/${id}.webp?r=r7`;
const grown = state({ locationId: 'keep', flags: { grown: true } });
const notGrown = state({ locationId: 'keep', flags: {} });
const withheld = { revealWhen: { flag: 'never' } };
/* standing in room 7, which only the second floor holds */
const standing = state({ locationId: 'keep', position: pos(0, 0, 0, 7), flags: { grown: true } });

const artDeps = (over: Partial<StepArtDeps> = {}): StepArtDeps => ({
    gameId: 'oot',
    imageExt: 'webp',
    rev: 'r7',
    localMaps: new Set(['f1', 'f2']),
    localActors: new Set(),
    actorNotes: null,
    iconFor: () => null,
    iconSrc: () => null,
    mapOf: () => mapWith(),
    state: grown,
    level: 'left',
    isHidden: lm => lm === hiddenRing,
    ...over,
});

const guide = (over: Partial<GuideContextDeps> = {}) =>
    guideContext({
        catalogue: undefined,
        gameId: 'oot',
        localIcons: new Set(),
        imageExt: 'webp',
        gameState: grown,
        level: 'left',
        locMap: mapWith(),
        locationNames: { keep: { name: 'Keep' } },
        routeTo: () => undefined,
        ask: () => undefined,
        ...over,
    });

describe('ITEMS-110: the pin a step points at is the first the Map draws', () => {
    it('the button is on the pin that is drawn, not the hidden first one', () => {
        expect(guide().pinHere('ring', 'keep')).toBe(shownRing);
    });

    it('a pin on a floor the list withholds is not chosen', () => {
        const withheld = guide({
            locMap: mapWith({ revealWhen: { flag: 'never' } }),
            gameState: grown,
        });
        expect(withheld.pinHere('ring', 'keep')).toBe(null);
    });

    it('another area: the button opens the drawn pin, on its floor', () => {
        const opened: string[] = [];
        const other = guide({
            gameState: state({ locationId: 'elsewhere', flags: { grown: true } }),
            locationNames: { keep: { name: 'Keep', map: mapWith() } },
            showInArea: (_place, lm, layerId) => opened.push(`${lm === shownRing}:${layerId}`),
        });
        other.otherArea?.('ring', 'keep')?.();
        expect(opened).toEqual(['true:f2']);
    });

    it('the floor the player stands on stays named, as the Map keeps it listed', () => {
        const kept = guide({ locMap: mapWith({ rooms: [7], ...withheld }), gameState: standing });
        expect(kept.pinHere('ring', 'keep')).toBe(shownRing);
    });

    it('a lone pin on a withheld floor gets no button', () => {
        const lone = {
            ...base,
            layers: [{ ...lower, landmarks: calibration }, upperFloor(withheld)],
        };
        expect(guide({ locMap: lone }).pinHere('ring', 'keep')).toBe(null);
    });

    it('the ring pin of a step is on a floor the Map lists too', () => {
        const marker = pin('marker', { goal: { locationId: 'keep', pinId: 'ring' } });
        const ringMap = (over: Partial<MapLayer>) => ({
            ...base,
            layers: [
                { ...lower, landmarks: calibration },
                upperFloor({ landmarks: [...calibration, marker], ...over }),
            ],
        });
        const next = { locationId: 'keep', pinId: 'ring' } as never;
        const ring = (over: Partial<MapLayer>) =>
            guide({ locMap: ringMap(over), nextGoal: next }).ringPin?.('ring', 'keep');
        expect(ring({})?.lm).toBe(marker);
        expect(ring(withheld)).toBe(null);
    });

    it('none drawn: no button', () => {
        expect(guide({ gameState: notGrown }).pinHere('ring', 'keep')).toBe(hiddenRing);
        const none = guide({ locMap: oneLayerMap([hiddenRing]), gameState: grown });
        expect(none.pinHere('ring', 'keep')).toBe(null);
    });
});

describe('ITEMS-112: the step’s picture is cut from the drawn pin’s floor', () => {
    it('the hidden first pin’s floor is passed over', () => {
        expect(stepArtFor(artDeps(), step, 'keep')?.place?.url).toBe(url('f2'));
    });

    it('a floor the list withholds is passed over', () => {
        const place = stepArtFor(
            artDeps({
                mapOf: () => mapWith({ revealWhen: { flag: 'never' } }),
                state: notGrown,
                isHidden: () => false,
            }),
            step,
            'keep',
        )?.place;
        expect(place?.url).toBe(url('f1'));
    });

    it('none drawn: the first pin’s floor, as before', () => {
        const place = stepArtFor(artDeps({ isHidden: () => true }), step, 'keep')?.place;
        expect(place?.url).toBe(url('f1'));
    });

    it('the floor the player stands on stays named, as the Map keeps it listed', () => {
        const place = stepArtFor(
            artDeps({ mapOf: () => mapWith({ rooms: [7], ...withheld }), state: standing }),
            step,
            'keep',
        )?.place;
        expect(place?.url).toBe(url('f2'));
    });

    it('a floor whose cells the Map hides (drawnWhen) is passed over', () => {
        const hiding = {
            ...base,
            layers: [{ ...lower, drawnWhen: { c: { flag: 'x' } } }, upperFloor()],
        };
        const place = stepArtFor(
            artDeps({ mapOf: () => hiding, isHidden: () => false }),
            step,
            'keep',
        )?.place;
        expect(place?.url).toBe(url('f2'));
    });
});

describe('ITEMS-113: a row’s piece of map is judged on the pin it is cut from', () => {
    const row = { pinId: 'ring', locationId: 'keep' };
    const firstFloorWithheld = () => ({
        ...base,
        layers: [{ ...lower, ...withheld }, upperFloor({ rooms: [7] })],
    });
    const rowDeps = () =>
        artDeps({ mapOf: firstFloorWithheld, state: standing, isHidden: () => false });

    it('the withheld first floor is neither cut nor asked about', () => {
        const asked: string[] = [];
        const place = pinPlaceOf(rowDeps(), row, (_lm, layer) => {
            asked.push(layer.id);
            return layer.id === 'f1';
        });
        expect(asked).toEqual(['f2']);
        expect(place?.url).toBe(url('f2'));
    });

    it('the drawn pin kept back: no piece', () => {
        expect(pinPlaceOf(rowDeps(), row, () => true)).toBe(null);
    });
});
