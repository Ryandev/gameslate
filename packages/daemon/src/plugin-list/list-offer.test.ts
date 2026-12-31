import { describe, expect, it } from 'vitest';
import { pluginPermissions } from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from '../config/build-pins.js';
import { KNOWN_PLUGINS, pinAhead, type KnownEntry } from '../install/known-plugins.js';
import { listEntry, NEWER, PIN } from '../testing/plugin-list-release.js';
import { offerFor, updateStep } from './list-offer.js';
import type { KeptList } from './read-list.js';

/*
 * PLUGINS-16, 17: what a kept list lets an install use (never below the core's pin), and the step a newer verified version takes
 * step for a newer verified version (through `pinAhead`, the caller Settings' card uses).
 */

const NOW = Date.parse('2026-12-31T12:00:00Z');
const listed = (version: string): KnownEntry => {
    const { size: _size, ...fields } = listEntry(version);
    return { ...PIN, ...fields, manifest: { ...PIN.manifest, version } };
};
const kept = (...versions: string[]): KeptList => ({
    listed: versions.map(v => ({ entry: listed(v), size: 1000 })),
    expiresMs: NOW + 1000,
});

describe('what the list lets an install use', () => {
    it('PLUGINS-16: a verified higher version is offered; the pin when it is not higher', () => {
        expect(offerFor(PIN.id, KNOWN_PLUGINS, kept(NEWER), { nowMs: NOW })?.version).toBe(NEWER);
        expect(offerFor(PIN.id, KNOWN_PLUGINS, kept('0.0.1'), { nowMs: NOW })).toBe(PIN);
        expect(offerFor(PIN.id, KNOWN_PLUGINS, kept(PIN.version), { nowMs: NOW })).toBe(PIN);
    });

    it('PLUGINS-16: a list can never lower a pin, whatever it holds', () => {
        for (const v of ['0.0.1', '0.0.0', PIN.version])
            expect(offerFor(PIN.id, KNOWN_PLUGINS, kept(v), { nowMs: NOW })?.version).toBe(
                PIN.version,
            );
    });

    it('PLUGINS-16: an entry no higher than the installed version is not used', () => {
        expect(
            offerFor(PIN.id, KNOWN_PLUGINS, kept('98.0.0'), { nowMs: NOW, installed: '98.0.0' }),
        ).toBe(PIN);
        expect(
            offerFor(PIN.id, KNOWN_PLUGINS, kept('98.0.0'), { nowMs: NOW, installed: '97.0.0' })
                ?.version,
        ).toBe('98.0.0');
    });

    it('PLUGINS-17: a removed plugin installed again gets the list’s verified version, else the core’s pin', () => {
        expect(offerFor(PIN.id, KNOWN_PLUGINS, kept(NEWER), { nowMs: NOW })?.version).toBe(NEWER);
        expect(offerFor(PIN.id, KNOWN_PLUGINS, null, { nowMs: NOW })).toBe(PIN);
    });

    it('PLUGINS-16: a failed or expired list never lowers what the index allows', () => {
        expect(offerFor(PIN.id, KNOWN_PLUGINS, null, { nowMs: NOW })).toBe(PIN);
        expect(offerFor(PIN.id, KNOWN_PLUGINS, kept(NEWER), { nowMs: NOW + 2000 })).toBe(PIN);
        expect(
            offerFor('not-in-the-index', KNOWN_PLUGINS, kept(NEWER), { nowMs: NOW }),
        ).toBeUndefined();
    });
});

describe('what a newer verified version does, by permissions, game and sdk', () => {
    const accepted = pluginPermissions(PIN.manifest, PERMISSION_CONTEXT);
    const ahead = (held: typeof accepted) =>
        pinAhead(listed(NEWER), { version: PIN.version, permissions: held }, () => []);

    it('a version with no new permission installs by itself when no game runs, else waits for the game', () => {
        expect(updateStep(ahead(accepted), false)).toBe('install');
        expect(updateStep(ahead(accepted), true)).toBe('wait-for-game');
    });

    it('a version that adds a permission always waits for the player’s yes, game or not', () => {
        const held = accepted.slice(1);
        expect(accepted.length).toBeGreaterThan(0);
        expect(ahead(held)?.wants.length).toBeGreaterThan(0);
        expect(updateStep(ahead(held), false)).toBe('wait-for-yes');
        expect(updateStep(ahead(held), true)).toBe('wait-for-yes');
    });

    it('a version whose manifest needs a newer sdk waits and says so', () => {
        const needy = {
            ...listed(NEWER),
            manifest: { ...PIN.manifest, version: NEWER, minSdk: '999.0.0' },
        };
        const blocked = pinAhead(needy, { version: PIN.version, permissions: accepted }, () => []);
        expect(updateStep(blocked, false)).toBe('needs-newer-mabel');
    });

    it('nothing newer is no step', () => {
        expect(updateStep(null, false)).toBe('none');
        expect(
            updateStep(
                pinAhead(PIN, { version: PIN.version, permissions: accepted }, () => []),
                false,
            ),
        ).toBe('none');
    });
});
