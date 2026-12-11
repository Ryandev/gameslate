import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { RamLayout, Snapshot } from './find.js';

/*
 * A snapshot series on disk, as every console's runs file it: one folder per frame
 * (`<root>/000600/`), each holding the console's RAM from guest address 0x80000000 and whatever
 * else its run keeps (screen.png, a save state). The RAM file says how it reads:
 *
 * - `ram.bin`, with `ram.json` beside it naming the platform and byte order (`writeRamSnapshot`);
 * - `rdram.bin`, the N64's RDRAM, big-endian: what N64 runs filed before ram.json existed, and
 *   still file, so every N64 series on disk keeps working.
 */

const FRAME_DIGITS = 6;
const RAM_FILE = 'ram.bin';
const LAYOUT_FILE = 'ram.json';
const RDRAM_FILE = 'rdram.bin';
const RDRAM_LAYOUT: RamLayout = { platform: 'n64', byteOrder: 'big' };

const LayoutSchema = z
    .object({ platform: z.string().regex(/^[a-z0-9]+$/), byteOrder: z.enum(['big', 'little']) })
    .strict();

/** Where the snapshot of `frame` lives under a series' root. */
export const frameDir = (root: string, frame: number) =>
    path.join(root, String(frame).padStart(FRAME_DIGITS, '0'));

/** Files `ram` (from guest 0x80000000, in the console's byte order) in `dir`, with its layout. */
export function writeRamSnapshot(dir: string, ram: Uint8Array, layout: RamLayout): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, RAM_FILE), ram);
    fs.writeFileSync(
        path.join(dir, LAYOUT_FILE),
        `${JSON.stringify(LayoutSchema.parse(layout))}\n`,
    );
}

/** The RAM file in snapshot folder `dir` and how it reads; null when it holds none. */
export function ramFileOf(dir: string): { file: string; layout: RamLayout } | null {
    const ram = path.join(dir, RAM_FILE);
    const rdram = path.join(dir, RDRAM_FILE);
    const hasRam = fs.existsSync(ram);
    if (hasRam && fs.existsSync(rdram))
        throw new Error(`${dir} holds both ${RAM_FILE} and ${RDRAM_FILE}: which is its RAM?`);
    if (!hasRam) return fs.existsSync(rdram) ? { file: rdram, layout: RDRAM_LAYOUT } : null;
    const layoutFile = path.join(dir, LAYOUT_FILE);
    if (!fs.existsSync(layoutFile))
        throw new Error(`${ram} has no ${LAYOUT_FILE} beside it to say how it reads`);
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
    } catch (cause) {
        throw new Error(`${layoutFile} isn't JSON`, { cause });
    }
    const parsed = LayoutSchema.safeParse(json);
    if (!parsed.success) throw new Error(`${layoutFile} is malformed: ${parsed.error.message}`);
    return { file: ram, layout: parsed.data };
}

/** `--poked allow`: search snapshots taken after a poke (n64/poke.ts), whose RAM is partly ours. */
export function allowsPoked(flags: ReadonlyMap<string, string>): boolean {
    const value = flags.get('poked');
    if (value !== undefined && value !== 'allow')
        throw new Error(`--poked takes "allow", not "${value}"`);
    return value === 'allow';
}

/** The frames among `frames` (snapshot folders of a series) taken after a poke. */
export type PokedFrames = (snapshotDir: string, frames: readonly number[]) => number[];

/**
 * Every snapshot in `dir`, in frame order. Snapshots taken after a poke are refused unless
 * `allowPoked`: a poked value read as the game's own would "confirm" an address by the value we
 * wrote. A series made by two consoles is refused.
 */
export function loadSeries(
    dir: string,
    { allowPoked, pokedFrames }: { allowPoked: boolean; pokedFrames: PokedFrames },
): Snapshot[] {
    const found = fs
        .readdirSync(dir)
        .filter(name => /^\d+$/.test(name))
        .flatMap(name => {
            const ram = ramFileOf(path.join(dir, name));
            return ram ? [{ frame: Number(name), ...ram }] : [];
        });
    const poked = pokedFrames(
        dir,
        found.map(f => f.frame),
    );
    if (poked.length > 0 && !allowPoked)
        throw new Error(
            `${dir} has snapshots taken after a poke (frames ${poked.join(', ')}; pokes.json says what): their RAM isn't only the game's. --poked allow searches them anyway`,
        );
    const platforms = new Set(found.map(f => f.layout.platform));
    if (platforms.size > 1)
        throw new Error(`${dir} mixes snapshots of ${[...platforms].join(' and ')}`);
    return found
        .map(({ frame, file, layout }) => ({ frame, ram: fs.readFileSync(file), layout }))
        .sort((a, b) => a.frame - b.frame);
}

/** The series' snapshots at `frames`, in that order. */
export function snapshotsAt(series: readonly Snapshot[], frames: readonly number[]): Snapshot[] {
    return frames.map(frame => {
        const snap = series.find(s => s.frame === frame);
        if (!snap)
            throw new Error(
                `no snapshot at frame ${frame} (have ${series.map(s => s.frame).join(', ')})`,
            );
        return snap;
    });
}

/** The platform whose snapshots `dir` holds (its first snapshot's); throws when it holds none. */
export function platformOfSeries(dir: string): string {
    for (const name of fs
        .readdirSync(dir)
        .filter(n => /^\d+$/.test(n))
        .sort()) {
        const ram = ramFileOf(path.join(dir, name));
        if (ram) return ram.layout.platform;
    }
    throw new Error(`${dir} has no snapshots (<frame>/ram.bin or <frame>/rdram.bin)`);
}

/** Pokes for a series no run of its console pokes: none (n64/poke.ts reads the N64's). */
export const noPokes: PokedFrames = () => [];
