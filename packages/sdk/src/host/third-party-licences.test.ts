import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { licenceOf, packageOf, renderLicences } from '../../build/third-party-licences.mjs';

function fakeModules(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-licences-'));
    const add = (name: string, licenceFile: string | null) => {
        const dir = path.join(root, 'node_modules', name);
        fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
        fs.writeFileSync(
            path.join(dir, 'package.json'),
            JSON.stringify({ name, version: '1.2.3' }),
        );
        if (licenceFile) fs.writeFileSync(path.join(dir, licenceFile), `${name} licence text\n`);
    };
    add('zod', 'LICENSE');
    add('@scope/pkg', 'LICENCE.md');
    add('no-notice', null);
    return root;
}

/* the plugin builder's copy of the core's tools/third-party-licences.mjs, tested the same way */
describe('third-party licences', () => {
    it('finds the package of a module, scoped, nested or not from node_modules', () => {
        const nm = `${path.sep}r${path.sep}node_modules${path.sep}`;
        expect(packageOf(`${nm}zod${path.sep}lib${path.sep}index.js`)).toEqual({
            name: 'zod',
            dir: `${nm}zod`,
        });
        expect(packageOf(`\0${nm}@s${path.sep}p${path.sep}x.js?commonjs-proxy`)?.name).toBe('@s/p');
        expect(packageOf(`${nm}a${path.sep}node_modules${path.sep}b${path.sep}i.js`)?.name).toBe(
            'b',
        );
        expect(
            packageOf(`${path.sep}r${path.sep}packages${path.sep}web${path.sep}a.ts`),
        ).toBeUndefined();
    });

    it('lists each package once, sorted, with its version and licence text', () => {
        const root = fakeModules();
        const mod = (name: string) => path.join(root, 'node_modules', name, 'lib', 'i.js');
        const text = renderLicences('Bundle', [
            mod('zod'),
            mod('@scope/pkg'),
            mod('zod'),
            path.join(root, 'src', 'own.ts'),
        ]);
        expect(text.startsWith('Bundle\n')).toBe(true);
        expect(text.match(/zod 1\.2\.3/g)).toHaveLength(1);
        expect(text.indexOf('@scope/pkg 1.2.3')).toBeLessThan(text.indexOf('zod 1.2.3'));
        expect(text).toContain('zod licence text');
        expect(text).toContain('@scope/pkg licence text');
        expect(text).not.toContain('own.ts');
    });

    it('refuses a package with no licence file', () => {
        const root = fakeModules();
        expect(() =>
            licenceOf({ name: 'no-notice', dir: path.join(root, 'node_modules', 'no-notice') }),
        ).toThrow(/no-notice .* has no LICENSE file/);
    });
});
