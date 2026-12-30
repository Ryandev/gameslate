import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { originalOf } from './mutation-originals.js';

/* before every test file of a mutation run only (vitest.mutation.config.ts) */
const cwd = process.cwd();
const read = fs.readFileSync;
fs.readFileSync = new Proxy(read, {
    apply: (target, self, [file, ...rest]): unknown =>
        Reflect.apply(target, self, [originalOf(file, cwd), ...rest]),
});
/* `import { readFileSync } from 'node:fs'` gets it too */
syncBuiltinESMExports();
