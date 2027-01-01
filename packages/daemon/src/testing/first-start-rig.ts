import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { InstallerOptions } from '../install/install-options.js';
import type { RetryClock } from '../install/first-start.js';
import { PluginInstaller } from '../install/installer.js';
import type { KnownEntry } from '../install/known-plugins.js';
import { readInstallState } from '../install/install-state.js';
import { BASE, root, setup } from './install-harness.js';
import { makeRelease, type ReleaseOptions } from './plugin-release.js';

/*
 * What the first-start tests share (PLUGINS-61 to 67): plugins of an index, served where their
 * pins say, the installer's choice file, a network that can be off, and a clock the test steps.
 */

/** A plugin of the core's index with its own game, and where its pinned zip is served. */
export function pinFor(id: string, o: ReleaseOptions = {}) {
    const release = makeRelease({ id, games: [`${id}-game`], ...o });
    const version = release.manifest.version;
    const entry: KnownEntry = {
        id,
        repo: 'o/mabel-demo',
        version,
        url: `${BASE}/download/v${version}/${id}-${version}.zip`,
        sha256: createHash('sha256').update(release.zip).digest('hex'),
        manifest: release.manifest,
    };
    return { release, entry };
}

export const wantedFile = () => path.join(root, 'plugins-wanted.json');

export const writeChoice = (ids: string[], installId = 'one') =>
    fs.writeFileSync(wantedFile(), JSON.stringify({ installId, ids }));

/** The installed.json as saved. */
export const savedState = () => readInstallState(root);

/** An index of the given plugins, served by one fake network the test can switch off. */
export function firstStartRig(pins: ReturnType<typeof pinFor>[], now?: () => number) {
    const s = setup({ known: pins.map(p => p.entry) });
    for (const p of pins) s.routes.set(p.entry.url, p.release.zip);
    const net = { offline: false };
    const requests: string[] = [];
    const make = (more: Partial<InstallerOptions> = {}) =>
        new PluginInstaller({
            ...s.options(),
            ...(now ? { now } : {}),
            ...more,
            fetch: url => {
                requests.push(url);
                return net.offline
                    ? Promise.reject(new Error('the network is down'))
                    : s.net.fetch(url);
            },
        });
    return { s, net, requests, make };
}

/** A clock the test steps: timers run when `advance` passes them, each at its own time. */
export class ManualClock implements RetryClock {
    t = 0;
    private timers: Array<{ at: number; fn: () => void; live: boolean }> = [];

    now(): number {
        return this.t;
    }

    after(ms: number, fn: () => void): () => void {
        const timer = { at: this.t + ms, fn, live: true };
        this.timers.push(timer);
        return () => {
            timer.live = false;
        };
    }

    /** Moves time on, running each timer at its own moment, and lets what they started finish. */
    async advance(ms: number): Promise<void> {
        const end = this.t + ms;
        for (;;) {
            const next = this.timers
                .filter(x => x.live && x.at <= end)
                .sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            next.live = false;
            this.t = Math.max(this.t, next.at);
            next.fn();
            await settled();
        }
        this.t = end;
    }
}

/** Lets promises that are already on their way finish (fake network, file writes). */
export async function settled(): Promise<void> {
    for (let i = 0; i < 25; i++) await new Promise<void>(r => setImmediate(r));
}
