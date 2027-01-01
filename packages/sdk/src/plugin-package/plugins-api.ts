import { DISC_REGION_WORDS } from './disc-regions.js';
import type { DiscStatus, PluginView } from './plugins-api-schema.js';

export type PluginFeature = keyof PluginView['features'];

function noDiscMessage(folders: readonly string[]): string {
    return folders.length > 0
        ? `Mabel didn't find a game disc. Put your disc's files in ${folders.join(', or ')}, and it finds it by itself.`
        : 'Mabel has no game folder to look for a disc in: no loaded plugin names one it may read.';
}

/* the disc forms the game's own input declares, as the player is told (DISC-23) */
function readFormsSentence(reads: readonly string[]): string {
    const last = reads.at(-1);
    if (last === undefined) return '';
    const head = reads.slice(0, -1);
    const list = head.length > 0 ? `${head.join(', ')} and ${last}` : last;
    return ` Mabel reads ${list} files.`;
}

function notReadMessages(status: Extract<DiscStatus, { kind: 'none' }>): string[] {
    return [
        ...status.otherForms.map(
            f => `${f.file}: this is a ${f.form}.${readFormsSentence(f.reads)}`,
        ),
        ...status.otherRegions.map(
            r =>
                `${r.file}: this is the ${DISC_REGION_WORDS[r.region]} disc. Mabel reads the ${DISC_REGION_WORDS[r.reads]} one.`,
        ),
        ...(status.otherVersions.length > 0
            ? [
                  `It found ${status.otherVersions.join(', ')}: a version of the game its plugin doesn't read yet.`,
              ]
            : []),
        ...(status.unreadable.length > 0
            ? [`It couldn't read ${status.unreadable.join(', ')}: Mabel.log says why.`]
            : []),
        ...(status.notNamed > 0 ? [`And ${status.notNamed} more it didn't use.`] : []),
    ];
}

/** The disc's status in the player's words, for Settings and the screens' notice. */
export function discMessage(status: DiscStatus): string {
    switch (status.kind) {
        case 'found':
            return `Game disc: ${status.game} (${status.file} in ${status.folder})`;
        case 'named':
            return status.there
                ? `Game disc: ${status.file} (named by ${status.setting})`
                : `${status.setting} names ${status.file}, which isn't there: Mabel reads no disc.`;
        case 'none':
            return [noDiscMessage(status.folders), ...notReadMessages(status)].join(' ');
        case 'several':
            return `Mabel found more than one game disc: ${status.files.join(', ')}. Keep one in the game folders.`;
        case 'cant-tell':
            return status.reason;
    }
}
