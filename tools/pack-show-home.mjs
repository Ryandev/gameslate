import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The folder the daemon of its own lives in (PACKSHOW-17, 22): `data` when the caller gave one, left in place
 * and never removed; otherwise a new one in the system's temporary folder, removed by `release()` at the
 * end and by `signals` when the tool is killed. `{ home, release() }`.
 */
export function makeHome({ data, signals, tmp = os.tmpdir() }) {
    if (data !== undefined) return { home: data, release() {} };
    const home = fs.mkdtempSync(path.join(tmp, 'mabel-pack-show-'));
    const remove = () => fs.rmSync(home, { recursive: true, force: true });
    const drop = signals.add(remove);
    return {
        home,
        release() {
            drop();
            remove();
        },
    };
}
