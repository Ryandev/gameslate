import { describe, expect, it } from 'vitest';
import { addedPrograms, coveredByUpdate, decide, type DecisionInput } from './consent-decision.js';
import type { ConsentEntry } from './reading-consents.js';

const entry = (over: Partial<ConsentEntry> = {}): ConsentEntry => ({
    pluginId: 'p',
    gameId: 'g',
    builds: ['b1'],
    listed: ['b1', 'b2'],
    answer: 'allow',
    ...over,
});
const BUILDS = [{ id: 'b1' }, { id: 'b2' }];
const input = (over: Partial<DecisionInput> = {}): DecisionInput => ({
    blocked: false,
    buildId: 'b1',
    builds: BUILDS,
    entries: [],
    answeredNoBuild: false,
    notNowFirst: false,
    notNowUpdate: false,
    ...over,
});

describe('decide', () => {
    it('SETTINGS-107: with no answer remembered it asks, and reads nothing', () => {
        expect(decide(input())).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-108: Allow reads the build it covers; another build asks again', () => {
        const entries = [entry()];
        expect(decide(input({ entries }))).toEqual({ kind: 'read' });
        expect(decide(input({ entries, buildId: 'b2' }))).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-108: Never is remembered for its build and refuses without asking', () => {
        const entries = [entry({ answer: 'never' })];
        expect(decide(input({ entries }))).toEqual({ kind: 'refused', reason: 'never' });
        expect(decide(input({ entries, buildId: 'b2' }))).toEqual({ kind: 'ask' });
    });

    it('SETTINGS-108: Not now reads nothing and asks nothing more this session', () => {
        expect(decide(input({ notNowFirst: true }))).toEqual({
            kind: 'refused',
            reason: 'not-now',
        });
    });

    it('SETTINGS-111: an Allow never widens the manifest: an unlisted build reads nothing', () => {
        const entries = [entry({ builds: ['zz'], listed: ['b1'] })];
        expect(decide(input({ entries, buildId: 'zz', builds: [{ id: 'b1' }] }))).toEqual({
            kind: 'refused',
            reason: 'not-listed',
        });
        expect(decide(input({ buildId: null, answeredNoBuild: true }))).toEqual({
            kind: 'refused',
            reason: 'not-listed',
        });
    });

    it('SETTINGS-112, 113: a program the Allow never saw pauses the game, whichever build runs', () => {
        const entries = [entry({ listed: ['b1'] })];
        for (const buildId of ['b1', 'b2']) {
            expect(decide(input({ entries, buildId }))).toEqual({
                kind: 'paused',
                added: ['b2'],
                notNow: false,
            });
        }
        expect(decide(input({ entries, notNowUpdate: true }))).toMatchObject({ notNow: true });
        expect(addedPrograms(entries, BUILDS)).toEqual(['b2']);
    });

    it('SETTINGS-113: Never ends a pause: it adds nothing to ask about', () => {
        expect(addedPrograms([entry({ answer: 'never', listed: ['b1'] })], BUILDS)).toEqual([]);
    });

    describe('a Windows program an update adds (SETTINGS-610 to SETTINGS-614)', () => {
        const linux = { id: 'b1', name: 'soh.elf', kind: 'program' };
        const linux2 = { id: 'b2', name: 'soh2.elf', kind: 'program' };
        const exe = { id: 'pe', name: 'SoH.exe', kind: 'program' };
        const allowed = [entry({ builds: ['b1'], listed: ['b1'] })];

        it('SETTINGS-610: a new Windows program is not counted as added; a Linux build still is', () => {
            expect(addedPrograms(allowed, [linux, exe])).toEqual([]);
            expect(addedPrograms(allowed, [linux, linux2, exe])).toEqual(['b2']);
            expect(
                addedPrograms(allowed, [linux, { id: 'img', name: 'x.exe', kind: 'image' }]),
            ).toEqual(['img']);
        });

        it('SETTINGS-611: a player who allowed the game goes on being read when an update only adds the .exe', () => {
            expect(
                decide(input({ entries: allowed, builds: [linux, exe], buildId: 'b1' })),
            ).toEqual({
                kind: 'read',
            });
        });

        it('SETTINGS-612: the .exe asks at its own first start, and is not read before the answer', () => {
            expect(
                decide(input({ entries: allowed, builds: [linux, exe], buildId: 'pe' })),
            ).toEqual({
                kind: 'ask',
            });
        });

        it('SETTINGS-613: an update adding a Linux build as well still pauses, whichever build runs', () => {
            for (const buildId of ['b1', 'b2', 'pe']) {
                expect(
                    decide(input({ entries: allowed, builds: [linux, linux2, exe], buildId })),
                ).toEqual({ kind: 'paused', added: ['b2'], notNow: false });
            }
        });

        it('SETTINGS-614: a player who answered Never stays refused', () => {
            const never = [entry({ answer: 'never', builds: ['b1'], listed: ['b1'] })];
            expect(decide(input({ entries: never, builds: [linux, exe], buildId: 'b1' }))).toEqual({
                kind: 'refused',
                reason: 'never',
            });
        });
    });

    it('SETTINGS-117: block wins over every answer, and says which', () => {
        expect(decide(input({ blocked: true }))).toEqual({ kind: 'refused', reason: 'blocked' });
        expect(decide(input({ blocked: true, entries: [entry()] }))).toEqual({
            kind: 'refused',
            reason: 'blocked-though-allowed',
        });
        /* never a prompt, and never a pause, for a blocked game */
        expect(decide(input({ blocked: true, entries: [entry({ listed: ['b1'] })] }))).toEqual({
            kind: 'refused',
            reason: 'blocked-though-allowed',
        });
    });
});

describe('WINGAME-12: what an update’s Allow covers', () => {
    const builds = [
        { id: 'rom', name: 'ZELDA', kind: 'image' },
        { id: 'elf', name: 'soh.elf', kind: 'program' },
        { id: 'pe', name: 'SoH.EXE', kind: 'program' },
    ];

    it('WINGAME-12: it leaves out a Windows program (a program build named *.exe), whatever any list says', () => {
        expect(coveredByUpdate(builds, [])).toEqual(['rom', 'elf']);
    });

    it('WINGAME-12: a Windows program the player had already allowed stays allowed', () => {
        expect(coveredByUpdate(builds, [entry({ builds: ['pe'] })])).toEqual(['rom', 'elf', 'pe']);
    });
});
