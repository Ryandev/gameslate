import { describe, expect, it } from 'vitest';
import { saveTargetOf } from './headless.js';

describe('saveTargetOf: the headless profile a save goes into', () => {
    it.each([
        ['/home/user/saves/GZLE01-zelda.gci', 'retroarch'],
        ['/home/user/saves/SAVE.GCI', 'retroarch'],
        ['/home/user/saves/534507D4', 'xenia'],
        ['/home/user/saves/534507d4/', 'xenia'],
        ['/home/user/saves/BLES00932-DEMONSS005', 'rpcs3'],
        /* eight characters, not all hex: a PS3 save folder */
        ['/home/user/saves/BLES0093', 'rpcs3'],
    ])('%s goes to %s', (src, target) => {
        expect(saveTargetOf(src)).toBe(target);
    });
});
