import path from 'node:path';
import { buttonToPressKey, type PressMaps } from './headless-buttons.js';
import type { StepText } from './steps.js';

/*
 * A boot recipe for a headless run on the gaming PC (`gs-game recipe <name> <file>`): the same
 * file format as the emulator recipes (steps.ts's parseStepsFile: a step a line or split by commas,
 * `#` comments), timed by the clock instead of frames, since a live emulator has no frame count
 * to hand. Written before the run and followed blind; the screenshots it saves are read after
 * (docs/emulator-driving.md, "Headless runs on the gaming PC").
 *
 *   wait 30s | wait 500ms      wait, counted from the end of the step before
 *   Cross | Cross 0.5s         press a console button (headless-buttons.ts), held 150 ms unless given
 *   shot title                 a screenshot, saved as <nn>-title.png in the run folder
 *
 * No RAM dump step: under Yama's ptrace_scope=1 only the launch wrapper, the emulator's ancestor,
 * may read its memory, so a dump would need a second way into the wrapper. Read memory through
 * the daemon while the recipe holds the game still (a long `wait`).
 */

/** How long a press holds its button unless the step says: a few frames of a 30 fps game. */
export const DEFAULT_HOLD_MS = 150;

export type HeadlessStep =
    | { kind: 'wait'; ms: number; where: string }
    | { kind: 'press'; button: string; key: string; holdMs: number; where: string }
    | { kind: 'shot'; label: string; where: string };

/* `30s`, `0.5s`, `500ms`: a positive whole number of milliseconds, or null */
function durationMs(text: string): number | null {
    const m = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(text);
    if (!m) return null;
    const exact = Number(m[1]) * (m[2] === 's' ? 1000 : 1);
    /* decimal seconds aren't exact in binary (1.1 * 1000 is 1100.0000000000002) */
    const ms = Math.round(exact);
    return Math.abs(ms - exact) < 1e-6 && ms > 0 ? ms : null;
}

const LABEL = /^[a-z0-9][a-z0-9-]*$/i;

function label(text: string, step: StepText): string {
    if (!LABEL.test(text))
        throw new Error(
            `${step.where}: "${step.text}": a label is letters, digits and dashes (it names a file)`,
        );
    return text;
}

function parseStep(step: StepText, emulator: string, more: PressMaps): HeadlessStep {
    const words = step.text.split(/\s+/);
    const [first = '', second] = words;
    const where = step.where;
    if (first === 'wait') {
        const ms = durationMs(second ?? '');
        if (ms === null || words.length !== 2)
            throw new Error(`${where}: "${step.text}" isn't a wait (wait <n>s or wait <n>ms)`);
        return { kind: 'wait', ms, where };
    }
    if (first === 'shot') {
        if (words.length !== 2) throw new Error(`${where}: "${step.text}" isn't shot <label>`);
        return { kind: 'shot', label: label(second ?? '', step), where };
    }
    /* a press: the button's name may have spaces (`PS Button`), a hold time ends it */
    const last = words[words.length - 1] ?? '';
    const hold = words.length > 1 ? durationMs(last) : null;
    const button = (hold === null ? words : words.slice(0, -1)).join(' ');
    let key: string;
    try {
        key = buttonToPressKey(emulator, button, more);
    } catch (e) {
        throw new Error(
            `${where}: "${step.text}" isn't a step (wait, shot, or a button): ${String(e instanceof Error ? e.message : e)}`,
        );
    }
    return { kind: 'press', button, key, holdMs: hold ?? DEFAULT_HOLD_MS, where };
}

/** A recipe's steps for `emulator`, every one checked before the run starts; `more` holds the
 * consoles' own button maps (`PressMaps`). */
export function parseHeadlessRecipe(
    steps: readonly StepText[],
    emulator: string,
    more: PressMaps,
): HeadlessStep[] {
    const parsed = steps.map(s => parseStep(s, emulator, more));
    if (parsed.length === 0) throw new Error('the recipe has no steps');
    const labels = parsed.flatMap(s => (s.kind === 'shot' ? [s.label] : []));
    const twice = labels.find((l, i) => labels.indexOf(l) !== i);
    if (twice !== undefined) throw new Error(`the label "${twice}" is used twice`);
    return parsed;
}

/** What a run does to the world; tests pass fakes, gs-game the PC's. */
export interface RecipeActions {
    press(key: string, holdMs: number): Promise<void>;
    shot(file: string): Promise<void>;
    sleep(ms: number): Promise<void>;
    /** milliseconds on the monotonic clock (`monotonicMs`) */
    now(): number;
    log(line: string): void;
}

/** Runs the steps in order into `outDir`, logging each with the time since the start. */
export async function runHeadlessRecipe(
    steps: readonly HeadlessStep[],
    outDir: string,
    actions: RecipeActions,
): Promise<void> {
    const start = actions.now();
    const at = () => `+${((actions.now() - start) / 1000).toFixed(1)}s`;
    const file = (i: number, name: string) =>
        path.join(outDir, `${String(i + 1).padStart(2, '0')}-${name}`);
    for (const [i, step] of steps.entries()) {
        switch (step.kind) {
            case 'wait':
                await actions.sleep(step.ms);
                break;
            case 'press':
                actions.log(`${at()} press ${step.button} (${step.holdMs} ms)`);
                await actions.press(step.key, step.holdMs);
                break;
            case 'shot': {
                const out = file(i, `${step.label}.png`);
                actions.log(`${at()} shot ${path.basename(out)}`);
                await actions.shot(out);
                break;
            }
        }
    }
    actions.log(`${at()} done`);
}
