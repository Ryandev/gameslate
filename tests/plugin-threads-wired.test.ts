import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * The daemon's entry hands a plugin's code to threads (PLUGINLOAD-47): the installer's check and the reload's open go
 * through `pluginThreads`, and the entry's job dispatch starts a thread for each. The tests of the threads bundle an
 * entry of their own, so they stay green when the daemon's real entry goes back to running the code in its own thread;
 * these read the entry's own source, which is what the bundle is made of.
 */

const daemon = path.resolve(import.meta.dirname, '../packages/daemon/src');
const read = (file: string) => fs.readFileSync(path.join(daemon, file), 'utf8');

describe('PLUGINLOAD-47: the daemon’s entry runs a plugin’s code on threads', () => {
    it('PLUGINLOAD-47: the installer’s check and the reload’s open come from `pluginThreads`', () => {
        const cli = read('cli/cli.ts');
        expect(cli).toContain("from '../plugins/plugin-threads.js'");
        expect(cli).toMatch(/inspect:\s*threads\.inspect\b/);
        expect(cli).toMatch(/openPlugin:\s*threads\.openPlugin\b/);
        /* nothing of the entry opens a plugin's code in its own thread for the installer */
        expect(cli).not.toMatch(/\binspectInOwnEngine\b/);
        expect(cli).not.toMatch(/\binspectPlugin\b/);
    });

    it('PLUGINLOAD-47: `pluginThreads` gives the thread-running check and open, not the in-process ones', () => {
        const threads = read('plugins/plugin-threads.ts');
        expect(threads).toMatch(/inspectOnThread\(/);
        expect(threads).toMatch(/threadOpener\(/);
        expect(threads).not.toMatch(/\binspectInOwnEngine\b|\binspectPlugin\b/);
    });

    it('PLUGINLOAD-47: the entry starts each kind of thread, and the open thread is dispatched before any other job', () => {
        const run = read('cli/run-cli.ts');
        expect(run).toMatch(/isInstallCheckWorker\(job\)/);
        expect(run).toMatch(/isOpenPluginWorker\(job\)\)\s*\{[^}]*runOpenPluginWorker\(\)/);
    });
});
