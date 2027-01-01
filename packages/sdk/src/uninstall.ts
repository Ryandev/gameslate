import type { UninstallResponse } from './uninstall-schema.js';

/** The PC's own view of uninstalling it. */
export type UninstallView = Extract<UninstallResponse, { here: true }>;

/** Why the uninstaller didn't start, in a closed list the page words itself (never the
 * runtime's text, which holds paths and the user name). */
export const UNINSTALL_FAILURES = ['not-found', 'refused', 'failed'] as const;
