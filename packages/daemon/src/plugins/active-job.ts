import type { JobStatus } from '@mabelguide/sdk';
import type { RunningJob } from '../assets/job-worker.js';

/** The job being run: its status, and its worker once its downloads are in. */
export interface ActiveJob {
    status: JobStatus;
    running: RunningJob | null;
    /** cancelled before its worker started (while fetching its downloads) */
    cancelled: boolean;
    /** files of its folder are in one that is switched off, and weren't read (FILES-43) */
    leftOut: boolean;
    /** the place the player entered since the job began (MAP-332, tellPlace) */
    enteredPlace?: string | null;
    /** the game quit before the worker started: it starts as an ordinary build (MAP-481) */
    hurried?: boolean;
}
