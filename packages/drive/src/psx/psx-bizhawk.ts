import fs from 'node:fs';
import path from 'node:path';
import { PSX_RAM_BYTES } from '@gameslate/sources/consoles/psx';
import { type LuaRam, type Resume, bizhawkSnapshotLua, snapshotName } from '../common/bizhawk.js';
import type { BizhawkConsole, FiledSnapshot } from '../common/bizhawk-run.js';
import {
    type Poke,
    type PokeRules,
    markPokedSnapshotsIn,
    pokeLuaIn,
    pokedFramesIn,
} from '../common/poke.js';
import { type RunReader, bytesOf, copyOf, sizeOf, textOf } from '../common/run-files.js';
import { writeRamSnapshot } from '../common/snapshot-series.js';
import { withoutPath } from '../common/without-path.js';
import { type PsxBios, PSX_BIOS_BYTES, sha1Of } from './psx-bios.js';
import { type PsxButton, isPsxButton } from './psx-bk2.js';
import type { PsxWatch } from './psx-attract.js';

/*
 * The PlayStation's side of a BizHawk replay (common/bizhawk-run.ts runs BizHawk): the 2 MB main
 * RAM as BizHawk's PS1 cores name it (MainRAM, little-endian), the disc's copy, the BIOS the run
 * must boot, and each frame filed as a PS1 attract sample is (ram.bin + ram.json, screen.png,
 * sample.json), so `drive find` and `drive codes` read either alike. The screen is BizHawk's
 * screenshot: the PS1 draws into VRAM, which isn't in main RAM.
 */

export const PSX_LUA_RAM: LuaRam = {
    domain: 'MainRAM',
    base: 0x80000000,
    bytes: PSX_RAM_BYTES,
    order: 'le',
    dumpExt: 'ram',
};

/** What a PS1 run may poke and press: main RAM, little-endian; the pad's buttons. */
export const PSX_POKES: PokeRules<PsxButton> = { ram: PSX_LUA_RAM, isButton: isPsxButton };

/** The frames of a PS1 series taken after a poke or press (pokes.json, poked.json). */
export const psxPokedFrames = (snapshotDir: string, frames: readonly number[]) =>
    pokedFramesIn(PSX_POKES, snapshotDir, frames);

const BIOS_DOMAIN = 'BiosROM';
const BIOS_DUMP = 'bios.rom';

/*
 * Run once the movie plays: dumps the BIOS ROM BizHawk booted, so the run can check it is the
 * one installed (a firmware setting BizHawk ignored, or a core that took another, would
 * otherwise go unnoticed); no BiosROM domain stops the run, naming the domains there are.
 */
export const BIOS_CHECK_LUA = `local domains = {}
for _, d in pairs(memory.getmemorydomainlist()) do domains[#domains + 1] = d end
local hasBios = false
for _, d in ipairs(domains) do if d == "${BIOS_DOMAIN}" then hasBios = true end end
if not hasBios then
  note("error no ${BIOS_DOMAIN} memory domain to check the BIOS by (domains: " .. table.concat(domains, ", ") .. ")")
  finish()
  return
end
memory.usememorydomain("${BIOS_DOMAIN}")
do
  local bf = io.open(dir .. "${BIOS_DUMP}", "wb")
  for at = 0, ${PSX_BIOS_BYTES - 1}, 4096 do
    local chars = {}
    for i = 0, 4095 do chars[#chars + 1] = string.char(memory.read_u8(at + i)) end
    bf:write(table.concat(chars))
  end
  bf:close()
end
note("bios dumped")
memory.usememorydomain("${PSX_LUA_RAM.domain}")
`;

/** The Lua script of a PS1 run: main RAM snapshots, its watches and pokes, the BIOS checked first. */
export function psxSnapshotLua(
    outDir: string,
    frames: readonly number[],
    run: { watches: readonly PsxWatch[]; pokes: readonly Poke[]; resume?: Resume },
): string {
    return bizhawkSnapshotLua(outDir, frames, run.watches, {
        ram: PSX_LUA_RAM,
        pokeLua: pokeLuaIn(PSX_LUA_RAM, run.pokes),
        prelude: BIOS_CHECK_LUA,
        resume: run.resume,
    });
}

/** Why a frame was snapshotted, and the watched values then, from the script's log. */
export function sampleOf(
    log: string,
    frame: number,
    watches: readonly PsxWatch[],
): { frame: number; reason: 'frame' | 'watch'; watched: Record<string, number> } {
    const line = new RegExp(`^watch ${frame} (.*)$`, 'm').exec(log)?.[1];
    if (line === undefined) return { frame, reason: 'frame', watched: {} };
    const values = line.trim().split(/\s+/).map(Number);
    return {
        frame,
        reason: 'watch',
        watched: Object.fromEntries(watches.map((w, i) => [w.spec, values[i] ?? NaN])),
    };
}

/** Files one frame of a PS1 run: ram.bin + ram.json, screen.png (BizHawk's), sample.json, bizhawk.state. */
export async function filePsxSnapshot(
    r: RunReader,
    run: { outDir: string; snapshotDir: string; log: string; watches: readonly PsxWatch[] },
    frame: number,
): Promise<FiledSnapshot> {
    const dir = path.join(run.snapshotDir, snapshotName(frame));
    const ram = await bytesOf(r, path.join(run.outDir, `${frame}.${PSX_LUA_RAM.dumpExt}`));
    if (ram.length !== PSX_RAM_BYTES)
        throw new Error(`frame ${frame}'s RAM dump is ${ram.length} bytes, not the PS1's 2 MB`);
    writeRamSnapshot(dir, ram, { platform: 'psx', byteOrder: 'little' });
    const shot = path.join(run.outDir, `${frame}.png`);
    if ((await sizeOf(r, shot)) === undefined)
        throw new Error(`BizHawk took no screenshot of frame ${frame}`);
    await copyOf(r, shot, path.join(dir, 'screen.png'));
    const state = path.join(run.outDir, `${frame}.state`);
    if ((await sizeOf(r, state)) !== undefined)
        await copyOf(r, state, path.join(dir, 'bizhawk.state'));
    fs.writeFileSync(
        path.join(dir, 'sample.json'),
        `${JSON.stringify(sampleOf(run.log, frame, run.watches))}\n`,
    );
    return { dir, reset: ram.every(b => b === 0) };
}

/* what the BIOS check found, kept in the run folder once the dump is gone: the booted BIOS's sha1 */
const BIOS_CHECKED = 'bios-checked.txt';
const BIOS_DUMPED_LINE = /^bios dumped$/m;

/**
 * Records the sha1 of the BIOS BizHawk booted (the script's dump) in the run folder, then
 * deletes the dump: a BIOS is copyrighted, and no copy of it outlives the check. A dump the
 * script hasn't finished (no "bios dumped" in its log) is left while BizHawk may still write
 * it, and deleted unrecorded once it has stopped (`over`).
 */
export async function settlePsxRunFiles(
    r: RunReader,
    outDir: string,
    over: boolean,
): Promise<void> {
    const dump = path.join(outDir, BIOS_DUMP);
    if ((await sizeOf(r, dump)) === undefined) return;
    const logFile = path.join(outDir, 'log.txt');
    const log = (await sizeOf(r, logFile)) === undefined ? '' : await textOf(r, logFile);
    if (BIOS_DUMPED_LINE.test(log)) {
        fs.writeFileSync(path.join(outDir, BIOS_CHECKED), `${sha1Of(await bytesOf(r, dump))}\n`);
        fs.rmSync(dump, { force: true });
    } else if (over) fs.rmSync(dump, { force: true });
}

/** Checks the BIOS BizHawk booted (the record settlePsxRunFiles kept) is `bios`; throws naming both hashes. */
export async function checkBootedBios(r: RunReader, outDir: string, bios: PsxBios): Promise<void> {
    const record = path.join(outDir, BIOS_CHECKED);
    if ((await sizeOf(r, record)) === undefined)
        throw new Error("the run left no dump of the BIOS BizHawk booted, so it can't be checked");
    const booted = (await textOf(r, record)).trim();
    if (booted !== bios.sha1)
        throw new Error(
            `BizHawk booted a BIOS with sha1 ${booted}, not the ${bios.name} installed (${bios.sha1}); no frame was filed`,
        );
}

/** A PS1 disc copied into the run folder: the cue rewritten to name the copies (`rom.cue`, `rom.track01.bin`…). */
export function copyDisc(cue: string, outDir: string): { open: string; copies: string[] } {
    const dir = path.dirname(cue);
    const copies: string[] = [];
    const text = fs
        .readFileSync(cue, 'utf8')
        .replace(
            /^(\s*FILE\s+)("[^"]*"|\S+)(.*)$/gim,
            (_line, lead: string, name: string, rest: string) => {
                const copy = path.join(
                    outDir,
                    `rom.track${String(copies.length + 1).padStart(2, '0')}.bin`,
                );
                fs.copyFileSync(path.join(dir, name.replace(/^"(.*)"$/, '$1')), copy);
                copies.push(copy);
                return `${lead}"${path.basename(copy)}"${rest}`;
            },
        );
    if (copies.length === 0) throw new Error('the cue sheet names no FILE to copy');
    const open = path.join(outDir, 'rom.cue');
    fs.writeFileSync(open, text);
    return { open, copies: [open, ...copies] };
}

/** The PS1's side of a BizHawk run. `biosConfig` gives config.ini's firmware entry for a BizHawk folder. */
export function psxBizhawkConsole(run: {
    watches: readonly PsxWatch[];
    pokes: readonly Poke[];
    bios: PsxBios;
    biosConfig: (bizhawkDir: string) => Record<string, unknown>;
}): BizhawkConsole {
    const logs = new Map<string, string>();
    const logOf = async (r: RunReader, outDir: string) => {
        const known = logs.get(outDir);
        if (known !== undefined) return known;
        const log = await textOf(r, path.join(outDir, 'log.txt'));
        logs.set(outDir, log);
        return log;
    };
    return {
        script: (outDir, frames, resume) =>
            psxSnapshotLua(outDir, frames, { watches: run.watches, pokes: run.pokes, resume }),
        copyGame: (cue, outDir) => withoutPath('the disc', () => copyDisc(cue, outDir)),
        config: run.biosConfig,
        fileSnapshot: async (r, outDir, frame, snapshotDir) =>
            filePsxSnapshot(
                r,
                { outDir, snapshotDir, log: await logOf(r, outDir), watches: run.watches },
                frame,
            ),
        settleRunFiles: settlePsxRunFiles,
        beforeFiling: (r, outDir) => checkBootedBios(r, outDir, run.bios),
        afterFiling: (_r, _outDir, snapshotDir, filed) => {
            const empty = [...filed.values()].filter(f => f.reset).length;
            if (filed.size > 0 && empty === filed.size)
                throw new Error(
                    `every RAM dump of this run is empty (${empty}): the script read the wrong memory`,
                );
            markPokedSnapshotsIn(
                PSX_POKES,
                snapshotDir,
                new Map([...filed].map(([f, s]) => [f, s.dir])),
            );
            return Promise.resolve();
        },
    };
}
