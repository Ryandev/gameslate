import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from '@mabelguide/sources';
import { findViCurrIfSet, readScreen } from '@mabelguide/sources/consoles/n64';
import { type Watch, snapshotLua, snapshotName } from './bizhawk.js';
import { type Poke, markPokedSnapshots } from './poke.js';
import { rdramMemory } from './retroarch-state.js';
import {
    type BizhawkConsole,
    type BizhawkHost,
    type FiledSnapshot,
    runBizhawkMovie,
} from '../common/bizhawk-run.js';
import { type RunReader, bytesOf, copyOf, sizeOf } from '../common/run-files.js';
import { guard } from '@mabelguide/sdk';

/* the run's API in one place for drive.ts, m64-run.ts and the tests */
export {
    type BizhawkHost,
    type FiledSnapshot,
    type RunStatus,
    cleanupRun,
    errorText,
    passedFrame0,
    refuseBesideEmuHawk,
    snapshotFrames,
    waitForDone,
} from '../common/bizhawk-run.js';
export { windowsBizhawkHost } from '../common/windows-bizhawk-host.js';
export { LostSightError, nodeRunFiles } from '../common/run-files.js';
export { ensureBizhawk } from '../common/bizhawk-install.js';

/*
 * `drive tas --emulator bizhawk` on an N64 movie (common/bizhawk-run.ts runs BizHawk): each frame
 * is filed as RetroArch's are (rdram.bin, screen.png drawn from RDRAM), plus BizHawk's own state
 * and screenshot.
 */

export interface BizhawkRunOptions {
    host: BizhawkHost;
    header: ReadonlyMap<string, string>;
    moviePath: string;
    rom: string;
    frames: readonly number[];
    /** a BizHawk to use instead of the one the movie's version calls for */
    bizhawkVersion?: string;
    /** values whose every change (and the movie's end) gets a snapshot too */
    watches?: readonly Watch[];
    snapshotDir: string;
    /** a frame an earlier, stopped run kept a snapshot of: play on from its state */
    resumeFrom?: number;
    /** where that snapshot is, if not in snapshotDir (a poked run resumes from the game's own) */
    resumeDir?: string;
    /** writes into RDRAM at set frames (poke.ts); their snapshots are marked */
    pokes?: readonly Poke[];
    log: (line: string) => void;
    /** how long the whole run may take */
    timeoutMs: number;
}

const RDRAM_BYTES = 0x800000;
const OS_ROM_BASE_AT = 0x308;
const OS_ROM_BASE = 0xb0000000;
/* named when a run stalls before its heartbeat passes frame 0 */
const FRAME_0_HINT =
    '. It never passed frame 0: if the movie asks for the dynarec (Core 2), which sits there on Windows 11 24H2, try --cpu interpreter';

/** Files one frame's BizHawk outputs as a snapshot: rdram.bin, screen.png (from RDRAM), bizhawk.state. */
export async function fileSnapshot(
    r: RunReader,
    outDir: string,
    frame: number,
    snapshotDir: string,
): Promise<FiledSnapshot> {
    const dir = path.join(snapshotDir, snapshotName(frame));
    fs.mkdirSync(dir, { recursive: true });
    const rdram = await bytesOf(r, path.join(outDir, `${frame}.rdram`));
    /* a movie that resets the console (Banjo-Kazooie's 100%, 3260M) dumps the emulator's cleared
     * RAM on that frame: all zeros, before boot writes osRomBase */
    const reset = rdram.length === RDRAM_BYTES && rdram.every(b => b === 0);
    /* osRomBase, which the boot code leaves in every game: a misread dump fails here, not later */
    guard(
        reset ||
            (rdram.length === RDRAM_BYTES && rdram.readUInt32BE(OS_ROM_BASE_AT) === OS_ROM_BASE),
        `frame ${frame}'s RDRAM dump isn't the console's RAM (osRomBase missing)`,
    );
    fs.writeFileSync(path.join(dir, 'rdram.bin'), rdram);
    const memory = rdramMemory(rdram);
    /* boot's first frames have no video context yet: BizHawk's own bizhawk.png still shows them */
    const viCurr = reset ? undefined : findViCurrIfSet(memory);
    if (viCurr !== undefined) {
        fs.writeFileSync(path.join(dir, 'screen.png'), encodePng(readScreen(memory, viCurr)));
    }
    for (const [from, to] of [
        [`${frame}.state`, 'bizhawk.state'],
        [`${frame}.png`, 'bizhawk.png'],
    ] as const) {
        const src = path.join(outDir, from);
        if ((await sizeOf(r, src)) !== undefined) await copyOf(r, src, path.join(dir, to));
    }
    return { dir, reset };
}

/** The N64's side of a BizHawk run: RDRAM snapshots, its watches and pokes, the ROM copied as is. */
export function n64BizhawkConsole(
    run: { watches?: readonly Watch[]; pokes?: readonly Poke[] } = {},
): BizhawkConsole {
    return {
        script: (outDir, frames, resume) =>
            snapshotLua(outDir, frames, run.watches, { resume, pokes: run.pokes }),
        copyGame: (rom, outDir) => {
            const copy = path.join(outDir, `rom${path.extname(rom)}`);
            fs.copyFileSync(rom, copy);
            return { open: copy, copies: [copy] };
        },
        fileSnapshot,
        afterFiling: (_r, _outDir, snapshotDir, filed) => {
            const resets = [...filed.values()].filter(f => f.reset).length;
            /* a reset is a frame or two; every dump empty means the script read the wrong memory */
            guard(
                filed.size <= 0 || resets !== filed.size,
                `every RDRAM dump of this run is empty (${resets}): the script read the wrong memory`,
            );
            markPokedSnapshots(snapshotDir, new Map([...filed].map(([f, s]) => [f, s.dir])));
            return Promise.resolve();
        },
        startHint: FRAME_0_HINT,
    };
}

/** Plays the movie in BizHawk to each frame; the snapshot folders, by frame. */
export function runBizhawkTas(opts: BizhawkRunOptions): Promise<Map<number, string>> {
    const { rom, watches, pokes, ...run } = opts;
    return runBizhawkMovie({ ...run, game: rom, console: n64BizhawkConsole({ watches, pokes }) });
}
