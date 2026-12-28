import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

/*
 * import-x/no-cycle (#227) is a capped warning on every package's sources. It sees nothing unless
 * the resolver maps the sources' `./x.js` to `x.ts` and the rule is told to parse `.ts` files, so
 * the settings are held here: without them it reports zero cycles and looks clean.
 */

const ROOT = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: ROOT });
const WARN = 1;

interface FileConfig {
    rules?: Record<string, unknown>;
    settings?: Record<string, unknown>;
}

async function configFor(file: string): Promise<FileConfig | undefined> {
    const config: FileConfig | undefined = await eslint.calculateConfigForFile(
        path.join(ROOT, file),
    );
    return config;
}

describe('import-x/no-cycle', () => {
    it.each([
        'packages/sdk/src/arrays.ts',
        'packages/sources/src/index.ts',
        'packages/daemon/src/config/running-copy.ts',
        'packages/web/src/main.tsx',
    ])('is a warning on %s', async file => {
        const config = await configFor(file);
        expect(config?.rules?.['import-x/no-cycle']).toEqual([WARN]);
    });

    it('parses .ts files, and resolves a .js import to the .ts file', async () => {
        const config = await configFor('packages/sdk/src/arrays.ts');
        expect(config?.settings?.['import-x/extensions']).toEqual(
            expect.arrayContaining(['.ts', '.tsx']),
        );
        expect(config?.settings?.['import-x/resolver-next']).toHaveLength(1);
    });

    it('leaves tests alone', async () => {
        const config = await configFor('packages/sdk/src/arrays.test.ts');
        expect(config?.rules?.['import-x/no-cycle']).toBeUndefined();
    });
});
