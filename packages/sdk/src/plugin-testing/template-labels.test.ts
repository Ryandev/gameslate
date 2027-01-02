import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/*
 * What the template's `next-step.test.ts` hands the check (TEMPLATE-59): the story a pack's walkthrough waits for
 * by pack id, the places by pack id with when each is visited, and a line for the choices that stand for no place.
 * The file is the plugin's own test and runs in a plugin's repo, so it is read here as text.
 */

const file = path.resolve(import.meta.dirname, '../../template/plugin/next-step.test.ts');
const source = fs.readFileSync(file, 'utf8');

describe('TEMPLATE-59: the template test of labels naming unseen', () => {
    it('takes a story by pack id beside the places, and plays it', () => {
        expect(source).toMatch(/const STORY: Record<string, Condition> = \{\};/);
        expect(source).toContain('storySamples(catalogue, placesOf(id), STORY[id])');
    });

    it('lets a place given say when it is visited', () => {
        expect(source).toMatch(/PLACES_GIVEN: Record<[^=]*reachedWhen\?: Condition/);
    });

    it('says which choices stand for no place, in one warning for the pack', () => {
        expect(source).toMatch(/if \(found\.unplaced\.length\)\s+console\.warn\(/);
        expect(source).toContain('found.unplaced.join');
    });
});
