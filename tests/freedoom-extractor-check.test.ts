import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    EXTRACTOR_TEST,
    REQUIRE_ENV,
    freedoomExtractorCheck,
} from '../tools/freedoom-extractor-check.mjs';
import { checkedFreedomZip } from '../tools/freedoom-wad.mjs';

/*
 * The Doom extractor's check can't be skipped where a pin is made (DEMO-57, #288): a failed fetch
 * fails it, and the test is run with Freedoom's path and told it is required.
 */

describe('the real Doom extractor check of yarn ui:demo', () => {
    it('DEMO-57: a failed fetch of Freedoom fails the check, naming why, and runs no test', async () => {
        let ran = 0;
        const result = await freedoomExtractorCheck(
            '/home/user/repo',
            {},
            {
                fetchWad: () => {
                    return Promise.reject(new Error('offline'));
                },
                run: () => {
                    ran += 1;
                    return { status: 0 };
                },
            },
        );
        expect(result).toEqual({ passed: false, reason: 'Freedoom could not be fetched: offline' });
        expect(ran).toBe(0);
    });

    it('DEMO-57: the test runs with the fetched file and the requirement set; its failure fails the check', async () => {
        const calls: { args: string[]; env: Record<string, string | undefined> }[] = [];
        const result = await freedoomExtractorCheck(
            '/home/user/repo',
            {},
            {
                fetchWad: () => Promise.resolve('/home/user/repo/.cache/freedoom1.wad'),
                run: (
                    _c: string,
                    args: string[],
                    o: { env: Record<string, string | undefined> },
                ) => {
                    calls.push({ args, env: o.env });
                    return { status: 1 };
                },
            },
        );
        expect(calls).toHaveLength(1);
        expect(calls[0]?.args).toContain(EXTRACTOR_TEST);
        expect(calls[0]?.env).toMatchObject({
            GAMESLATE_FREEDOOM1_WAD: '/home/user/repo/.cache/freedoom1.wad',
            [REQUIRE_ENV]: '1',
        });
        expect(result).toMatchObject({ passed: false });
    });

    it('DEMO-57: an archive that is not the pinned release is refused', () => {
        expect(() => checkedFreedomZip(Buffer.from('not freedoom'))).toThrow(/sha256/);
    });

    it('DEMO-57: ui:demo runs the check on a full demo only', () => {
        const src = fs.readFileSync(path.join(import.meta.dirname, '../tools/ui-demo.mjs'), 'utf8');
        expect(src).toMatch(/GAMESLATE_DEMO_GAMES === undefined[\s\S]*freedoomExtractorCheck/);
    });
});
