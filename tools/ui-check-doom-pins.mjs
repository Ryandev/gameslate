import fs from 'node:fs';
import path from 'node:path';

/* The Doom fixture's E1M1 pin tags as MAP-108 has them: an objective's pin reads the objective's
 * label (the fixture lists no difficulty gates, so each of its objectives is active), the entry
 * pin its own. `objectivePins` are the own labels an objective's pin must not show. */
function doomPinTags(root) {
    const manifest = JSON.parse(
        fs.readFileSync(path.join(root, 'tools/fixtures/doom-freedoom/manifest.json'), 'utf8'),
    );
    const loc = manifest.locations['freedoom1.e1m1'];
    const labelOf = Object.fromEntries(loc.objectives.map(o => [o.id, o.label]));
    const pins = loc.map.layers.flatMap(l => l.landmarks);
    if (loc.objectives.some(o => o.difficulties || o.minDifficulty))
        throw new Error('the Doom fixture gates an objective by difficulty: read the active ones');
    const wanted = [];
    const objectivePins = [];
    for (const kind of ['entry', 'exit', 'objective']) {
        for (const lm of pins.filter(p => p.kind === kind)) {
            const objective = labelOf[lm.requiresObjective];
            if (lm.requiresObjective && objective === undefined)
                throw new Error(`pin "${lm.label}" needs an objective the fixture lacks`);
            wanted.push(objective ?? lm.label);
            if (objective !== undefined && objective !== lm.label) objectivePins.push(lm.label);
        }
    }
    return { wanted, objectivePins };
}

/* The pins the Doom demo shows: each one's tag is the objective's label where it needs one, and an
 * objective's pin no longer shows its own (MAP-108); `expect` is the demo's own. */
export function checkDoomPinTags(game, pinLabels, expect, root) {
    const { wanted, objectivePins } = doomPinTags(root);
    for (const label of wanted) {
        expect(game, pinLabels.includes(label), `map pin "${label}" missing`);
    }
    for (const own of objectivePins) {
        expect(game, !pinLabels.includes(own), `map pin "${own}" shows its own label (MAP-108)`);
    }
}
