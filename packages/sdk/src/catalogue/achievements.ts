import { z } from 'zod';
import { PackConditionSchema, type Condition } from '../condition.js';
import { duplicates } from '../arrays.js';
import type { KnownGoalPins } from '../map/goal-pins.js';
import { rowPinProblems } from '../row-pins.js';
import type { Site } from './sites.js';
import type { Catalogue } from './catalogue.js';
import { CatalogueIdSchema } from './id.js';

/*
 * A game's achievements list (ACHIEVE-01 to ACHIEVE-07, docs/specs/achievements.md). Clean room
 * (.claude/rules/data-licensing.md): a title and a description, and links the pack writes itself as
 * its own conditions. No field takes a trigger, a badge picture or an address: the schemas are
 * strict, so one can't come in beside the words.
 */

/* a control, a bidi or a zero-width character (Cc, Cf), a line or paragraph separator (Zl, Zp) or
 * a lone surrogate (Cs: with the `u` flag a pair is one character, so only a lone half matches) */
const HIDDEN_CHARACTER = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u;

/** Plain text the list's plugin gives: trimmed, not empty, up to `max`, no hidden character. */
const plainText = (max: number) =>
    z
        .string()
        .max(max)
        .refine(text => text.trim() === text && text !== '', 'must be trimmed and not empty')
        .refine(text => !HIDDEN_CHARACTER.test(text), 'must hold no control or hidden character');

/** ACHIEVE-21's limits, and ACHIEVE-30, 34, 35, 36, 37's (some are the writer's picks) */
export const ACHIEVEMENT_LIMITS = {
    /** an id (the writer's pick): longer than any real one, far short of a megabyte */
    id: 100,
    title: 120,
    description: 320,
    left: 120,
    noun: 40,
    whyNot: 200,
    note: 300,
    by: 160,
    offWhy: 160,
} as const;

const Id = CatalogueIdSchema.max(ACHIEVEMENT_LIMITS.id);

const thing = z
    .object({
        /** what is left, in the player's words */
        words: plainText(ACHIEVEMENT_LIMITS.title),
        /** shows this thing met */
        met: PackConditionSchema,
        /** until it holds, what is left never names this thing (ACHIEVE-28) */
        revealWhen: PackConditionSchema.optional(),
        /** a walkthrough step after which this one thing can no longer be got (ACHIEVE-27) */
        closesAfter: Id.optional(),
    })
    .strict();

/** ACHIEVE-30: exactly three shapes of `follow`, and no other. */
export const AchievementFollowSchema = z.union([
    z.object({ things: z.array(thing).min(1) }).strict(),
    z
        .object({
            once: z
                .object({ left: plainText(ACHIEVEMENT_LIMITS.left), met: PackConditionSchema })
                .strict(),
        })
        .strict(),
    z
        .object({
            number: z
                .object({
                    counter: Id,
                    target: z.number().positive(),
                    noun: plainText(ACHIEVEMENT_LIMITS.noun),
                })
                .strict(),
        })
        .strict(),
]);
export type AchievementFollow = z.infer<typeof AchievementFollowSchema>;

/** ACHIEVE-36: a chance the player can end at any time, not at a step of the story. */
export const AchievementClosesSchema = z
    .object({
        by: plainText(ACHIEVEMENT_LIMITS.by),
        soon: PackConditionSchema,
        gone: PackConditionSchema.optional(),
    })
    .strict();

const AchievementPlaceSchema = z.object({ pinId: Id, locationId: Id }).strict();

export const AchievementSchema = z
    .object({
        id: Id,
        title: plainText(ACHIEVEMENT_LIMITS.title),
        description: plainText(ACHIEVEMENT_LIMITS.description),
        follow: AchievementFollowSchema.optional(),
        place: AchievementPlaceSchema.optional(),
        /** the id of the Ref entry about the enemy */
        enemy: Id.optional(),
        easyToMiss: z.boolean().optional(),
        /** its words hide nothing (ACHIEVE-18) */
        safe: z.boolean().optional(),
        closesAfter: Id.optional(),
        closes: AchievementClosesSchema.optional(),
        group: plainText(ACHIEVEMENT_LIMITS.title).optional(),
        whyNot: plainText(ACHIEVEMENT_LIMITS.whyNot).optional(),
        note: plainText(ACHIEVEMENT_LIMITS.note).optional(),
    })
    .strict()
    .superRefine((a, ctx) => {
        if (a.closesAfter !== undefined && a.closes !== undefined)
            ctx.addIssue({ code: 'custom', message: 'closesAfter and closes are never both' });
        if (a.follow === undefined && a.whyNot === undefined)
            ctx.addIssue({ code: 'custom', message: 'one Mabel cannot follow needs a whyNot' });
        if (a.follow !== undefined && a.whyNot !== undefined)
            ctx.addIssue({ code: 'custom', message: 'one Mabel can follow has no whyNot' });
    });
export type Achievement = z.infer<typeof AchievementSchema>;

/** A real calendar day, `YYYY-MM-DD`. */
const CalendarDaySchema = z
    .string()
    .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/)
    .refine(day => {
        const [year = 0, month = 0, date = 0] = day.split('-').map(Number);
        const made = new Date(Date.UTC(year, month - 1, date));
        return (
            made.getUTCFullYear() === year &&
            made.getUTCMonth() === month - 1 &&
            made.getUTCDate() === date
        );
    }, 'not a real day');

/** ACHIEVE-04: who the words come from, and the day they were taken: both, or neither. */
export const AchievementCreditSchema = z
    .object({ from: z.literal('RetroAchievements'), date: CalendarDaySchema })
    .strict();

const AchievementListObjectSchema = z
    .object({
        credit: AchievementCreditSchema.optional(),
        /** the list doesn't fit the file (a randomizer's), ACHIEVE-37 */
        offWhen: PackConditionSchema.optional(),
        offWhy: plainText(ACHIEVEMENT_LIMITS.offWhy).optional(),
        entries: z.array(AchievementSchema),
    })
    .strict()
    .superRefine((list, ctx) => {
        if ((list.offWhen === undefined) !== (list.offWhy === undefined))
            ctx.addIssue({ code: 'custom', message: 'offWhen and offWhy come together' });
    });
/** A bare empty array is read as an empty list, the way a hand-written file may say it. */
export const AchievementListSchema = z.preprocess(
    value => (Array.isArray(value) && value.length === 0 ? { entries: [] } : value),
    AchievementListObjectSchema,
);
export type AchievementList = z.infer<typeof AchievementListObjectSchema>;

/** The list has achievements to show: absent or empty is no list (ACHIEVE-01). */
export const hasAchievements = (list: AchievementList | undefined): boolean =>
    list !== undefined && list.entries.length > 0;

/**
 * The conditions that show an achievement's `follow` met (ACHIEVE-03): every thing's, the one-time
 * one, or the counter reaching its target. None where it can't be followed.
 */
export function followConditions(achievement: Achievement): Condition[] {
    const follow = achievement.follow;
    if (!follow) return [];
    if ('things' in follow) return follow.things.map(thing => thing.met);
    if ('once' in follow) return [follow.once.met];
    return [{ counter: follow.number.counter, gte: follow.number.target }];
}

/* every condition the list holds, labelled for the pack check's messages */
export function achievementSites(list: AchievementList | undefined): Site[] {
    if (!list) return [];
    const own: Site[] = list.offWhen ? [['achievements.offWhen', list.offWhen]] : [];
    return [
        ...own,
        ...list.entries.flatMap((a): Site[] => {
            const where = `achievement ${a.id}`;
            const follow = a.follow;
            const followed: Site[] = [];
            if (follow && 'things' in follow) {
                follow.things.forEach((t, i) => {
                    followed.push([`${where}.things[${i}].met`, t.met]);
                    if (t.revealWhen)
                        followed.push([`${where}.things[${i}].revealWhen`, t.revealWhen]);
                });
            } else if (follow && 'once' in follow) {
                followed.push([`${where}.once.met`, follow.once.met]);
            }
            if (a.closes) {
                followed.push([`${where}.closes.soon`, a.closes.soon]);
                if (a.closes.gone) followed.push([`${where}.closes.gone`, a.closes.gone]);
            }
            return followed;
        }),
    ];
}

/* the walkthrough step ids an achievement (or one of its things) closes after, with where */
function closingSteps(a: Achievement): [string, string][] {
    const own: [string, string][] =
        a.closesAfter === undefined ? [] : [[`achievement ${a.id}.closesAfter`, a.closesAfter]];
    const things: [string, string][] =
        a.follow && 'things' in a.follow
            ? a.follow.things.flatMap((t, i): [string, string][] =>
                  t.closesAfter === undefined
                      ? []
                      : [[`achievement ${a.id}.things[${i}].closesAfter`, t.closesAfter]],
              )
            : [];
    return [...own, ...things];
}

/**
 * What the pack check reports of the list (ACHIEVE-07): an id used twice, a counter the pack
 * doesn't have, an enemy that is no Ref entry, a `closesAfter` that is no walkthrough step. An
 * unknown item, mark, counter or mission in a link is reported with the other conditions
 * (`achievementSites`); a place of the wrong shape is refused by the schema.
 */
export function achievementProblems(cat: Catalogue): string[] {
    const list = cat.achievements;
    if (!list) return [];
    const counters = new Set(cat.counters.map(c => c.id));
    const entries = new Set(cat.reference.flatMap(section => section.entries.map(e => e.id)));
    const steps = new Set((cat.walkthrough?.chapters ?? []).flatMap(c => c.steps.map(s => s.id)));
    return [
        ...duplicates(list.entries.map(a => a.id)).map(id => `duplicate achievement id "${id}"`),
        ...list.entries.flatMap(a => [
            ...(a.follow && 'number' in a.follow && !counters.has(a.follow.number.counter)
                ? [`achievement ${a.id}.number: unknown counter "${a.follow.number.counter}"`]
                : []),
            ...(a.enemy !== undefined && !entries.has(a.enemy)
                ? [`achievement ${a.id}.enemy: "${a.enemy}" is not a Ref entry`]
                : []),
            ...closingSteps(a)
                .filter(([, step]) => !steps.has(step))
                .map(([where, step]) => `${where}: "${step}" is not a walkthrough step`),
        ]),
    ];
}

/**
 * One problem for each achievement `place` no map has (ACHIEVE-29): a map can be built on the
 * player's PC, so a pack's own test passes the pins of the maps it builds, per place, as it does for
 * a mission's (`rowPinProblems`).
 */
export function achievementPlaceProblems(
    list: AchievementList | undefined,
    places: readonly KnownGoalPins[],
): string[] {
    const rows = (list?.entries ?? []).flatMap(a =>
        a.place ? [{ where: `achievement ${a.id}.place`, pins: [a.place] }] : [],
    );
    return rowPinProblems(rows, places);
}
