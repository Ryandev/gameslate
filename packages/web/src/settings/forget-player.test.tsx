import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const caches = vi.hoisted(() => ({ packs: 0, meshes: 0 }));
vi.mock('../hooks/usePackData.js', async importOriginal => ({
    ...(await importOriginal<object>()),
    forgetKeptPacks: () => caches.packs++,
}));
vi.mock('../map/mesh-gl.js', async importOriginal => ({
    ...(await importOriginal<object>()),
    forgetKeptMeshes: () => caches.meshes++,
}));

const { DEVICE_KEYS, forgetPlayer, isPlayerKey } = await import('./forget-player.js');
const { STORAGE_KEYS } = await import('./appConfig.js');

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    caches.packs = 0;
    caches.meshes = 0;
});

describe('PAIRING-72: what a device found unpaired forgets', () => {
    it('PAIRING-72: the player’s data and the caches go, the device’s own preferences and AI key stay', () => {
        const player = [
            STORAGE_KEYS.lastGameId,
            STORAGE_KEYS.completedPins,
            STORAGE_KEYS.customPins,
            'mabel.chat.zelda',
            'mabel.events.zelda',
            'mabel.visited.zelda',
            'mabel.rebuildDismissed.zelda',
        ];
        const device = [STORAGE_KEYS.mapOptions, 'mabel.aiUsage', 'mabel.spoilers'];
        for (const k of [...player, ...device]) localStorage.setItem(k, '1');
        sessionStorage.setItem('mabel.viewedArea', '{}');
        sessionStorage.setItem('mabel.guideToShow', 'g1');
        sessionStorage.setItem('mabel.chatDraft', 'where do I');
        forgetPlayer();
        expect(player.filter(k => localStorage.getItem(k) !== null)).toEqual([]);
        expect(device.filter(k => localStorage.getItem(k) === null)).toEqual([]);
        expect(sessionStorage.getItem('mabel.viewedArea')).toBeNull();
        expect(sessionStorage.getItem('mabel.guideToShow')).toBeNull();
        expect(sessionStorage.getItem('mabel.chatDraft')).toBeNull();
        expect(caches).toEqual({ packs: 1, meshes: 1 });
    });

    it('PAIRING-72: every mabel. key the page writes is named as the player’s or the device’s', () => {
        const root = join(__dirname, '..');
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const e of readdirSync(dir, { withFileTypes: true })) {
                const p = join(dir, e.name);
                if (e.isDirectory()) walk(p);
                else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(p);
            }
        };
        walk(root);
        const found = new Set<string>();
        for (const f of files)
            for (const m of readFileSync(f, 'utf8').matchAll(/['"`](mabel\.[A-Za-z.]*)/g))
                if (m[1] !== undefined) found.add(m[1]);
        found.delete('mabel.local');
        /* the bare prefix of a message or a comment, and the tab's own saved area, guide and draft,
         * which forgetPlayer clears from the session */
        found.delete('mabel.');
        found.delete('mabel.viewedArea');
        found.delete('mabel.guideToShow');
        found.delete('mabel.chatDraft');
        /* the AI settings: named only by their own door (ai-settings.ts), never deleted */
        found.delete(['mabel', 'llmSettings'].join('.'));
        const unnamed = [...found].filter(
            k => !isPlayerKey(k) && !DEVICE_KEYS.includes(k) && !isPlayerKey(`${k}x`),
        );
        expect(unnamed).toEqual([]);
        expect(found.size).toBeGreaterThan(10);
    });
});
