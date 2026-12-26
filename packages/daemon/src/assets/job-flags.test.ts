import { describe, expect, it } from 'vitest';
import { makeJobFlags, readJobFlags } from './job-worker.js';

describe('the flags a build shares with its worker', () => {
    it('MAP-480: hurry is read as hurried and not as cancelled', () => {
        const flags = makeJobFlags();
        const seen = readJobFlags(flags);
        expect([seen.isHurried(), seen.isCancelled()]).toEqual([false, false]);
        flags.hurry();
        expect([seen.isHurried(), seen.isCancelled()]).toEqual([true, false]);
    });

    it('MAP-480: cancel is read as cancelled and not as hurried', () => {
        const flags = makeJobFlags();
        const seen = readJobFlags(flags);
        flags.cancel();
        expect([seen.isHurried(), seen.isCancelled()]).toEqual([false, true]);
    });
});
