import { z } from 'zod';

/*
 * What the engine frame tells the page. The engine's wrapper posts its tic rate once a second;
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

/** What the page sends the frame (the frame answers only its own parent): start a new game. */
export const START_MESSAGE = { type: 'gameslate-demo:start' } as const;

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

/** Doom runs 35 tics a second; less than this much of that reads as slow to the player. */
export const FULL_SPEED_TICS = 35;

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
