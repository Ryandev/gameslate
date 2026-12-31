import { describe, expect, it } from 'vitest';
import { isEmulatorExecutable } from '../os/windows/windows-memory.js';
import { PLATFORMS } from './platform.js';

/* What each console says about the systems it is read on (SETTINGS-887, 888). */

describe('the consoles say their build-id form and where they are read (SETTINGS-887, 888)', () => {
    it('every console names the form of its build ids', () => {
        expect(PLATFORMS.filter(p => p.buildIdForm === undefined).map(p => p.id)).toEqual([]);
    });

    it('one real id of each console fits its own form and no other console', () => {
        const ids: Record<string, string> = {
            n64: 'CZLE.2',
            psx: 'SLUS-01041.3d7086f2',
            ps3: 'BLES00932.01.00',
            gamecube: 'GZLE01.00',
            dreamcast: 'MK-51000.V1.005',
            xbox360: '53450812.77A0CF1B',
            snes: 'SNES-THE-LEGEND-OF-ZELDA.AF0D.v0',
        };
        expect(PLATFORMS.map(p => p.id).sort()).toEqual(Object.keys(ids).sort());
        for (const [id, buildId] of Object.entries(ids)) {
            const fits = PLATFORMS.filter(p => p.buildIdForm?.test(buildId) === true);
            expect(
                fits.map(p => p.id),
                buildId,
            ).toEqual([id]);
        }
    });

    it('a console says it is read on Windows only with an emulator Windows opens', () => {
        const refused = PLATFORMS.flatMap(p =>
            (p.windowsEmulators ?? [])
                .filter(name => !isEmulatorExecutable(name))
                .map(name => `${p.id}: ${name}`),
        );
        expect(refused).toEqual([]);
    });

    it('the PlayStation is the console read on Windows, and no other is claimed yet', () => {
        const onWindows = PLATFORMS.filter(p => (p.windowsEmulators ?? []).length > 0);
        expect(onWindows.map(p => p.id)).toEqual(['psx']);
    });
});
