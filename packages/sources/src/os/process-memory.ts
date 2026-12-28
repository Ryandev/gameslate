/* What the OS layer hands a console's RAM search: a process's memory as regions and reads. Beside
 * os.ts because the OS contract is made of it; platforms/common/console-memory.ts re-exports it. */

/** Where a `rw-s` mapping's bytes live: its backing file (`dev:inode`) and the byte offset into it. */
export interface SharedMapping {
    id: string;
    fileOffset: bigint;
    /** the backing file as /proc/<pid>/maps names it (`/dev/shm/<name> (deleted)`), for an
     * emulator that names its RAM's file */
    path?: string;
}

/** A readable memory region of a process, with its shared-mapping identity when mapped `rw-s`,
 * so hardware RAM mirrors mapped several times from one `memfd` are recognised as one RAM rather
 * than several copies. */
export interface MemoryRegion {
    start: bigint;
    end: bigint;
    shared?: SharedMapping;
    /** a private mapping with no file or name (`rw-p`, inode 0, nothing after it): the one kind
     * a search may skip a single unreadable page of (ram-search.ts) */
    privateAnonymous?: boolean;
}

/** What a console RAM search needs from a process: its readable regions and reads. */
export interface ProcessMemory {
    regions(): MemoryRegion[];
    read(address: bigint, byteLength: number): Uint8Array | null;
    /** Reads the process's mappings again, for an emulator that maps guest memory as the game
     * allocates it: regions() and read() see only the mappings of the last read. Absent where
     * the mappings can't change (a test's fake). */
    refreshMappings?(): void;
}
