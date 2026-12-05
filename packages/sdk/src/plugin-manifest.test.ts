import { describe, expect, it } from 'vitest';
import { homeFolderProblem } from './plugin-manifest.js';

/* Review fix: a sandboxed plugin can read every file in a folder it offers and show it in what it
 * builds, so a manifest offering ~/.ssh or GameSlate's own folder would leak them. */
describe('homeFolderProblem', () => {
    it.each([
        '~/Games/ShipOfHarkinan',
        '~/.local/share/Steam/steamapps/common/Ultimate Doom/rerelease',
        '~/.steam/steam/steamapps/common/Ultimate Doom/rerelease',
        '~/.var/app/com.example.Port/data',
    ])('accepts a game folder: %s', folder => {
        expect(homeFolderProblem(folder)).toBeNull();
    });

    it.each([
        ['~/', /starting with ~\//],
        ['/etc', /starting with ~\//],
        ['~/Games/../.ssh', /"\.\."/],
        ['~/.ssh', /hidden/],
        ['~/.config/gameslate', /hidden/],
        ['~/Games/.secret', /hidden/],
        ['~/.local/share/', /hidden/],
        ['~/.var/app/com.example.Port/.ssh', /hidden/],
        ['~/.local/share/gameslate/local-assets', /own folder/],
    ])('refuses %s', (folder, problem) => {
        expect(homeFolderProblem(folder)).toMatch(problem);
    });
});
