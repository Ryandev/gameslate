import fs from 'node:fs';
import path from 'node:path';
import { RamLayoutSchema, type RamLayout, type Snapshot } from './find.js';
import { guard, guardNotNull } from '@gameslate/sdk';

/*
 * A snapshot series on disk, as every console's runs file it: one folder per frame
 * (`<root>/000600/`), each holding the console's RAM from guest address 0x80000000 and whatever
 * else its run keeps (screen.png, a save state). The RAM file says how it reads:
 *
 * - `ram.bin`, with `ram.json` beside it naming the platform and byte order (`writeRamSnapshot`);
 * - a console's older format, which that console names (`OldRamFormat`: the N64's `rdram.bin`,
 *   n64/n64-snapshots.ts), so every series already on disk keeps working.
 */

const FRAME_DIGITS = 6;
const RAM_FILE = 'ram.bin';
const LAYOUT_FILE = 'ram.json';

/** A RAM file a console filed before ram.json, read by its name alone. */
export interface OldRamFormat {
    file: string;
    layout: RamLayout;
}

/** Where the snapshot of `frame` lives under a series' root. */
export const frameDir = (root: string, frame: number) =>
    path.join(root, String(frame).padStart(FRAME_DIGITS, '0'));

/** Files `ram` (from guest 0x80000000, in the console's byte order) in `dir`, with its layout. */
export function writeRamSnapshot(dir: string, ram: Uint8Array, layout: RamLayout): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, RAM_FILE), ram);
    fs.writeFileSync(
        path.join(dir, LAYOUT_FILE),
        `${JSON.stringify(RamLayoutSchema.parse(layout))}\n`,
    );
}

/** The RAM file in snapshot folder `dir` and how it reads (as ram.json says, or by an
 * `oldFormats` name); null when it holds none. */
export function ramFileOf(
    dir: string,
    oldFormats: readonly OldRamFormat[],
): { file: string; layout: RamLayout } | null {
    const ram = path.join(dir, RAM_FILE);
    const present = [
        ...(fs.existsSync(ram) ? [RAM_FILE] : []),
        ...oldFormats.map(f => f.file).filter(f => fs.existsSync(path.join(dir, f))),
    ];
    guard(present.length <= 1, `${dir} holds both ${present.join(' and ')}: which is its RAM?`);
    const old = oldFormats.find(f => f.file === present[0]);
    if (old) return { file: path.join(dir, old.file), layout: old.layout };
    if (present.length === 0) return null;
    const layoutFile = path.join(dir, LAYOUT_FILE);
    guard(fs.existsSync(layoutFile), `${ram} has no ${LAYOUT_FILE} beside it to say how it reads`);
    let json: unknown;
    try {
        json = JSON.parse(fs.readFileSync(layoutFile, 'utf8'));
    } catch (cause) {
        throw new Error(`${layoutFile} isn't JSON`, { cause });
    }
    const parsed = RamLayoutSchema.safeParse(json);
    if (!parsed.success) throw new Error(`${layoutFile} is malformed: ${parsed.error.message}`);
    return { file: ram, layout: parsed.data };
}

/** `--poked allow`: search snapshots taken after a poke (n64/poke.ts), whose RAM is partly ours. */
export function allowsPoked(flags: ReadonlyMap<string, string>): boolean {
    const value = flags.get('poked');
    guard(value === undefined || value === 'allow', `--poked takes "allow", not "${value}"`);
    return value === 'allow';
}

/** The frames among `frames` (snapshot folders of a series) taken after a poke. */
export type PokedFrames = (snapshotDir: string, frames: readonly number[]) => number[];

/**
 * Every snapshot in `dir`, in frame order. Snapshots taken after a poke are refused unless
 * `allowPoked`: a poked value read as the game's own would "confirm" an address by the value we
 * wrote. A series made by two consoles is refused.
 */
/** How a console's series is read: the poke markers its runs leave, the RAM files it once filed. */
export interface SeriesReading {
    pokedFrames: PokedFrames;
    oldFormats: readonly OldRamFormat[];
}

export function loadSeries(
    dir: string,
    { allowPoked, pokedFrames, oldFormats }: SeriesReading & { allowPoked: boolean },
): Snapshot[] {
    const found = fs
        .readdirSync(dir)
        .filter(name => /^\d+$/.test(name))
        .flatMap(name => {
            const ram = ramFileOf(path.join(dir, name), oldFormats);
            return ram ? [{ frame: Number(name), ...ram }] : [];
        });
    const poked = pokedFrames(
        dir,
        found.map(f => f.frame),
    );
    guard(
        poked.length <= 0 || allowPoked,
        `${dir} has snapshots taken after a poke (frames ${poked.join(', ')}; pokes.json says what): their RAM isn't only the game's. --poked allow searches them anyway`,
    );
    const platforms = new Set(found.map(f => f.layout.platform));
    guard(platforms.size <= 1, `${dir} mixes snapshots of ${[...platforms].join(' and ')}`);
    return found
        .map(({ frame, file, layout }) => ({ frame, ram: fs.readFileSync(file), layout }))
        .sort((a, b) => a.frame - b.frame);
}

/** The series' snapshots at `frames`, in that order. */
export function snapshotsAt(series: readonly Snapshot[], frames: readonly number[]): Snapshot[] {
    return frames.map(frame => {
        const snap = series.find(s => s.frame === frame);
        /* a function message: it lists the whole series, built only when it fails, not per frame */
        guardNotNull(
            snap,
            () => `no snapshot at frame ${frame} (have ${series.map(s => s.frame).join(', ')})`,
        );
        return snap;
    });
}

/** `--at <frame>,…`: the frames picked, or every snapshot's when not given. */
export function atFrames(
    flags: ReadonlyMap<string, string>,
    series: readonly Snapshot[],
): number[] {
    const list = flags.get('at');
    if (list === undefined) return series.map(s => s.frame);
    return list.split(',').map(item => {
        guard(/^\d+$/.test(item), `--at ${list}: "${item}" isn't a frame`);
        return Number(item);
    });
}

/** The platform whose snapshots `dir` holds (its first snapshot's, read with every console's
 * `oldFormats`); throws when it holds none. */
export function platformOfSeries(dir: string, oldFormats: readonly OldRamFormat[]): string {
    for (const name of fs
        .readdirSync(dir)
        .filter(n => /^\d+$/.test(n))
        .sort()) {
        const ram = ramFileOf(path.join(dir, name), oldFormats);
        if (ram) return ram.layout.platform;
    }
    const files = ['ram.bin', ...oldFormats.map(f => f.file)].map(f => `<frame>/${f}`);
    throw new Error(`${dir} has no snapshots (${files.join(' or ')})`);
}

/** Pokes for a series no run of its console pokes: none (n64/poke.ts reads the N64's). */
export const noPokes: PokedFrames = () => [];
