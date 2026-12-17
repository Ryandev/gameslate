import { describe, expect, it, vi } from 'vitest';
import { LiveCopyPicker, SAMPLE_GAP_MS } from './live-copy.js';
import type { ProcessMemory } from './console-memory.js';

const COPY_BYTES = 4 * 1024 * 1024;
const A = 0x10000000n;
const B = 0x20000000n;

/* two copies of RAM, each 4 MB, at A and B */
function twoCopies() {
    const copies = new Map([
        [A, new Uint8Array(COPY_BYTES)],
        [B, new Uint8Array(COPY_BYTES)],
    ]);
    const mem: ProcessMemory = {
        regions: () => [],
        read: (address, length) => {
            for (const [base, bytes] of copies) {
                const at = Number(address - base);
                if (at >= 0 && at + length <= bytes.length) return bytes.subarray(at, at + length);
            }
            return null;
        },
    };
    /* a running game touches `words` words of one copy */
    const run = (base: bigint, words: number, tick: number) => {
        const bytes = copies.get(base);
        if (!bytes) throw new Error('no copy');
        for (let w = 0; w < words; w++) bytes[w * 4 * 97] = tick;
    };
    return { mem, run };
}

describe('LiveCopyPicker', () => {
    it("takes the copy that changes between two polls (Dr. Mario 64's live RAM beside a shadow copy)", () => {
        const { mem, run } = twoCopies();
        let now = 0;
        const picker = new LiveCopyPicker(() => now);
        expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe('pending');
        run(B, 8000, 1);
        run(A, 8, 1);
        now += SAMPLE_GAP_MS;
        expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe(B);
    });

    it('waits for the gap before comparing', () => {
        const { mem, run } = twoCopies();
        let now = 0;
        const picker = new LiveCopyPicker(() => now);
        picker.pick('k', mem, [A, B], COPY_BYTES);
        run(A, 8000, 1);
        now += SAMPLE_GAP_MS - 1;
        expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe('pending');
        now += 1;
        expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe(A);
    });

    it.each([
        ['neither copy changes', 0, 0],
        ['both change alike', 5000, 4000],
        ['the busier copy barely changes', 40, 0],
    ])('refuses to guess when %s', (_, wordsA, wordsB) => {
        const { mem, run } = twoCopies();
        let now = 0;
        const picker = new LiveCopyPicker(() => now);
        picker.pick('k', mem, [A, B], COPY_BYTES);
        run(A, wordsA, 1);
        run(B, wordsB, 1);
        now += SAMPLE_GAP_MS;
        expect(() => picker.pick('k', mem, [A, B], COPY_BYTES)).toThrow(
            /RAM is in 2 places.*words changed/,
        );
    });

    it('starts over when the candidates change', () => {
        const { mem, run } = twoCopies();
        let now = 0;
        const picker = new LiveCopyPicker(() => now);
        picker.pick('k', mem, [A, B], COPY_BYTES);
        now += SAMPLE_GAP_MS;
        run(A, 8000, 1);
        expect(picker.pick('k', mem, [B, A], COPY_BYTES)).toBe('pending');
    });

    /* WSL steps the wall clock about 3.6 s every 36 s (2026-12-17): a gap kept by Date.now
     * compared two samples taken a moment apart, before the game had run. Here the wall clock
     * moves 10 s a reading and the monotonic one a millisecond. */
    it('keeps its gap on a clock the wall clock stepping does not move', () => {
        const { mem, run } = twoCopies();
        let wall = Date.now();
        let monotonic = 0;
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        const ticks = vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        try {
            const picker = new LiveCopyPicker();
            expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe('pending');
            run(A, 8000, 1);
            expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe('pending');
            monotonic += SAMPLE_GAP_MS;
            expect(picker.pick('k', mem, [A, B], COPY_BYTES)).toBe(A);
        } finally {
            steps.mockRestore();
            ticks.mockRestore();
        }
    });
});
