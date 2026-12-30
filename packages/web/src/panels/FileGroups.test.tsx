import { describe, expect, it, vi } from 'vitest';
import type { ReadPlace } from '@gameslate/sdk';
import { render } from '../testing/render.js';
import { FileGroups, type FolderSwitch } from './FileGroups.js';

/* The one drawing of what a plugin reads (FILES-34 to 38, SETTINGS-854, 855). */

const HOME = '/home/user';
const PLACES: ReadPlace[] = [
    { folder: '~/Games/X', sub: null, files: ['*.o2r', 'pack.zip'], here: true },
    { folder: '~/Games/X', sub: 'mods', files: ['*.o2r'], here: false },
    { folder: '~/Downloads', sub: '*', files: ['*.o2r'] },
];
const sw = (over: Partial<FolderSwitch> = {}): FolderSwitch => ({
    folder: '~/Games/X',
    on: true,
    usable: true,
    saving: false,
    shared: undefined,
    onPress: vi.fn(),
    ...over,
});
const draw = (over: Partial<Parameters<typeof FileGroups>[0]> = {}) =>
    render(<FileGroups places={PLACES} home={HOME} {...over} />);
const rows = (r: ReturnType<typeof draw>) =>
    [...r.container.querySelectorAll('li')].map(li => li.textContent);
const switches = (r: ReturnType<typeof draw>) => [
    ...r.container.querySelectorAll<HTMLButtonElement>('[role="switch"]'),
];

describe('FileGroups', () => {
    it('FILES-34, 35, 37, 38: says each kind, then every folder in full with what the PC found', () => {
        const r = draw();
        expect(
            [...r.container.querySelectorAll('.file-group-head')].map(e => e.textContent),
        ).toEqual(['Reads .o2r files from:', 'Reads pack.zip from:']);
        expect(rows(r)).toEqual([
            '/home/user/Games/X Found on this PC',
            'Each folder inside /home/user/Downloads',
            '/home/user/Games/X/modsNot found on this PC',
            '/home/user/Games/X Found on this PC',
        ]);
        expect(r.text()).not.toMatch(/[~*]/);
        /* nothing is folded, and no press is needed to see it */
        expect(r.container.querySelector('details, summary, button')).toBeNull();
    });

    it('FILES-36, 37: a place said once says none of its folders was found', () => {
        const disc = (root: string, here: boolean): ReadPlace[] => [
            { folder: `${root}/map`, sub: null, files: ['*.msb'], here },
            { folder: `${root}/chr`, sub: null, files: ['*.chrbnd'], here },
        ];
        const r = draw({ places: [...disc('~/A', true), ...disc('~/B', false)] });
        expect(r.text()).toContain(
            'Reads the same folders and files as in /home/user/A, from:/home/user/BNone of these found on this PC',
        );
    });

    const MODS: ReadPlace = { folder: '~/Games/X', sub: 'mods', files: ['*.o2r'], here: true };
    const OWN: ReadPlace = { folder: '~/Games/X/mods', sub: null, files: ['*.o2r'], here: true };

    it('FILES-43: a subfolder that is off while the folder around it is on has its own switch, or none, never the other’s', () => {
        const off: ReadPlace = { ...MODS, blocked: 'folder' };
        const onPress = vi.fn();
        const own = sw({ folder: '~/Games/X/mods', on: false, onPress });
        const withOwn = draw({ places: [off], switches: [sw(), own] });
        expect(rows(withOwn)).toEqual(['/home/user/Games/X/mods Found on this PC']);
        const [shown] = switches(withOwn);
        expect(shown?.getAttribute('aria-checked')).toBe('false');
        shown?.click();
        expect(onPress).toHaveBeenCalledTimes(1);
        const without = draw({ places: [off], switches: [sw()] });
        expect(rows(without)).toEqual([
            '/home/user/Games/X/modsFound on this PC, and switched off',
        ]);
        expect(switches(without)).toEqual([]);
        /* the folder around it off: that is the switch that decides what is read through it */
        const around = draw({
            places: [off],
            switches: [sw({ on: false }), sw({ folder: own.folder })],
        });
        expect(switches(around)[0]?.getAttribute('aria-checked')).toBe('false');
    });

    it('FILES-43, 44: a folder read by its own name and through the one around it is one bullet, with its own switch', () => {
        const r = draw({
            places: [{ ...MODS, blocked: 'folder' }, OWN],
            switches: [sw({ on: false }), sw({ folder: '~/Games/X/mods' })],
        });
        expect(rows(r)).toEqual(['/home/user/Games/X/mods Found on this PC']);
        expect(switches(r)[0]?.getAttribute('aria-checked')).toBe('true');
    });

    it('FILES-43: "Each folder inside" says some of them are off, while its own switch is on', () => {
        const each: ReadPlace = { ...MODS, sub: '*', offInside: true };
        const said = (on?: boolean) =>
            rows(draw({ places: [each], switches: on === undefined ? [] : [sw({ on })] }))[0];
        const line = 'Folders inside it that are switched off are not read';
        expect(said(true)).toContain(line);
        expect(said()).toContain(line);
        expect(said(false)).not.toContain(line);
    });

    it('FILES-39: a found folder no map is built from says so, with no tick, after those that are', () => {
        const at = (name: string, unused?: 'empty' | 'other'): ReadPlace => ({
            folder: `~/${name}`,
            sub: null,
            files: ['*.iso'],
            here: true,
            ...(unused ? { unused } : {}),
        });
        const r = draw({ places: [at('a', 'empty'), at('b', 'other'), at('c')] });
        expect(rows(r)).toEqual([
            '/home/user/c Found on this PC',
            '/home/user/aFound on this PC, but GameSlate found nothing to read in it',
            '/home/user/bFound on this PC, but not read',
        ]);
        expect(r.container.querySelectorAll('.file-group-here')).toHaveLength(1);
    });

    it('FILES-41: a missing folder that is switched off says so, and is written out by itself', () => {
        const disc = (root: string, blocked?: ReadPlace['blocked']): ReadPlace[] =>
            ['map', 'chr'].map(name => ({
                folder: `${root}/${name}`,
                sub: null,
                files: [`*.${name}`],
                here: false,
                ...(blocked && name === 'map' ? { blocked } : {}),
            }));
        const r = draw({ places: [...disc('~/A'), ...disc('~/B', 'folder')] });
        expect(rows(r)).toEqual([
            '/home/user/B/mapNot found on this PC, and switched off',
            '/home/user/B/chrNot found on this PC',
            '/home/user/ANone of these found on this PC',
        ]);
        /* its game blocked, not the folder: nothing of the folder to say */
        const [one] = disc('~/B', 'game');
        expect(rows(draw({ places: one ? [one] : [] }))).toEqual([
            '/home/user/B/mapNot found on this PC',
        ]);
    });

    it('FILES-41: a found folder that is off says so where no switch does, with no tick', () => {
        const at = (name: string, blocked?: ReadPlace['blocked']): ReadPlace => ({
            folder: `~/${name}`,
            sub: null,
            files: ['*.iso'],
            here: true,
            ...(blocked ? { blocked } : {}),
        });
        const places = [at('a'), at('b', 'folder'), at('c', 'game')];
        const asked = draw({ places });
        expect(rows(asked)).toEqual([
            '/home/user/a Found on this PC',
            '/home/user/bFound on this PC, and switched off',
            '/home/user/cFound on this PC, but not read',
        ]);
        expect(asked.container.querySelectorAll('.is-missing')).toHaveLength(2);
        /* on the game's own page the switch says it */
        const page = draw({
            places,
            switches: ['~/b', '~/c'].map(folder => sw({ folder, on: false })),
        });
        expect(page.container.querySelectorAll('.file-group-here')).toHaveLength(3);
        expect(page.container.querySelectorAll('.is-missing')).toHaveLength(0);
    });

    it('FILES-41: a subfolder missing from a refused folder is said to be missing, not found', () => {
        const mods: ReadPlace = {
            ...{ folder: '~/a', sub: 'mods', files: ['*.zip'] },
            ...{ here: false, unused: 'other' },
        };
        expect(rows(draw({ places: [mods] }))).toEqual(['/home/user/a/modsNot found on this PC']);
    });

    it('draws a manifest’s text as text', () => {
        const r = draw({ places: [{ folder: '~/<b>x</b>', sub: null, files: ['<i>y</i>'] }] });
        expect(r.text()).toContain('<b>x</b>');
        expect(r.text()).toContain('<i>y</i>');
        expect(r.container.querySelector('b, i')).toBeNull();
    });

    it('SETTINGS-855: one folder’s bullets show one switch: the same state, and any of them presses it', () => {
        const onPress = vi.fn();
        const r = draw({ switches: [sw({ onPress })] });
        const all = switches(r);
        /* the folder under two headings and its mods; Downloads has no permission to show */
        expect(all).toHaveLength(3);
        expect(all.map(b => b.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true']);
        for (const b of all) r.click(b);
        expect(onPress).toHaveBeenCalledTimes(3);
        const off = switches(draw({ switches: [sw({ on: false })] }));
        expect(off.map(b => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
        expect(all[0]?.getAttribute('aria-label')).toBe('/home/user/Games/X');
    });

    it('SETTINGS-855: all wait while it is saved, and say so; one that may not be changed is not pressable', () => {
        const saving = draw({ switches: [sw({ saving: true, shared: 'Also used by Y' })] });
        expect(switches(saving).map(b => b.disabled)).toEqual([true, true, true]);
        expect(saving.text().match(/Saving…/g)).toHaveLength(3);
        expect(switches(draw({ switches: [sw({ usable: false })] })).every(b => b.disabled)).toBe(
            true,
        );
    });

    it('SETTINGS-854: says which other games use the folder, on its own bullet', () => {
        const r = draw({ switches: [sw({ shared: 'Also used by Doom II' })] });
        expect(rows(r)[0]).toBe('/home/user/Games/X Found on this PCAlso used by Doom II');
        expect(rows(r).find(t => t?.includes('Downloads'))).not.toContain('Also used by');
    });
});
