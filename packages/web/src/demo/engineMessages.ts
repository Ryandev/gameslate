import { z } from 'zod';

/*
 * What the engine frame tells the page. The engine's wrapper posts its tic rate once a second
 * (the page shows no speed: the first message is the sign the engine runs, DEMO-32);
 * the page takes a message only from its own frame's window and its own origin (DEMO-09), and
 * only this one shape.
 */

const TicsSchema = z.object({
    type: z.literal('gameslate-demo:tics'),
    /** tics the engine ran in the last second: 35 is full speed */
    tics: z.number().int().min(0).max(1000),
});

const FocusSchema = z.object({
    type: z.literal('gameslate-demo:focus'),
    /** whether the engine's frame has the keyboard */
    focused: z.boolean(),
});

const StoppedSchema = z.object({ type: z.literal('gameslate-demo:stopped') });

/** What the page sends the frame (the frame answers only its own parent): start a new game. */
export const START_MESSAGE = { type: 'gameslate-demo:start' } as const;

/** And turn the game's sound on or off (DEMO-33): only this, never a tap on the game. */
export const soundMessage = (on: boolean) => ({ type: 'gameslate-demo:sound', on }) as const;

export interface EngineMessageEvent {
    origin: string;
    source: unknown;
    data: unknown;
}

/** The engine's tics per second when `ev` is its message; `undefined` for anything else. */
export function ticsFromEngine(
    ev: EngineMessageEvent,
    frameWindow: unknown,
    origin: string,
): number | undefined {
    if (ev.origin !== origin || frameWindow === null || ev.source !== frameWindow) return undefined;
    const parsed = TicsSchema.safeParse(ev.data);
    return parsed.success ? parsed.data.tics : undefined;
}

/** Whether the keyboard is on the game when `ev` is the frame's focus message; else `undefined`. */
export function focusFromEngine(
    ev: EngineMessageEvent,
    frameWindow: unknown,
    origin: string,
): boolean | undefined {
    if (ev.origin !== origin || frameWindow === null || ev.source !== frameWindow) return undefined;
    const parsed = FocusSchema.safeParse(ev.data);
    return parsed.success ? parsed.data.focused : undefined;
}

/** Whether `ev` is the frame saying its engine stopped or could not load its game (DEMO-32). Its
 * own words stay in the frame, which shows them. */
export function stoppedFromEngine(
    ev: EngineMessageEvent,
    frameWindow: unknown,
    origin: string,
): boolean {
    if (ev.origin !== origin || frameWindow === null || ev.source !== frameWindow) return false;
    return StoppedSchema.safeParse(ev.data).success;
}
