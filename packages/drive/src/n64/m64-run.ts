import fs from 'node:fs';
import path from 'node:path';
import {
    LostSightError,
    cleanupRun,
    errorText,
    refuseBesideEmuHawk,
    ensureBizhawk,
    type BizhawkHost,
    waitForDone,
    windowsBizhawkHost,
} from './bizhawk-run.js';
import { HEARTBEAT_FRAMES, bizhawkVersionFlag } from './bizhawk.js';
import { textOf } from '../common/run-files.js';
import { checkM64Rom, M64_BUTTON_BITS, parseM64, type M64Movie } from './m64.js';
import {
    checkPass,
    m64ToBk2,
    parsePassFrames,
    samplesText,
    type PassFrame,
    type PassReport,
} from './m64-bk2.js';
import { sha1 } from './tas-run.js';
import { wallClockMs } from '@gameslate/sources';

/* `gameslate drive m64`: one BizHawk pass turns a `.m64` into a `.bk2` (m64-bk2.ts says how) */

/* the BizHawk the N64 replays are proven on (docs/emulator-driving.md) */
export const M64_BIZHAWK = '2.9.1';
/*
 * Frames the pass may play per VI the movie lasted before it gives up: a pass that stops
 * finding reads (the game hung, or never reads the pad) would otherwise play forever.
 */
const FRAMES_PER_VI_LIMIT = 3;
const LIMIT_SLACK_FRAMES = 1000;
const TIMEOUT_MS = 60 * 60 * 1000;

/** A Lua string literal (as bizhawk.ts writes them). */
const luaString = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/*
 * One frame on a reset sample (Lua, inside the pass's script). mupen64-rr's movie reset reloads
 * the ROM at the read that takes it: a frame that reads nothing plays on, and the first that
 * reads is replayed from its start as a power cycle. Returns the next sample.
 */
const RESET_FRAME_LUA = `local function reset_frame(i)
  local state = memorysavestate.savecorestate()
  polls = 0
  emu.frameadvance()
  if polls == 0 then
    out:write(i - 1, " 0\\n")
  else
    memorysavestate.loadcorestate(state)
    joypad.set({ ["Power"] = true })
    emu.frameadvance()
    out:write(i - 1, " R\\n")
    i = i + 1
  end
  memorysavestate.removestate(state)
  return i
end`;

/**
 * The pass's script: before each frame, player 1's pad is the next unread sample; after it, the
 * reads the frame made move the sample on; a reset sample cycles the power on a frame of its own. It
 * writes `frames.txt` (`<sample> <reads>` or `<sample> R` a frame, from frame 0), a `log.txt` heartbeat, then `done.txt`, and exits.
 */
export function pollLua(outDir: string, frameLimit: number): string {
    const dir = outDir.endsWith('\\') ? outDir : `${outDir}\\`;
    return `-- written by gameslate drive m64
local dir = ${luaString(dir)}
local log = io.open(dir .. "log.txt", "w")
local function note(s) log:write(s, "\\n"); log:flush() end
local function finish()
  log:close()
  local done = io.open(dir .. "done.txt", "w"); done:write("done"); done:close()
  client.exit()
end
local t0 = os.time()
while emu.getsystemid() == "NULL" and os.time() - t0 < 120 do emu.frameadvance() end
note("system " .. tostring(emu.getsystemid()) .. " frame " .. emu.framecount())
if emu.getsystemid() == "NULL" then
  note("error no ROM loaded after 120 s")
  finish()
  return
end
-- a sample read before the script took over would be lost: the pass must own frame 0
if emu.framecount() ~= 0 then
  note("error the script started at frame " .. emu.framecount() .. ", not 0")
  finish()
  return
end
pcall(function() client.speedmode(800) end)
local names = { ${M64_BUTTON_BITS.map(luaString).join(', ')} }
local samples = {}
for line in io.lines(dir .. "samples.txt") do
  if line == "R" then
    samples[#samples + 1] = "R"
  else
    local b, x, y = string.match(line, "^(%d+) (%-?%d+) (%-?%d+)$")
    samples[#samples + 1] = { tonumber(b), tonumber(x), tonumber(y) }
  end
end
note("samples " .. #samples)
local polls = 0
event.oninputpoll(function() polls = polls + 1 end, "gameslate-m64")
local out = io.open(dir .. "frames.txt", "w")
${RESET_FRAME_LUA}
local i, beat = 1, -1
while i <= #samples and emu.framecount() < ${frameLimit} do
  local s = samples[i]
  if s == "R" then
    i = reset_frame(i)
  else
    local pad = {}
    for bit = 0, ${M64_BUTTON_BITS.length - 1} do pad["P1 " .. names[bit + 1]] = math.floor(s[1] / 2 ^ bit) % 2 == 1 end
    joypad.set(pad)
    joypad.setanalog({ ["P1 X Axis"] = s[2], ["P1 Y Axis"] = s[3] })
    polls = 0
    emu.frameadvance()
    out:write(i - 1, " ", polls, "\\n")
    -- each read takes a sample, but a reset waits for its own frame
    for _ = 1, polls do
      if i > #samples or samples[i] == "R" then break end
      i = i + 1
    end
  end
  local n = emu.framecount()
  if n ~= beat and n % ${HEARTBEAT_FRAMES} == 0 then note("frame " .. n .. " sample " .. (i - 1)); beat = n end
end
out:close()
note("end " .. emu.framecount() .. " samples " .. (i - 1))
finish()
`;
}

export interface M64PassOptions {
    host: BizhawkHost;
    movie: M64Movie;
    rom: string;
    bizhawkVersion: string;
    log: (line: string) => void;
    timeoutMs: number;
}

/** Runs the pass; the frames it played, and how faithfully they replay the samples. */
export async function runM64Pass(
    opts: M64PassOptions,
): Promise<{ frames: PassFrame[]; report: PassReport }> {
    const { host, movie } = opts;
    refuseBesideEmuHawk(host);
    const bizhawk = ensureBizhawk(host, opts.bizhawkVersion);
    /* named by the time of day: the host's clock is monotonic, for durations */
    const outDir = path.join(host.gameslateDir(), 'runs', `m64-${wallClockMs()}`);
    fs.mkdirSync(outDir, { recursive: true });
    /* the ROM is copied for the run and deleted after, as for a replay (bizhawk-run.ts) */
    const rom = path.join(outDir, `rom${path.extname(opts.rom)}`);
    fs.copyFileSync(opts.rom, rom);
    const samples = path.join(outDir, 'samples.txt');
    fs.writeFileSync(samples, samplesText(movie.samples));
    const lua = path.join(outDir, 'm64.lua');
    const limit = movie.viCount * FRAMES_PER_VI_LIMIT + LIMIT_SLACK_FRAMES;
    fs.writeFileSync(lua, pollLua(host.windowsPath(outDir), limit));
    const pid = host.start(
        host.windowsPath(path.join(bizhawk, 'EmuHawk.exe')),
        [`--lua=${host.windowsPath(lua)}`, host.windowsPath(rom)],
        host.windowsPath(bizhawk),
    );
    opts.log(`BizHawk ${opts.bizhawkVersion} running the pass as Windows PID ${pid}`);
    const inputs = [rom, samples];
    try {
        await waitForDone(host, pid, outDir, { timeoutMs: opts.timeoutMs });
    } catch (e) {
        /* lost sight of, BizHawk may be fine: left playing, never stopped on WSL's hiccup */
        if (e instanceof LostSightError)
            throw new Error(
                `${errorText(e)}\nthe pass's BizHawk (Windows PID ${pid}) writes to ${host.windowsPath(outDir)} and was left running: to stop it, Stop-Process -Id ${pid}`,
                { cause: e },
            );
        const stopNote = await cleanupRun(host, { pid, outDir }, inputs, false);
        throw new Error(`${errorText(e)}${stopNote}`, { cause: e });
    }
    await cleanupRun(host, { pid, outDir }, inputs, true);
    /* over WSL's 9P mount of C:, as the run's own reads (run-files.ts) */
    const log = await textOf(host, path.join(outDir, 'log.txt'));
    const scriptError = /^error (.*)$/m.exec(log)?.[1];
    if (scriptError) throw new Error(`the pass's script failed: ${scriptError}`);
    const frames = parsePassFrames(await textOf(host, path.join(outDir, 'frames.txt')));
    const report = checkPass(frames, movie.samples);
    if (report.samplesPlayed < movie.samples.length)
        throw new Error(
            `the pass read ${report.samplesPlayed} of ${movie.samples.length} samples in ${report.frames} frames, then stopped: the game stopped reading the pad (log: ${path.join(outDir, 'log.txt')})`,
        );
    return { frames, report };
}

/** What the pass's report means for the converted movie, a line each. */
export function describeReport(report: PassReport, viCount: number): string[] {
    const lines = [
        `${report.frames} frames for the movie's ${viCount} VIs, every sample read in order`,
    ];
    if (report.multiPollFrames > 0)
        lines.push(
            `${report.multiPollFrames} frames read the pad more than once; ${report.inexactFrames.length} of them were meant to see two different samples` +
                (report.inexactFrames.length > 0
                    ? ` (first at frame ${report.inexactFrames.slice(0, 5).join(', ')}): the .bk2 can't, so it may desync there`
                    : ''),
        );
    return lines;
}

/* `--inexact allow` keeps a .bk2 whose frames can't give some reads the sample they were meant to */
function allowsInexact(flags: ReadonlyMap<string, string>): boolean {
    const inexact = flags.get('inexact');
    if (inexact !== undefined && inexact !== 'allow')
        throw new Error(`--inexact takes "allow", not "${inexact}"`);
    return inexact === 'allow';
}

/** Where a pass refused for inexact frames keeps its .bk2: beside --out, never in its place. */
export function inexactPath(out: string): string {
    const ext = path.extname(out);
    return `${out.slice(0, out.length - ext.length)}.inexact${ext || '.bk2'}`;
}

/** Runs `drive m64 <movie.m64> <rom> --out <movie.bk2> [--bizhawk <version>] [--inexact allow]`. */
export async function convertM64(
    moviePath: string,
    romPath: string,
    flags: ReadonlyMap<string, string>,
    host: BizhawkHost = windowsBizhawkHost,
): Promise<number> {
    const out = flags.get('out');
    if (!out) throw new Error('drive m64 needs --out <movie.bk2>');
    const allowInexact = allowsInexact(flags);
    const movie = parseM64(fs.readFileSync(moviePath));
    const romFile = fs.readFileSync(romPath);
    checkM64Rom(movie, romFile);
    const bizhawkVersion = bizhawkVersionFlag(flags.get('bizhawk')) ?? M64_BIZHAWK;
    const log = (line: string) => process.stderr.write(`${line}\n`);
    log(
        `${movie.romName}: ${movie.samples.length} samples over ${movie.viCount} VIs, by ${movie.author}`,
    );
    const { frames, report } = await runM64Pass({
        host,
        movie,
        rom: romPath,
        bizhawkVersion,
        log,
        timeoutMs: TIMEOUT_MS,
    });
    const described = describeReport(report, movie.viCount);
    const bk2 = m64ToBk2({
        movie,
        frames,
        bizhawkVersion,
        romSha1: sha1(romFile),
        gameName: movie.romName,
        source: path.basename(moviePath),
    });
    if (report.inexactFrames.length > 0 && !allowInexact) {
        /* the pass is the slow part (as long as the movie): keep its result under another name, so
         * accepting it needs no second pass */
        const kept = inexactPath(out);
        fs.writeFileSync(kept, bk2);
        throw new Error(
            `${described.join('; ')}. Not written as ${out}: kept as ${kept}. To use it, rename it (or rerun with --inexact allow), then prove it syncs`,
        );
    }
    fs.writeFileSync(out, bk2);
    /* an earlier refused pass's result is superseded by this one */
    fs.rmSync(inexactPath(out), { force: true });
    for (const line of described) process.stdout.write(`${line}\n`);
    process.stdout.write(
        `${out}: replay it with drive tas ${out} ${romPath} … --emulator bizhawk\n`,
    );
    return 0;
}
