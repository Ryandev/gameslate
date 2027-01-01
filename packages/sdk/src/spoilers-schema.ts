import { z } from 'zod';
import { SPOILER_LEVELS } from './spoilers.js';

export const SpoilerLevelSchema = z.enum(SPOILER_LEVELS);
export type SpoilerLevel = z.infer<typeof SpoilerLevelSchema>;
