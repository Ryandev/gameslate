import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Bytes, checkCatalogue } from '@gameslate/sdk';
import { buildPlugin } from '@gameslate/sdk/build';
import { inspectPlugin, loadQuickJs, readPluginManifest } from '@gameslate/sdk/host';
import type { GameMemory } from '@gameslate/sdk/plugin';
import { expect, it } from 'vitest';

/* The plugin as the core runs it: built, checked and loaded in the core's own sandbox. */
it('reads health in the sandbox', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), '{{id}}-'));
    await buildPlugin({
        srcDir: path.resolve(__dirname),
        outDir: out,
        testedWith: ['test'],
    });
    const read = readPluginManifest(out);
    if ('problem' in read) throw new Error(read.problem);
    const plugin = inspectPlugin(await loadQuickJs(), out, read.manifest, {
        coreVersion: 'test',
        log: () => {},
    });
    if (typeof plugin === 'string') throw new Error(plugin);
    const memory: GameMemory = {
        /* the core attaches only to a build the source verified (plugin/live.ts) */
        buildId: '0000000000000000000000000000000000000000',
        commandLine: [],
        moduleBase: 0n,
        read: () => new Bytes(Uint8Array.of(73, 0, 0, 0)),
        isValidRange: () => true,
        resolveSymbol: name => (name === 'player_health' ? 0x1000n : null),
        refreshMappings: () => {},
    };
    const state = plugin.live.sources[0]?.createSession(memory)?.poll();
    expect(state?.counters).toEqual({ health: 73 });
    /* the pack contract: every condition, slot and counter names something the catalogue has */
    for (const pack of plugin.live.packs) expect(checkCatalogue(pack.catalogue)).toEqual([]);
});
