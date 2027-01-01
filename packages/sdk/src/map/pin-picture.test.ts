import { describe, expect, it } from 'vitest';
import { actorNotesKey, bossNotesKeys, findPinPicture, hasBossPicture } from './pin-picture.js';

/* The one matching the app draws by and the count of pictures reads (SUPPORT-50). */

const NOTES = { crab: { picture: 'crab' }, big_crab: { picture: 'giant' }, eel: {} };
const built = { actors: new Set(['imp', 'giant']), icons: new Set(['sword']), actorNotes: NOTES };
const rules = [{ id: 'sword', match: { label: 'Sword' }, icon: 'sword' }];
const at = { pinRules: rules, locationId: 'keep' };
const pin = (label: string, kind: 'poi' | 'enemy' = 'poi', category?: string) => ({
    id: 'p',
    kind,
    label,
    category,
});

describe("a pin's picture", () => {
    it("SUPPORT-50: is the actor's, else the icon of the pack's rule for it there, else none", () => {
        expect(findPinPicture(pin('Imp', 'enemy'), built, at)).toEqual({
            folder: 'actors',
            id: 'imp',
        });
        expect(findPinPicture(pin('Sword'), built, at)).toEqual({ folder: 'icons', id: 'sword' });
        const there = { id: 'here', match: { label: 'Sword', at: 'keep' }, icon: 'sword' };
        const from = (locationId?: string) =>
            findPinPicture(pin('Sword'), built, { pinRules: [there], locationId });
        expect(from('keep')).toBeDefined();
        expect(from()).toBeUndefined();
        expect(findPinPicture(pin('Sword'), { ...built, icons: undefined }, at)).toBeUndefined();
    });

    it('MAP-632: is none for one the game calls "?", though it names its entry or a rule fits it', () => {
        const byKind = { pinRules: [{ id: 'k', match: { kind: 'enemy' }, icon: 'sword' }] };
        const unnamed = { ...pin('?', 'enemy'), notes: 'crab' };
        const drawn = { ...built, actors: new Set(['crab']) };
        const looked = { ...byKind, locationId: 'keep' };
        expect(findPinPicture({ ...unnamed, label: 'Crab' }, drawn, looked)?.id).toBe('crab');
        expect(findPinPicture(pin('Bat', 'enemy'), drawn, looked)?.id).toBe('sword');
        expect(findPinPicture(unnamed, drawn, looked)).toBeUndefined();
        expect(actorNotesKey(NOTES, unnamed)).toBeUndefined();
    });

    it("SUPPORT-50: a boss's pin names each boss in it, the longest name winning", () => {
        expect(bossNotesKeys(NOTES, pin('Big Crab and Eel', 'poi', 'bosses'))).toEqual([
            'big_crab',
            'eel',
        ]);
        expect(bossNotesKeys(NOTES, pin('Big Crab'))).toEqual([]);
    });

    it('SUPPORT-50: a boss has a picture when its card finds one that is built', () => {
        expect(hasBossPicture(pin('Big Crab and Eel', 'poi', 'bosses'), built, at)).toBe(true);
        expect(hasBossPicture(pin('Eel', 'poi', 'bosses'), built, at)).toBe(false);
        expect(hasBossPicture(pin('Crab', 'poi', 'bosses'), built, at)).toBe(false);
    });
});
