import type { WalkthroughStep } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { guardNotNull } from '@mabelguide/sdk';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { drawnAt } from '../testing/spoilers.js';
import { stepArtFor, type StepArtDeps } from './step-art.js';

/* SPOILERS-85: what a step's place carries so its picture can be cut by the Map's own function */

const cellPin = pin('boss_pin', { label: 'Gohma', kind: 'enemy', world: [25, 0, 50], cell: 'b' });
const plain = oneLayerMap([cellPin]);
const [layer] = plain.layers;
guardNotNull(layer, 'no layer');
const exploredWhen = { a: { flag: 'a' }, b: { flag: 'b' } };
const held = { ...plain, layers: [{ ...layer, exploredWhen }] };
const now = state({ flags: { a: true } });

const deps = (over: Partial<StepArtDeps> = {}): StepArtDeps => ({
    gameId: 'oot',
    imageExt: 'webp',
    rev: 'r7',
    localMaps: new Set(['f1']),
    localActors: new Set(),
    actorNotes: null,
    iconFor: () => null,
    iconSrc: () => null,
    mapOf: () => held,
    drawnIn: () => drawnAt('left', now),
    ...over,
});
const step = (over: Partial<WalkthroughStep> = {}): WalkthroughStep => ({
    id: 's',
    title: 'S',
    text: 't',
    pinId: 'boss_pin',
    ...over,
});

describe('SPOILERS-85: a floor that names cells says what the Map’s cut needs', () => {
    it('SPOILERS-85: the layer, its drawing, the state and the pin’s own cell', () => {
        const place = stepArtFor(deps(), step(), 'here')?.place;
        expect(place?.cells).toMatchObject({
            planUrl: expect.stringMatching(/x\.svg$/),
            viewBox: [100, 100],
            state: now,
            pinCell: 'b',
        });
        expect(place?.cells?.layer.exploredWhen).toEqual(exploredWhen);
    });

    it('SPOILERS-85: a step with no pin has no cell; a floor naming none has no cells', () => {
        const noPin = stepArtFor(deps(), step({ pinId: undefined }), 'here');
        expect(noPin?.place?.cells).toBeDefined();
        expect(noPin?.place?.cells).not.toHaveProperty('pinCell');
        expect(stepArtFor(deps({ mapOf: () => plain }), step(), 'here')?.place).not.toHaveProperty(
            'cells',
        );
    });

    it('SPOILERS-85: no state read yet is null, never a made-up one', () => {
        const noState = deps({ drawnIn: () => drawnAt('left', null) });
        expect(stepArtFor(noState, step(), 'here')?.place?.cells?.state).toBeNull();
    });
});
