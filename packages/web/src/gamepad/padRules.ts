/*
 * What a controller does to Settings (docs/specs/steam-entry.md, STEAMENTRY-03, 04), apart from the
 * browser so a test can feed it made-up readings. The rules are PAIRING-68's, moved from the Factory
 * reset page's script: the D-pad or the left stick (past half, the stronger axis) moves the focus, A
 * presses the one in focus, B goes back; a button held when the page loads, shows again, gains focus
 * or a question opens does nothing until it is let go; a press in the half second after any of
 * those is ignored; a pad the browser lists late must let go first; B wins over A; and an A in the
 * frame that moved the focus is dropped, so a button is never pressed before its ring is drawn.
 */

/** How long a press is ignored after the page loads, shows again, gains focus or a question opens. */
export const SETTLE_MS = 500;
/** A direction held moves again after this, then at the next interval. */
const REPEAT_FIRST_MS = 450;
const REPEAT_MS = 150;
/** The stick counts as a direction past this. */
const STICK = 0.5;

export type PadDir = 'up' | 'down' | 'left' | 'right';

/** What the pads say now: A and B held, the direction held, and which slots list a pad. */
export interface PadReading {
    a: boolean;
    b: boolean;
    dir: PadDir | null;
    slots: ReadonlySet<number>;
}

export type PadAction = { kind: 'move'; dir: PadDir } | { kind: 'press' } | { kind: 'back' };

export interface PadState {
    /** presses before this are ignored */
    readyAt: number;
    /** something was held at a moment that needs a let-go first */
    held: boolean;
    known: ReadonlySet<number>;
    last: { a: boolean; b: boolean; dir: PadDir | null };
    repeatAt: number;
}

export const newPadState = (now: number): PadState => ({
    readyAt: now + SETTLE_MS,
    held: true,
    known: new Set(),
    last: { a: false, b: false, dir: null },
    repeatAt: 0,
});

/** The page was shown again, gained the focus, or a question opened: settle again, and let go first. */
export function unsettle(state: PadState, now: number): void {
    state.readyAt = now + SETTLE_MS;
    state.held = true;
}

/** The direction the left stick holds: past half, on its stronger axis. */
function stickDir(x: number, y: number): PadDir | null {
    if (Math.max(Math.abs(x), Math.abs(y)) <= STICK) return null;
    if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right';
    return y < 0 ? 'up' : 'down';
}

type PadLike = Pick<Gamepad, 'buttons' | 'axes'>;

/** The direction one pad holds: its D-pad (up, down, left, right: 12 to 15), else its stick. */
function dirOf(pad: PadLike): PadDir | null {
    const on = (i: number) => pad.buttons[i]?.pressed === true;
    if (on(12)) return 'up';
    if (on(13)) return 'down';
    if (on(14)) return 'left';
    if (on(15)) return 'right';
    return stickDir(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
}

/** The buttons and stick of every pad listed, in any slot (the standard mapping: A 0, B 1). */
export function readPads(pads: ArrayLike<PadLike | null>): PadReading {
    const slots = new Set<number>();
    let a = false;
    let b = false;
    let dir: PadDir | null = null;
    for (let slot = 0; slot < pads.length; slot++) {
        const pad = pads[slot];
        if (!pad) continue;
        slots.add(slot);
        a = a || pad.buttons[0]?.pressed === true;
        b = b || pad.buttons[1]?.pressed === true;
        dir = dir ?? dirOf(pad);
    }
    return { a, b, dir, slots };
}

/** Whether a held direction moves the focus now: when it changes, then again while it stays held. */
function moves(state: PadState, now: number, dir: PadDir | null, before: PadDir | null): boolean {
    if (dir === null) return false;
    if (dir !== before) {
        state.repeatAt = now + REPEAT_FIRST_MS;
        return true;
    }
    if (now < state.repeatAt) return false;
    state.repeatAt = now + REPEAT_MS;
    return true;
}

/** One frame: what to do with these readings at `now` (mutates `state`). */
export function step(state: PadState, now: number, r: PadReading): PadAction[] {
    const fresh = [...r.slots].some(slot => !state.known.has(slot));
    state.known = r.slots;
    const touching = r.a || r.b || r.dir !== null;
    const before = state.last;
    state.last = { a: r.a, b: r.b, dir: r.dir };
    if (fresh && touching) state.held = true;
    if (state.held) {
        if (!touching) state.held = false;
        return [];
    }
    if (now < state.readyAt) return [];
    if (r.b && !before.b) return [{ kind: 'back' }];
    const moved = moves(state, now, r.dir, before.dir);
    const actions: PadAction[] = [];
    if (moved && r.dir !== null) actions.push({ kind: 'move', dir: r.dir });
    if (r.a && !before.a && !moved) actions.push({ kind: 'press' });
    return actions;
}
