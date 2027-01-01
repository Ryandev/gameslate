import { describe, expect, it } from 'vitest';
import { findFullFeature } from './full-list.js';

/* MAP-642 (#1409): the feature of changing floor by a tap lists a way out's `opensFloor`. */
describe('MAP-642: map.stairLinks counts a way out that names its floor', () => {
    it('lists landmark.opensFloor among its fields', () => {
        const def = findFullFeature('map.stairLinks');
        expect(def?.fields).toContain('landmark.opensFloor');
    });
});
