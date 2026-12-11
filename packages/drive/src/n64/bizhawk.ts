import { z } from 'zod';
import { type Poke, pokeLua } from './poke.js';

/*
 * Replaying a TAS in BizHawk, the emulator nearly every TASVideos N64 movie was made on
 * (docs/emulator-driving.md). BizHawk plays the `.bk2` itself, so nothing is converted: a Lua
 * script it runs (`--lua`) waits for the movie, and at each chosen frame writes RDRAM, a save
 * state and a screenshot, then exits. Its N64 core (Mupen64Plus) exists only in the Windows
 * builds, so from WSL it runs on the Windows host, launched through WSL's interop loader.
 */

/** What a movie's Header.txt says about how it was made. */
export interface MovieOrigin {
    /** `emuVersion Version 2.11.1` → "2.11.1" */
    version: string;
    /** `Core Mupen64Plus` */
    core: string;
}

export function movieOrigin(header: ReadonlyMap<string, string>): MovieOrigin {
    const emu = header.get('emuVersion') ?? header.get('OriginalEmuVersion');
    const version = /^Version (\d+(?:\.\d+)+)/.exec(emu ?? '')?.[1];
    const core = header.get('Core');
    if (!version)
        throw new Error(`the movie's header has no BizHawk version (emuVersion "${emu}")`);
    if (!core) throw new Error("the movie's header names no core");
    return { version, core };
}

/**
 * The oldest BizHawk that can run the job: `--lua` arrived in 2.1.1 (ArgParser.cs), but 2.1.1
 * lowercased the ROM argument, which on WSL's case-sensitive files means "Failed to load".
 * 2.2.1 keeps its case.
 */
const OLDEST_USABLE = [2, 2, 1];

function versionParts(version: string): number[] {
    return version.split('.').map(Number);
}

export function compareVersions(a: string, b: string): number {
    const [x, y] = [versionParts(a), versionParts(b)];
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] ?? 0) - (y[i] ?? 0);
        if (d !== 0) return d;
    }
    return 0;
}

/**
 * The BizHawk to replay a movie made on `version`: that version when it can run the job, else
 * the oldest that can (1.x movies replay on 2.2.1, whose N64 core is closest to theirs).
 */
export function bizhawkVersionFor(version: string): string {
    const oldest = OLDEST_USABLE.join('.');
    return compareVersions(version, oldest) >= 0 ? version : oldest;
}

/** `--bizhawk <version>`: a release number as BizHawk's tags write it (2.9.1, 2.10), checked before it names a folder or a download. */
export function bizhawkVersionFlag(flag: string | undefined): string | undefined {
    if (flag !== undefined && !/^\d+(\.\d+){1,3}$/.test(flag))
        throw new Error(`--bizhawk ${flag} isn't a BizHawk version (like 2.9.1)`);
    return flag;
}

const ReleaseSchema = z.object({
    tag_name: z.string(),
    assets: z.array(z.object({ name: z.string(), browser_download_url: z.string().url() })),
});

/** The Windows zip in a GitHub release of TASEmulators/BizHawk (`…-win-x64.zip`, or plain `BizHawk-2.1.1.zip`). */
export function windowsAsset(release: unknown): { name: string; url: string } {
    const r = ReleaseSchema.parse(release);
    const zips = r.assets.filter(a => a.name.endsWith('.zip') && !/linux|mac/i.test(a.name));
    const asset = zips.find(a => /win/i.test(a.name)) ?? zips[0];
    if (!asset) throw new Error(`BizHawk ${r.tag_name} has no Windows zip`);
    return { name: asset.name, url: asset.browser_download_url };
}

/** A WSL path as Windows sees it (`\\wsl.localhost\<distro>\…`), or a /mnt/<drive>/ path as `C:\…`. */
export function windowsPath(linuxPath: string, distro: string): string {
    const drive = /^\/mnt\/([a-z])(\/.*)?$/.exec(linuxPath);
    if (drive?.[1]) return `${drive[1].toUpperCase()}:${(drive[2] ?? '/').replace(/\//g, '\\')}`;
    if (!linuxPath.startsWith('/')) throw new Error(`"${linuxPath}" isn't absolute`);
    return `\\\\wsl.localhost\\${distro}${linuxPath.replace(/\//g, '\\')}`;
}

/** A value to watch: a guest address (0x80…) and its size in bytes. */
export interface Watch {
    address: number;
    size: 1 | 2 | 4;
}

const KSEG0 = 0x80000000;

/** `0x8016e0a4:4` */
export function parseWatch(spec: string): Watch {
    const m = /^0x(80[0-7][0-9a-f]{5}):([124])$/i.exec(spec);
    if (!m?.[1] || !m[2]) throw new Error(`"${spec}" isn't 0x80xxxxxx:<1|2|4> in RDRAM`);
    const size = Number(m[2]);
    return { address: Number.parseInt(m[1], 16), size: size === 1 ? 1 : size === 2 ? 2 : 4 };
}

const RDRAM_BYTES = 0x800000;
const RDRAM_WORDS = RDRAM_BYTES / 4;
const DUMP_BLOCK = 0x10000;
/* string.char(table.unpack(…)) takes this many at once without overflowing Lua's C stack */
const CHAR_BATCH = 4096;
/** How often the script logs the frame it's on, so a run stuck at one frame shows (bizhawk-run.ts). */
export const HEARTBEAT_FRAMES = 300;
/** The script's heartbeat line, before the frame number. */
export const HEARTBEAT_PREFIX = 'frame ';

/** A Lua string literal (5.1 in older BizHawk, 5.4 in newer: both read these escapes). */
const luaString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** A snapshot's folder name: its frame, zero-padded to 6. */
export const snapshotName = (frame: number) => String(frame).padStart(6, '0');

/** A savestate an earlier run of the same movie saved at `frame`, to carry on from. */
export interface Resume {
    /** the state's path as Windows opens it */
    stateFile: string;
    frame: number;
}

/* loads the earlier run's state; a load that lands on another frame, or out of the movie, stops */
const resumeLua = (
    r: Resume,
) => `local loaded, loadError = pcall(function() savestate.load(${luaString(r.stateFile)}) end)
if not loaded or emu.framecount() ~= ${r.frame} or movie.mode() ~= "PLAY" then
  note("error resuming at frame ${r.frame}: on frame " .. emu.framecount() .. ", movie " .. tostring(movie.mode()) .. " " .. tostring(loadError))
  finish()
  return
end
note("resumed ${r.frame}")
`;

/* writes RDRAM to an open file, big-endian; read_bytes_as_array (2.6+) is a block per call, far faster */
const DUMP_LUA = `local function dumpWords(f)
  local chunk = {}
  for i = 0, ${RDRAM_WORDS - 1} do
    local w = memory.read_u32_be(i * 4)
    chunk[#chunk + 1] = string.char(math.floor(w / 16777216) % 256, math.floor(w / 65536) % 256, math.floor(w / 256) % 256, w % 256)
    if #chunk == 4096 then f:write(table.concat(chunk)); chunk = {} end
  end
  f:write(table.concat(chunk))
end
local unpackAll = table.unpack or unpack
local function dumpBlocks(f)
  for at = 0, ${RDRAM_BYTES - 1}, ${DUMP_BLOCK} do
    local bytes = memory.read_bytes_as_array(at, ${DUMP_BLOCK})
    local parts = {}
    for i = 1, ${DUMP_BLOCK}, ${CHAR_BATCH} do
      parts[#parts + 1] = string.char(unpackAll(bytes, i, i + ${CHAR_BATCH - 1}))
    end
    f:write(table.concat(parts))
  end
end
`;

/**
 * The Lua script BizHawk runs: wait for the movie, then at each frame in `frames` (movie frame
 * numbers: the game after that many frames) write `<dir>\<frame>.rdram` (big-endian, read a
 * word at a time, which every 2.x API has), `.state` and `.png`; then `done.txt`, and exit.
 */
export function snapshotLua(
    outDir: string,
    frames: readonly number[],
    watches: readonly Watch[] = [],
    run: { resume?: Resume; pokes?: readonly Poke[] } = {},
): string {
    const { resume, pokes = [] } = run;
    const sorted = [...new Set(frames)].sort((a, b) => a - b);
    /* a byte has no byte order: BizHawk has read_u8 but no read_u8_be */
    const reads = watches.map(w => {
        const at = `0x${(w.address - KSEG0).toString(16)}`;
        return w.size === 1 ? `memory.read_u8(${at})` : `memory.read_u${w.size * 8}_be(${at})`;
    });
    return `-- written by gameslate drive tas; outputs go to ${outDir}
local dir = ${luaString(outDir.endsWith('\\') ? outDir : `${outDir}\\`)}
local targets = { ${sorted.map(f => `[${f}] = true`).join(', ')} }
-- with watches, play the whole movie and snapshot whenever one changes, and at the end
local watching = ${watches.length > 0 ? 'true' : 'false'}
local last = watching and math.huge or ${sorted[sorted.length - 1] ?? 0}
local function watched() return ${reads.length > 0 ? `table.concat({ ${reads.join(', ')} }, " ")` : '""'} end
local log = io.open(dir .. "log.txt", "w")
local function note(s) log:write(s, "\\n"); log:flush() end
-- the script can start before the game has loaded
local t0 = os.time()
while emu.getsystemid() == "NULL" and os.time() - t0 < 120 do emu.frameadvance() end
note("system " .. tostring(emu.getsystemid()) .. " movie " .. tostring(movie.mode()))
memory.usememorydomain("RDRAM")
pcall(function() client.speedmode(800) end)
local function finish()
  log:close()
  local done = io.open(dir .. "done.txt", "w"); done:write("done"); done:close()
  client.exit()
end
${resume ? resumeLua(resume) : ''}${DUMP_LUA}${pokeLua(pokes)}local function dump(frame)
  local f = io.open(dir .. frame .. ".rdram", "wb")
  if memory.read_bytes_as_array then dumpBlocks(f) else dumpWords(f) end
  f:close()
  savestate.save(dir .. frame .. ".state")
  client.screenshot(dir .. frame .. ".png")
  note("snapshot " .. frame)
end
-- a bad read fails here, in the log, rather than killing the script while BizHawk plays on
local readable, readError = pcall(watched)
if not readable then
  note("error " .. tostring(readError))
  finish()
  return
end
-- a run resumed at a poke's frame resumed from the state taken just before it
if not poke(emu.framecount()) then finish() return end
local seen, beat = watched(), -1
while emu.framecount() < last and movie.mode() == "PLAY" do
  emu.frameadvance()
  local n = emu.framecount()
  if n ~= beat and n % ${HEARTBEAT_FRAMES} == 0 then note("${HEARTBEAT_PREFIX}" .. n); beat = n end
  local now = watched()
  if now ~= seen then note("watch " .. n .. " " .. now) end
  if targets[n] or (watching and now ~= seen) then dump(n) end
  -- after the snapshot, so a poke's own frame shows the game before it
  if not poke(n) then finish() return end
  seen = now
end
if watching then dump(emu.framecount()) end
note("end " .. emu.framecount() .. " " .. tostring(movie.mode()))
finish()
`;
}
