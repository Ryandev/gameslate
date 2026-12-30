/* What a chat question sends, and only when told to, asks it: `tools/chat-context-main.ts` holds it
 * (CHAT-29). The app's code is bundled first, as the browser's build does. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-chat-context-'));
try {
    const outfile = path.join(dir, 'main.mjs');
    await build({
        absWorkingDir: root,
        entryPoints: [path.join(root, 'tools/chat-context-main.ts')],
        outfile,
        bundle: true,
        platform: 'node',
        target: 'node24',
        format: 'esm',
        jsx: 'automatic',
        loader: { '.css': 'empty' },
        alias: { '@gameslate/sdk': path.join(root, 'packages/sdk/src/index.ts') },
        banner: {
            js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
        },
        logLevel: 'error',
    });
    const { main } = await import(pathToFileURL(outfile).href);
    await main(process.argv.slice(2));
} catch (err) {
    /* recovered: said on one line and the exit code; `main` has taken any key out of it */
    console.error(err instanceof Error ? err.message : 'failed');
    process.exitCode = 1;
} finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
