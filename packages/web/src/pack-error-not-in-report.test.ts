import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { reachedModules } from './testing/import-walk.js';

/*
 * ITEMS-46: a counter's "Pack error" reason is plugin text (which counter, what value it streamed),
 * shown on the page only. Every module a problem report or a page problem is built from is read
 * for the names that carry it: none may reach a counter's reading, so the reason can't go into
 * the report's text or a page problem sent to the PC (REPORTS-01, REPORTS-18).
 */

const SRC = path.dirname(fileURLToPath(import.meta.url));
const ROOTS = [
    'connection/problem-report.ts',
    'connection/page-problems.ts',
    'panels/ProblemReport.tsx',
];
/* the modules that draw a counter's reading, whatever they call its reason */
const COUNTER_MODULES = [
    'inventoryCounters.ts',
    'panels/InventoryPanel.tsx',
    'widgets/CounterIcon.tsx',
    'widgets/InventoryLayouts.tsx',
];
/* what reads a counter or carries its Pack error reason */
const PACK_ERROR_NAMES =
    /\b(?:packError|readCounterView|CounterReading|counterRowViews|inventoryCountersFor|CounterPackReason)\b|counter-pack-reason/;

describe("a counter's Pack error reason", () => {
    it('ITEMS-46: never reaches the modules a problem report or a page problem is built from', () => {
        const modules = reachedModules(ROOTS.map(r => path.join(SRC, r)));
        /* the walk found the report's own modules, so an empty pass can't hide a broken walk */
        expect(modules.map(f => path.relative(SRC, f))).toEqual(
            expect.arrayContaining([...ROOTS, 'connection/version.ts']),
        );
        const reaching = modules
            .filter(f => PACK_ERROR_NAMES.test(fs.readFileSync(f, 'utf8')))
            .map(f => path.relative(SRC, f));
        expect(reaching).toEqual([]);
        const relative = modules.map(f => path.relative(SRC, f));
        expect(relative.filter(f => COUNTER_MODULES.includes(f))).toEqual([]);
    });

    it('ITEMS-46: the check finds a module that reads a counter or its reason', () => {
        expect(PACK_ERROR_NAMES.test('lines.push(view.packError);')).toBe(true);
        expect(PACK_ERROR_NAMES.test("import { readCounterView } from '@mabelguide/sdk';")).toBe(
            true,
        );
        expect(PACK_ERROR_NAMES.test("document.querySelector('.counter-pack-reason')")).toBe(true);
        expect(PACK_ERROR_NAMES.test('const counts = problems.length;')).toBe(false);
    });
});
