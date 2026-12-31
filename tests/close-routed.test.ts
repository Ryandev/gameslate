import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { closeRouted } from '../tools/close-routed.mjs';

const TOOLS = path.resolve(import.meta.dirname, '../tools');
/* serve a page another check opens and closes: ui-check-facts.mjs and ui-check-demo.mjs close theirs with closeRouted */
const CLOSED_BY_ITS_CALLER = new Set(['ui-check-entry-icons.mjs', 'ui-check-busy.mjs']);

/** Whether a check fetches in a route handler and may still close its page the plain way. */
function mayCrashOnClose(source: string): boolean {
    return (
        /route\.fetch\(/.test(source) &&
        (!/await closeRouted\(/.test(source) || /await (?:ctx|page)\.close\(\)/.test(source))
    );
}

describe('a check whose route handler fetches', () => {
    it('closes its page or context with closeRouted, so a poll in flight ends no demo', () => {
        const checks = fs.readdirSync(TOOLS).filter(f => /^ui-check.*\.mjs$/.test(f));
        const fetching = checks.filter(f =>
            fs.readFileSync(path.join(TOOLS, f), 'utf8').includes('route.fetch('),
        );
        expect(fetching.length).toBeGreaterThan(0);
        expect(
            fetching.filter(
                f =>
                    !CLOSED_BY_ITS_CALLER.has(f) &&
                    mayCrashOnClose(fs.readFileSync(path.join(TOOLS, f), 'utf8')),
            ),
        ).toEqual([]);
    });

    it.each([
        ['a plain close', 'await route.fetch(); await ctx.close();', true],
        ['both', 'await route.fetch(); await closeRouted(ctx); await page.close();', true],
        ['closeRouted', 'await route.fetch(); await closeRouted(ctx);', false],
        ['no fetch in a route', 'await ctx.close();', false],
    ])('finds the unsafe ones: %s', (_, source, unsafe) => {
        expect(mayCrashOnClose(source)).toBe(unsafe);
    });
});

describe('closeRouted', () => {
    const routed = (name: string, calls: string[]) => ({
        unrouteAll: ({ behavior }: { behavior: string }) => {
            calls.push(`${name} unrouted, ${behavior}`);
            return Promise.resolve();
        },
        close: () => {
            calls.push(`${name} closed`);
            return Promise.resolve();
        },
    });

    it("takes the routes off every page of a context, for the context's own call leaves them on", async () => {
        const calls: string[] = [];
        const pages = [routed('first page', calls), routed('second page', calls)];
        await closeRouted({ ...routed('context', calls), pages: () => pages });
        expect(calls).toEqual([
            'first page unrouted, ignoreErrors',
            'second page unrouted, ignoreErrors',
            'context unrouted, ignoreErrors',
            'context closed',
        ]);
    });

    it('takes them off a page before it closes', async () => {
        const calls: string[] = [];
        await closeRouted(routed('page', calls));
        expect(calls).toEqual(['page unrouted, ignoreErrors', 'page closed']);
    });
});
