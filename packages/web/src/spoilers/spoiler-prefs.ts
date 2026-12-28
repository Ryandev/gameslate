import { DEFAULT_SPOILER_LEVEL, SpoilerLevelSchema, type SpoilerLevel } from '@gameslate/sdk';
import { z } from 'zod';

/*
 * The spoiler level and the player's reveals, per game on this device (docs/specs/spoilers.md).
 * A device that saved the old switches starts at the nearest level (SPOILERS-04).
 */

export const SPOILERS_KEY = 'gameslate.spoilers';

const GameSpoilersSchema = z
    .object({
        level: SpoilerLevelSchema,
        /** what the player pressed Reveal on (`spoilerKey`) */
        reveals: z.array(z.string()),
    })
    .strict();

export const SpoilerPrefsSchema = z
    .object({
        /** the level a game starts at on this device until one is chosen for it */
        startLevel: SpoilerLevelSchema,
        /** a game here has been asked (SPOILERS-03) */
        games: z.record(z.string(), GameSpoilersSchema),
    })
    .strict();
export type SpoilerPrefs = z.infer<typeof SpoilerPrefsSchema>;

/* the old switches, read once, as saved: any other shape counts as not saved */
const OldSwitch = z.object({ hideNotFound: z.boolean() }).partial().passthrough().catch({});
const OldMissionsSwitch = z
    .object({ hideNotReached: z.boolean() })
    .partial()
    .passthrough()
    .catch({});

/**
 * The nearest level to what the old switches drew (SPOILERS-04): either one on hid names, as
 * level 2 does; both saved off (the pages then showed everything) is level 3. One saved off alone
 * is no choice: saving any other Items option wrote `hideNotFound: false`. Otherwise the default.
 */
export function levelFromOldSwitches(inventory: unknown, missions: unknown): SpoilerLevel {
    const notFound = OldSwitch.parse(inventory ?? {}).hideNotFound;
    const notReached = OldMissionsSwitch.parse(missions ?? {}).hideNotReached;
    if (notFound === true || notReached === true) return 'left';
    if (notFound === false && notReached === false) return 'all';
    return DEFAULT_SPOILER_LEVEL;
}

/**
 * The saved spoiler settings, or, when none are saved (a device from before them, or one whose
 * saved value no longer reads), a start from the old switches. These are this device's own
 * preferences: what a new device starts with is the same value.
 */
export function spoilerPrefsFromSaved(
    saved: unknown,
    oldInventory: unknown,
    oldMissions: unknown,
): SpoilerPrefs {
    const parsed = SpoilerPrefsSchema.safeParse(saved);
    if (parsed.success) return parsed.data;
    return { startLevel: levelFromOldSwitches(oldInventory, oldMissions), games: {} };
}

/** The level a game is drawn at here (SPOILERS-02). */
export function levelFor(prefs: SpoilerPrefs, gameId: string): SpoilerLevel {
    return prefs.games[gameId]?.level ?? prefs.startLevel;
}

/** Whether this device has asked about a game yet (SPOILERS-03). */
export function wasAsked(prefs: SpoilerPrefs, gameId: string): boolean {
    return gameId in prefs.games;
}

/** The game to ask about before its pages (SPOILERS-03): once per game on this device, once its
 * pack has loaded (so the question can name it); null when there's nothing to ask. */
export function gameToAskAbout(
    prefs: SpoilerPrefs,
    gameId: string | null,
    packLoaded: boolean,
): string | null {
    return gameId !== null && packLoaded && !wasAsked(prefs, gameId) ? gameId : null;
}

/** no reveals: one list, so a memo keyed on it holds */
export const NO_REVEALS: readonly string[] = [];

export function revealsFor(prefs: SpoilerPrefs, gameId: string): readonly string[] {
    return prefs.games[gameId]?.reveals ?? NO_REVEALS;
}

const gameOf = (prefs: SpoilerPrefs, gameId: string) =>
    prefs.games[gameId] ?? { level: prefs.startLevel, reveals: [] };

export function withLevel(prefs: SpoilerPrefs, gameId: string, level: SpoilerLevel): SpoilerPrefs {
    return { ...prefs, games: { ...prefs.games, [gameId]: { ...gameOf(prefs, gameId), level } } };
}

export function withReveal(prefs: SpoilerPrefs, gameId: string, key: string): SpoilerPrefs {
    const game = gameOf(prefs, gameId);
    if (game.reveals.includes(key)) return prefs;
    return {
        ...prefs,
        games: { ...prefs.games, [gameId]: { ...game, reveals: [...game.reveals, key] } },
    };
}

/** The level a game starts at on this device until one is chosen for it (SETTINGS-661); games
 * already chosen for keep their own (SETTINGS-662). */
export function withStartLevel(prefs: SpoilerPrefs, level: SpoilerLevel): SpoilerPrefs {
    return { ...prefs, startLevel: level };
}

/** "Hide revealed again" (SPOILERS-14). */
export function withoutReveals(prefs: SpoilerPrefs, gameId: string): SpoilerPrefs {
    return {
        ...prefs,
        games: { ...prefs.games, [gameId]: { ...gameOf(prefs, gameId), reveals: [] } },
    };
}
