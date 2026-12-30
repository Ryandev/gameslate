import fs from 'node:fs';
import path from 'node:path';
import { CloseUpSchema, LocalManifestSchema } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import {
    DEMO_CLOSEUP_GAME_DIR,
    DEMO_CLOSEUP_LAYER,
    demoCloseUp,
    demoCloseUpFiles,
} from '../tools/make-demo-closeups.mjs';

const assets: { maps: string[]; imageExt: string } = JSON.parse(
    fs.readFileSync(path.join(DEMO_CLOSEUP_GAME_DIR, 'assets-manifest.json'), 'utf8'),
);
const pngSize = (bytes: Buffer) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];

describe('MAP-620: the demo floor of made-up rooms has close pictures', () => {
    it('MAP-620: its closeUp is one the registry accepts, from 2, with two sizes a room', () => {
        const closeUp = demoCloseUp();
        expect(CloseUpSchema.safeParse(closeUp).success).toBe(true);
        expect(closeUp.from).toBe(2);
        for (const cell of Object.values(closeUp.cells)) {
            expect(cell.images.map(i => i.width)).toEqual([2048, 2560]);
        }
    });

    it('MAP-620: every picture is made at the size the layer says, and the flat one is made too', () => {
        const files = demoCloseUpFiles();
        expect(files.has(`${DEMO_CLOSEUP_LAYER}.png`)).toBe(true);
        for (const cell of Object.values(demoCloseUp().cells))
            for (const image of cell.images)
                expect(pngSize(files.get(`${image.id}.png`) ?? Buffer.alloc(24))).toEqual([
                    image.width,
                    image.height,
                ]);
    });

    it('MAP-620: the build lists all but one room’s pictures, and nothing generated is committed', () => {
        const closeUp = demoCloseUp();
        const unlisted = Object.entries(closeUp.cells)
            .filter(([, cell]) => cell.images.some(i => !assets.maps.includes(i.id)))
            .map(([name]) => name);
        expect(unlisted).toEqual(['hall_unbuilt']);
        expect(assets.maps).toContain(DEMO_CLOSEUP_LAYER);
        const committed = fs.readdirSync(path.join(DEMO_CLOSEUP_GAME_DIR, 'maps'));
        for (const name of demoCloseUpFiles().keys()) expect(committed).not.toContain(name);
    });

    it("MAP-620: the demo game's whole built-maps file is one the app reads (a floor of one landmark made it unreadable)", () => {
        const raw: unknown = JSON.parse(
            fs.readFileSync(path.join(DEMO_CLOSEUP_GAME_DIR, 'manifest.json'), 'utf8'),
        );
        const parsed = LocalManifestSchema.safeParse(raw);
        expect(parsed.error?.issues ?? []).toEqual([]);
        const layers = parsed.data?.locations.woodfall_temple?.map?.layers ?? [];
        expect(layers.map(l => l.id)).toContain(DEMO_CLOSEUP_LAYER);
    });
});
