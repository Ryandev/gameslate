import { describe, expect, it } from 'vitest';
import {
    fakeKeyRequest,
    focusIsWithin,
    getInputFocusRequest,
    getPropertyRequest,
    internAtomRequest,
    rootWindowOf,
    setInputFocusRequest,
    keyboardMappingRequest,
    keycodeFor,
    keysymOf,
    queryExtensionRequest,
    setupRequest,
} from './x11-input.js';

/* The X11 wire format for the few requests the driver sends (X11 protocol, XTEST 2.2). */
describe('X11 requests', () => {
    it('sets up a little-endian connection, padding the auth fields to 4 bytes', () => {
        expect([...setupRequest(null)]).toEqual([0x6c, 0, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        const authed = setupRequest({ name: 'MIT-MAGIC-COOKIE-1', data: Buffer.alloc(16, 7) });
        expect(authed.length).toBe(12 + 20 + 16);
        expect(authed.readUInt16LE(6)).toBe(18);
        expect(authed.readUInt16LE(8)).toBe(16);
        expect(authed.subarray(12, 30).toString('latin1')).toBe('MIT-MAGIC-COOKIE-1');
        expect(authed[32]).toBe(7);
    });

    it('asks for XTEST and the keyboard map with the right lengths', () => {
        const q = queryExtensionRequest('XTEST');
        expect([q[0], q.readUInt16LE(2), q.readUInt16LE(4), q.length]).toEqual([98, 4, 5, 16]);
        expect([...keyboardMappingRequest(8, 248)]).toEqual([101, 0, 2, 0, 8, 248, 0, 0]);
    });

    it('fakes a key press and release on the XTEST opcode', () => {
        const down = fakeKeyRequest(132, 36, true);
        expect([down[0], down[1], down.readUInt16LE(2), down[4], down[5], down.length]).toEqual([
            132, 2, 9, 2, 36, 36,
        ]);
        expect(fakeKeyRequest(132, 36, false)[4]).toBe(3);
    });

    it('maps key names to keysyms and keysyms to the keycode that makes them', () => {
        expect(keysymOf('Return')).toBe(0xff0d);
        expect(keysymOf('z')).toBe(0x7a);
        expect(() => keysymOf('Hyper_Q')).toThrow(/no keysym/);
        const table = { first: 8, perKeycode: 2, keysyms: [0, 0, 0x61, 0x41, 0xff0d, 0] };
        expect(keycodeFor(0x41, table)).toBe(9);
        expect(keycodeFor(0xff0d, table)).toBe(10);
        expect(keycodeFor(0x7a, table)).toBeNull();
    });

    it("finds a process's window and focuses it: atom, property, focus requests", () => {
        const atom = internAtomRequest('_NET_WM_PID');
        expect([atom[0], atom.readUInt16LE(2), atom.readUInt16LE(4), atom.length]).toEqual([
            16, 5, 11, 20,
        ]);
        const prop = getPropertyRequest(0x1a3, 287);
        expect([prop[0], prop.readUInt16LE(2), prop.readUInt32LE(4), prop.readUInt32LE(8)]).toEqual(
            [20, 6, 0x1a3, 287],
        );
        expect(prop.readUInt32LE(20)).toBe(1);
        const focus = setInputFocusRequest(0x600002f);
        expect([focus[0], focus[1], focus.readUInt16LE(2), focus.readUInt32LE(4)]).toEqual([
            42, 2, 3, 0x600002f,
        ]);
    });

    it('reads the root window after the vendor string and the pixel formats', () => {
        const data = Buffer.alloc(32 + 8 + 2 * 8 + 4);
        data.writeUInt16LE(5, 16); /* vendor "WSLgX", padded to 8 */
        data[21] = 2; /* two formats */
        data.writeUInt32LE(0x3ad, 32 + 8 + 16);
        expect(rootWindowOf(data)).toBe(0x3ad);
    });

    it('asks which window has the keyboard', () => {
        expect([...getInputFocusRequest()]).toEqual([43, 0, 1, 0]);
    });
});

/* The guard that keeps keys out of the player's other windows: root 0x10 holds the emulator's
 * frame 0x20, whose client window 0x21 holds a child 0x22; 0x30 is the player's browser. */
describe('keys only go to the emulator', () => {
    const parents: Record<number, number> = {
        0x20: 0x10,
        0x21: 0x20,
        0x22: 0x21,
        0x30: 0x10,
        0x10: 0,
    };
    const parentOf = (w: number) => Promise.resolve(parents[w] ?? 0);

    it.each([
        ['the emulator window itself', 0x21, true],
        ['a window inside it', 0x22, true],
        ["the player's browser", 0x30, false],
        ['its frame (outside the client window)', 0x20, false],
        ['no window (None)', 0, false],
        ['PointerRoot', 1, false],
    ])('%s', async (_, focus, within) => {
        expect(await focusIsWithin(focus, 0x21, parentOf)).toBe(within);
    });
});
