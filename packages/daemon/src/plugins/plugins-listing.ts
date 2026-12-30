import type http from 'node:http';
import path from 'node:path';
import type { PluginsResponse } from '@gameslate/sdk';
import { agreedLines } from '../game-folders/agreed-folders.js';
import { blocksSummary, readingEntries } from '../attach/reading-view.js';
import { replyNoStore } from '../http/reply-no-store.js';
import type { Route } from '../http/routes.js';
import type { PluginControl } from './control.js';
import { listedPlaces } from './listed-places.js';
import type { ListingLook, LookAsk } from './listing-look.js';
import { SWITCHES_UNUSABLE } from './settings.js';

/* Where the installer's chosen plugins stand, in one word (PLUGINS-95): any not installed yet whose last
 * try has not failed is on its way; else any left is a failure; none wanted is null. */
function chosenState(wanted: Record<string, { reason: string | null }>): PluginsResponse['chosen'] {
    const left = Object.values(wanted);
    if (left.some(entry => entry.reason === null)) return 'coming';
    return left.length > 0 ? 'failed' : null;
}

/** What the list needs from the disk now: every loaded game's folders and maps, a hidden plugin's
 * folders, and where the folders the player blocked lead. */
export function askOf(control: PluginControl): LookAsk {
    const { plugins, hidden, assets } = control.loadedPlugins();
    const { localAssetsDir, blocks } = control.opts;
    const now = blocks.now();
    return {
        games: [
            ...plugins.flatMap(({ manifest: m }) =>
                m.games.map(game => ({
                    pluginId: m.id,
                    game,
                    offered: assets.has(game.id),
                    maps: {
                        dir: path.join(localAssetsDir, game.id),
                        installed: assets.get(game.id)?.assetCode ?? null,
                    },
                })),
            ),
            ...hidden.flatMap(({ manifest: m }) =>
                m.games.map(game => ({ pluginId: m.id, game, offered: false, maps: null })),
            ),
        ],
        plugins: plugins.map(({ manifest: m, dir }) => ({ id: m.id, dir })),
        blockedFolders: now.kind === 'ok' ? [...now.folders] : [],
    };
}

/** The answer of GET /api/plugins once the disk has been looked at, which holds nothing up
 * (SETTINGS-851): the player's blocks and grants are read after the wait. */
export async function answerListing(
    control: PluginControl,
    isPaired: () => boolean,
): Promise<PluginsResponse> {
    const look = await control.looks.current(() => askOf(control));
    /* no answer yet, or a failed one: asked again, for the cog's next look (FILES-19), which sees
     * the PC's new word by itself */
    /* its failure is its own to log: the list is the same either way */
    if (look.pc.buildFoldersProblem !== null) void control.opts.refreshFolders();
    return pluginsListing(control, { look, paired: isPaired() });
}

/** GET /api/plugins: answered when the look at the disk is there, the daemon free meanwhile. */
export const listingRoute = (
    control: PluginControl,
    isPaired: (req: http.IncomingMessage) => boolean,
): Route => ({
    method: 'GET',
    path: '/api/plugins',
    who: 'paired',
    handle: (req, res) => {
        const pairedThen = isPaired(req);
        /* both ends answer, so there is nothing left to wait for */
        void answerListing(control, () => pairedThen)
            .then(body => {
                /* the page went away meanwhile: nobody to answer, and nothing to ask of its socket */
                if (res.destroyed) return;
                /* a device removed while its list was made gets none of it (PAIRING-69) */
                if (pairedThen && !isPaired(req))
                    return replyNoStore(res, 403, { error: 'this device was removed' });
                replyNoStore(res, 200, body);
            })
            .catch((e: unknown) => {
                /* Reported: the page says it couldn't ask, and its next poll looks again */
                control.opts.log(
                    `[plugins] the list: ${e instanceof Error ? e.message : String(e)}`,
                );
                replyNoStore(res, 500, { error: "GameSlate couldn't list the plugins" });
            });
    },
});

/** The whole answer of GET /api/plugins, from a look at the disk. The player's own records are read
 * once for it. */
export function pluginsListing(
    control: PluginControl,
    at: { look: ListingLook; paired: boolean },
): PluginsResponse {
    const { running } = at.look.pc;
    const made = () => control.opts.fileGrants.onOneRead(() => listingOf(control, at));
    return running ? running.onOneRead(made) : made();
}

function listingOf(
    control: PluginControl,
    at: { look: ListingLook; paired: boolean },
): PluginsResponse {
    const { opts } = control;
    const { look, paired } = at;
    const { pc, checks } = look;
    const loaded = control.loadedPlugins();
    const blocks = opts.blocks.now();
    return {
        plugins: control.listed(look, paired, blocks),
        /* what each `~` stands for, to draw a folder in full: a paired screen's only (FILES-38) */
        ...(paired ? { home: pc.homePath } : {}),
        foldersError: pc.buildFoldersProblem,
        job: control.currentJob(),
        known: opts.install?.installer.knownList() ?? [],
        hidden: loaded.hidden.map(({ manifest: m }) => ({
            id: m.id,
            name: m.name,
            version: m.version,
            files: agreedLines(opts.fileGrants.view(m), m, pc, {
                paired,
                placesOf: listedPlaces({ look, blocks }, { pluginId: m.id, paired }),
            }),
        })),
        refused: loaded.refused,
        chosen: chosenState(opts.install?.installer.wanted() ?? {}),
        installError: opts.install?.installer.damaged ?? null,
        switchesProblem:
            blocks.kind === 'problem' && blocks.reason === SWITCHES_UNUSABLE
                ? SWITCHES_UNUSABLE
                : null,
        blocks: blocksSummary(blocks, loaded, pc, checks),
        reading: readingEntries(opts.reading(), loaded),
    };
}
