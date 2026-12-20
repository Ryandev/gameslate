import { z } from 'zod';

/** A catalogue id: an item, counter, mission, … (its own module so catalogue parts can share it) */
export const CatalogueIdSchema = z
    .string()
    .regex(/^[A-Za-z0-9_:.-]+$/, 'ids are letters, digits and _ : . - only');
