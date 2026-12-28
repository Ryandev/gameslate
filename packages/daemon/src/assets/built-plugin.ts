import fs from 'node:fs';
import path from 'node:path';
import { guardNotNull } from '@gameslate/sdk';
import { z } from 'zod';

const IdVersion = z.object({ id: z.string(), version: z.string() });
const Lock = z.object({ plugins: z.array(IdVersion) });

/**
 * A message when `dist/plugins/<id>` is not the version `plugins.lock.json` pins (a checkout that
 * pulled a new pin and has not run `yarn build`), else null. With `unreleased`, the version of the
 * unreleased build being tried (`yarn ui:demo` has checked it is the one installed), it is that.
 */
export function stalePluginBuild(root: string, id: string, unreleased?: string): string | null {
    const lock = Lock.parse(
        JSON.parse(fs.readFileSync(path.join(root, 'plugins.lock.json'), 'utf8')),
    );
    const pinned = lock.plugins.find(p => p.id === id);
    guardNotNull(pinned, `plugins.lock.json pins no plugin ${id}`);
    const built = IdVersion.parse(
        JSON.parse(fs.readFileSync(path.join(root, 'dist/plugins', id, 'manifest.json'), 'utf8')),
    );
    if (unreleased !== undefined)
        return built.version === unreleased
            ? null
            : `dist/plugins/${id} is ${built.version}, not the unreleased ${unreleased}: run yarn build first`;
    return built.version === pinned.version
        ? null
        : `dist/plugins/${id} is ${built.version} but plugins.lock.json pins ${pinned.version}: run yarn build first (or, if GAMESLATE_LOCAL_PLUGINS points at an unreleased build, run this test with that build's version pinned or leave it unset)`;
}
