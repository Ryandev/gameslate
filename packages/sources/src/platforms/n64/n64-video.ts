import type { GameMemory } from '@mabelguide/sdk/plugin';
import { guard } from '@mabelguide/sdk';

/*
 * What an N64 game shows, read from its own memory rather than the emulator's window (a window
 * grab can come back black: WSLg, GPU surfaces). libultra's `__osViCurr` points at the video
 * context on screen: its framebuffer at +4 and its video mode at +8, whose width and pixel size
 * describe the buffer. Found without symbols, so it works for any libultra game.
 */

const KSEG0 = 0x80000000;
const PHYSICAL_MASK = 0x1fffffff;
/* libultra's data sits near the game's code, in the first 4 MB */
const SCAN_BYTES = 4 * 1024 * 1024;
/* __OSViContext: state u16, retraceCount u16, framep, modep, ... */
const CONTEXT_BYTES = 0x30;
const CONTEXT_FRAMEBUFFER = 4;
const CONTEXT_MODE = 8;
/* OSViMode: type u8 (padded), then comRegs { ctrl, width, ... } */
const MODE_CTRL = 4;
const MODE_WIDTH = 8;
const CTRL_TYPE_32 = 3;
const CTRL_TYPE_16 = 2;
/* by the control word's pixel type; any other type (blank, reserved) is off */
const BYTES_PER_PIXEL: Readonly<Record<number, number>> = { [CTRL_TYPE_32]: 4, [CTRL_TYPE_16]: 2 };

const isKseg0 = (v: number) => v >>> 24 === 0x80;
const guest = (v: number) => BigInt(((v & PHYSICAL_MASK) | KSEG0) >>> 0);

const MODE_WIDTH_MAX = 1024;

/*
 * A context with a framebuffer and a video mode (16- or 32-bit, a real width). Bomberman Hero's
 * heap held a second pointer pair whose "contexts" had framebuffer-like words but no mode
 * (2026-12-04): only the mode tells them apart.
 */
function holdsScreen(mem: GameMemory, ctx: number): boolean {
    const word = (at: bigint) => mem.read(at, 4)?.readUInt32BE(0) ?? 0;
    const framep = word(guest(ctx) + BigInt(CONTEXT_FRAMEBUFFER));
    const modep = word(guest(ctx) + BigInt(CONTEXT_MODE));
    if (!isKseg0(framep) || !isKseg0(modep)) return false;
    const type = word(guest(modep) + BigInt(MODE_CTRL)) & 3;
    const width = word(guest(modep) + BigInt(MODE_WIDTH));
    return (type === CTRL_TYPE_16 || type === CTRL_TYPE_32) && width > 0 && width <= MODE_WIDTH_MAX;
}

/**
 * Where `__osViCurr` is: two adjacent words (`__osViCurr`, `__osViNext`) pointing at the two
 * contexts (`__osViContext[2]`, 0x30 apart) that lie just before them, each with a framebuffer
 * and a video mode.
 * Throws unless exactly one place fits.
 */
export function findViCurr(mem: GameMemory): bigint {
    const found = findViCurrIfSet(mem);
    guard(found !== undefined, "libultra's video context: 0 candidates (nowhere)");
    return found;
}

/**
 * `__osViCurr`, or undefined while boot hasn't set up the video contexts yet (a TAS's first
 * frames: Mario Party's snapshot at frame 23 had none). Throws when more than one place fits.
 */
export function findViCurrIfSet(mem: GameMemory): bigint | undefined {
    const words = mem.read(BigInt(KSEG0), SCAN_BYTES);
    guard(words, "can't read the console's first 4 MB");
    const hits: number[] = [];
    for (let at = 0; at + 8 <= SCAN_BYTES; at += 4) {
        const a = words.readUInt32BE(at);
        const b = words.readUInt32BE(at + 4);
        if (!isKseg0(a) || !isKseg0(b) || Math.abs(a - b) !== CONTEXT_BYTES) continue;
        if (Math.max(a, b) + CONTEXT_BYTES !== (KSEG0 + at) >>> 0) continue;
        if (holdsScreen(mem, a) && holdsScreen(mem, b)) hits.push((KSEG0 + at) >>> 0);
    }
    const [only, ...more] = hits;
    if (only === undefined) return undefined;
    if (more.length > 0) {
        const where = hits.map(h => `0x${h.toString(16)}`).join(', ');
        throw new Error(`libultra's video context: ${hits.length} candidates (${where})`);
    }
    return BigInt(only);
}

/** An RGBA8 image of what's on screen. */
export interface ScreenImage {
    width: number;
    height: number;
    pixels: Uint8Array;
}

/* The framebuffer on screen and its layout, from the video context and its mode. */
function screenLayout(mem: GameMemory, viCurr: bigint) {
    const word = (at: bigint) => mem.read(at, 4)?.readUInt32BE(0) ?? null;
    const ctx = word(viCurr);
    const framep = ctx === null ? null : word(guest(ctx) + BigInt(CONTEXT_FRAMEBUFFER));
    const modep = ctx === null ? null : word(guest(ctx) + BigInt(CONTEXT_MODE));
    guard(framep !== null && modep !== null, "can't read the video context");
    const ctrl = word(guest(modep) + BigInt(MODE_CTRL));
    const width = word(guest(modep) + BigInt(MODE_WIDTH));
    guard(
        ctrl !== null && width !== null && width !== 0 && !(width > MODE_WIDTH_MAX),
        "can't read the video mode",
    );
    const bytesPerPixel = BYTES_PER_PIXEL[ctrl & 3] ?? 0;
    guard(bytesPerPixel, 'the video is off (no pixel format)');
    /* 320 or 640 wide: 240 or 480 lines (NTSC; PAL games letterbox in the same buffer) */
    return { framep, width, height: width > 320 ? 480 : 240, bytesPerPixel };
}

/** The framebuffer on screen, converted to RGBA8 (16-bit 5551 or 32-bit 8888). */
export function readScreen(mem: GameMemory, viCurr: bigint): ScreenImage {
    const { framep, width, height, bytesPerPixel } = screenLayout(mem, viCurr);
    const raw = mem.read(guest(framep), width * height * bytesPerPixel);
    guard(raw, "can't read the framebuffer");
    const pixels = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        if (bytesPerPixel === 4) {
            const p = raw.readUInt32BE(i * 4);
            pixels.set([p >>> 24, (p >>> 16) & 255, (p >>> 8) & 255, 255], i * 4);
        } else {
            const p = raw.readUInt16BE(i * 2);
            const c = (shift: number) => Math.round((((p >> shift) & 31) * 255) / 31);
            pixels.set([c(11), c(6), c(1), 255], i * 4);
        }
    }
    return { width, height, pixels };
}
