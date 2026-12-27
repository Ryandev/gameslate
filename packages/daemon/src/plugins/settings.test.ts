import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginSettings, SWITCHES_UNUSABLE } from './settings.js';

let dir = '';
let lines: string[] = [];
const file = () => path.join(dir, 'plugins.json');
const settings = () => new PluginSettings(dir, line => lines.push(line));
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-plugin-settings-'));
    lines = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('PluginSettings', () => {
    it('SETTINGS-177: an absent file means every switch is on', () => {
        const s = settings();
        expect(s.isOn('p', 'live')).toBe(true);
        expect(s.isOn('p', 'assets')).toBe(true);
        expect(s.problem()).toBeNull();
    });

    it('SETTINGS-177: a switch is kept, read by another instance, and switched on again', () => {
        expect(settings().set('p', 'live', false)).toBeNull();
        expect(settings().isOn('p', 'live')).toBe(false);
        expect(settings().isOn('p', 'assets')).toBe(true);
        expect(settings().set('p', 'live', true)).toBeNull();
        expect(settings().isOn('p', 'live')).toBe(true);
    });

    it.each([
        ['not JSON', '{nope'],
        ['empty', ''],
        ['truncated', '{"off":{"p":["live"'],
        ['the wrong shape', '{"off":"p"}'],
        ['an unknown feature', '{"off":{"p":["nope"]}}'],
    ])(
        'SETTINGS-177: a file that is %s reads every switch off and is never replaced',
        (_n, text) => {
            fs.writeFileSync(file(), text);
            const s = settings();
            expect(s.isOn('p', 'live')).toBe(false);
            expect(s.isOn('other', 'assets')).toBe(false);
            expect(s.problem()).toBe(SWITCHES_UNUSABLE);
            expect(s.set('p', 'live', true)).toBe(SWITCHES_UNUSABLE);
            expect(fs.readFileSync(file(), 'utf8')).toBe(text);
            expect(
                lines.some(
                    l =>
                        l.includes(SWITCHES_UNUSABLE) &&
                        l.includes(file()) &&
                        l.includes('damaged:'),
                ),
            ).toBe(true);
            expect(lines.join('\n')).not.toContain('"p"');
        },
    );

    it('SETTINGS-177: a file that is a folder (can not be read) reads every switch off', () => {
        fs.mkdirSync(file());
        const s = settings();
        expect(s.isOn('p', 'live')).toBe(false);
        expect(s.problem()).toBe(SWITCHES_UNUSABLE);
        expect(s.set('p', 'live', false)).toBe(SWITCHES_UNUSABLE);
        expect(fs.statSync(file()).isDirectory()).toBe(true);
        expect(lines.some(l => l.includes("can't be read:"))).toBe(true);
    });

    it('SETTINGS-177: a fix by hand takes effect at once, and the problem is logged once', () => {
        fs.writeFileSync(file(), '{nope');
        const s = settings();
        s.isOn('p', 'live');
        s.isOn('p', 'live');
        s.problem();
        expect(lines).toHaveLength(1);
        fs.writeFileSync(file(), '{"off":{"p":["assets"]}}');
        expect(s.problem()).toBeNull();
        expect(s.isOn('p', 'live')).toBe(true);
        expect(s.isOn('p', 'assets')).toBe(false);
    });
});
