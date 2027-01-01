import { guard } from '../guard.js';
import { buildPin } from './manifest.js';
import type { BuildPin } from './manifest.js';
import type { GameBuild, PluginManifest } from './manifest-schema.js';
import type { PluginPermission } from './permissions-schema.js';

/** What the core knows that the manifest doesn't say. */
export interface PermissionContext {
    /** whether this PC is Windows, where a game is found running and an emulator's is never
     * launched through Mabel (SETTINGS-173); absent, it is not */
    windows?: () => boolean;
}

export function pluginPermissions(
    manifest: PluginManifest,
    context: PermissionContext = {},
): PluginPermission[] {
    const memory = manifest.games.flatMap(g => memoryPermissions(g, context));
    /* the files asset code reads are the player's own record (FILES-07, plugin-file-grants.ts),
     * not permissions kept with an install */
    /* keyed by URL and hash: pointing a download at other bytes asks again */
    const downloads = new Map(
        manifest.games.flatMap(g =>
            g.downloads.map(d => [
                `download:${d.url}#${d.sha256}`,
                `Downloads ${downloadPlace(d.url)} to build maps`,
            ]),
        ),
    );
    return [...memory, ...[...downloads].map(([key, label]) => ({ key, label }))];
}

const BUILD_ID_SHOWN = 8;

/* One per build, keyed by its id, name and pin: matching another process, calling a build by
 * another name, pinning another image or changing a build's kind asks again. The label says what
 * kind of build it is (SETTINGS-48).
 * Every game read lists its builds (SETTINGS-47): one that lists none is read by none of its
 * plugin's code, so it asks for nothing. */
function memoryPermissions(
    game: PluginManifest['games'][number],
    context: PermissionContext,
): PluginPermission[] {
    return (game.builds ?? []).map(b => {
        const pin = buildPin(b);
        return {
            key: `memory:${game.id}:${b.id}#${b.name}${pinKey(pin)}`,
            label: `${memoryLabel(game.title, b, pin)}, ${when(b, pin, context)}`,
        };
    });
}

/* How a build gets read, said by this PC's own system (SETTINGS-173): on Windows a program named
 * *.exe is found running, and an emulator's game is never launched through Mabel; anywhere else
 * (a .exe under Proton included) everything is launched through Mabel. */
function when(b: GameBuild, pin: BuildPin, context: PermissionContext): string {
    const launched = 'when you launch it through Mabel';
    if (context.windows?.() !== true) return launched;
    if (pin.kind === 'image') return 'when it runs in an emulator';
    return /\.exe$/i.test(b.name) ? 'when you start it, and Mabel asks' : launched;
}

function pinKey(pin: BuildPin): string {
    switch (pin.kind) {
        case 'program':
            return pin.gameCodeSha1 ? `@program:${pin.gameCodeSha1.join(',')}` : '@program';
        case 'image':
            /* sorted: the same images in another order are not more to read */
            return `@image:${[...pin.sha1s].sort().join(',')}`;
    }
}

function memoryLabel(title: string, b: GameBuild, pin: BuildPin): string {
    switch (pin.kind) {
        case 'program': {
            const code = (pin.gameCodeSha1 ?? []).map(shortBuildId).join(', ');
            return `Read the memory of ${b.name} (${title}, build ${shortBuildId(b.id)}${code ? `, game code ${code}` : ''})`;
        }
        case 'image':
            return `Read ${title} running in an emulator (${b.name}, ${b.id}, sha1 ${imageSha1sShown(pin.sha1s)})`;
    }
}

/* each sha1 cut as one always was, up to three, then how many more: a swap of one reads differently
 * (SETTINGS-829) */
const SHA1S_NAMED = 3;
function imageSha1sShown(sha1s: readonly string[]): string {
    guard(sha1s.length > 0, 'an image build lists no sha1');
    const named = sha1s.slice(0, SHA1S_NAMED).map(shortBuildId).join(', ');
    return sha1s.length > SHA1S_NAMED ? `${named} and ${sha1s.length - SHA1S_NAMED} more` : named;
}

function shortBuildId(id: string): string {
    return id.length > BUILD_ID_SHOWN ? `${id.slice(0, BUILD_ID_SHOWN)}…` : id;
}

/* host and path, as the player reads a link ("example.com/a/b.tar.gz") */
function downloadPlace(url: string): string {
    const u = new URL(url);
    return `${u.host}${u.pathname}${u.search}`;
}

/** The permissions `next` asks for that `current` didn't have. */
export function addedPermissions(
    current: readonly PluginPermission[],
    next: readonly PluginPermission[],
): PluginPermission[] {
    const had = new Set(current.map(p => p.key));
    return next.filter(p => !had.has(p.key));
}
