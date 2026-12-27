import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';
import { PluginFeatureSchema, type PluginFeature } from '../plugins/settings.js';
import {
    BLOCKS_FILE,
    BLOCKS_UNWRITABLE,
    MAX_BLOCKS,
    errorText,
    loadBlocks,
} from './reading-blocks-file.js';

/*
 * Going back to an older GameSlate (docs/specs/settings.md, SETTINGS-295): the updater keeps the
 * build before, and an older build reads the old files, never `permissions.json`. So a reduction
 * made now (a game blocked, a live switch or maps switched off) is also written into the old files
 * as far as they can say it, and only ever added: nothing is removed, so an older build is never
 * given back what a newer one took away. Only the write function calls this, and only after the
 * store itself has held, so the migration (which reads the old files only until the store exists)
 * never reads what is mirrored here.
 */

const PLUGINS_FILE = 'plugins.json';
const OffSchema = z.object({
    off: z.record(z.string(), z.array(PluginFeatureSchema)).default({}),
});
const PLUGINS_DAMAGED =
    'plugins.json is damaged, so an older GameSlate already reads it as all off';
export const PLUGINS_UNWRITABLE = "Can't save the old switches an older GameSlate reads";

/** What the write function asks of the old files. Each returns why it couldn't, or null. */
export interface LegacyMirror {
    /** the game is added to the old block list */
    blockGame(gameId: string): string | null;
    /** the plugin's `feature` is added to the old `off` list */
    switchOff(pluginId: string, feature: PluginFeature): string | null;
}

export class LegacyFiles implements LegacyMirror {
    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {}

    blockGame(gameId: string): string | null {
        const file = path.join(this.configDir, BLOCKS_FILE);
        const loaded = loadBlocks(file);
        if (loaded.kind === 'problem') return loaded.reason;
        const { games } = loaded.blocks;
        if (games.includes(gameId)) return null;
        if (games.length >= MAX_BLOCKS) return `at most ${MAX_BLOCKS} blocks are kept`;
        const next = { ...loaded.blocks, games: [...games, gameId] };
        return this.write(file, next, BLOCKS_UNWRITABLE);
    }

    switchOff(pluginId: string, feature: PluginFeature): string | null {
        const file = path.join(this.configDir, PLUGINS_FILE);
        const off = this.offOf(file);
        if (off === 'damaged') {
            this.log(`${PLUGINS_DAMAGED} (${file}); it is left as it is`);
            return null;
        }
        /* an own entry only: a plugin id may be `constructor`, which every object has (#546 finding 9) */
        const features = (Object.hasOwn(off, pluginId) ? off[pluginId] : undefined) ?? [];
        if (features.includes(feature)) return null;
        return this.write(
            file,
            { off: { ...off, [pluginId]: [...features, feature] } },
            PLUGINS_UNWRITABLE,
        );
    }

    /* what the old file says is off. Only an absent file says nothing is. A damaged one is `damaged`
     * and is never rewritten: an older build reads it as everything off (SETTINGS-177), and writing
     * one entry over it would turn every other plugin on there (SETTINGS-295). */
    private offOf(file: string): Record<string, PluginFeature[]> | 'damaged' {
        let text: string;
        try {
            text = fs.readFileSync(file, 'utf8');
        } catch (e) {
            /* Recovered: no plugins.json is the first run, nothing switched off; any other failure
             * to read it is as damaged as one that doesn't parse */
            return e instanceof Error && 'code' in e && e.code === 'ENOENT' ? {} : 'damaged';
        }
        try {
            const parsed = OffSchema.safeParse(JSON.parse(text));
            if (parsed.success) return parsed.data.off;
        } catch (e) {
            /* Recovered: a file that doesn't parse is `damaged`, left alone (above) */
            void e;
        }
        return 'damaged';
    }

    private write(file: string, content: object, unwritable: string): string | null {
        try {
            /* whole or not at all, like the files of the store */
            writePrivateFileOrThrow(
                this.configDir,
                `${file}.tmp`,
                `${JSON.stringify(content, null, 2)}\n`,
            );
            fs.renameSync(`${file}.tmp`, file);
        } catch (e) {
            /* Reported: the reason is returned and the change put back, so nothing is shown as kept */
            this.log(`${unwritable} (${file}: ${errorText(e)})`);
            return unwritable;
        }
        return null;
    }
}
