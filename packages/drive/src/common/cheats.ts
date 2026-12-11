import type { Width } from './find.js';

/*
 * A cheat list as leads for `gameslate drive codes`, whatever console's device wrote it: each
 * cheat's name and the RAM values its lines name (each console's parser fills these in:
 * n64/gameshark.ts, psx/psx-gameshark.ts).
 */

/* the N64's devices compare for equality only; the PlayStation's also for less and greater */
export type Compare = '==' | '!=' | '<' | '>';

/** How a code type uses its address. */
export type Use =
    | { kind: 'write' | 'button-write' }
    | { kind: 'condition'; compare: Compare }
    /* the PlayStation's GameShark adds to or subtracts from a value each frame (types 10, 11, 20, 21) */
    | { kind: 'step'; by: 'add' | 'subtract' }
    | Lead;

/**
 * A named address with no code behind it (a ScriptHawk module's Memory table or flag list,
 * scripthawk.ts), read as the module states: an integer of its sign (u32 when `untyped`, the
 * module stating no type), a float, or one bit of a flag byte.
 */
export type Lead =
    | { kind: 'lead'; read: 'int'; signed: boolean; untyped: boolean }
    | { kind: 'lead'; read: 'float' }
    | { kind: 'lead'; read: 'flag'; bit: number };

/** One RAM value a code names. */
export type CodeTarget = Use & {
    /** the code's line as written (the base line, for an expanded repeater) */
    line: string;
    address: number;
    width: Width;
    /** what the code writes, or compares with; `null` for a placeholder (`00??`, `00XX`) the player fills in */
    value: number | null;
    /**
     * The value as the list wrote it, when an 8-bit code carries more than a byte (Doom 64 1.1's
     * `8006338F FFFF`): the device writes the low byte, and the field may be wider.
     */
    listed?: number;
};

/** One cheat from a list: its name and the RAM values its lines name. */
export interface Cheat {
    label: string;
    targets: CodeTarget[];
    /** lines that name no RAM value, with why */
    skipped: Array<{ line: string; why: string }>;
    /** what a placeholder's values mean, where the list names them (Project64's `00 Off`) */
    options: Array<{ value: number; label: string }>;
}

export function newCheat(label: string): Cheat {
    return { label, targets: [], skipped: [], options: [] };
}
