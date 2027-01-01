import type { ReferenceEntry } from '../../guide-schema.js';
import type { ActorFacts } from '../../map/actor-notes.js';
import { actorLabelToSlug } from '../../map/actor-slug.js';
import { findPinPicture } from '../../map/pin-picture.js';
import type { ManualKind } from '../../ref-manual-schema.js';
import { PANEL_IDS } from '../../theme/theme.js';
import {
    tally,
    type BuiltGame,
    type FoundCount,
    type FoundCounts,
    type FullCountInput,
} from './count-input.js';

/* The look's, the Manual's and Chat's features that the pack and the build settle (SUPPORT-50). */

const BOSS_WORD = /\bboss(es)?\b/i;

/* one page of an enemy or a boss, from the built enemy list or from the pack's own entries */
interface FoePage {
    /** its entry in the built list: what a live enemy names as its own */
    notes?: string | undefined;
    name: string;
    isBoss: boolean;
    /** whether the Manual opens it: an enemy of an undeclared list may be on the Map's cards alone */
    hasPage: boolean;
    hasPicture: boolean;
    facts: ActorFacts;
}

/* the filter choices that mean "a boss": the pack's own words for them */
function bossChoices({ catalogue }: FullCountInput): ReadonlyMap<string, ReadonlySet<string>> {
    const filters = catalogue.actorNotes?.reference?.filters ?? [];
    return new Map(
        filters.map(f => [
            f.id,
            new Set(f.choices.filter(c => BOSS_WORD.test(c.label)).map(c => c.id)),
        ]),
    );
}

const entryPicture = ({ icon, item }: ReferenceEntry, input: FullCountInput): string | undefined =>
    (item === undefined ? undefined : input.catalogue.items.find(i => i.id === item)?.icon) ?? icon;

/* the Manual lists them only when the pack says so: the built file alone feeds the Map's cards */
const isListDeclared = ({ catalogue }: FullCountInput): boolean =>
    catalogue.actorNotes?.reference !== undefined;

/* the enemies of a list the Manual doesn't draw, each with the entry the pack wrote for it, if any */
function pagesOfThePack(input: FullCountInput, built: BuiltGame): FoePage[] {
    const entries = new Map(
        input.catalogue.reference
            .flatMap(s => s.entries)
            .map(e => [actorLabelToSlug(e.title), e] as const),
    );
    return Object.entries(built.actorNotes ?? {}).flatMap(([notes, facts]) => {
        const entry = entries.get(facts.name === undefined ? notes : actorLabelToSlug(facts.name));
        const name = facts.name ?? entry?.title;
        if (name === undefined) return [];
        const icon = entry && entryPicture(entry, input);
        const hasPicture = icon !== undefined && built.icons.has(icon);
        return [{ notes, name, isBoss: false, hasPage: entry !== undefined, hasPicture, facts }];
    });
}

function foePages(input: FullCountInput, built: BuiltGame): FoePage[] {
    const bossOf = bossChoices(input);
    const listed = Object.entries(built.actorNotes ?? {}).flatMap(([notes, facts]): FoePage[] =>
        facts.name === undefined
            ? []
            : [
                  {
                      notes,
                      name: facts.name,
                      isBoss: Object.entries(facts.filters ?? {}).some(([filter, chosen]) =>
                          chosen.some(c => bossOf.get(filter)?.has(c) ?? false),
                      ),
                      hasPage: true,
                      hasPicture: facts.picture !== undefined && built.actors.has(facts.picture),
                      facts,
                  },
              ],
    );
    const ownPages = input.catalogue.reference
        .filter(s => BOSS_WORD.test(s.title))
        .flatMap(s => s.entries)
        .map((e): FoePage => {
            const icon = entryPicture(e, input);
            return {
                name: e.title,
                isBoss: true,
                hasPage: true,
                hasPicture: icon !== undefined && built.icons.has(icon),
                facts: {},
            };
        });
    return joined(isListDeclared(input) ? listed : pagesOfThePack(input, built), ownPages);
}

/* A boss in the enemy list and in a Bosses section is one boss, whichever of the two has its picture. Two
 * entries of one name in the list stay two: the Manual has a page for each. */
function joined(listed: readonly FoePage[], ownPages: readonly FoePage[]): FoePage[] {
    const key = (p: FoePage) => actorLabelToSlug(p.name);
    const own = new Map<string, FoePage>();
    for (const page of ownPages) {
        const hasPicture = page.hasPicture || (own.get(key(page))?.hasPicture ?? false);
        own.set(key(page), { ...page, hasPicture });
    }
    const names = new Set(listed.map(key));
    return [
        ...listed.map(page => {
            const other = own.get(key(page));
            if (other === undefined) return page;
            return { ...page, isBoss: true, hasPicture: page.hasPicture || other.hasPicture };
        }),
        ...[...own].filter(([name]) => !names.has(name)).map(([, page]) => page),
    ];
}

function countFoes(input: FullCountInput, built: BuiltGame): FoundCounts {
    const pages = foePages(input, built);
    const name = (p: FoePage) => p.name;
    const isListed = pages.some(p => p.notes !== undefined);
    /* what a page the pack wrote says of an enemy is in its own words: no code can tell */
    const isReadable =
        isListDeclared(input) || !pages.some(p => p.notes !== undefined && p.hasPage);
    const ordinary = pages.filter(p => !p.isBoss);
    const bosses = pages.filter(p => p.isBoss);
    /* a live enemy may name its entry or only itself: its mark is drawn by whichever it gives */
    const onTheMap = ({ name: label, notes }: FoePage) =>
        [undefined, notes].some(
            own =>
                findPinPicture({ id: '', kind: 'enemy', label, notes: own }, built, {
                    pinRules: input.catalogue.pinRules,
                    locationId: undefined,
                }) !== undefined,
        );
    return {
        ...(isListed && {
            'map.enemyPictures': tally(ordinary, name, onTheMap),
            'ref.enemies': tally(ordinary, name, p => p.hasPage),
            'ref.enemyPictures': tally(ordinary, name, p => p.hasPage && p.hasPicture),
        }),
        ...(isListed &&
            isReadable && {
                'ref.enemyStats': tally(pages, name, p => p.hasPage && p.facts.hp !== undefined),
                /* one with no drop on its page may drop nothing: only those that say so are told */
                'ref.enemyDrops': tally(
                    pages.filter(p => p.facts.drops !== undefined),
                    name,
                    p => p.hasPage,
                ),
                'ref.enemyPlaces': tally(
                    pages,
                    name,
                    p => p.hasPage && p.facts.where !== undefined,
                ),
            }),
        'ref.bosses': tally(bosses, name, () => true),
        'ref.bossPictures': tally(bosses, name, p => p.hasPicture),
    };
}

/* the entries of every page of a kind; undefined with no manual, which says of no page what it is */
function entriesOf({ catalogue }: FullCountInput, kind: ManualKind): ReferenceEntry[] | undefined {
    if (catalogue.manual === undefined) return undefined;
    const refs = new Set(
        catalogue.manual.sections.flatMap(s => (s.kind === kind && 'ref' in s ? [s.ref] : [])),
    );
    return catalogue.reference.filter(s => refs.has(s.id)).flatMap(s => s.entries);
}

const presence = (found: boolean, name: string): FoundCount =>
    tally(
        [name],
        n => n,
        () => found,
    );

function countLook({ theme }: FullCountInput, built: BuiltGame): FoundCounts {
    const isBuilt = (icon: string | undefined) => icon !== undefined && built.icons.has(icon);
    return {
        'look.logo': presence(isBuilt(theme?.logo), 'the logo'),
        'look.tabIcons': tally(
            PANEL_IDS,
            tab => tab,
            tab => isBuilt(theme?.tabIcons?.[tab]),
        ),
    };
}

/** What is counted of the look, the Manual and Chat. */
export function countManual(input: FullCountInput): FoundCounts {
    const { catalogue, theme, built } = input;
    const people = entriesOf(input, 'people');
    const waysOn = entriesOf(input, 'obstacles');
    const title = (e: ReferenceEntry) => e.title;
    const rooms = Object.values(built?.locations ?? {})
        .flatMap(l => l.map?.layers ?? [])
        .flatMap(l => (l.things ?? []).map(t => `${l.id} ${t.room}`));
    return {
        ...(built && countLook(input, built)),
        'look.colours': presence(Object.keys(theme?.colors ?? {}).length > 0, 'the colours'),
        ...(built && countFoes(input, built)),
        ...(built &&
            people && {
                'ref.peoplePictures': tally(people, title, e => {
                    const icon = entryPicture(e, input);
                    return icon !== undefined && built.icons.has(icon);
                }),
            }),
        ...(waysOn && { 'ref.waysOn': tally(waysOn, title, () => true) }),
        ...(built && {
            'chat.roomThings': tally(
                catalogue.roomThings === undefined ? [] : [...new Set(rooms)],
                r => r,
                () => true,
            ),
        }),
    };
}
