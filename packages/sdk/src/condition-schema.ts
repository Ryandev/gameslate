import { z } from 'zod';
import type { Condition } from './condition.js';

/* The schemas of a condition, apart from its type and `evaluate`: a plugin's code that only
 * evaluates conditions bundles none of zod (TEMPLATE-36). */

function buildConditionSchema(allowRef: boolean): z.ZodType<Condition> {
    let union: z.ZodType<Condition> | undefined;
    const self: z.ZodType<Condition> = z.lazy(
        () =>
            (union ??= z.union([
                z.object({ has: z.string().min(1) }).strict(),
                z.object({ flag: z.string().min(1) }).strict(),
                z
                    .object({
                        bit: z
                            .object({
                                set: z.string().min(1),
                                index: z.number().int().nonnegative(),
                                mask: z.number().int().min(1).max(255),
                            })
                            .strict(),
                    })
                    .strict(),
                z
                    .object({
                        byte: z
                            .object({
                                set: z.string().min(1),
                                index: z.number().int().nonnegative(),
                                eq: z.number().int().min(0).max(255),
                            })
                            .strict(),
                    })
                    .strict(),
                z
                    .object({
                        counter: z.string().min(1),
                        gte: z.number().optional(),
                        lte: z.number().optional(),
                    })
                    .strict(),
                z.object({ mission: z.string().min(1) }).strict(),
                z.object({ at: z.string().min(1) }).strict(),
                z.object({ difficulty: z.string().min(1) }).strict(),
                z.object({ variant: z.string().min(1) }).strict(),
                /* never in a map file or an actor-notes file: they hold no table (NAMEDCOND-08) */
                z
                    .object({ ref: z.string().min(1) })
                    .strict()
                    .refine(() => allowRef, {
                        message: 'a { ref } is only for a pack catalogue, which names conditions',
                    }),
                z.object({ all: z.array(self).min(1) }).strict(),
                z.object({ any: z.array(self).min(1) }).strict(),
                z.object({ not: self }).strict(),
            ])),
    );
    return self;
}

/* Built once each: z.lazy calls its getter on every parse, so a union built inside it was rebuilt
 * for each condition parsed, nested ones included. Reading SotN's map manifest held the daemon's
 * event loop for 1.4 s (profiled on the gaming PC, 2026-12-19). */
/** A condition in a map, navigation or actor-notes file: no `{ ref }`, those files have no table. */
export const ConditionSchema: z.ZodType<Condition> = buildConditionSchema(false);
/** A condition in a pack's catalogue, where `{ ref }` names one of its `conditions`. */
export const PackConditionSchema: z.ZodType<Condition> = buildConditionSchema(true);
