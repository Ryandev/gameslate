import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    EXTRACTOR_FILTER,
    EXTRACTOR_TEST,
    REQUIRE_ENV,
    freedoomExtractorCheck,
    gateDemo,
} from '../tools/freedoom-extractor-check.mjs';
import type { ExtractorCheckResult } from '../tools/freedoom-extractor-check.mjs';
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
        /* the whole call, so the run stays behind the wait with vitest as its child: that a child
         * of a holder neither waits nor holds is wait-for-quiet's own tests' to prove */
        expect(calls[0]?.args).toEqual([
            expect.stringMatching(/wait-for-quiet\.mjs$/),
            '--',
            'yarn',
            'vitest',
            'run',
            EXTRACTOR_TEST,
            '-t',
            EXTRACTOR_FILTER,
        ]);
        expect(calls[0]?.env).toMatchObject({
            GAMESLATE_FREEDOOM1_WAD: '/home/user/repo/.cache/freedoom1.wad',
            [REQUIRE_ENV]: '1',
        });
        expect(result).toMatchObject({ passed: false });
    });

    it('DEMO-57: an archive that is not the pinned release is refused', () => {
        expect(() => checkedFreedomZip(Buffer.from('not freedoom'))).toThrow(/sha256/);
    });

    it('DEMO-57: the test run takes DEMO-07, DEMO-51 (the whole run has no failed map) and DEMO-57', async () => {
        const calls: string[][] = [];
        await freedoomExtractorCheck(
            '/home/user/repo',
            {},
            {
                fetchWad: () => Promise.resolve('/home/user/repo/w.wad'),
                run: (_c: string, args: string[]) => {
                    calls.push(args);
                    return { status: 0 };
                },
            },
        );
        expect(EXTRACTOR_FILTER).toBe('DEMO-07|DEMO-51|DEMO-57');
        expect(calls[0]).toContain(EXTRACTOR_FILTER);
    });

    describe('the gate of yarn ui:demo', () => {
        const gate = async (
            env: Record<string, string>,
            check: () => Promise<ExtractorCheckResult>,
        ) => {
            const exits: number[] = [];
            let checked = 0;
            const mayRun = await gateDemo(
                env,
                () => {
                    checked += 1;
                    return check();
                },
                code => {
                    exits.push(code);
                },
            );
            return { mayRun, exits, checked };
        };

        it.each([
            ['set to games', 'doom'],
            ['set and empty', ''],
        ])(
            'DEMO-57: a run over some games (GAMESLATE_DEMO_GAMES %s) skips the check',
            async (_n, games) => {
                expect(
                    await gate({ GAMESLATE_DEMO_GAMES: games }, () =>
                        Promise.reject(new Error('ran')),
                    ),
                ).toEqual({
                    mayRun: true,
                    exits: [],
                    checked: 0,
                });
            },
        );

        it('DEMO-57: a full demo runs the check and is blocked, exiting 1, when it fails', async () => {
            expect(await gate({}, () => Promise.resolve({ passed: false, reason: 'no' }))).toEqual({
                mayRun: false,
                exits: [1],
                checked: 1,
            });
        });

        it('DEMO-57: a full demo goes on when the check passes', async () => {
            expect(await gate({}, () => Promise.resolve({ passed: true }))).toEqual({
                mayRun: true,
                exits: [],
                checked: 1,
            });
        });
    });

    it('DEMO-57: ui:demo calls the gate with the real check', () => {
        const src = fs.readFileSync(path.join(import.meta.dirname, '../tools/ui-demo.mjs'), 'utf8');
        /* a line of its own: a commented-out call must not pass */
        expect(src).toMatch(
            /^\s*await gateDemo\(process\.env, \(\) => freedoomExtractorCheck\(ROOT\)\)/m,
        );
    });
});
