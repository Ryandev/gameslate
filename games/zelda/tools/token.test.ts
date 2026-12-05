import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InputFile } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { modelTriangles } from './display-list.js';
import { actorModel } from './model.js';
import { ZeldaResources } from './resources.js';
import { renderToken } from './token.js';

/*
 * An actor token against the Python renderer's. token-test.zip is a synthetic object (no game
 * data): a textured quad tilted in depth and a flat-coloured triangle, as display lists, vertices
 * and a texture; token-test.json is what render_actor_token_task drew from it. On the real
 * archives every OoT token matched the PC's Python output pixel for pixel (90 of 90).
 */

const fixtures = path.join(__dirname, '../fixtures');
const zip = fs.readFileSync(path.join(fixtures, 'token-test.zip'));
const expected = JSON.parse(fs.readFileSync(path.join(fixtures, 'token-test.json'), 'utf8')) as {
    visiblePixels: number;
    sha256: string;
};
const archive: InputFile = {
    name: 'oot.o2r',
    size: zip.length,
    read: (offset, length) => new Uint8Array(zip.subarray(offset, offset + length)),
};

describe('renderToken', () => {
    it('draws the synthetic object exactly as the Python renderer does', () => {
        const res = ZeldaResources.open([archive], 'oot', archive);
        const model = actorModel(res.base, 'object_test', null, 'oot');
        if (!model) throw new Error('no model');
        expect(model.calls.map(c => c.dl)).toEqual([
            'objects/object_test/gQuadDL',
            'objects/object_test/gTriDL',
        ]);
        const token = renderToken(res, modelTriangles(res, model));
        if (!token) throw new Error('nothing drawn');
        const px = token.pixels.slice();
        let visible = 0;
        for (let i = 0; i < px.length; i += 4) {
            if (px[i + 3] === 0) px.fill(0, i, i + 3);
            else visible++;
        }
        expect(visible).toBe(expected.visiblePixels);
        expect(createHash('sha256').update(px).digest('hex')).toBe(expected.sha256);
    });

    it('draws nothing for an object the archive lacks', () => {
        const res = ZeldaResources.open([archive], 'oot', archive);
        expect(actorModel(res.base, 'object_none', null, 'oot')).toBeNull();
    });
});
