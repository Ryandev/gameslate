import { z } from 'zod';
import { MARKER, playerTextProblem } from './support-text.js';

/** A text field of a record: at most `max` characters, never the block's markers. */
export const textField = (max: number) =>
    z
        .string()
        .min(1)
        .max(max)
        .refine(text => !MARKER.test(text), 'must not hold the README block markers');

/** A text field players read (a note, a `seen`, a reason): `textField`, and none of the above. */
export const playerText = (max: number) =>
    textField(max).superRefine((text, ctx) => {
        const problem = playerTextProblem(text);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    });
