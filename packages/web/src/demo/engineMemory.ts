import type { EngineInfo } from './engineInfo.js';

/** The most one read may copy: the plugin's own sandbox limits are tighter, this is the page's. */
export const MAX_ENGINE_READ = 1024 * 1024;

/**
 * The engine's memory as the plugin's live code sees it, through `readMemory` only (DEMO-05):
 * a read is bounded (whole numbers, inside the memory, no longer than MAX_ENGINE_READ) and is a
 * copy, so nothing the plugin holds can write the engine. The engine's memory is one fixed block
 * (no growth: the build sets TOTAL_MEMORY), looked up on every read.
 */
export class EngineMemory {
    constructor(
        private readonly memory: () => Uint8Array,
        private readonly info: EngineInfo,
        /** values the engine itself reports (a function's table index), by the name the plugin asks */
        private readonly reported: Readonly<Record<string, number>> = {},
    ) {}

    readonly commandLine: readonly string[] = ['-iwad', 'freedoom1.wad'];
    readonly moduleBase = 0n;

    /** the verified build's sha256: the plugin matches its offsets to this */
    get buildId(): string {
        return this.info.wasmSha256;
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        if (!Number.isSafeInteger(byteLength) || byteLength < 0 || byteLength > MAX_ENGINE_READ) {
            return false;
        }
        if (address < 0n || address + BigInt(byteLength) > BigInt(this.memory().length))
            return false;
        return true;
    }

    read(address: bigint, byteLength: number): Uint8Array | null {
        if (!this.isValidRange(address, byteLength)) return null;
        const start = Number(address);
        return this.memory().slice(start, start + byteLength);
    }

    /** where the build's linker put a global (engine.json), or null: never found by scanning */
    resolveSymbol(name: string): bigint | null {
        const address = this.reported[name] ?? this.info.symbols?.[name];
        return address === undefined ? null : BigInt(address);
    }

    refreshMappings(): void {}
}
