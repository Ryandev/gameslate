import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { sizeCap } from '../packages/sdk/src/host/testing/size-cap.js';

/* the name as the installed Stryker writes it, so an update that changes it fails here and not at night */
async function strykerMark() {
    const ofCore = createRequire(
        createRequire(import.meta.url).resolve('@stryker-mutator/core/package.json'),
    );
    const api: unknown = await import(
        pathToFileURL(ofCore.resolve('@stryker-mutator/api/core')).href
    );
    const shape = z.object({ INSTRUMENTER_CONSTANTS: z.object({ NAMESPACE: z.string().min(1) }) });
    return shape.parse(api).INSTRUMENTER_CONSTANTS.NAMESPACE;
}

describe('the size a built file may have', () => {
    it('MUTATION-13: is measured on what we wrote, and only Stryker’s own code lifts it', async () => {
        const mark = await strykerMark();
        expect(sizeCap('(()=>{var pack={id:"stryker"}})();', 40_000)).toBe(40_000);
        expect(sizeCap(`var ns=g.${mark}||(g.${mark}={});`, 40_000)).toBe(Infinity);
    });
});
