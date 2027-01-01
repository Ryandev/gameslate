import { describe, expect, it } from 'vitest';
import { closeUpFloorKey } from './useBaseMap.js';

describe('MAP-614: the key a close picture is held under', () => {
    it("differs for two games whose floors share an id, so one game never keeps the other's pictures", () => {
        expect(closeUpFloorKey('game-a', 'f1')).not.toBe(closeUpFloorKey('game-b', 'f1'));
        expect(closeUpFloorKey('game-a', 'f1')).not.toBe(closeUpFloorKey('game-a', 'f2'));
    });
});
