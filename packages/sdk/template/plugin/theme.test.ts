import { themeProblems, themesTooClose } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * Every game's look, as the app draws it (`docs/game-skins.md` (in the core repo), the UI
 * checklist): text at 4.5:1 or better on what it sits on, a dark base, an accent that isn't the
 * done green, and every two games at least a mean CIELAB ΔE of 12 apart. Why: in mabelguide-n64
 * nine games first failed the page lettering, Body Harvest and Star Fox 64 were 8.4 apart, and
 * Star Fox's green accent made a selected tab read as done (2026-12-10, 11).
 */
describe('themes', () => {
    it('gives every game a theme', () => {
        expect(plugin.packs.filter(p => p.theme === undefined).map(p => p.id)).toEqual([]);
    });

    it.each(plugin.packs.map(p => [p.id, p] as const))(
        '%s reads on a dark base, in no done green',
        (_, pack) => {
            expect(themeProblems(pack.theme ?? {})).toEqual([]);
        },
    );

    it('keeps every two games apart', () => {
        const themes = plugin.packs.map(p => ({ id: p.id, theme: p.theme ?? {} }));
        expect(themesTooClose(themes)).toEqual([]);
    });
});
