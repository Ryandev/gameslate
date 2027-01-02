import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConditionSchema } from './condition.js';

/* Only under vitest.lib.config.ts (yarn test:lib): the tests must have run against the marked lib/, not src/. */
const libDir = process.env.SDK_LIB;
const turnedFile = process.env.SDK_TURNED;

describe.skipIf(libDir === undefined || turnedFile === undefined)(
    'the tests run on the marked lib',
    () => {
        it('TEMPLATE-47: a module under test was turned to lib/, and that file holds the pure mark', () => {
            expect(ConditionSchema).toBeDefined();
            const turned = fs.readFileSync(turnedFile ?? '', 'utf8').split('\n');
            expect(turned).toContain('condition.js');
            const built = fs.readFileSync(path.join(libDir ?? '', 'condition.js'), 'utf8');
            expect(built).toContain('/* @__PURE__ */');
        });
    },
);
