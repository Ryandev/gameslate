import type { LoadedModule } from '../memory.js';

/** What a lookup needs of the attached process. */
export interface MonoProcess {
    /** the program's */
    readonly buildId: string | null;
    findModule(name: string): LoadedModule | null;
    read(address: bigint, byteLength: number): Uint8Array | null;
    refreshMappings(): void;
}

/** Something isn't there yet, or can't be believed yet: the message says what is waited for. */
export class NotYet extends Error {}

const POINTER_BYTES = 8;
/* names are read in pieces that never cross a page: the next one may not be there */
const PAGE_BYTES = 4096;
const NAME_PIECE = 64;
const MOST_NAME_BYTES = 512;

/** The game's memory as a lookup reads it: so many reads a call, and `NotYet` for what isn't there. */
export class MonoMemory {
    private left = 0;
    private outOfTime: () => boolean = () => false;
    /* names by address: Mono keeps them in the assembly, which never moves */
    private readonly names = new Map<number, string>();

    constructor(private readonly process: Pick<MonoProcess, 'read'>) {}

    /** What the call now starting may use. */
    allow(reads: number, outOfTime: () => boolean): void {
        this.left = reads;
        this.outOfTime = outOfTime;
    }

    read(at: number, byteLength: number): DataView {
        if (this.left <= 0 || this.outOfTime())
            throw new NotYet('the search to go on (still looking)');
        this.left--;
        const bytes =
            Number.isSafeInteger(at) && at > 0 ? this.process.read(BigInt(at), byteLength) : null;
        if (!bytes) throw new NotYet("memory that can't be read yet");
        return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }

    /** An address in what was read. One no process has, past what a number holds, is a misread. */
    pointerIn(view: DataView, at: number): number {
        const pointer = Number(view.getBigUint64(at, true));
        if (!Number.isSafeInteger(pointer)) throw new NotYet('an address to settle');
        return pointer;
    }

    pointer(at: number): number {
        return this.pointerIn(this.read(at, POINTER_BYTES), 0);
    }

    int32(at: number): number {
        return this.read(at, 4).getInt32(0, true);
    }

    name(at: number): string {
        const known = this.names.get(at);
        if (known !== undefined) return known;
        let name = '';
        for (let from = at; from - at < MOST_NAME_BYTES;) {
            const piece = this.read(from, Math.min(NAME_PIECE, PAGE_BYTES - (from % PAGE_BYTES)));
            for (let i = 0; i < piece.byteLength; i++) {
                const code = piece.getUint8(i);
                if (code === 0) {
                    this.names.set(at, name);
                    return name;
                }
                name += String.fromCharCode(code);
            }
            from += piece.byteLength;
        }
        throw new NotYet('a name to settle');
    }
}
