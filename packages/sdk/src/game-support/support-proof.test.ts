import { describe, expect, it } from 'vitest';
import { FEATURE_LIST, type FeatureValue } from './support-features.js';
import { parseSupportFile } from './support-file-schema.js';
import { applyProofs, markWithProof, type ProofChecks, type TestLookup } from './support-proof.js';
import type { Proof } from './support-proof-schema.js';
import { supportStars } from './support-stars.js';
import { allIn, withFeatures } from './testing/sample-file.js';

/* an id no pack can read and the app doesn't give: it needs a proof */
const ID = 'map.fogOfWar';
const TODAY = '2026-12-31';

const goodLook = {
    kind: 'look',
    date: '2026-12-20',
    on: { point: 'the first dungeon', device: 'iPad, 1024 wide' },
    by: 'a tester',
    pluginVersion: '0.4.0',
} as const;
const goodTest = {
    kind: 'test',
    file: 'plugin/zelda/fog.test.ts',
    name: 'fog hides rooms',
} as const;

const found: TestLookup = { exists: true, skipped: false, game: 'zelda', needsPlayersDisc: false };

const checks = (over: Partial<ProofChecks> = {}): ProofChecks => ({
    gameId: 'zelda',
    today: TODAY,
    readTest: () => found,
    lastChangeVersion: () => undefined,
    ...over,
});

const entry = (proof: Proof, state: FeatureValue = 'yes') => ({
    state,
    note: 'some',
    seen: 'x',
    proof,
});

/** The sample record with one id's entry replaced, read through the schema. */
const parse = (id: string, value: unknown) => {
    const base = withFeatures(allIn('yes'));
    return parseSupportFile(
        JSON.stringify({
            ...base,
            features: {
                ...base.features,
                [id]: { seen: 'looked at on a phone', ...(value as object) },
            },
        }),
    );
};

describe('the proof: its shape', () => {
    it('SUPPORT-30: a record with no proof still loads, and a test and a look are read', () => {
        expect(() => withFeatures(allIn('yes'))).not.toThrow();
        const file = parse(ID, { state: 'yes', proof: goodTest });
        expect(file.features[ID]?.proof).toEqual(goodTest);
        expect(parse(ID, { state: 'yes', proof: goodLook }).features[ID]?.proof).toEqual(goodLook);
        const disc = {
            ...goodTest,
            ranWithPlayersDisc: { date: '2026-12-01', pluginVersion: '1.2.3' },
        };
        expect(parse(ID, { state: 'yes', proof: disc }).features[ID]?.proof).toEqual(disc);
    });

    it.each([
        ['another kind', { kind: 'trust me', by: 'x' }],
        ['a test with a look key', { ...goodTest, by: 'someone' }],
        ['a look with a test key', { ...goodLook, file: 'a.test.ts' }],
        ['a look with no date', { ...goodLook, date: undefined }],
        ['a look with no device', { ...goodLook, on: { point: 'the first dungeon' } }],
        ['a test with no name', { ...goodTest, name: undefined }],
    ])('SUPPORT-30: refuses %s, naming the id', (_, proof) => {
        expect(() => parse(ID, { state: 'yes', proof })).toThrow(/features\.map\.fogOfWar\.proof/);
    });

    it.each([
        ['a parent folder', '../x.test.ts'],
        ['a leading slash', '/etc/x.test.ts'],
        ['a home folder', '~/x.test.ts'],
        ['a backslash', 'plugin\\x.test.ts'],
        ['a picture', 'plugin/zelda/fog.png'],
        ['a space', 'plugin/my test.ts'],
    ])('SUPPORT-31: refuses a test file with %s', (_, file) => {
        expect(() => parse(ID, { state: 'yes', proof: { ...goodTest, file } })).toThrow(/proof/);
    });

    it.each([
        ['a day that does not exist', { date: '2026-02-30', pluginVersion: '1.0.0' }],
        ['a loose version', { date: '2026-12-01', pluginVersion: 'latest' }],
    ])('SUPPORT-31: refuses a disc run with %s', (_, ranWithPlayersDisc) => {
        const proof = { ...goodTest, ranWithPlayersDisc };
        expect(() => parse(ID, { state: 'yes', proof })).toThrow(/ranWithPlayersDisc/);
    });

    it.each([
        ['date', { date: '2026-13-01' }],
        ['pluginVersion', { pluginVersion: '0.4' }],
        ['point naming a file', { on: { point: 'see map.json', device: 'iPad' } }],
        ['device naming a spec id', { on: { point: 'start', device: 'SUPPORT-24 iPad' } }],
        ['by with a working word', { by: 'the headless run' }],
        ['point naming a screenshot', { on: { point: 'shot.png of the start', device: 'iPad' } }],
        ['by naming a screenshot', { by: 'pictures/fog.JPG' }],
    ])('SUPPORT-32: refuses a look with a bad %s', (_, change) => {
        expect(() => parse(ID, { state: 'yes', proof: { ...goodLook, ...change } })).toThrow(
            /proof/,
        );
    });
});

describe('the proof: the mark it gives', () => {
    it('SUPPORT-33: a yes or partial with no proof reads no, and says why', () => {
        for (const state of ['yes', 'partial'] as const) {
            const marked = markWithProof(ID, { state, note: 'some' }, checks());
            expect(marked.state).toBe('no');
            expect(marked.why).toMatch(/no proof/);
        }
    });

    it('SUPPORT-33: no and na stay, and what the app gives or the pack shows needs no proof', () => {
        expect(markWithProof(ID, { state: 'no' }, checks())).toEqual({ state: 'no' });
        expect(markWithProof(ID, { state: 'na' }, checks())).toEqual({ state: 'na' });
        expect(markWithProof('map.follow', { state: 'yes' }, checks())).toEqual({ state: 'yes' });
        expect(markWithProof('map.tilt3d', { state: 'yes' }, checks())).toEqual({ state: 'yes' });
    });

    it('SUPPORT-33: an id not in the list is a bug, not a mark', () => {
        expect(() => markWithProof('map.nope', { state: 'yes' }, checks())).toThrow(/map\.nope/);
    });

    it('SUPPORT-33: a test and a look that hold keep their mark', () => {
        expect(markWithProof(ID, entry(goodTest), checks())).toEqual({ state: 'yes' });
        expect(markWithProof(ID, entry(goodLook, 'partial'), checks())).toEqual({
            state: 'partial',
        });
    });
});

describe('the proof: a test', () => {
    it.each([
        ['is not found', { ...found, exists: false }, /not found/],
        ['is skipped', { ...found, skipped: true }, /skipped/],
        ['belongs to another game', { ...found, game: 'mario' }, /another game/],
        ['belongs to no game', { ...found, game: undefined }, /another game/],
    ])('SUPPORT-35: reads no when the test %s', (_, lookup, why) => {
        const marked = markWithProof(ID, entry(goodTest), checks({ readTest: () => lookup }));
        expect(marked.state).toBe('no');
        expect(marked.why).toMatch(why);
    });

    it('SUPPORT-35: asks the reader for the very file and name', () => {
        const asked: string[] = [];
        markWithProof(
            ID,
            entry(goodTest),
            checks({
                readTest: (file, name) => {
                    asked.push(`${file}|${name}`);
                    return found;
                },
            }),
        );
        expect(asked).toEqual(['plugin/zelda/fog.test.ts|fog hides rooms']);
    });

    it("SUPPORT-35: a test that needs the player's disc holds only with a recorded pass", () => {
        const disc = { ...found, needsPlayersDisc: true };
        const without = markWithProof(ID, entry(goodTest), checks({ readTest: () => disc }));
        expect(without.state).toBe('no');
        expect(without.why).toMatch(/disc/);
        const ran = {
            ...goodTest,
            ranWithPlayersDisc: { date: '2026-12-01', pluginVersion: '0.4.0' },
        };
        expect(markWithProof(ID, entry(ran), checks({ readTest: () => disc })).state).toBe('yes');
    });

    it('SUPPORT-36: a disc pass older than the last change to the feature reads no', () => {
        const disc = { ...found, needsPlayersDisc: true };
        const ran = {
            ...goodTest,
            ranWithPlayersDisc: { date: '2026-12-01', pluginVersion: '0.4.0' },
        };
        const at = (v: string) =>
            markWithProof(
                ID,
                entry(ran),
                checks({ readTest: () => disc, lastChangeVersion: () => v }),
            );
        expect(at('0.4.0').state).toBe('yes');
        expect(at('0.4.1').state).toBe('no');
        expect(at('0.10.0').state).toBe('no');
    });

    it('SUPPORT-36: an ordinary test has no age: a change to the feature does not date it', () => {
        expect(
            markWithProof(ID, entry(goodTest), checks({ lastChangeVersion: () => '9.9.9' })).state,
        ).toBe('yes');
    });

    it('SUPPORT-37: a disc pass dated after today reads no', () => {
        const disc = { ...found, needsPlayersDisc: true };
        const ran = {
            ...goodTest,
            ranWithPlayersDisc: { date: '2027-01-01', pluginVersion: '0.4.0' },
        };
        expect(markWithProof(ID, entry(ran), checks({ readTest: () => disc })).state).toBe('no');
    });
});

describe('the proof: a look', () => {
    it('SUPPORT-36: a look made on an older plugin than the last change reads no', () => {
        const at = (v: string | undefined) =>
            markWithProof(ID, entry(goodLook), checks({ lastChangeVersion: () => v }));
        expect(at(undefined).state).toBe('yes');
        expect(at('0.4.0').state).toBe('yes');
        expect(at('0.4.1').state).toBe('no');
        expect(at('0.10.0').state).toBe('no');
        expect(at('0.4.1').why).toMatch(/older/);
    });

    it('SUPPORT-36: asks about the feature it is marking', () => {
        const asked: string[] = [];
        markWithProof(
            ID,
            entry(goodLook),
            checks({
                lastChangeVersion: id => {
                    asked.push(id);
                    return undefined;
                },
            }),
        );
        expect(asked).toEqual([ID]);
    });

    it('SUPPORT-37: a look dated after today reads no; today itself holds', () => {
        expect(markWithProof(ID, entry({ ...goodLook, date: '2027-01-01' }), checks()).state).toBe(
            'no',
        );
        expect(markWithProof(ID, entry({ ...goodLook, date: TODAY }), checks()).state).toBe('yes');
    });

    it.each([
        ['a file', { point: 'map.json start', device: 'iPad' }],
        ['a spec id', { point: 'MAP-12 start', device: 'iPad' }],
        ['a working word', { point: 'start', device: 'headless iPad' }],
        ['a screenshot', { point: 'start', device: 'iPad (start.png)' }],
    ])('SUPPORT-37: a hand-built look naming %s reads no', (_, on) => {
        const marked = markWithProof(ID, entry({ ...goodLook, on }), checks());
        expect(marked.state).toBe('no');
        expect(marked.why).toMatch(/players|picture/);
    });
});

describe('the proof: the score', () => {
    const unproven = () => withFeatures(allIn('yes'));

    it('SUPPORT-34: the score does not read proofs: a record with none scores as before', () => {
        expect(supportStars(unproven()).percent).toBe(100);
    });

    it('SUPPORT-34: applyProofs gives the record the marks the proofs give, and the stars follow', () => {
        const file = unproven();
        const applied = applyProofs(file, checks());
        const needing = FEATURE_LIST.filter(f => !f.readFromPack && !('appGives' in f));
        for (const def of needing) expect(applied.features[def.id]?.state).toBe('no');
        for (const def of FEATURE_LIST.filter(f => f.readFromPack || 'appGives' in f)) {
            expect(applied.features[def.id]?.state).toBe('yes');
        }
        expect(supportStars(applied).percent).toBeLessThan(supportStars(file).percent);
        expect(file.features[ID]?.state).toBe('yes');
    });

    it('SUPPORT-34: a record with answers of the full list is marked like any other', () => {
        const with31 = (entries: Record<string, unknown>) => {
            const base = withFeatures(allIn('no'));
            return applyProofs(
                parseSupportFile(
                    JSON.stringify({ ...base, features: { ...base.features, ...entries } }),
                ),
                checks(),
            ).features;
        };
        const marked = with31({
            'look.logo': { state: 'yes', seen: 'a run' },
            'map.overworld': {
                state: 'partial',
                note: 'some',
                count: { have: 1, of: 4, missing: ['A', 'B', 'C'], from: 'the credits' },
                proof: goodLook,
            },
            /* the pack alone shows it */
            'ref.waysOn': { state: 'partial', note: 'some', count: { have: 2 } },
        });
        expect(marked['look.logo']?.state).toBe('no');
        expect(marked['map.overworld']?.state).toBe('partial');
        expect(marked['ref.waysOn']?.state).toBe('partial');
    });

    it('SUPPORT-34: a "not in this game" whose proof does not hold reads no', () => {
        const na = { state: 'na' as const };
        expect(markWithProof('ref.peoplePictures', na, checks()).state).toBe('na');
        const shown = { ...na, proof: goodLook };
        expect(markWithProof('ref.peoplePictures', shown, checks()).state).toBe('na');
        const later = { ...na, proof: { ...goodLook, date: '2027-01-02' } };
        expect(markWithProof('ref.peoplePictures', later, checks()).state).toBe('no');
    });

    it('SUPPORT-34: a proof that holds keeps its feature in the score', () => {
        const file = parse(ID, { state: 'yes', proof: goodTest });
        expect(applyProofs(file, checks()).features[ID]?.state).toBe('yes');
        expect(
            applyProofs(file, checks({ readTest: () => ({ ...found, skipped: true }) })).features[
                ID
            ]?.state,
        ).toBe('no');
    });
});
