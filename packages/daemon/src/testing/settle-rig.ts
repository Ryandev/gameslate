import fs from 'node:fs';
import path from 'node:path';
import { expect, vi } from 'vitest';
import { settleAtStart } from '../install/install-recovery.js';
import { readInstallState } from '../install/install-state.js';
import { PluginInstaller } from '../install/installer.js';
import { installLatest, root, setup, versionOn } from './install-harness.js';

/*
 * What the install-settle tests share (PLUGINS-30 to 49): an installer with an update waiting, a
 * process that dies while the update loads, and the check that a restart keeps the working one.
 */

export const saved = () => readInstallState(root);
export const demoDir = () => path.join(root, 'plugins/demo');
export const MARKED = 'record mark=demo:1.1.0 demo=1.0.0';
export const SWAPPED_IN = 'rename staging/demo -> plugins/demo';
export const KEPT = 'rename plugins/demo -> working/demo';
export const FIXED = "it didn't load";

/* a start after the failure: settle, load what is there, and look at the plugin */
export function expectRestartKeepsWorking(s: ReturnType<typeof setup>) {
    /* the outcome (what stayed unsettled) is read from the record below */
    void settleAtStart(root);
    s.reloadNow();
    const restarted = s.make();
    expect(restarted.damaged).toBeNull();
    expect(versionOn()).toBe('1.0.0');
    expect(fs.existsSync(path.join(root, 'working/demo'))).toBe(false);
    expect(saved().loading).toBeNull();
    expect(saved().plugins.demo?.version).toBe('1.0.0');
    expect(
        s
            .installed()
            .filter(p => p.manifest.id === 'demo')
            .map(p => p.manifest.version),
    ).toEqual(['1.0.0']);
    expect(restarted.info('demo', demoDir())).not.toBeNull();
}

export async function installedWithUpdate(opts: Parameters<typeof setup>[0] = {}) {
    const s = setup(opts);
    const installer = await installLatest(s);
    /* the release it publishes isn't needed here */
    void s.latest({ version: '1.1.0' });
    return { s, installer };
}

/* the process dies while the new version loads: nothing after the reload runs */
export async function crashedWhileLoading(opts: Parameters<typeof setup>[0] = {}) {
    const { s, installer: first } = await installedWithUpdate(opts);
    const o = s.options();
    let loading = false;
    const dying = new PluginInstaller({
        ...o,
        reload: () => {
            loading = true;
            return new Promise<void>(() => {});
        },
    });
    expect(first).not.toBe(dying);
    /* it never finishes: the process "dies" in the reload above */
    void dying.checkForUpdates();
    await vi.waitFor(() => expect(loading).toBe(true));
    return s;
}
