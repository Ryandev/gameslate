import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_STATEMENT_FLOOR } from './statement-floor.js';
import { sha256Hex, StatementSchema } from './signed-files.js';

/* the statement the maintainer's signer last wrote and the release tools publish */
const COMMITTED = new URL('../../../../deploy/update-keys/release-key.json', import.meta.url);

describe('the lowest statement this build accepts (UPDATES-35)', () => {
    it('UPDATES-35: it is a plain serial and a sha256, nothing else', () => {
        expect(Object.keys(BUILT_IN_STATEMENT_FLOOR).sort()).toEqual(['serial', 'sha256']);
        expect(Number.isInteger(BUILT_IN_STATEMENT_FLOOR.serial)).toBe(true);
        expect(BUILT_IN_STATEMENT_FLOOR.sha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('UPDATES-35: it is not below the newest statement the release tools hold, and is that one at its serial', () => {
        const bytes = fs.readFileSync(COMMITTED);
        const committed = StatementSchema.parse(JSON.parse(bytes.toString('utf8')));
        expect(BUILT_IN_STATEMENT_FLOOR.serial).toBeGreaterThanOrEqual(committed.serial);
        const pinned = BUILT_IN_STATEMENT_FLOOR.serial === committed.serial;
        expect(pinned ? BUILT_IN_STATEMENT_FLOOR.sha256 : null).toBe(
            pinned ? sha256Hex(bytes) : null,
        );
    });
});
