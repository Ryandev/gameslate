import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pluginSwitchOn, pluginUpdatesPart } from './update-switch.js';

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-update-switch-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const configFile = () => path.join(dir, 'config.json');

describe('the plugins’ side of the one Updates switch', () => {
    it('UPDATES-36: a saved answer wins, else the updater’s saved answer, else on', () => {
        expect(pluginSwitchOn(dir, () => null)()).toBe(true);
        expect(pluginSwitchOn(dir, () => false)()).toBe(false);
        expect(pluginSwitchOn(dir, () => true)()).toBe(true);
        fs.writeFileSync(configFile(), JSON.stringify({ checkForPluginUpdates: true }));
        expect(pluginSwitchOn(dir, () => false)()).toBe(true);
        fs.writeFileSync(configFile(), JSON.stringify({ checkForPluginUpdates: false }));
        expect(pluginSwitchOn(dir, () => true)()).toBe(false);
    });

    it('UPDATES-36: turning it on saves the answer too, so nothing else decides it later, and what else config.json holds stays', () => {
        fs.writeFileSync(configFile(), JSON.stringify({ lanAccess: true }));
        const part = pluginUpdatesPart({
            configDir: dir,
            updaterOn: () => false,
            checkNow: () => Promise.resolve(),
            record: {
                read: () => ({ lastCheckAt: 9, lastSuccessAt: 8, lastFailure: 'unreadable' }),
            },
        });
        expect(part.on()).toBe(false);
        part.setOn(true);
        expect(JSON.parse(fs.readFileSync(configFile(), 'utf8'))).toEqual({
            lanAccess: true,
            checkForPluginUpdates: true,
        });
        expect(part.on()).toBe(true);
        /* replaced whole: nothing is left beside it, and the mode stays private */
        expect(fs.readdirSync(dir)).toEqual(['config.json']);
        expect(part.record()).toEqual({ lastCheckAt: 9, lastSuccessAt: 8, failure: 'unreadable' });
    });
});
