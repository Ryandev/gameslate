import path from 'node:path';
import { buttonToPressKey, type PressMaps } from './headless-buttons.js';
import type { StepText } from './steps.js';
import { GamePhaseSchema, guard, guardNotNull, type GamePhase } from '@mabelguide/sdk';

/*
 * A boot recipe for a headless run on the gaming PC (`gs-game recipe <name> <file>`): the same
 * file format as the emulator recipes (steps.ts's parseStepsFile: a step a line or split by commas,
 * `#` comments), timed by the clock instead of frames, since a live emulator has no frame count
 * to hand. Written before the run and followed blind; the screenshots it saves are read after
 * (docs/emulator-driving.md, "Headless runs on the gaming PC").
 *
 *   wait 30s | wait 500ms      wait, counted from the end of the step before
 *   wait until in_stage 90s   wait until the reader says the game is in that phase, 90 s at most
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
    | { kind: 'until'; phase: GamePhase; ms: number; where: string }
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
    guard(
        LABEL.test(text),
        `${step.where}: "${step.text}": a label is letters, digits and dashes (it names a file)`,
    );
    return text;
}

function parseUntil({ text, where }: StepText, words: readonly string[]): HeadlessStep {
    const phase = GamePhaseSchema.safeParse(words[2]);
    const ms = durationMs(words[3] ?? '');
    guard(
        phase.success && ms !== null && words.length === 4,
        `${where}: "${text}" isn't a wait for the reader (wait until <phase> <n>s, the longest it may take; a phase is ${GamePhaseSchema.options.join(', ')})`,
    );
    return { kind: 'until', phase: phase.data, ms, where };
}

function parseStep(step: StepText, emulator: string, more: PressMaps): HeadlessStep {
    const words = step.text.split(/\s+/);
    const [first = '', second] = words;
    const where = step.where;
    if (first === 'wait' && second === 'until') return parseUntil(step, words);
    if (first === 'wait') {
        const ms = durationMs(second ?? '');
        guard(
            ms !== null && words.length === 2,
            `${where}: "${step.text}" isn't a wait (wait <n>s or wait <n>ms)`,
        );
        return { kind: 'wait', ms, where };
    }
    if (first === 'shot') {
        guard(words.length === 2, `${where}: "${step.text}" isn't shot <label>`);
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
    guard(parsed.length !== 0, 'the recipe has no steps');
    const labels = parsed.flatMap(s => (s.kind === 'shot' ? [s.label] : []));
    const twice = labels.find((l, i) => labels.indexOf(l) !== i);
    guard(twice === undefined, `the label "${twice}" is used twice`);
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
    /** Follows the game's reader from now on: each call of what it returns gives the phases said
     * since the call before. Not there when the run has no reader's log. */
    phases?: () => () => readonly string[];
}

/** How often a wait for the reader looks at what it said: it says it about twice a second. */
const LOOK_EVERY_MS = 250;

/** Waits until the last thing the reader said since the step began is `phase`. The game may load
 * longer on one run than on another; a press on the clock then lands in the wrong place. */
async function waitForPhase(
    { phase, ms, where }: Extract<HeadlessStep, { kind: 'until' }>,
    actions: RecipeActions,
): Promise<void> {
    guardNotNull(
        actions.phases,
        `${where}: this waits for the reader, and the run was given no reader's log`,
    );
    const said = actions.phases();
    const until = actions.now() + ms;
    while (actions.now() < until) {
        await actions.sleep(Math.min(LOOK_EVERY_MS, until - actions.now()));
        if (said().at(-1) === phase) return;
    }
    throw new Error(`${where}: the reader didn't say ${phase} within ${ms / 1000} s`);
}

/** Runs the steps in order into `outDir`, logging each with the time since the start. */
export async function runHeadlessRecipe(
    steps: readonly HeadlessStep[],
    outDir: string,
    actions: RecipeActions,
): Promise<void> {
    const needsReader = steps.find(s => s.kind === 'until');
    guard(
        !needsReader || actions.phases,
        () =>
            `${needsReader?.where}: this waits for the reader, and the run was given no reader's log`,
    );
    const start = actions.now();
    const at = () => `+${((actions.now() - start) / 1000).toFixed(1)}s`;
    const file = (i: number, name: string) =>
        path.join(outDir, `${String(i + 1).padStart(2, '0')}-${name}`);
    for (const [i, step] of steps.entries()) {
        switch (step.kind) {
            case 'wait':
                await actions.sleep(step.ms);
                break;
            case 'until':
                actions.log(`${at()} wait until ${step.phase}`);
                await waitForPhase(step, actions);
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
