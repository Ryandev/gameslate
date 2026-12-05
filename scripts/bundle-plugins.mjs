import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildPlugin } from '../packages/sdk/build/build-plugin.mjs';

/*
 * Builds each plugin in games/plugins/<id>/ into dist/plugins/<id>/ with the sdk's plugin builder
 * (packages/sdk/build/build-plugin.mjs, the same one plugin repos use), tested with this core
 * version. `node scripts/bundle-plugins.mjs [--out dir] [id...]`
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values, positionals } = parseArgs({
    options: { out: { type: 'string' } },
    allowPositionals: true,
});
const pluginsSrc = path.join(root, 'games/plugins');
const outRoot = path.resolve(values.out ?? path.join(root, 'dist/plugins'));
const coreVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

/* explicit, so a Plug'n'Play manifest in a parent directory can't intercept resolution */
const shared = {
    '@gameslate/sdk/plugin': path.join(root, 'packages/sdk/src/plugin/index.ts'),
    '@gameslate/sdk': path.join(root, 'packages/sdk/src/index.ts'),
    zod: path.join(root, 'node_modules/zod'),
    /* the pure build (the Node entry pulls in worker_threads, which the sandbox lacks) */
    'fflate/browser': path.join(root, 'node_modules/fflate/esm/browser.js'),
};
const nodeAlias = {
    ...shared,
    '@gameslate/sources': path.join(root, 'packages/sources/src/index.ts'),
};

const ids = positionals.length ? positionals : fs.readdirSync(pluginsSrc).sort();
if (!values.out || positionals.length === 0) fs.rmSync(outRoot, { recursive: true, force: true });
for (const id of ids) {
    const srcDir = path.join(pluginsSrc, id);
    const built = await buildPlugin({
        srcDir,
        outDir: path.join(outRoot, id),
        testedWith: [coreVersion],
        alias: shared,
        nodeAlias,
    });
    if (built.id !== id) throw new Error(`games/plugins/${id}: manifest id is ${built.id}`);
    console.log(
        `Bundled plugin ${id} ${built.version} -> ${path.relative(root, path.join(outRoot, id))}/`,
    );
}
