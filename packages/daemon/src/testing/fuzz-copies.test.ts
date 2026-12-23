import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/*
 * `testing/fuzz.ts` is copied into the sdk and sources (`testing/fuzz-settings.ts`): a package's own
 * files can't import another package's, and the sdk can't import itself. The copies differ only in
 * where `guard` comes from; this fails when one drifts.
 */
const withoutImports = (file: string): string =>
    fs
        .readFileSync(new URL(file, import.meta.url), 'utf8')
        .split('\n')
        .filter(line => !line.startsWith('import '))
        .join('\n');

describe('fuzz settings copies', () => {
    const original = withoutImports('./fuzz.ts');
    it.each([
        '../../../sdk/src/testing/fuzz-settings.ts',
        '../../../sources/src/testing/fuzz-settings.ts',
    ])('%s matches testing/fuzz.ts', copy => {
        expect(withoutImports(copy)).toBe(original);
    });
});
