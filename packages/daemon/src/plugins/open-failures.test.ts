import type { PluginManifest } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { OpenFailures } from './open-failures.js';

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
        for (let i = 0; i < times; i++) failures.failed(manifest(id), game, 'no', i);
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
