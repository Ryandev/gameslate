import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sources from '@gameslate/sources';
import type { GameSlateDaemon } from '../server.js';
import { attachProblems, problemsFor } from './daemon-problems.js';
import type { ProblemRoutes } from './problem-routes.js';

/* the OS the daemon asks what the PC is: pinned, so the test says which one it got */
const pinned = vi.hoisted<{ platform: 'linux' | 'win32' }>(() => ({ platform: 'linux' }));
vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    return { ...actual, currentOs: () => actual.osFor(pinned.platform) };
});

const dirs: string[] = [];
afterEach(() => {
    pinned.platform = 'linux';
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** What `attachProblems` hands the daemon, read back from the daemon it was given. */
function attached(): ProblemRoutes {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-daemon-problems-'));
    dirs.push(dir);
    const given: ProblemRoutes[] = [];
    const daemon = {
        setProblems: (p: { routes: ProblemRoutes }) => given.push(p.routes),
        reading: { failed: () => undefined },
    } as unknown as GameSlateDaemon;
    const problems = problemsFor('daemon', { configDir: dir }, '2.3.0', () => {});
    attachProblems(daemon, problems, dir, '2.3.0');
    const [routes] = given;
    if (!routes) throw new Error('attachProblems gave the daemon no problem routes');
    return routes;
}

describe('attachProblems', () => {
    it.each([
        ['win32', `win32 ${process.arch}`],
        ['linux', `linux ${process.arch}`],
    ] as const)(
        'OSDESK-05: a report names the current OS as Node does, platform then architecture (%s)',
        (platform, said) => {
            pinned.platform = platform;
            expect(attached().response().os).toBe(said);
        },
    );
});
