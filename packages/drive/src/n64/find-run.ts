import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
    codeRefsOf,
    dataSymbolsOf,
    indexRefs,
    refsTouching,
    symbolFor,
    type CodeRef,
    type RefIndex,
} from '../common/code-refs.js';
import {
    describeCandidate,
    findAddresses,
    hexAddress,
    parseSteps,
    parseValues,
    rankNamedFirst,
    type FindQuery,
    type Snapshot,
} from '../common/find.js';
import { pokedFrames } from './poke.js';

/* `gameslate drive find`: loads a snapshot series, searches it, and names the code that touches each hit */

const DEFAULT_LIMIT = 20;
const OBJDUMP = 'mips-linux-gnu-objdump';
/* a whole game's disassembly: OoT's is ~60 MB */
const OBJDUMP_MAX_BYTES = 1024 * 1024 * 1024;

/** `--poked allow`: search snapshots taken after a poke (poke.ts), whose RAM is partly ours. */
export function allowsPoked(flags: ReadonlyMap<string, string>): boolean {
    const value = flags.get('poked');
    if (value !== undefined && value !== 'allow')
        throw new Error(`--poked takes "allow", not "${value}"`);
    return value === 'allow';
}

/**
 * Every snapshot in `dir` (its `<frame>/rdram.bin`), in frame order. Snapshots taken after a
 * poke are refused unless `allowPoked`: a poked value read as the game's own would "confirm" an
 * address by the value we wrote.
 */
export function loadSeries(dir: string, allowPoked = false): Snapshot[] {
    const names = fs
        .readdirSync(dir)
        .filter(name => /^\d+$/.test(name) && fs.existsSync(path.join(dir, name, 'rdram.bin')));
    const poked = pokedFrames(dir, names.map(Number));
    if (poked.length > 0 && !allowPoked)
        throw new Error(
            `${dir} has snapshots taken after a poke (frames ${poked.join(', ')}; pokes.json says what): their RAM isn't only the game's. --poked allow searches them anyway`,
        );
    return names
        .map(name => ({
            frame: Number(name),
            ram: fs.readFileSync(path.join(dir, name, 'rdram.bin')),
        }))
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

/** The decomp's linked ELF: the path itself, or the one `.elf` under its `build/`. */
export function findElf(decomp: string): string {
    if (decomp.endsWith('.elf')) return decomp;
    const build = path.join(decomp, 'build');
    if (!fs.existsSync(build)) throw new Error(`${decomp} has no build/ (build the decomp first)`);
    const elves = fs
        .readdirSync(build, { recursive: true, encoding: 'utf8' })
        .filter(f => f.endsWith('.elf'))
        .map(f => path.join(build, f));
    const [elf] = elves;
    if (elves.length !== 1 || !elf)
        throw new Error(
            `${build} holds ${elves.length} .elf files; pass one as --decomp: ${elves.join(' ')}`,
        );
    return elf;
}

export interface Decomp {
    refs: RefIndex;
    symbol: (address: number) => string | undefined;
}

/** The decomp's code references (from `objdump -d`) and data symbols (`objdump -t`). */
export function readDecomp(decomp: string, objdump: string): Decomp {
    const elf = findElf(decomp);
    const run = (flag: string) =>
        execFileSync(objdump, [flag, '--no-show-raw-insn', elf], {
            encoding: 'utf8',
            maxBuffer: OBJDUMP_MAX_BYTES,
        });
    const symbols = dataSymbolsOf(run('-t'));
    return {
        refs: indexRefs(codeRefsOf(run('-d'))),
        symbol: address => symbolFor(symbols, address),
    };
}

function describeRef(ref: CodeRef): string {
    const indexed = ref.indexed ? ' (indexed)' : '';
    return `${ref.op} ${hexAddress(ref.address)}${indexed} in ${ref.function} at ${hexAddress(ref.at)}`;
}

function queryOf(flags: ReadonlyMap<string, string>): FindQuery {
    const values = flags.get('values');
    const changes = flags.get('changes');
    if (values !== undefined && changes === undefined)
        return { kind: 'values', values: parseValues(values) };
    if (changes !== undefined && values === undefined)
        return { kind: 'changes', steps: parseSteps(changes) };
    throw new Error('give --values or --changes (one of them)');
}

/** Runs `drive find <dir> …` with its flags already split; prints the ranked candidates. */
export function runFind(dir: string, flags: ReadonlyMap<string, string>): number {
    const series = loadSeries(dir, allowsPoked(flags));
    if (series.length === 0) throw new Error(`${dir} has no snapshots (<frame>/rdram.bin)`);
    const atList = flags.get('at');
    const atFrames = atList ? atList.split(',').map(Number) : series.map(s => s.frame);
    const at = snapshotsAt(series, atFrames);
    const limit = Number(flags.get('limit') ?? DEFAULT_LIMIT);
    if (!Number.isInteger(limit) || limit <= 0) throw new Error(`--limit ${limit} isn't a count`);
    const found = findAddresses(at, series, queryOf(flags));
    const decompDir = flags.get('decomp');
    const decomp = decompDir ? readDecomp(decompDir, flags.get('objdump') ?? OBJDUMP) : null;
    const candidates = decomp
        ? rankNamedFirst(found, c => refsTouching(decomp.refs, c.address, c.width).length > 0)
        : found;
    process.stdout.write(
        `${candidates.length} candidates at frames ${atFrames.join(', ')} ` +
            `(${series.length} snapshots in the series)\n`,
    );
    candidates.slice(0, limit).forEach((c, i) => {
        const symbol = decomp?.symbol(c.address);
        process.stdout.write(
            `${describeCandidate(c, i + 1, series.length - 1)}${symbol ? `  ${symbol}` : ''}\n`,
        );
        for (const ref of decomp ? refsTouching(decomp.refs, c.address, c.width) : [])
            process.stdout.write(`      ${describeRef(ref)}\n`);
    });
    return candidates.length > 0 ? 0 : 1;
}
