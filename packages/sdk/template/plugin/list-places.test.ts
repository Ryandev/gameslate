import { readFileSync, writeFileSync } from 'node:fs';
import { listPlaceProblems, listPlacesOf, parseListPlaces } from '@mabelguide/sdk/testing';
import { expect, it } from 'vitest';
import plugin from './live.js';

/*
 * TEMPLATE-61. A pack's own list that a built map asks an entry of by its place (a pack's
 * `orderedLists`: list name → fact ids in order) may only grow at the end: a map built by an older
 * plugin asks by the old place, and a moved fact names another person or place, too early, until the
 * player builds again (Hollow Knight's people, #1642). `list-places.json` records each list as the
 * last release had it; this holds the lists now against it. Cutting a release writes the record:
 *
 *     MABEL_RECORD_LIST_PLACES=1 yarn run vitest run plugin/list-places.test.ts
 *
 * which refuses to write while a fact has moved. A pack that keeps no such list is named in a
 * warning, so a list that should be declared shows as missing.
 */

const recordFile = new URL('./list-places.json', import.meta.url);
const { places, without } = listPlacesOf(plugin.packs);
const recorded = parseListPlaces(JSON.parse(readFileSync(recordFile, 'utf8')));

it('names the packs that keep no ordered list', () => {
    if (without.length > 0) console.warn(`no ordered list declared by: ${without.join(', ')}`);
});

it('no recorded fact has moved from its place', () => {
    expect(listPlaceProblems(recorded, places)).toEqual([]);
});

it.skipIf(process.env.MABEL_RECORD_LIST_PLACES !== '1')('writes the places of this release', () => {
    expect(listPlaceProblems(recorded, places)).toEqual([]);
    writeFileSync(recordFile, `${JSON.stringify(places, null, 4)}\n`);
});
