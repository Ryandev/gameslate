import { describe, expect, it } from 'vitest';
import { PinRuleSchema, type PinRule } from '../catalogue/catalogue.js';
import { type GameManifest, type MapLandmark } from '../registry.js';
import type { GameState } from '../types.js';
import { isPinCollected } from './pins.js';
import { namePins, pinDisplay } from './pin-names.js';

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'temple',
    position: null,
    inventory: [],
    objectives: {},
    flags: { randomizer: true, plain: false },
    flagSets: {},
};
const MET = { flag: 'randomizer' } as const;
const rename = (extra: Record<string, unknown> = {}): PinRule =>
    PinRuleSchema.parse({
        id: 'rando',
        match: { labelContains: 'Chest' },
        label: 'Chest',
        labelWhen: MET,
        ...extra,
    });
const pin = (over: Partial<MapLandmark> = {}): MapLandmark => ({
    id: 'p1',
    label: 'Boss Key Chest',
    world: [0, 0, 0],
    context: 'Holds the Boss Key.',
    ...over,
});
/* a drawn map needs three calibration pins to parse; the naming reads none of that */
const manifestOf = (landmarks: MapLandmark[]): GameManifest =>
    ({
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 1,
        title: 'G',
        capabilities: [],
        items: {},
        locations: {
            temple: {
                name: 'Temple',
                map: {
                    viewBox: [100, 100],
                    layers: [
                        {
                            id: 'l',
                            name: 'L',
                            priority: 0,
                            rooms: [],
                            svg: 'l.svg',
                            affine: [1, 0, 0, 0, 1, 0],
                            headingOffsetDeg: 0,
                            headingSign: 1,
                            landmarks,
                        },
                    ],
                },
            },
        },
    }) as unknown as GameManifest;
const firstPin = (m: GameManifest) => m.locations.temple?.map?.layers[0]?.landmarks[0];

describe('a pin rule that gives a pin another name (MAP-431)', () => {
    it('MAP-431: a label comes with its condition, and dropContext only with a label', () => {
        const base = { id: 'r', match: { at: 'x' } };
        expect(PinRuleSchema.safeParse({ ...base, label: 'Chest', labelWhen: MET }).success).toBe(
            true,
        );
        expect(PinRuleSchema.safeParse({ ...base, label: 'Chest' }).success).toBe(false);
        expect(PinRuleSchema.safeParse({ ...base, labelWhen: MET }).success).toBe(false);
        expect(PinRuleSchema.safeParse({ ...base, label: '', labelWhen: MET }).success).toBe(false);
        expect(PinRuleSchema.safeParse({ ...base, dropContext: true }).success).toBe(false);
        expect(
            PinRuleSchema.safeParse({ ...base, label: 'Chest', labelWhen: MET, dropContext: true })
                .success,
        ).toBe(true);
    });
});

describe('pinDisplay (MAP-432)', () => {
    it('MAP-432: a met condition gives the rule label, and the context goes only when the rule says', () => {
        expect(pinDisplay(pin(), [rename()], 'temple', state)).toEqual({
            label: 'Chest',
            dropContext: false,
        });
        expect(pinDisplay(pin(), [rename({ dropContext: true })], 'temple', state)).toEqual({
            label: 'Chest',
            dropContext: true,
        });
    });
    it('MAP-432: a condition not met, unknown, or no state keeps the plain name', () => {
        const off = rename({ labelWhen: { flag: 'plain' } });
        const unknown = rename({ labelWhen: { flag: 'never_streamed' } });
        expect(pinDisplay(pin(), [off], 'temple', state)).toBeUndefined();
        expect(pinDisplay(pin(), [unknown], 'temple', state)).toBeUndefined();
        expect(pinDisplay(pin(), [rename()], 'temple', null)).toBeUndefined();
    });
    it('MAP-432: the first matching rule whose condition is met wins, in order', () => {
        const first = rename({ id: 'a', labelWhen: { flag: 'plain' }, label: 'Never' });
        const second = rename({ id: 'b', label: 'Second' });
        const third = rename({ id: 'c', label: 'Third' });
        expect(pinDisplay(pin(), [first, second, third], 'temple', state)?.label).toBe('Second');
    });
    it('MAP-432: a rule that matches no pin of it renames nothing', () => {
        const other = rename({ match: { ids: ['elsewhere'] } });
        expect(pinDisplay(pin(), [other], 'temple', state)).toBeUndefined();
    });
});

describe('a pin with no stated kind (MAP-432)', () => {
    const byKind = (kind: string, extra: Record<string, unknown> = {}): PinRule =>
        rename({ match: { kind, labelContains: 'Chest' }, ...extra });
    const named = (lm: MapLandmark, rule: PinRule) =>
        firstPin(namePins(manifestOf([lm]), [rule], state))?.label;
    it('MAP-432: a rule that matches on kind reads the effective kind, so a pin with none is a poi', () => {
        expect(named(pin(), byKind('poi'))).toBe('Chest');
    });
    it('MAP-432: the effective kind wins over the stated one', () => {
        const waiting = pin({ requiresObjective: 'o1' });
        expect(named(waiting, byKind('objective'))).toBe('Chest');
        expect(named(waiting, byKind('poi'))).toBe('Boss Key Chest');
        expect(named(pin({ kind: 'entry', requiresObjective: 'o1' }), byKind('entry'))).toBe(
            'Chest',
        );
    });
});

describe('what a sealed chest holds (MAP-434)', () => {
    it('MAP-434: dropContext drops holds too, and a rename that keeps the context keeps holds', () => {
        const sealed = pin({ holds: 'The Boss Key.', links: [{ label: 'Opens', to: 'p2' }] });
        const dropped = firstPin(
            namePins(manifestOf([sealed]), [rename({ dropContext: true })], state),
        );
        expect(dropped?.holds).toBeUndefined();
        expect(dropped?.holdsRevealWhen).toBeUndefined();
        expect(dropped?.links).toEqual([{ label: 'Opens', to: 'p2' }]);
        const kept = firstPin(namePins(manifestOf([sealed]), [rename()], state));
        expect(kept?.holds).toBe('The Boss Key.');
    });
    it('MAP-434: a pin with only holds is still renamed again as dropped, not left alone', () => {
        const sealed = pin({ context: undefined, holds: 'The Boss Key.' });
        const once = namePins(manifestOf([sealed]), [rename()], state);
        const twice = namePins(once, [rename({ dropContext: true })], state);
        expect(firstPin(twice)?.holds).toBeUndefined();
    });
});

describe('matching on the own name (MAP-433)', () => {
    it('MAP-433: a rule that matches on the registry name goes on matching a renamed pin', () => {
        const tick: PinRule = {
            id: 'tick',
            match: { label: 'Boss Key Chest' },
            collectedBy: { flag: 'randomizer' },
        };
        const named = firstPin(namePins(manifestOf([pin()]), [rename(), tick], state));
        expect(named?.label).toBe('Chest');
        expect(named && isPinCollected(named, [tick], state)).toBe(true);
    });
    it('MAP-433: naming a named manifest again changes nothing, and the own name stays', () => {
        const once = namePins(manifestOf([pin()]), [rename()], state);
        const twice = namePins(once, [rename()], state);
        expect(twice).toBe(once);
        expect(firstPin(twice)?.ownLabel).toBe('Boss Key Chest');
    });
});

describe('namePins (MAP-434)', () => {
    it('MAP-434: the label is shown, the own name kept, the context gone when dropped', () => {
        const m = namePins(manifestOf([pin()]), [rename({ dropContext: true })], state);
        expect(firstPin(m)).toMatchObject({ label: 'Chest', ownLabel: 'Boss Key Chest' });
        expect(firstPin(m)?.context).toBeUndefined();
        const kept = namePins(manifestOf([pin()]), [rename()], state);
        expect(firstPin(kept)?.context).toBe('Holds the Boss Key.');
    });
    it('MAP-434: pins no rule renames are the same objects, and a manifest none renames is returned as it came', () => {
        const manifest = manifestOf([pin({ label: 'Door' }), pin({ id: 'p2' })]);
        const m = namePins(manifest, [rename()], state);
        const [door, chest] = m.locations.temple?.map?.layers[0]?.landmarks ?? [];
        expect(door).toBe(manifest.locations.temple?.map?.layers[0]?.landmarks[0]);
        expect(chest?.label).toBe('Chest');
        expect(namePins(manifest, [], state)).toBe(manifest);
        expect(namePins(manifest, [rename({ labelWhen: { flag: 'plain' } })], state)).toBe(
            manifest,
        );
        expect(namePins(manifest, [rename()], null)).toBe(manifest);
    });
});
