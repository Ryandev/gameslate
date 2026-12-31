import type { PairingView } from '@mabelguide/sdk';
import { placesOf } from './readGroups.js';
import { mayChangeOf } from '../hooks/usePairing.js';
import { usePermissionPlace } from '../hooks/usePermissionPlace.js';
import { usePermissions } from '../hooks/usePermissions.js';
import type { useGamePlace } from '../hooks/useGamePlace.js';
import type { usePluginPlace } from '../hooks/usePluginPlace.js';
import { gameCrumbs } from '../settings/game-crumbs.js';
import { permissionCrumbs } from '../settings/permission-crumbs.js';
import { pluginCrumbs } from '../settings/plugin-crumbs.js';
import { hashOfShareStep, type SettingsPlace, type ShareStep } from '../settings/settings-route.js';
import type { useShareStep } from '../hooks/useShareStep.js';
import type { SettingsPageProps } from './SettingsSections.js';

/* What Settings' pages share beyond their own rows: the later crumbs, a page's heading, and the
 * PC's permissions list as the Permissions page and a game's page read it. */

interface PermissionsHere {
    place: ReturnType<typeof usePermissionPlace>;
    api: ReturnType<typeof usePermissions>;
}

/** The PC's permissions: read while Permissions or a game's page in Games is open, for a paired
 * screen only (the list is paired-only; SETTINGS-397, 481). */
export function useSettingsPermissions(
    place: SettingsPlace,
    openGame: string | null,
    pairing: PairingView | undefined,
): PermissionsHere {
    const at = usePermissionPlace();
    const wanted = place === 'permissions' || (place === 'games' && openGame !== null);
    const api = usePermissions(wanted && mayChangeOf(pairing) === true);
    return { place: at, api };
}

/* the plugin's files and how a yes for one game is sent, for the question Remove leaves (SETTINGS-415) */
export function filesAgainOf(plugins: SettingsPageProps['plugins'], pluginId: string) {
    const files = plugins.data?.plugins.find(p => p.id === pluginId)?.files;
    if (!files) return null;
    return {
        places: placesOf(files),
        home: plugins.data?.home,
        grants: files.grants,
        problem: files.problem,
        agree: (grants: Parameters<typeof plugins.acceptFiles>[1], gameId: string) =>
            plugins.acceptFiles(pluginId, grants, gameId),
    };
}

/* a page under Share, by its name in the crumbs and over it */
const SHARE_STEP_TITLES: Record<ShareStep, string> = { add: 'Add a device', help: 'Help' };

const shareCrumbs = ({ step, go }: ReturnType<typeof useShareStep>) =>
    step === null
        ? []
        : [
              {
                  label: SHARE_STEP_TITLES[step],
                  href: hashOfShareStep(step),
                  onGo: () => go(step),
                  /* on a phone "Share with another device" is the one cut (SETTINGS-582) */
                  keeps: true,
              },
          ];

/* a plugin's own page adds its steps after "Plugins" (SETTINGS-313), a game's after "Games"
 * (SETTINGS-374) or "Permissions" (SETTINGS-392), and a page under Share after
 * "Share with another device" */
export function laterCrumbs(
    place: SettingsPlace,
    here: {
        plugin: ReturnType<typeof usePluginPlace>;
        game: ReturnType<typeof useGamePlace>;
        permissions: PermissionsHere;
        share: ReturnType<typeof useShareStep>;
        data: Parameters<typeof pluginCrumbs>[1];
    },
): ReturnType<typeof pluginCrumbs> {
    const { plugin, game, permissions, data } = here;
    if (place === 'share') return shareCrumbs(here.share);
    if (place === 'games') return gameCrumbs(game.place, data, game.go);
    if (place === 'permissions')
        return permissionCrumbs(
            permissions.place.gameId,
            permissions.api.data,
            permissions.place.go,
        );
    return place === 'plugins' ? pluginCrumbs(plugin.place, data, plugin.go) : [];
}

/* a game's permissions page carries its own title, the game's name (SETTINGS-460), and a plugin's
 * page its own, the plugin's name (SETTINGS-584): "Plugins" is in the breadcrumb, not over it */
export const ownTitled = (place: SettingsPlace, later: readonly unknown[]): boolean =>
    (place === 'permissions' || place === 'plugins') && later.length > 0;

/** A page's heading: its row's title, but a game's page, and a system's, is titled once, by its
 * own name, which is its last crumb (SETTINGS-443), and so is a page under Share. */
export function headingOf(
    place: SettingsPlace,
    later: ReturnType<typeof pluginCrumbs>,
    row: { title: string } | undefined,
): string | undefined {
    if (place === 'tabs') return 'Tabs on this device';
    return place === 'games' || place === 'share' ? (later[0]?.label ?? row?.title) : row?.title;
}
