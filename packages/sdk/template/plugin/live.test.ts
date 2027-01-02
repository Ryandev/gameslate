import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    Bytes,
    checkCatalogue,
    GameManifestSchema,
    progressCountProblems,
    spoilerProblems,
} from '@mabelguide/sdk';
import { buildPlugin } from '@mabelguide/sdk/build';
import { inspectPlugin, loadQuickJs, readPluginManifest } from '@mabelguide/sdk/host';
import type { GameMemory } from '@mabelguide/sdk/plugin';
import { unreadConditions } from '@mabelguide/sdk/testing';
import { expect, it } from 'vitest';

/*
 * Building the bundle and loading it in QuickJS took 4.1-4.4 s for mabelguide-n64 at a load average
 * of 30-50, and ran past vitest's 5 s default twice at about 27 (2026-12-06): this test gets room
 * for its own work, not a raised global default.
 */
const BUILD_AND_SANDBOX_TIMEOUT_MS = 30_000;
/*
 * A clock that never moves: this test isn't about the sandbox's time budgets, and on the real
 * clock a first poll slow on a loaded machine was cut off as over its 250 ms budget (2026-12-18).
 * The core holds each budget with its own test. Your guest here must end by itself.
 */
const stillClock = (): number => 0;

/* The plugin as the core runs it: built, checked and loaded in the core's own sandbox. */
it(
    'reads health in the sandbox',
    async () => {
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
            now: stillClock,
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
        /* a condition on what the decoder never sends is `unknown`, not "no": a row reads "not
         * tracked" for good, a pin meant to go stays, and nothing else reports it. Name in
         * `sentElsewhere` what only another moment sends (one map's own), each with its test there;
         * give a game whose maps come from the player's files the places its map build writes too */
        const played = plugin.live.packs.find(p => p.id === plugin.live.sources[0]?.gameId);
        if (!state || !played) throw new Error('no state, or no pack for the source');
        const registry = path.join(__dirname, 'registry/games', played.id, 'manifest.json');
        /* a game with no places of its own has no such file */
        const { locations: places, sharedLayers = [] } = fs.existsSync(registry)
            ? GameManifestSchema.parse(JSON.parse(fs.readFileSync(registry, 'utf8')))
            : { locations: {}, sharedLayers: [] };
        expect(unreadConditions(played.catalogue, state, { places, sharedLayers })).toEqual([]);
        /* a pack with items reads the inventory: left out, the page says "The game isn't reporting its
         * items right now." for good (Secret of Mana). `[]` is a game that holds nothing, not one unread */
        if (played.catalogue.items.length > 0)
            expect(
                state.inventory,
                'TEMPLATE-50: a pack with items sends `inventory`',
            ).toBeDefined();
        /* maps built on the player's PC ask the pack's sets too, and aren't here to be asked */
        const { flagSets = {} } = state;
        expect(played.catalogue.flagSets.filter(s => !(s in flagSets))).toEqual([]);
        /* the pack contract: every condition, slot and counter names something the catalogue has */
        for (const pack of plugin.live.packs) expect(checkCatalogue(pack.catalogue)).toEqual([]);
        /* always-drawn text (a chip, a title) names nothing the pack gates with revealWhen: the
         * core's spoiler level would hold the gated thing back and the text would give it away */
        for (const pack of plugin.live.packs) expect(spoilerProblems(pack.catalogue)).toEqual([]);
        /* design rule 12: a count toward a whole opens the checklist of what's left */
        for (const pack of plugin.live.packs)
            expect(progressCountProblems(pack.catalogue)).toEqual([]);
    },
    BUILD_AND_SANDBOX_TIMEOUT_MS,
);
