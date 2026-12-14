import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

/*
 * Key presses into the focused X window, through the X server's XTEST extension, spoken over the
 * X11 socket directly: no xdotool, no native module, no Python. Used to drive an emulator during
 * verification (docs/emulator-driving.md). Only the requests that needs: connection setup,
 * QueryExtension, GetKeyboardMapping, XTEST FakeInput, and GetInputFocus as a round trip.
 */

const OPCODE_QUERY_TREE = 15;
const OPCODE_INTERN_ATOM = 16;
const OPCODE_GET_PROPERTY = 20;
const OPCODE_SET_INPUT_FOCUS = 42;
const REVERT_TO_PARENT = 2;
const OPCODE_QUERY_EXTENSION = 98;
const OPCODE_GET_KEYBOARD_MAPPING = 101;
const OPCODE_GET_INPUT_FOCUS = 43;
const XTEST_FAKE_INPUT = 2;
const KEY_PRESS = 2;
const KEY_RELEASE = 3;

/** Keysyms for the names a driver uses (X11's keysymdef.h); a single character is its own code. */
const KEYSYMS: Record<string, number> = {
    BackSpace: 0xff08,
    Return: 0xff0d,
    Escape: 0xff1b,
    Home: 0xff50,
    space: 0x20,
    Shift_L: 0xffe1,
    Control_L: 0xffe3,
    Left: 0xff51,
    Up: 0xff52,
    Right: 0xff53,
    Down: 0xff54,
};

export function keysymOf(name: string): number {
    const known = KEYSYMS[name];
    if (known !== undefined) return known;
    if (name.length === 1) return name.charCodeAt(0);
    throw new Error(`no keysym for "${name}"`);
}

const pad4 = (n: number) => (4 - (n % 4)) % 4;

/** The connection setup request (little-endian), with an optional auth cookie. */
export function setupRequest(auth: { name: string; data: Buffer } | null): Buffer {
    const name = Buffer.from(auth?.name ?? '', 'latin1');
    const data = auth?.data ?? Buffer.alloc(0);
    const out = Buffer.alloc(
        12 + name.length + pad4(name.length) + data.length + pad4(data.length),
    );
    out.write('l', 0, 'latin1');
    out.writeUInt16LE(11, 2);
    out.writeUInt16LE(0, 4);
    out.writeUInt16LE(name.length, 6);
    out.writeUInt16LE(data.length, 8);
    name.copy(out, 12);
    data.copy(out, 12 + name.length + pad4(name.length));
    return out;
}

export function queryExtensionRequest(name: string): Buffer {
    const n = Buffer.from(name, 'latin1');
    const out = Buffer.alloc(8 + n.length + pad4(n.length));
    out.writeUInt8(OPCODE_QUERY_EXTENSION, 0);
    out.writeUInt16LE(out.length / 4, 2);
    out.writeUInt16LE(n.length, 4);
    n.copy(out, 8);
    return out;
}

export function keyboardMappingRequest(first: number, count: number): Buffer {
    const out = Buffer.alloc(8);
    out.writeUInt8(OPCODE_GET_KEYBOARD_MAPPING, 0);
    out.writeUInt16LE(2, 2);
    out.writeUInt8(first, 4);
    out.writeUInt8(count, 5);
    return out;
}

/** InternAtom: the atom for a name, created if missing. */
export function internAtomRequest(name: string): Buffer {
    const n = Buffer.from(name, 'latin1');
    const out = Buffer.alloc(8 + n.length + pad4(n.length));
    out.writeUInt8(OPCODE_INTERN_ATOM, 0);
    out.writeUInt16LE(out.length / 4, 2);
    out.writeUInt16LE(n.length, 4);
    n.copy(out, 8);
    return out;
}

function windowRequest(opcode: number, window: number): Buffer {
    const out = Buffer.alloc(8);
    out.writeUInt8(opcode, 0);
    out.writeUInt16LE(2, 2);
    out.writeUInt32LE(window, 4);
    return out;
}

/** GetProperty: one 32-bit value of `property` on `window`, any type. */
export function getPropertyRequest(window: number, property: number): Buffer {
    const out = Buffer.alloc(24);
    out.writeUInt8(OPCODE_GET_PROPERTY, 0);
    out.writeUInt16LE(6, 2);
    out.writeUInt32LE(window, 4);
    out.writeUInt32LE(property, 8);
    out.writeUInt32LE(1, 20);
    return out;
}

/** SetInputFocus: keys go to `window` (back to its parent if it goes away). */
export function setInputFocusRequest(window: number): Buffer {
    const out = Buffer.alloc(12);
    out.writeUInt8(OPCODE_SET_INPUT_FOCUS, 0);
    out.writeUInt8(REVERT_TO_PARENT, 1);
    out.writeUInt16LE(3, 2);
    out.writeUInt32LE(window, 4);
    return out;
}

/** GetInputFocus: which window has the keyboard (its reply's bytes 8..12). */
export function getInputFocusRequest(): Buffer {
    const out = Buffer.alloc(4);
    out.writeUInt8(OPCODE_GET_INPUT_FOCUS, 0);
    out.writeUInt16LE(1, 2);
    return out;
}

/**
 * Whether the keyboard focus is `target` or a window inside it, walking up from `focus` by
 * `parentOf` (QueryTree). None (0) and PointerRoot (1) belong to no window.
 */
export async function focusIsWithin(
    focus: number,
    target: number,
    parentOf: (window: number) => Promise<number>,
): Promise<boolean> {
    for (let w = focus; w > 1; w = await parentOf(w)) if (w === target) return true;
    return false;
}

/** The first screen's root window, from the setup reply's data (after vendor and formats). */
export function rootWindowOf(setupData: Buffer): number {
    const vendorLength = setupData.readUInt16LE(16);
    const formats = setupData[21] ?? 0;
    return setupData.readUInt32LE(32 + vendorLength + pad4(vendorLength) + 8 * formats);
}

/** XTEST FakeInput: a key press or release, now, on the core keyboard. */
export function fakeKeyRequest(xtestOpcode: number, keycode: number, down: boolean): Buffer {
    const out = Buffer.alloc(36);
    out.writeUInt8(xtestOpcode, 0);
    out.writeUInt8(XTEST_FAKE_INPUT, 1);
    out.writeUInt16LE(9, 2);
    out.writeUInt8(down ? KEY_PRESS : KEY_RELEASE, 4);
    out.writeUInt8(keycode, 5);
    return out;
}

/** The keycode whose keysyms include `keysym`, from a GetKeyboardMapping reply's table. */
export function keycodeFor(
    keysym: number,
    table: { first: number; perKeycode: number; keysyms: readonly number[] },
): number | null {
    const i = table.keysyms.indexOf(keysym);
    return i < 0 ? null : table.first + Math.floor(i / table.perKeycode);
}

/* MIT-MAGIC-COOKIE-1 for display `number` from an Xauthority file, if there is one. */
function authCookie(display: string): { name: string; data: Buffer } | null {
    const file = process.env.XAUTHORITY ?? path.join(os.homedir(), '.Xauthority');
    if (!fs.existsSync(file)) return null;
    const buf = fs.readFileSync(file);
    let at = 0;
    const field = () => {
        const n = buf.readUInt16BE(at);
        const value = buf.subarray(at + 2, at + 2 + n);
        at += 2 + n;
        return value;
    };
    while (at + 2 <= buf.length) {
        at += 2; /* family */
        field(); /* address */
        const number = field().toString('latin1');
        const name = field().toString('latin1');
        const data = field();
        if (name === 'MIT-MAGIC-COOKIE-1' && (number === display || number === ''))
            return { name, data: Buffer.from(data) };
    }
    return null;
}

/* while a key is held, how often the focus is checked */
const FOCUS_POLL_MS = 200;
/* how long a press waits for the player to give the emulator the keyboard (under WSLg a Windows
 * app in front leaves X with no focus, and SetInputFocus can't take it back) */
const FOCUS_WAIT_MS = 30_000;

/** A connection to the X server that can press keys. */
export class X11Keyboard {
    private buffer = Buffer.alloc(0);
    private waiting: Array<(b: Buffer) => void> = [];
    /* the window focusProcess gave the keyboard to: keys go nowhere else */
    private target: number | null = null;

    private constructor(
        private readonly socket: net.Socket,
        private readonly xtest: number,
        private readonly keycodes: (keysym: number) => number | null,
        private readonly root = 0,
    ) {}

    /** Connects to `$DISPLAY` (`:0` → /tmp/.X11-unix/X0). */
    static async open(display = process.env.DISPLAY ?? ':0'): Promise<X11Keyboard> {
        const number = /^:(\d+)/.exec(display)?.[1];
        if (number === undefined) throw new Error(`only local displays (":0"), not "${display}"`);
        const socket = net.createConnection(`/tmp/.X11-unix/X${number}`);
        await new Promise<void>((resolve, reject) => {
            socket.once('connect', resolve);
            socket.once('error', reject);
        });
        const reader = new X11Keyboard(socket, 0, () => null);
        socket.on('data', d => reader.receive(d));
        socket.write(setupRequest(authCookie(number)));
        const setup = await reader.next(8);
        if (setup[0] !== 1) throw new Error('the X server refused the connection');
        const rest = await reader.next(setup.readUInt16LE(6) * 4);
        const [minKey, maxKey] = [rest[26] ?? 8, rest[27] ?? 255];
        socket.write(queryExtensionRequest('XTEST'));
        const ext = await reader.reply(32);
        if (ext[8] !== 1) throw new Error('the X server has no XTEST extension');
        socket.write(keyboardMappingRequest(minKey, maxKey - minKey + 1));
        const head = await reader.reply(32);
        const keysyms = await reader.next(head.readUInt32LE(4) * 4);
        const table = {
            first: minKey,
            perKeycode: head[1] ?? 1,
            keysyms: Array.from({ length: keysyms.length / 4 }, (_, i) =>
                keysyms.readUInt32LE(i * 4),
            ),
        };
        const keyboard = new X11Keyboard(
            socket,
            ext[9] ?? 0,
            k => keycodeFor(k, table),
            rootWindowOf(rest),
        );
        socket.removeAllListeners('data');
        socket.on('data', d => keyboard.receive(d));
        return keyboard;
    }

    /**
     * Holds a key (by keysym name) for `holdMs`, then lets it go; resolves once the server has both.
     * After focusProcess, a key goes only to that window: if the player has switched away, it
     * throws instead of typing into whatever they switched to, and a held key is let go at once.
     */
    async press(key: string, holdMs = 100): Promise<void> {
        const keycode = this.keycodes(keysymOf(key));
        if (keycode === null) throw new Error(`no key on this keyboard makes "${key}"`);
        await this.awaitFocus(key);
        this.socket.write(fakeKeyRequest(this.xtest, keycode, true));
        await this.sync();
        try {
            for (let held = 0; held < holdMs; held += FOCUS_POLL_MS) {
                await new Promise(resolve =>
                    setTimeout(resolve, Math.min(FOCUS_POLL_MS, holdMs - held)),
                );
                await this.requireFocus(key);
            }
        } finally {
            this.socket.write(fakeKeyRequest(this.xtest, keycode, false));
            await this.sync();
        }
    }

    /* the focused window, or null when it's the target's (or there is no target) */
    private async strayFocus(): Promise<number | null> {
        if (this.target === null) return null;
        const focus = (await this.request(getInputFocusRequest())).head.readUInt32LE(8);
        const parentOf = async (w: number) =>
            (await this.request(windowRequest(OPCODE_QUERY_TREE, w))).head.readUInt32LE(12);
        return (await focusIsWithin(focus, this.target, parentOf)) ? null : focus;
    }

    /* throws unless the target still has the keyboard (mid-hold: stop at once) */
    private async requireFocus(key: string): Promise<void> {
        const stray = await this.strayFocus();
        if (stray !== null)
            throw new Error(
                `the emulator's window lost the keyboard (window 0x${stray.toString(16)} has it): stopped at "${key}" rather than type into it`,
            );
    }

    /* before a key goes down: wait for the player to click the emulator, then give up loudly */
    private async awaitFocus(key: string): Promise<void> {
        for (let waited = 0, told = false; ; waited += FOCUS_POLL_MS) {
            if ((await this.strayFocus()) === null) return;
            if (waited >= FOCUS_WAIT_MS) return this.requireFocus(key);
            if (!told)
                process.stderr.write(
                    "waiting for the emulator's window to have the keyboard: click it\n",
                );
            told = true;
            await new Promise(resolve => setTimeout(resolve, FOCUS_POLL_MS));
        }
    }

    /**
     * Gives keyboard focus to the top-level window of process `pid` (its _NET_WM_PID), so keys
     * reach the emulator rather than whatever had focus. Throws when it has no window.
     */
    async focusProcess(pid: number): Promise<void> {
        const atom = (await this.request(internAtomRequest('_NET_WM_PID'))).head.readUInt32LE(8);
        const queue = [this.root];
        for (let window = queue.shift(); window !== undefined; window = queue.shift()) {
            const prop = await this.request(getPropertyRequest(window, atom));
            if (prop.head[1] === 32 && prop.body.length >= 4 && prop.body.readUInt32LE(0) === pid) {
                this.socket.write(setInputFocusRequest(window));
                await this.sync();
                this.target = window;
                return;
            }
            const tree = await this.request(windowRequest(OPCODE_QUERY_TREE, window));
            const children = tree.head.readUInt16LE(16);
            for (let i = 0; i < children; i++) queue.push(tree.body.readUInt32LE(i * 4));
        }
        throw new Error(`process ${pid} has no window on this display`);
    }

    close(): void {
        this.socket.end();
    }

    /* a request with a reply: its 32-byte head and the body that follows */
    private async request(req: Buffer): Promise<{ head: Buffer; body: Buffer }> {
        this.socket.write(req);
        const head = await this.reply(32);
        return { head, body: await this.next(head.readUInt32LE(4) * 4) };
    }

    /* a round trip: the server has handled everything sent before it */
    private async sync(): Promise<void> {
        this.socket.write(getInputFocusRequest());
        await this.reply(32);
    }

    /* a reply's first 32 bytes; an X error in its place fails loud (a bad keycode, say) */
    private async reply(n: number): Promise<Buffer> {
        const r = await this.next(n);
        if (r[0] === 0) throw new Error(`the X server sent error ${r[1] ?? '?'}`);
        return r;
    }

    private receive(data: Buffer): void {
        this.buffer = Buffer.concat([this.buffer, data]);
        this.waiting.shift()?.(Buffer.alloc(0));
    }

    /* the next `n` bytes the server sends (we select no events, so only replies and errors come) */
    private async next(n: number): Promise<Buffer> {
        for (;;) {
            if (this.buffer.length >= n) {
                const out = this.buffer.subarray(0, n);
                this.buffer = this.buffer.subarray(n);
                return out;
            }
            await new Promise<Buffer>(resolve => this.waiting.push(resolve));
        }
    }
}
