import { z } from 'zod';

/** Why a check refused what it fetched: a check failed, so nothing was installed. */
export const UPDATE_REFUSALS = [
    'statement-signature',
    'statement-invalid',
    'statement-older',
    'statement-expired',
    'no-release-key',
    'manifest-signature',
    'manifest-invalid',
    'older-version',
    'zip-mismatch',
    'files-mismatch',
    'plugins-mismatch',
    'wrong-host',
    'too-large',
] as const;
export const UpdateRefusalSchema = z.enum(UPDATE_REFUSALS);
export type UpdateRefusal = z.infer<typeof UpdateRefusalSchema>;
