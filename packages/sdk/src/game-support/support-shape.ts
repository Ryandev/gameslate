/*
 * The shape of a game's support record, once, with the type of each feature flag left to the
 * caller: `z.boolean()` is the README YAML's (`GameSupportSchema`, what the code check compares),
 * the three-word `Feature` is `support.json`'s (`support-file.ts`). One shape, so the two can't
 * drift apart.
 */

export const SUPPORT_VERIFICATIONS = [
    'live_played',
    'live_route',
    'tas_verified',
    /* runs of memory-card saves shared online (memory-offsets.md, "What each verification
     * label means"): the GameCube's and the PS3's route, sdk 0.5.9 */
    'shared_save',
    'attract_only',
    'unit_only',
] as const;
