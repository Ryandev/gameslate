import { z } from 'zod';
import { N64_BUTTONS, type N64Button, type N64Pad } from './bk2.js';

/*
 * A boot recipe (`--steps`, `--steps-file`): the menu path from power-on to a loaded save, written
 * in advance and followed blind, as "wait 10s, Start, wait 1s, C Down, wait 1s, A". Nobody watches
 * the screen while it runs; the snapshots are read afterwards to check it landed
 * (docs/emulator-driving.md).
 *
 * Steps run one after another from frame 0. A button is held `holdFrames` frames, and the next
 * step starts when the hold ends, so `A, wait 1s, B` presses B 60 frames after A is let go. A
 * wait is seconds (`10s`, `0.5s`, at 60 fps, a whole number of frames) or frames (`600f`).
 */

export const FPS = 60;

/* menus that read only the stick (Bomberman Hero's file screen ignores the D-pad) */
export const STICK_PUSHES = ['Stick Up', 'Stick Down', 'Stick Left', 'Stick Right'] as const;
export type StickPush = (typeof STICK_PUSHES)[number];
/** What a press holds: a button, or the stick pushed one way. */
export type PadInput = N64Button | StickPush;
export const PAD_INPUTS: readonly PadInput[] = [...N64_BUTTONS, ...STICK_PUSHES];

/* about as far as a real controller's stick reaches (the console reads -128..127); menus take less */
export const STICK_PUSH = 80;

/* frames a press holds its button unless told: long enough for a game that reads the pad every other frame */
export const PRESS_FRAMES = 4;

/** A button or stick push held from a frame on. */
export interface Press {
    frame: number;
    button: PadInput;
    /** frames it is held: the run's usual hold (PRESS_FRAMES) unless given */
    hold?: number;
}

export const isStickPush = (name: string): name is StickPush => STICK_PUSHES.some(s => s === name);
export const isPadInput = (name: string): name is PadInput => PAD_INPUTS.some(b => b === name);
const isButton = (name: PadInput): name is N64Button => N64_BUTTONS.some(b => b === name);

/** The pad in a frame where `held` is held: the buttons, and the stick pushed by any stick push. */
export function heldToPad(held: ReadonlySet<PadInput>): N64Pad {
    const push = (toward: StickPush, away: StickPush) =>
        (held.has(toward) ? STICK_PUSH : 0) - (held.has(away) ? STICK_PUSH : 0);
    return {
        x: push('Stick Right', 'Stick Left'),
        y: push('Stick Up', 'Stick Down'),
        buttons: new Set([...held].filter(isButton)),
    };
}

/** Input lines `frame` through `through` of a movie played with the pad at rest but for planned presses. */
export const quietSchema = z
    .object({ frame: z.number().int().nonnegative(), through: z.number().int().nonnegative() })
    .strict()
    .refine(q => q.through >= q.frame, 'a quiet window ends no earlier than it starts');
export type Quiet = z.infer<typeof quietSchema>;

/** The frames `p` is held: its own hold, or PRESS_FRAMES. */
export const pressHold = (p: Press) => p.hold ?? PRESS_FRAMES;

/** One step's text, and where it was written, for the error that names it. */
interface StepText {
    text: string;
    where: string;
}

/** The frames a `wait` takes. */
function waitFrames(amount: string, step: StepText): number {
    const frames = /^([1-9]\d*)f$/.exec(amount);
    if (frames) return Number(frames[1]);
    const seconds = /^(\d+(?:\.\d+)?)s$/.exec(amount);
    const value = Number(seconds?.[1] ?? NaN) * FPS;
    if (!seconds || value <= 0)
        throw new Error(
            `${step.where}: "${step.text}" isn't a wait (wait <seconds>s or wait <frames>f)`,
        );
    /* 1/60 s steps are exact in decimal seconds only to a rounding error */
    const whole = Math.round(value);
    if (Math.abs(whole - value) > 1e-6)
        throw new Error(
            `${step.where}: "${step.text}" isn't a whole number of frames at ${FPS} fps`,
        );
    return whole;
}

/** The presses a recipe makes, and the frame it ends on. */
export function stepsToPresses(
    steps: readonly StepText[],
    holdFrames: number,
): { presses: Press[]; endFrame: number } {
    const presses: Press[] = [];
    let frame = 0;
    for (const step of steps) {
        const wait = /^wait\s+(\S+)$/.exec(step.text);
        if (wait) {
            frame += waitFrames(wait[1] ?? '', step);
            continue;
        }
        if (!isPadInput(step.text))
            throw new Error(
                `${step.where}: "${step.text}" isn't a step (wait <n>s, wait <n>f, or a press: ${PAD_INPUTS.join(', ')})`,
            );
        presses.push({ frame, button: step.text });
        frame += holdFrames;
    }
    if (presses.length === 0) throw new Error('the recipe presses nothing');
    return { presses, endFrame: frame };
}

/** `--steps "wait 10s, Start, wait 1s, A"`: steps separated by commas. */
export function parseStepsFlag(flag: string): StepText[] {
    return flag
        .split(',')
        .map((text, i) => ({ text: text.trim(), where: `--steps step ${i + 1}` }));
}

/**
 * A recipe file (`verify/<game>-load-save.steps`): a step a line, or several split by commas;
 * `#` starts a comment, and blank lines are skipped. It holds the menu path only, never game data.
 */
export function parseStepsFile(text: string, file: string): StepText[] {
    return text.split(/\r?\n/).flatMap((line, i) => {
        const body = line.replace(/#.*/, '').trim();
        if (body === '') return [];
        return body.split(',').map(t => ({ text: t.trim(), where: `${file}:${i + 1}` }));
    });
}
