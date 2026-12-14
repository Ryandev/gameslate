import { z } from 'zod';

/*
 * Replaying a TAS in BizHawk, the emulator nearly every TASVideos movie was made on
 * (docs/emulator-driving.md), for whichever console's core plays it. BizHawk plays the `.bk2`
 * itself, so nothing is converted: a Lua script it runs (`--lua`) waits for the movie, and at each
 * chosen frame writes the console's RAM, a save state and a screenshot, then exits. Its N64 and
 * PS1 cores run on the Windows builds here, so from WSL it runs on the Windows host, launched
 * through WSL's interop loader. What one console's run needs beyond this (its RAM's domain and
 * byte order, how a frame is filed) comes from its folder.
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

/*
 * The sha256 of each Windows zip `drive` may install, by release tag (security audit 2026-12-12,
 * L8): the download is refused unless it matches, so a moved release asset or a tampered
 * download never runs as EmuHawk.exe. Every stable release from 2.2.1 (OLDEST_USABLE) to
 * 2.11.1, hashed from GitHub on 2026-12-13 (2.11 and 2.11.1 also match the digests GitHub's API
 * gives; older assets have none). None holds a symlink entry (zipinfo), and these bytes are the
 * only ones unpacked, so the install's `unzip` needs no link check. A newer release: download its
 * Windows zip from TASEmulators/BizHawk's releases, check it, and add its line.
 */
export const BIZHAWK_WINDOWS_ZIP_SHA256: Readonly<Record<string, string>> = {
    '2.2.1': 'fc53ba2b96e91d9615827a3d941effed001e9e4304ad8008c5d5e65c79fe3aa0',
    '2.2.2': '40dc3462e7c0a736ffb5ab48157a809b6db0136540b289ebdf8a196e73171c15',
    '2.3': '5fc4f67bbd3e5603a35718ac1062ad828346fa8fb7a3b2a76d6ba11f9108b4d5',
    '2.3.1': '95d5ef2e1c4dbc8e41e498d43f32b08c9d0ed2f0912e5a2e75ac4643a02d4841',
    '2.3.2': '36a09248c125fc23a49f1fa3913ec8faba03c6c3b5bf0e312ab40e2968200623',
    '2.3.3': '84c2054d209855278f7a42865c16078fb4b5cb10bb829ace7f8c1554e1ed2dfc',
    '2.4': 'ae3e017345d2477549bf8320ff98d3aba0510576b75e8fb27d2c17ff3aec1728',
    '2.4.1': '9216dfaa0238cc107b695082b5da58cb0aae3e278b7adae5d3e67bb72b3c1435',
    '2.4.2': '0e642e54add4a1533525cb4cad5fcfa3d1e1234225321db28a1fbbaba98fd247',
    '2.5': '44b290d8332d0c64307c8f602aedfe683c5739238db219fdcb72e4f361de5187',
    '2.5.1': 'de02f02b989c80b6bf30197ddef70aa55eaebcdc0ba2e2459ae4315326bc097e',
    '2.5.2': '0386c15db039fdf3c933c135f773fe154ed94fa6c0dd642f2ac7a29dcac2d99c',
    '2.6': 'c0ec9ecde2fbb04d485a593a132fa1258c66d6b4963998003854cd2430e84aff',
    '2.6.1': 'b2c15a03ce37f6807797a7d80a073c7fcf9d2365cb92d6828495e62e113f6d7e',
    '2.6.2': '7ac5e2d5388ef81204e279ed07c19ef682f883618247c23fd037cee49f08bf34',
    '2.6.3': '374076fbbd53c65cce6aea670f516050084b881e025e2ff5b9b0df54fd0dcc41',
    '2.7': 'e7e69bbe10c52ef050ed0f4e09369c15c06fad8925073c1346b37dfe680e42b2',
    '2.8': 'cbbbeb86684ad504ae818dfe5a151174e4a6f087afa5022e4775e05798a1e060',
    '2.9': '9c456b7ccadc8b8859879343444d7284cd42c7268f9d7db5100ce08bd3ab3c54',
    '2.9.1': 'ff6ddc657d474e37d3b06cb10154f19173a1455ab756476ed58236fca62387a9',
    '2.10': 'fdd0e7ae57afcb04509861408fdbb499bec52cffcc7b008526b60d3548a872ec',
    '2.11': '722b5aac5e1d89f890b2875b0150f4a86f5762d211f7cd47029cac70434955c0',
    '2.11.1': 'dd7cbd5e205b09c5bce6afabc4f8aa525acc0bbeb9753b198a8db3fe6a5e5717',
};

/** The pinned sha256 of BizHawk `version`'s Windows zip; throws for a version with none. */
export function bizhawkZipSha256(version: string): string {
    const sha256 = Object.hasOwn(BIZHAWK_WINDOWS_ZIP_SHA256, version)
        ? BIZHAWK_WINDOWS_ZIP_SHA256[version]
        : undefined;
    if (sha256 === undefined)
        throw new Error(
            `BizHawk ${version} has no pinned sha256: add its Windows zip's to BIZHAWK_WINDOWS_ZIP_SHA256 (packages/drive/src/common/bizhawk.ts), or pass --bizhawk with one of ${Object.keys(BIZHAWK_WINDOWS_ZIP_SHA256).join(', ')}`,
        );
    return sha256;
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

/** How a console's RAM reads in BizHawk's Lua: its memory domain, where it starts, its size, its byte order. */
export interface LuaRam {
    /** the memory domain BizHawk names it by (`RDRAM`, `MainRAM`) */
    domain: string;
    /** the guest address of the domain's first byte (KSEG0's 0x80000000) */
    base: number;
    bytes: number;
    /** the suffix of BizHawk's multi-byte reads and writes in this console's order */
    order: 'be' | 'le';
    /** the dump file's extension (`<frame>.<ext>`) */
    dumpExt: string;
}

/** BizHawk's read of a watched value, in the domain the script uses. */
export function luaRead(ram: LuaRam, w: Watch): string {
    const at = `0x${(w.address - ram.base).toString(16)}`;
    /* a byte has no byte order: BizHawk has read_u8 but no read_u8_be */
    return w.size === 1
        ? `memory.read_u8(${at})`
        : `memory.read_u${w.size * 8}_${ram.order}(${at})`;
}

const DUMP_BLOCK = 0x10000;
/* string.char(table.unpack(…)) takes this many at once without overflowing Lua's C stack */
const CHAR_BATCH = 4096;
/** How often the script logs the frame it's on, so a run stuck at one frame shows (bizhawk-run.ts). */
export const HEARTBEAT_FRAMES = 300;
/** The script's heartbeat line, before the frame number. */
export const HEARTBEAT_PREFIX = 'frame ';

/** A Lua string literal (5.1 in older BizHawk, 5.4 in newer: both read these escapes). */
export const luaString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** A folder as the script joins file names to it: Windows' separator, or a Linux BizHawk's `/`. */
export function withSeparator(dir: string): string {
    const separator = dir.startsWith('/') ? '/' : '\\';
    return dir.endsWith(separator) ? dir : `${dir}${separator}`;
}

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

/* the bytes of a word read in `order`, first byte first */
const wordChars = (order: 'be' | 'le') =>
    order === 'be'
        ? 'math.floor(w / 16777216) % 256, math.floor(w / 65536) % 256, math.floor(w / 256) % 256, w % 256'
        : 'w % 256, math.floor(w / 256) % 256, math.floor(w / 65536) % 256, math.floor(w / 16777216) % 256';

/* writes the domain to an open file as the console holds it; read_bytes_as_array (2.6+) is a block per call, far faster */
const dumpLua = (ram: LuaRam) => `local function dumpWords(f)
  local chunk = {}
  for i = 0, ${ram.bytes / 4 - 1} do
    local w = memory.read_u32_${ram.order}(i * 4)
    chunk[#chunk + 1] = string.char(${wordChars(ram.order)})
    if #chunk == 4096 then f:write(table.concat(chunk)); chunk = {} end
  end
  f:write(table.concat(chunk))
end
local unpackAll = table.unpack or unpack
local function dumpBlocks(f)
  for at = 0, ${ram.bytes - 1}, ${DUMP_BLOCK} do
    local bytes = memory.read_bytes_as_array(at, ${DUMP_BLOCK})
    local parts = {}
    for i = 1, ${DUMP_BLOCK}, ${CHAR_BATCH} do
      parts[#parts + 1] = string.char(unpackAll(bytes, i, i + ${CHAR_BATCH - 1}))
    end
    f:write(table.concat(parts))
  end
end
`;

/** What a console adds to the snapshot script. */
export interface SnapshotScript {
    ram: LuaRam;
    /** the Lua `poke(n)` function (common/poke.ts's pokeLua) */
    pokeLua: string;
    /** Lua run once the movie plays, before any state is loaded or frame played (the PS1's BIOS check); `note`, `finish` and `dir` are in scope */
    prelude?: string;
    resume?: Resume;
}

/**
 * The Lua script BizHawk runs: wait for the movie, then at each frame in `frames` (movie frame
 * numbers: the game after that many frames) write `<dir>\<frame>.<ext>` (the console's RAM, in
 * its own byte order), `.state` and `.png`; then `done.txt`, and exit.
 */
export function bizhawkSnapshotLua(
    outDir: string,
    frames: readonly number[],
    watches: readonly Watch[],
    script: SnapshotScript,
): string {
    const { ram, resume } = script;
    const sorted = [...new Set(frames)].sort((a, b) => a - b);
    const reads = watches.map(w => luaRead(ram, w));
    return `-- written by gameslate drive tas; outputs go to ${outDir}
local dir = ${luaString(withSeparator(outDir))}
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
memory.usememorydomain(${luaString(ram.domain)})
pcall(function() client.speedmode(800) end)
local function finish()
  log:close()
  local done = io.open(dir .. "done.txt", "w"); done:write("done"); done:close()
  client.exit()
end
${script.prelude ?? ''}${resume ? resumeLua(resume) : ''}${dumpLua(ram)}${script.pokeLua}local function dump(frame)
  local f = io.open(dir .. frame .. ".${ram.dumpExt}", "wb")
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
