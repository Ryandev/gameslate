import type { Waiting } from './ui-check-nav.mjs';

/** A made-up AI's saved settings, as the app keeps them. */
export const SEEDED_AI: string;

/** Answers what the page asks the made-up AI for, so no demo calls out. */
export function answerForSeededAi(page: unknown): Promise<void>;

/** The device with the AI set up and Chat open for what `inChat` does, then without it again. */
export function withChat(
    page: unknown,
    on: {
        game: string;
        expect: (game: string, ok: boolean, message: string) => void;
        waiting?: Waiting;
    },
    inChat: () => Promise<unknown>,
): Promise<void>;
