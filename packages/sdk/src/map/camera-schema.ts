import { z } from 'zod';

/** A floor's camera (MAP-544): the rows of a 3x4 matrix, twelve finite numbers. */
const N = z.number().finite();
export const CameraSchema = z.tuple([N, N, N, N, N, N, N, N, N, N, N, N]);
