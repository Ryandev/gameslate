import type { ConsentDesk } from '../attach/consent-desk.js';
import type { InstallerOptions } from './install-options.js';

/**
 * How the daemon lets an install keep or forget the player's Allows to read a plugin's games
 * (SETTINGS-906): the two hooks the installer asks, answered by the consent desk. One place, so the
 * daemon's wiring and the test of it are the same lines.
 */
export function buildAllowHooks(
    desk: Pick<ConsentDesk, 'keepBuildAllows' | 'checkAllowsWritable'>,
): Required<Pick<InstallerOptions, 'keepBuildAllows' | 'checkBuildAllows'>> {
    return {
        keepBuildAllows: (id, kept) => desk.keepBuildAllows(id, kept),
        checkBuildAllows: () => desk.checkAllowsWritable(),
    };
}
