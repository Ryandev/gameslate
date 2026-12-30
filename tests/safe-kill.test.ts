import { describe, expect, it, vi } from 'vitest';
import { safeKill } from './safe-kill.js';

describe('process.kill in tests', () => {
    it('MUTATION-10: signals a named process or group, and refuses its own group, everything or no pid', () => {
        const kill = vi.fn((): true => true);
        const safe = safeKill(kill);
        for (const pid of [0, -0, 1, -1, NaN, 1.5]) {
            expect(() => safe(pid, 'SIGTERM')).toThrow(/may not signal/);
        }
        expect(kill).not.toHaveBeenCalled();
        expect(safe(4242, 'SIGTERM')).toBe(true);
        expect(kill).toHaveBeenCalledWith(4242, 'SIGTERM');
        /* the check runner's tests end the group of a child they started */
        expect(safe(-4242, 'SIGTERM')).toBe(true);
        expect(kill).toHaveBeenCalledWith(-4242, 'SIGTERM');
    });

    it('MUTATION-10: is what every test file calls', () => {
        /* signal 0 only asks, so nothing is signalled should the setup be missing */
        expect(() => process.kill(0, 0)).toThrow(/may not signal/);
    });
});
