import { describe, expect, it } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import type { PidMatch } from './process-match.js';
import { PidMatchCache, type PidIdentity } from './pid-match-cache.js';

/* A fake process table that counts what is read of each program. */
function rig(identities: Map<number, PidIdentity | null>, answers: Map<number, PidMatch>) {
    const fullReads: number[] = [];
    const identityReads: number[] = [];
    const cache = new PidMatchCache({
        match: pid => {
            fullReads.push(pid);
            return answers.get(pid) ?? { kind: 'matched', match: {} };
        },
        identity: pid => {
            identityReads.push(pid);
            return identities.get(pid) ?? null;
        },
    });
    return { cache, fullReads, identityReads };
}

const nothing: PidMatch = { kind: 'matched', match: {} };
const plugins: readonly PinnedSource[] = [];
const blocked: readonly PinnedSource[] = [];
const sleep = (pid: number): [number, PidIdentity] => [
    pid,
    { startTime: '100', exePath: '/usr/bin/sleep' },
];

describe('the look asks each program once (#1629)', () => {
    it('OSPROC-18: a program found to be nothing is read in full once, then by its start and link only', () => {
        const { cache, fullReads, identityReads } = rig(new Map([sleep(7)]), new Map());
        for (let look = 0; look < 5; look++) {
            expect(cache.matchFor('live', 7, plugins)).toEqual(nothing);
            cache.keepOnly(new Set([7]));
        }
        expect(fullReads).toEqual([7]);
        expect(identityReads).toEqual([7, 7, 7, 7, 7]);
    });

    it('OSPROC-19: a reused id (a new start time) is read in full again', () => {
        const identities = new Map([sleep(7)]);
        const { cache, fullReads } = rig(identities, new Map());
        cache.matchFor('live', 7, plugins);
        identities.set(7, { startTime: '200', exePath: '/usr/bin/sleep' });
        cache.matchFor('live', 7, plugins);
        expect(fullReads).toEqual([7, 7]);
    });

    it('OSPROC-19: a program that now runs another file is read in full again', () => {
        const identities = new Map([sleep(7)]);
        const { cache, fullReads } = rig(identities, new Map());
        cache.matchFor('live', 7, plugins);
        identities.set(7, { startTime: '100', exePath: '/usr/bin/yes' });
        cache.matchFor('live', 7, plugins);
        expect(fullReads).toEqual([7, 7]);
    });

    it('OSPROC-19: a program whose start or link can not be read is read in full every time', () => {
        const { cache, fullReads } = rig(new Map([[7, null]]), new Map());
        cache.matchFor('live', 7, plugins);
        cache.matchFor('live', 7, plugins);
        expect(fullReads).toEqual([7, 7]);
    });

    it('OSPROC-20: a program that ended is forgotten, and the memory does not grow', () => {
        const { cache, fullReads } = rig(new Map([sleep(7), sleep(8)]), new Map());
        cache.matchFor('live', 7, plugins);
        cache.matchFor('live', 8, plugins);
        expect(cache.size()).toBe(2);
        cache.keepOnly(new Set([8]));
        expect(cache.size()).toBe(1);
        cache.matchFor('live', 7, plugins);
        expect(fullReads).toEqual([7, 8, 7]);
    });

    it('OSPROC-20: a change of the switched-on sources asks every program again, and the blocked list has its own memory', () => {
        const { cache, fullReads } = rig(new Map([sleep(7)]), new Map());
        cache.matchFor('live', 7, plugins);
        cache.matchFor('blocked', 7, blocked);
        cache.matchFor('live', 7, plugins);
        cache.matchFor('blocked', 7, blocked);
        expect(fullReads).toEqual([7, 7]);
        cache.matchFor('live', 7, [...plugins]);
        expect(fullReads).toEqual([7, 7, 7]);
        cache.matchFor('blocked', 7, blocked);
        expect(fullReads).toEqual([7, 7, 7]);
    });

    it('OSPROC-21: Wine, an emulator and anything the look found something in are read every look', () => {
        const identities = new Map<number, PidIdentity>([
            [1, { startTime: '1', exePath: '/opt/proton/files/bin/wine64-preloader' }],
            [2, { startTime: '1', exePath: '/usr/bin/retroarch' }],
            [3, { startTime: '1', exePath: '/usr/bin/game' }],
        ]);
        const answers = new Map<number, PidMatch>([
            [3, { kind: 'matched', match: { unsupportedDetail: 'a version no plugin reads' } }],
        ]);
        const { cache, fullReads } = rig(identities, answers);
        for (let look = 0; look < 2; look++)
            for (const pid of [1, 2, 3]) cache.matchFor('live', pid, plugins);
        expect(fullReads).toEqual([1, 2, 3, 1, 2, 3]);
    });

    it('OSPROC-21: a path the system refused is asked again every look', () => {
        const answers = new Map<number, PidMatch>([[7, { kind: 'path-refused', code: 'EACCES' }]]);
        const { cache, fullReads } = rig(new Map([sleep(7)]), answers);
        cache.matchFor('live', 7, plugins);
        cache.matchFor('live', 7, plugins);
        expect(fullReads).toEqual([7, 7]);
    });
});
