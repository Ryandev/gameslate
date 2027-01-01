import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const sdkDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const scriptPath = path.join(sdkDir, 'scripts', 'empty-lib.mjs');

const temps: string[] = [];
afterEach(() => {
    for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/* A copy of the package's shape: <tmp>/packages/sdk/lib with a stray file, and a neighbour that must stay. */
function makePackageCopy(): { lib: string; neighbour: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-emptylib-'));
    temps.push(root);
    const lib = path.join(root, 'packages', 'sdk', 'lib');
    fs.mkdirSync(path.join(lib, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(lib, 'old.js'), 'stray');
    fs.writeFileSync(path.join(lib, 'sub', 'old2.js'), 'stray');
    const neighbour = path.join(root, 'packages', 'sdk', 'keep.txt');
    fs.writeFileSync(neighbour, 'keep');
    return { lib, neighbour };
}

async function load(): Promise<{ emptyLib: (libDir: string) => void }> {
    const mod: unknown = await import(pathToFileURL(scriptPath).href);
    if (
        typeof mod !== 'object' ||
        mod === null ||
        !('emptyLib' in mod) ||
        typeof mod.emptyLib !== 'function'
    ) {
        throw new Error('scripts/empty-lib.mjs does not export emptyLib');
    }
    const { emptyLib } = mod;
    return {
        emptyLib: (libDir: string) => {
            Reflect.apply(emptyLib, undefined, [libDir]);
        },
    };
}

describe('the sdk package holds no file whose source is gone', () => {
    it('TEMPLATE-20: emptying lib removes a stray lib/old.js and nothing beside lib', async () => {
        const { lib, neighbour } = makePackageCopy();
        (await load()).emptyLib(lib);
        expect(fs.existsSync(path.join(lib, 'old.js'))).toBe(false);
        expect(fs.existsSync(path.join(lib, 'sub'))).toBe(false);
        expect(fs.readFileSync(neighbour, 'utf8')).toBe('keep');
    });

    it('TEMPLATE-20: a missing lib is fine (a fresh checkout)', async () => {
        const { lib } = makePackageCopy();
        fs.rmSync(lib, { recursive: true });
        (await load()).emptyLib(lib);
        expect(fs.existsSync(lib)).toBe(false);
    });

    it('TEMPLATE-20: refuses a folder that is not packages/sdk/lib', async () => {
        const { lib, neighbour } = makePackageCopy();
        const { emptyLib } = await load();
        expect(() => emptyLib(path.dirname(lib))).toThrow(/packages\/sdk\/lib/);
        expect(() => emptyLib(path.join(path.dirname(lib), 'other', 'lib'))).toThrow(
            /packages\/sdk\/lib/,
        );
        expect(fs.existsSync(path.join(lib, 'old.js'))).toBe(true);
        expect(fs.readFileSync(neighbour, 'utf8')).toBe('keep');
    });

    it('TEMPLATE-20: run as a script in the sdk folder, it empties that folder lib', () => {
        const { lib } = makePackageCopy();
        const run = spawnSync(process.execPath, [scriptPath], {
            cwd: path.dirname(lib),
            encoding: 'utf8',
        });
        expect(run.stderr).toBe('');
        expect(run.status).toBe(0);
        expect(fs.existsSync(path.join(lib, 'old.js'))).toBe(false);
    });

    it('TEMPLATE-20: prepack runs the script before it compiles', () => {
        const pkg: unknown = JSON.parse(fs.readFileSync(path.join(sdkDir, 'package.json'), 'utf8'));
        const scripts =
            typeof pkg === 'object' && pkg !== null && 'scripts' in pkg ? pkg.scripts : null;
        const line =
            typeof scripts === 'object' && scripts !== null && 'prepack' in scripts
                ? scripts.prepack
                : null;
        expect(typeof line).toBe('string');
        const text = String(line);
        expect(text.indexOf('scripts/empty-lib.mjs')).toBeGreaterThanOrEqual(0);
        expect(text.indexOf('scripts/empty-lib.mjs')).toBeLessThan(text.indexOf('tsc'));
    });
});
