import path from 'node:path';
import { updateStatementRecord, type StatementRecord } from '../updates/statement-record.js';

/** The record of the newest key statement the updater verified, made directly for the daemon
 * (PLUGINS-107): `statement.json` in the install folder, and the updater's `update/` folder
 * beside `<appDir>` where an older build left `state.json`, whose statement it is still read
 * against. Where Mabel.cmd named no app folder, `update/` is the install folder's own. */
export function statementRecordFor(
    paths: { installedRoot: string },
    appDir: string | undefined,
): StatementRecord {
    const updateDir =
        appDir === undefined
            ? path.join(paths.installedRoot, 'update')
            : path.join(appDir, 'update');
    return updateStatementRecord(paths.installedRoot, updateDir);
}
