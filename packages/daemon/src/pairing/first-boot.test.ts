import { describe, expect, it } from 'vitest';
import { FirstBoot } from './first-boot.js';

describe('the first-boot flag (PAIRING-65)', () => {
    it('PAIRING-65: is not set until a reset started on the PC sets it', () => {
        expect(new FirstBoot().take()).toBe(false);
    });

    it("PAIRING-65: once set, the PC's page reads it once and it is cleared", () => {
        const flag = new FirstBoot();
        flag.mark();
        expect(flag.take()).toBe(true);
        expect(flag.take()).toBe(false);
    });

    it('PAIRING-65: a second reset before the page reads still gives one read', () => {
        const flag = new FirstBoot();
        flag.mark();
        flag.mark();
        expect(flag.take()).toBe(true);
        expect(flag.take()).toBe(false);
    });
});
