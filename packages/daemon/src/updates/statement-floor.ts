import { SeenStatementSchema, type SeenStatement } from './signed-files.js';
import floorFile from './statement-floor.json' with { type: 'json' };

/*
 * The lowest key statement this build accepts (UPDATES-35): a serial and the sha256 of the
 * statement at that serial. A fresh install has seen no statement, so without it an older one,
 * and the release key it names, would be accepted after a key change or a revocation. Both roads
 * (the updater and the plugin list) are given it as their floor. It is raised by hand, in
 * `statement-floor.json`, in the change that makes a new statement, never lowered.
 */
export const BUILT_IN_STATEMENT_FLOOR: SeenStatement = SeenStatementSchema.parse(floorFile);
