import { describe, expect, it } from 'vitest';
import type { PanelId } from '../appConfig.js';
import { offeredSharePreset, sharePresetsFor } from './sharePresets.js';

const noMap = (p: PanelId) => p !== 'map';

describe('share presets for a game without a map', () => {
    it('leaves "Map only" out of the share presets', () => {
        expect(sharePresetsFor(noMap).map(([p]) => p)).toEqual([
            'chat',
            'missions',
            'inventory',
            'reference',
            'all',
        ]);
        expect(sharePresetsFor(() => true).map(([p]) => p)).toContain('map');
    });

    it.each([
        ['map', noMap, 'all'],
        ['map', () => true, 'map'],
        ['chat', noMap, 'chat'],
        ['all', noMap, 'all'],
    ] as const)('shares %s as %s', (preset, available, shared) => {
        expect(offeredSharePreset(preset, available)).toBe(shared);
    });
});
