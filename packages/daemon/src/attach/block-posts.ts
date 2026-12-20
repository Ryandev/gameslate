import { z } from 'zod';

/* The routes that block and allow (SETTINGS-73, 76); who may post them is route-levels.test.ts. */

const BlockGameSchema = z.object({ gameId: z.string(), blocked: z.boolean() });
const BlockFolderSchema = z.object({ folder: z.string(), blocked: z.boolean() });

/** The POST handlers: each answers a reason it wasn't kept, or null. */
export function blockPosts(control: {
    setGameBlocked(gameId: string, blocked: boolean): string | null;
    setFolderBlocked(folder: string, blocked: boolean): string | null;
}): Record<string, (body: unknown) => string | null> {
    return {
        '/api/plugins/block-game': body => {
            const r = BlockGameSchema.parse(body);
            return control.setGameBlocked(r.gameId, r.blocked);
        },
        '/api/plugins/block-folder': body => {
            const r = BlockFolderSchema.parse(body);
            return control.setFolderBlocked(r.folder, r.blocked);
        },
    };
}
