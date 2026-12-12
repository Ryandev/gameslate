import { N64_BUTTONS, type N64Button, type N64Pad } from './bk2.js';
import { type Press as PadPress, type StepText, padStepsToPresses } from '../common/steps.js';

/*
 * The N64 pad's side of a boot recipe and of presses on a TAS (common/steps.ts has the recipe
 * itself): its buttons, and the stick pushed one way, which some menus read instead of the D-pad.
 */

export {
    FPS,
    PRESS_FRAMES,
    parseStepsFile,
    parseStepsFlag,
    pressHold,
    quietSchema,
    type Quiet,
} from '../common/steps.js';

/* menus that read only the stick (Bomberman Hero's file screen ignores the D-pad) */
export const STICK_PUSHES = ['Stick Up', 'Stick Down', 'Stick Left', 'Stick Right'] as const;
export type StickPush = (typeof STICK_PUSHES)[number];
/** What a press holds: a button, or the stick pushed one way. */
export type PadInput = N64Button | StickPush;
export const PAD_INPUTS: readonly PadInput[] = [...N64_BUTTONS, ...STICK_PUSHES];

/* about as far as a real controller's stick reaches (the console reads -128..127); menus take less */
export const STICK_PUSH = 80;

/** A button or stick push held from a frame on. */
export type Press = PadPress<PadInput>;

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

/** The presses a recipe makes on the N64 pad, and the frame it ends on. */
export function stepsToPresses(
    steps: readonly StepText[],
    holdFrames: number,
): { presses: Press[]; endFrame: number } {
    return padStepsToPresses(steps, holdFrames, { names: PAD_INPUTS, is: isPadInput });
}
