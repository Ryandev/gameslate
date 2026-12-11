import type { ProcessMemory } from './console-memory.js';

/*
 * Some emulators keep a second, full copy of the console's RAM that passes every static check
 * (code at the entry point, a valid osMemSize). ChimeraOS's RetroArch mupen64plus-next does for
 * Dr. Mario 64 (2026-12-01): over 2 s the live copy changed 8,515 words of its first 4 MB and the
 * shadow copy in the heap 8. So with several candidates, sample each, sample again on a later
 * poll, and take the one that moved, but only when it clearly did: reading the wrong copy would
 * be a guess, and a guess shows wrong state.
 */

/** The first 4 MB of an N64's RDRAM (every one has them), unless the console says otherwise:
 * enough to see a running game change. */
const SAMPLE_BYTES = 4 * 1024 * 1024;
/** how long apart the two samples are, at least */
export const SAMPLE_GAP_MS = 300;
/** the live copy must change at least this many words… */
const MIN_CHANGED_WORDS = 64;
/** …and this many times more than any other copy */
const DOMINANCE = 16;

interface Sample {
    at: number;
    bases: readonly bigint[];
    words: Uint8Array[];
}

function changedWords(a: Uint8Array, b: Uint8Array): number {
    let n = 0;
    for (let i = 0; i + 4 <= a.length; i += 4) {
        if (
            a[i] !== b[i] ||
            a[i + 1] !== b[i + 1] ||
            a[i + 2] !== b[i + 2] ||
            a[i + 3] !== b[i + 3]
        )
            n++;
    }
    return n;
}

const sameBases = (a: readonly bigint[], b: readonly bigint[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

/** Chooses the live copy among candidates by which one changes between two polls. */
export class LiveCopyPicker {
    private readonly samples = new Map<string, Sample>();

    constructor(private readonly now: () => number = () => Date.now()) {}

    /** The live copy's base, 'pending' until the second sample, or throws when it isn't clear. */
    pick(
        key: string,
        mem: ProcessMemory,
        bases: readonly bigint[],
        sampleBytes: number = SAMPLE_BYTES,
    ): bigint | 'pending' {
        const words = bases.map(base => {
            const bytes = mem.read(base, sampleBytes);
            if (!bytes)
                throw new Error(
                    `could not read the copy of the game's RAM at 0x${base.toString(16)}`,
                );
            return Uint8Array.from(bytes);
        });
        const before = this.samples.get(key);
        if (!before || !sameBases(before.bases, bases)) {
            this.samples.set(key, { at: this.now(), bases, words });
            return 'pending';
        }
        if (this.now() - before.at < SAMPLE_GAP_MS) return 'pending';
        this.samples.delete(key);
        const counts = words.map((w, i) => changedWords(before.words[i] ?? w, w));
        const best = Math.max(...counts);
        const winner = counts.indexOf(best);
        const others = counts.filter((_, i) => i !== winner);
        if (best >= MIN_CHANGED_WORDS && others.every(c => c * DOMINANCE <= best)) {
            const base = bases[winner];
            if (base !== undefined) return base;
        }
        throw new Error(
            `the game's RAM is in ${bases.length} places in the emulator's memory ` +
                `(words changed: ${counts.join(', ')})`,
        );
    }
}
