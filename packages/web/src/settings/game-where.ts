import type { PluginView } from '@mabelguide/sdk';

/*
 * Where a PC game works, in plain words (SETTINGS-833): the one place the words are, drawn on the game's
 * page in Settings → Games. The PC says where from the manifest's builds and the core's Windows list
 * (`where`); the words never come from a plugin.
 */

type Where = NonNullable<PluginView['games'][number]['where']>[number];

const WORDS: Record<Where, string> = {
    linux: 'the Linux version',
    proton: 'the Windows version on Linux, through Proton',
    windows: 'the Windows version on Windows',
};

/** "Works with: …" for a game the PC gave a `where`, null for one with none. */
export function worksWithLine(where: readonly Where[] | undefined): string | null {
    if (where === undefined || where.length === 0) return null;
    return `Works with: ${where.map(w => WORDS[w]).join('; ')}.`;
}
