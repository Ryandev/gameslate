import { describe, expect, it } from 'vitest';
import { FoundFolderSchema } from './plugins-api-schema.js';

describe('the folder the PC found a game running from', () => {
    it("FIRSTRUN-90: an older daemon's answer without lines still reads, with none", () => {
        expect(FoundFolderSchema.parse({ id: 'f1', folder: '~/Apps/doom' })).toEqual({
            id: 'f1',
            folder: '~/Apps/doom',
            lines: [],
            places: [],
            asked: [],
        });
    });
});
