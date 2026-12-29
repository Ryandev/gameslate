import { describe, expect, it } from 'vitest';
import { hashOfPluginPlace } from './plugin-hash.js';
import { isCanonicalHash, placeFromHash, pluginPlaceFromHash } from './settings-route.js';

describe('SETTINGS-313: a plugin has its own address', () => {
    it('reads #settings/plugins/<id> and its credits', () => {
        expect(pluginPlaceFromHash('#settings/plugins/ship-of-harkinian')).toEqual({
            id: 'ship-of-harkinian',
            credits: false,
        });
        expect(pluginPlaceFromHash('#settings/plugins/idtech1/credits')).toEqual({
            id: 'idtech1',
            credits: true,
        });
    });

    it('writes the same hashes back, and #settings/plugins for none', () => {
        expect(hashOfPluginPlace(null)).toBe('#settings/plugins');
        expect(hashOfPluginPlace({ id: 'n64', credits: false })).toBe('#settings/plugins/n64');
        expect(hashOfPluginPlace({ id: 'n64', credits: true })).toBe(
            '#settings/plugins/n64/credits',
        );
    });

    it('opens the Plugins page for such an address', () => {
        expect(placeFromHash('#settings/plugins/n64')).toBe('plugins');
        expect(placeFromHash('#settings/plugins/n64/credits')).toBe('plugins');
    });

    it('reads no id that is a path, markup or another page', () => {
        for (const hash of [
            '#settings/plugins/',
            '#settings/plugins/../about',
            '#settings/plugins/a/b/c',
            '#settings/plugins/a/other',
            '#settings/plugins/<img src=x>',
            '#settings/plugins/%2e%2e',
            '#settings/connection/n64',
            '#settings/plugins',
            '#settings',
        ]) {
            expect(pluginPlaceFromHash(hash), hash).toBeNull();
        }
        expect(placeFromHash('#settings/connection/n64')).toBeNull();
        expect(placeFromHash('#settings/plugins/<img src=x>')).toBeNull();
    });

    it("keeps a plugin's address as it is, and corrects any other that isn't its page's", () => {
        expect(isCanonicalHash('#settings/plugins/n64', 'plugins')).toBe(true);
        expect(isCanonicalHash('#settings/plugins', 'plugins')).toBe(true);
        expect(isCanonicalHash('#settings/plugins/<x>', null)).toBe(false);
        expect(isCanonicalHash('#settings/nope', null)).toBe(false);
    });
});
