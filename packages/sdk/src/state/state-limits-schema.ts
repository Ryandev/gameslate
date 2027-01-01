import { z } from 'zod';
import { STATE_LIMITS } from './state-limits.js';

export const boundedId = () => z.string().max(STATE_LIMITS.idChars);
export const boundedText = () => z.string().max(STATE_LIMITS.textChars);

/** A record with bounded keys and at most `STATE_LIMITS.recordKeys` of them. */
export function boundedRecord<T extends z.ZodTypeAny>(value: T) {
    return z
        .record(boundedId(), value)
        .refine(r => Object.keys(r).length <= STATE_LIMITS.recordKeys, {
            message: `more than ${STATE_LIMITS.recordKeys} keys`,
        });
}
