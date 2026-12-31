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

    it('UPDATES-35: it is exactly the newest statement the release tools hold: its serial and its sha256', () => {
        const bytes = fs.readFileSync(COMMITTED);
        const committed = StatementSchema.parse(JSON.parse(bytes.toString('utf8')));
        expect(BUILT_IN_STATEMENT_FLOOR).toEqual({
            serial: committed.serial,
            sha256: sha256Hex(bytes),
        });
    });
});
