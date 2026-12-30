/* Empties the sdk's lib/ before prepack compiles into it, so the package holds no file whose source is
 * gone (TEMPLATE-20). Plain node so it runs the same on macOS, Linux and Windows CI. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/* Removes libDir and everything in it; refuses any folder that is not a packages/sdk/lib. */
export function emptyLib(libDir) {
    const parts = path.resolve(libDir).split(path.sep);
    const tail = parts.slice(-3).join('/');
    if (tail !== 'packages/sdk/lib') {
        throw new Error(`empty-lib: refusing to remove ${libDir}: it is not packages/sdk/lib`);
    }
    fs.rmSync(libDir, { recursive: true, force: true });
}

if (
    process.argv[1] !== undefined &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    emptyLib(path.join(process.cwd(), 'lib'));
}
