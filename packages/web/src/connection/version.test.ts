import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORE_VERSION } from './version.js';

describe('the version About shows', () => {
    it("SETTINGS-20: is the core's, from the root package.json", () => {
        const root = path.resolve(import.meta.dirname, '../../../..');
        const pkg: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
        expect(pkg).toMatchObject({ version: CORE_VERSION });
        expect(CORE_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    });
});
