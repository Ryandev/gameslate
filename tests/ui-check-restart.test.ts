import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { osFor } from '@mabelguide/sources';
import { RESTART_AFTER_MS, RESTART_STATUS } from '../packages/daemon/src/cli/stop.js';
import { RESTART_WAIT_MS } from '../packages/web/src/hooks/useRestart.js';
import * as check from '../tools/ui-check-restart.mjs';

/* What the browser check of a restart plays, held to the unit and to the code (STEAMENTRY-29). */

const unit = fs.readFileSync(path.join(import.meta.dirname, '../deploy/mabel.service'), 'utf8');

describe('the restart check and the unit', () => {
    it('STEAMENTRY-29: the check waits and ends as the code does', () => {
        expect(check.RESTART_STATUS).toBe(RESTART_STATUS);
        expect(check.RESTART_AFTER_MS).toBe(RESTART_AFTER_MS);
        expect(check.RESTART_WAIT_MS).toBe(RESTART_WAIT_MS);
    });

    it('STEAMENTRY-29: the unit’s own line is the one the offer asks for, and the unit starts a 75 again', () => {
        const { desktop } = osFor('linux');
        const env = { ...check.unitLine(unit), SYSTEMD_EXEC_PID: '812' };
        expect(desktop.startsAgain(env, 812)).toBe(true);
        expect(unit).toMatch(/^Restart=on-failure$/m);
        const never = /^RestartPreventExitStatus=(.*)$/m.exec(unit)?.[1]?.split(/\s+/) ?? [];
        expect(never).not.toContain(String(RESTART_STATUS));
        expect(() => check.unitLine('[Service]\n')).toThrow(/no MABEL_STARTS_AGAIN/);
    });
});
