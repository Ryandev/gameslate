/** What a plugin's live code may use (live-sandbox-core.ts holds it to them). */
export const SANDBOX_LIMITS = {
    /* the real plugins use about 3.5 MB after loading */
    memoryBytes: 32 * 1024 * 1024,
    stackBytes: 1024 * 1024,
    /** of the thread's own work, for each of a load's two steps, so a busy PC fails no good plugin and a slow
     * one none either (PLUGINLOAD-34). `validate` holds a plugin to far less, counted the same on every machine */
    loadMs: 8000,
    /** by the clock on the wall, whatever the thread does in it */
    loadWallMs: 15_000,
    /** of the thread's own work, for each poll: the one that reads a whole new level worked for up to 0.6 s on a
     * laptop short of processors and memory (2027-01-02), and a restart reads that level anew (REPORTS-65) */
    pollMs: 1000,
    /** by the clock on the wall, for a poll */
    pollWallMs: 3000,
    /** of the thread's own work, for each other call while a game is read (a pack's views, a session's start and
     * end), so a PC the game keeps busy stops no good reading (REPORTS-63). The most measured was 0.1 s */
    callMs: 250,
    /** by the clock on the wall: a good call waits for its turn for less, and one that hangs ends here. The longest
     * measured with the PC's processors all taken was 0.9 s (2027-01-02) */
    callWallMs: 2000,
    /** the largest single memory read a plugin may ask for */
    maxReadBytes: 16 * 1024 * 1024,
    /** memory a plugin may read in any READ_WINDOW_MS, over all its sessions. The heaviest real
     * reader, idtech1's thinker walk, reads about 280 bytes a thinker: about 0.6 MB a poll on
     * the busiest Freedoom map, 2.3 MB at its 8,192-thinker cap, so 11.5 MB/s at 5 polls a
     * second; the console plugins read a few KB of RAM a poll (2026-12-13) */
    readBytesPerSecond: 64 * 1024 * 1024,
    /** each WebAssembly module's memory (live code's modules import nothing else) */
    wasmMemoryBytes: 16 * 1024 * 1024,
} as const;
