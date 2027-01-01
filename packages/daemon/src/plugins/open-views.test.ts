import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { NO_MISSION_LABELS } from '../pack/mission-labels.js';
import { PackCatalog } from '../pack/pack-views.js';
import {
    loadRigPlugins,
    newRigRoot,
    openRigOver,
    rigMemory,
    rigViews,
    RIG_STATE,
    writeRigPlugin,
} from '../testing/open-rig.js';
import { settle } from '../testing/fake-opener.js';
import { CLOSE_AFTER_MS } from './engine-opener.js';
import { packProvidersOf, packSourceOf } from './loader.js';
import { SessionDoor } from './plugin-opener.js';

/* A pack's views come from the plugin where the opener has it open for its game, and from nowhere
 * else (PLUGINLOAD-06), over real plugin folders and real engines. */

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

async function started() {
    const root = newRigRoot();
    roots.push(root);
    const dir = writeRigPlugin(root, { code: { views: rigViews('three hearts') } });
    const door = new SessionDoor();
    const loaded = await loadRigPlugins(root, undefined, door);
    const rig = openRigOver(() => loaded);
    door.bind(rig.opener);
    const packs = new PackCatalog(
        packSourceOf(loaded),
        [],
        NO_MISSION_LABELS,
        packProvidersOf(loaded.plugins),
    );
    const facts = () => packs.viewsMessage('demo-game', { ...RIG_STATE })?.views.facts ?? null;
    return { ...rig, loaded, packs, facts, dir };
}

describe('PLUGINLOAD-06: the views of a pack', () => {
    it('PLUGINLOAD-06: are computed while its game is read, and there are none before or after', async () => {
        const h = await started();
        expect(h.packs.findCatalogue('demo-game')).toBeDefined();
        expect(h.facts()).toBeNull();
        expect(h.engines).toHaveLength(0);
        await h.opener.open('demo');
        const session = h.loaded.sources[0]?.createSession(rigMemory());
        expect(h.facts()).toEqual(['three hearts']);
        session?.close();
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.opener.stateOf('demo')).toBe('described');
        for (let asks = 0; asks < 100; asks++) expect(h.facts()).toBeNull();
        await settle();
        expect(h.engines).toHaveLength(1);
        expect(h.opener.opens).toBe(1);
    });

    it('PLUGINLOAD-06, PLUGINLOAD-12: come from the plugin opened in place of one a wrapped game held', async () => {
        const h = await started();
        const opened = await h.opener.open('demo');
        if (!opened.success) throw new Error('the plugin did not open');
        const release = opened.value.hold();
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.facts()).toEqual(['three hearts']);
        release();
        h.clock.advance(CLOSE_AFTER_MS);
        expect(h.facts()).toBeNull();
        /* a hold is the plugin's, so a view asked while it is held opens the plugin again */
        h.opener.holdWhileRead('demo');
        expect(h.facts()).toBeNull();
        expect(await h.opener.open('demo')).toMatchObject({ success: true });
        h.clock.advance(10 * CLOSE_AFTER_MS);
        expect(h.facts()).toEqual(['three hearts']);
        expect(h.engines).toHaveLength(2);
    });

    it('PLUGINLOAD-06, PLUGINLOAD-08: a plugin that cannot be opened is tried for its views every 30 seconds, not at every state', async () => {
        const h = await started();
        h.opener.holdWhileRead('demo');
        fs.writeFileSync(`${h.dir}/live.js`, 'var other = 1;');
        for (let states = 0; states < 200; states++) {
            const asked = h.opener.opens;
            expect(h.facts()).toBeNull();
            /* the open it began is waited for: this ask joins it */
            if (h.opener.opens > asked) await h.opener.open('demo');
            h.clock.advance(500);
        }
        /* at the start, then once in each 30 of the 100 seconds */
        expect(h.engines).toHaveLength(4);
    });
});
