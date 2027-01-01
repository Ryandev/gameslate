import type { PluginManifest } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { MAX_RETRY_WAIT_MS, OpenFailures } from './open-failures.js';

/* PLUGINLOAD-08: what a good open takes back, when the plugin's shape changed between one file and a
 * file for each game */

const manifest = (id: string): PluginManifest => {
    const made: unknown = {
        id,
        version: '1.0.0',
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        games: [{ id: 'g1' }, { id: 'g2' }],
    };
    return made as PluginManifest;
};

const rig = () => {
    const said: Array<string | null> = [];
    const failures = new OpenFailures({
        log: () => undefined,
        say: notice => said.push(notice),
    });
    const fail = (id: string, game: string | undefined, times = 3) => {
        for (let i = 0; i < times; i++)
            failures.failed(manifest(id), game, { reason: 'no', ranOut: false }, i);
    };
    return { said, failures, fail };
};

describe('an open that worked takes back the notices it answers', () => {
    it('PLUGINLOAD-08: a plugin that failed as one file and is now a file for each game takes the old notice back', () => {
        const { said, failures, fail } = rig();
        fail('p', undefined);
        expect(said.filter(n => n !== null)).toHaveLength(1);
        failures.opened(manifest('p'), 'g1');
        expect(said.at(-1)).toBeNull();
        expect(failures.lastAt(manifest('p'), undefined)).toBeNull();
    });

    it('PLUGINLOAD-08: and the reverse: a notice for a game goes when the plugin is one file again', () => {
        const { said, failures, fail } = rig();
        fail('p', 'g1');
        failures.opened(manifest('p'), undefined);
        expect(said.at(-1)).toBeNull();
        expect(failures.lastAt(manifest('p'), 'g1')).toBeNull();
    });

    it("PLUGINLOAD-08: a good open of one game leaves another game's notice", () => {
        const { said, failures, fail } = rig();
        fail('p', 'g2');
        const before = said.length;
        failures.opened(manifest('p'), 'g1');
        expect(said).toHaveLength(before);
        expect(failures.lastAt(manifest('p'), 'g2')).not.toBeNull();
    });

    it('PLUGINLOAD-08: a plugin a reload removed leaves neither its notice nor its failures', () => {
        const { said, failures, fail } = rig();
        fail('p', undefined);
        failures.kept({ has: () => false });
        expect(said.at(-1)).toBeNull();
        expect(failures.lastAt(manifest('p'), undefined)).toBeNull();
    });
});

describe('the wait after an open that failed', () => {
    /* how long after a failure at 0 the plugin may be opened again */
    const waitOf = (failures: OpenFailures, of: PluginManifest) => {
        for (let seconds = 0; seconds <= 3_600; seconds++)
            if (!failures.justNow(of, 'g1', seconds * 1_000)) return seconds;
        throw new Error('never');
    };
    const fails = (failures: OpenFailures, ranOut: boolean) =>
        failures.failed(manifest('p'), 'g1', { reason: 'no', ranOut }, 0);

    it('PLUGINLOAD-37: doubles each time it ran out of time, up to 15 minutes, and a good open sets it back', () => {
        const { failures } = rig();
        const waits = Array.from({ length: 7 }, () => {
            fails(failures, true);
            return waitOf(failures, manifest('p'));
        });
        expect(waits).toEqual([60, 120, 240, 480, 900, 900, 900]);
        expect(MAX_RETRY_WAIT_MS).toBe(900_000);
        failures.opened(manifest('p'), 'g1');
        expect(waitOf(failures, manifest('p'))).toBe(0);
        fails(failures, true);
        expect(waitOf(failures, manifest('p'))).toBe(60);
    });

    it('PLUGINLOAD-37: stays 30 seconds for every other failure, which makes none of the longer waits short again', () => {
        const { failures } = rig();
        for (let i = 0; i < 5; i++) fails(failures, false);
        expect(waitOf(failures, manifest('p'))).toBe(30);
        fails(failures, true);
        fails(failures, false);
        expect(waitOf(failures, manifest('p'))).toBe(60);
    });

    it('PLUGINLOAD-37: the player is told at the second failure when one ran out of time, at the third otherwise', () => {
        const slow = rig();
        fails(slow.failures, true);
        expect(slow.said).toEqual([]);
        fails(slow.failures, true);
        expect(slow.said).toHaveLength(1);
        const other = rig();
        fails(other.failures, false);
        fails(other.failures, false);
        expect(other.said).toEqual([]);
        fails(other.failures, false);
        expect(other.said).toHaveLength(1);
    });

    it('PLUGINLOAD-37: is not owed by another version of the plugin', () => {
        const { failures } = rig();
        fails(failures, true);
        const next = { ...manifest('p'), code: { file: 'live.js', sha256: 'b'.repeat(64) } };
        expect(waitOf(failures, next)).toBe(0);
    });
});
