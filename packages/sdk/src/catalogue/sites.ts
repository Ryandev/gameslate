import type { Catalogue } from './catalogue.js';
import type { Condition } from '../condition.js';
import { collectReferences } from '../condition.js';
import { guideConditionSites, guideSections } from '../guide.js';
import { rowPinSites } from '../row-pins.js';
import { achievementSites } from './achievements.js';

/* Every place a catalogue holds a condition, labelled for the pack check's messages. */

export type Site = [string, Condition];

const siteIf = (where: string, cond: Condition | undefined): Site[] =>
    cond ? [[where, cond]] : [];

function missionSites(cat: Catalogue): Site[] {
    return cat.missions
        .flatMap((m): Site[] => [
            [`mission ${m.id}.done`, m.done],
            ...siteIf(`mission ${m.id}.failed`, m.failed),
            ...siteIf(`mission ${m.id}.availableWhen`, m.availableWhen),
            ...siteIf(`mission ${m.id}.when`, m.when),
            ...siteIf(`mission ${m.id}.revealWhen`, m.revealWhen),
            ...rowPinSites(`mission ${m.id}`, m.pins),
            ...(m.steps ?? []).map((st): Site => [`mission ${m.id} step ${st.id}`, st.done]),
        ])
        .concat(
            (cat.missionSections ?? []).flatMap(s =>
                siteIf(`mission section ${s.section}.revealWhen`, s.revealWhen),
            ),
        );
}

function pinRuleSites(cat: Catalogue): Site[] {
    return cat.pinRules.flatMap((r): Site[] => [
        ...siteIf(`pin rule ${r.id}.collectedBy`, r.collectedBy),
        ...siteIf(`pin rule ${r.id}.hiddenWhen`, r.hiddenWhen),
        ...siteIf(`pin rule ${r.id}.revealWhen`, r.revealWhen),
        ...siteIf(`pin rule ${r.id}.contextRevealWhen`, r.contextRevealWhen),
        ...siteIf(`pin rule ${r.id}.holdsRevealWhen`, r.holdsRevealWhen),
    ]);
}

function slotSites(cat: Catalogue): Site[] {
    return cat.inventoryLayouts.flatMap((layout): Site[] =>
        layout.kind === 'slotGrid'
            ? layout.slots.flatMap((slot): Site[] =>
                  typeof slot === 'string' || !('when' in slot)
                      ? []
                      : [[`layout ${layout.id} slot ${slot.id}.when`, slot.when]],
              )
            : [],
    );
}

function collectibleSites(cat: Catalogue): Site[] {
    return cat.collectibles.flatMap((set): Site[] => [
        ...siteIf(`collectibles ${set.id}.revealWhen`, set.revealWhen),
        ...(set.entries ?? []).flatMap((e): Site[] => [
            ...siteIf(`collectibles ${set.id}/${e.id}`, e.collectedBy),
            ...siteIf(`collectibles ${set.id}/${e.id}.revealWhen`, e.revealWhen),
            ...siteIf(`collectibles ${set.id}/${e.id}.when`, e.when),
        ]),
    ]);
}

/* SPOILERS-06, SPOILERS-18: the reveals on items, counters and layouts */
function revealSites(cat: Catalogue): Site[] {
    return [
        ...cat.items.flatMap(i => siteIf(`item ${i.id}.revealWhen`, i.revealWhen)),
        ...cat.counters.flatMap(c => siteIf(`counter ${c.id}.revealWhen`, c.revealWhen)),
        ...cat.inventoryLayouts.flatMap(l => siteIf(`layout ${l.id}.revealWhen`, l.revealWhen)),
    ];
}

/* REFMAN-47: a manual section's own `when` and `revealWhen` */
function manualSites(cat: Catalogue): Site[] {
    return (cat.manual?.sections ?? []).flatMap((s): Site[] => [
        ...siteIf(`manual section ${s.id}.when`, s.when),
        ...siteIf(`manual section ${s.id}.revealWhen`, s.revealWhen),
    ]);
}

/** Every place a condition appears, labelled for error messages. */
export function conditionSites(cat: Catalogue): Site[] {
    return [
        ...missionSites(cat),
        ...pinRuleSites(cat),
        ...guideConditionSites(guideSections(cat.reference, cat.itemGuide), cat.walkthrough),
        ...collectibleSites(cat),
        ...cat.chips.flatMap(chip => siteIf(`chip ${chip.id}`, chip.when)),
        ...(cat.counterRow ?? []).flatMap((cell): Site[] =>
            cell.kind === 'held' ? [[`counter row ${cell.id}`, cell.held]] : [],
        ),
        ...revealSites(cat),
        ...manualSites(cat),
        ...slotSites(cat),
        ...achievementSites(cat.achievements),
        ...Object.entries(cat.conditions ?? {}).map(([name, cond]): Site => [
            `condition ${name}`,
            cond,
        ]),
    ];
}

/** Every flag the catalogue's conditions read (sdk 0.5.4: the AI prompt keeps only these). */
export function catalogueFlagRefs(cat: Catalogue): Set<string> {
    return new Set(conditionSites(cat).flatMap(([, cond]) => collectReferences(cond).flags));
}
