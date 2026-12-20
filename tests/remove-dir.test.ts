import { describe, expect, it } from 'vitest';
import { removeDir, REMOVE_TRIES } from '../tools/remove-dir.mjs';

const failing = (code: string, times: number) => {
    let calls = 0;
    const rm = () => {
        calls++;
        if (calls <= times) throw Object.assign(new Error(`${code}: busy`), { code });
    };
    return { rm, calls: () => calls };
};

describe('removeDir (#103: a Windows folder is busy a moment after its program exits)', () => {
    it('retries an EPERM until the folder is let go of', () => {
        const f = failing('EPERM', 3);
        let waits = 0;
        removeDir('/home/user/x', { rm: f.rm, wait: () => void waits++ });
        expect(f.calls()).toBe(4);
        expect(waits).toBe(3);
    });

    it('gives up after its tries and throws what the last one threw', () => {
        const f = failing('EBUSY', Infinity);
        expect(() => removeDir('/home/user/x', { rm: f.rm, wait: () => undefined })).toThrow(
            /EBUSY/,
        );
        expect(f.calls()).toBe(REMOVE_TRIES);
    });

    it('throws at once what is not a busy folder', () => {
        const f = failing('EACCES', Infinity);
        expect(() => removeDir('/home/user/x', { rm: f.rm, wait: () => undefined })).toThrow(
            /EACCES/,
        );
        expect(f.calls()).toBe(1);
    });
});
