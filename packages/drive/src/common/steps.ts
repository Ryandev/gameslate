import { z } from 'zod';

/*
 * A boot recipe (`--steps`, `--steps-file`): the menu path from power-on to a loaded save, written
 * in advance and followed blind, as "wait 10s, Start, wait 1s, C Down, wait 1s, A". Nobody watches
 * the screen while it runs; the snapshots are read afterwards to check it landed
 * (docs/emulator-driving.md). The buttons a step may name are its console's pad's (each console's
 * folder passes its own).
 *
 * Steps run one after another from frame 0. A button is held `holdFrames` frames, and the next
 * step starts when the hold ends, so `A, wait 1s, B` presses B 60 frames after A is let go. A
 * wait is seconds (`10s`, `0.5s`, at 60 fps, a whole number of frames) or frames (`600f`).
 */

export const FPS = 60;

/* frames a press holds its button unless told: long enough for a game that reads the pad every other frame */
export const PRESS_FRAMES = 4;

/** A button (or stick push) of a console's pad held from a frame on. */
export interface Press<B extends string = string> {
    frame: number;
    button: B;
    /** frames it is held: the run's usual hold (PRESS_FRAMES) unless given */
    hold?: number;
}

/** What a press may hold on a console's pad: its names, and the guard that checks one. */
export interface PadButtons<B extends string> {
    names: readonly B[];
    is: (name: string) => name is B;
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
export interface StepText {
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

/** The presses a recipe makes on `pad`, and the frame it ends on. */
export function padStepsToPresses<B extends string>(
    steps: readonly StepText[],
    holdFrames: number,
    pad: PadButtons<B>,
): { presses: Press<B>[]; endFrame: number } {
    const presses: Press<B>[] = [];
    let frame = 0;
    for (const step of steps) {
        const wait = /^wait\s+(\S+)$/.exec(step.text);
        if (wait) {
            frame += waitFrames(wait[1] ?? '', step);
            continue;
        }
        if (!pad.is(step.text))
            throw new Error(
                `${step.where}: "${step.text}" isn't a step (wait <n>s, wait <n>f, or a press: ${pad.names.join(', ')})`,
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
