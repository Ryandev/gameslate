import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/* How often systemd starts Mabel again when it can't start (LINUXINSTALL-76, #1384). */

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const unit = fs.readFileSync(path.join(repoRoot, 'deploy/mabel.service'), 'utf8');
const lines = unit.split('\n');
const valueOf = (key: string): string | undefined =>
    lines.find(l => l.startsWith(`${key}=`))?.slice(key.length + 1);
const secondsOf = (key: string): number => Number(valueOf(key));

/** systemd's own curve: RestartSec, growing by a fixed ratio to RestartMaxDelaySec in RestartSteps */
const delayAfter = (restarts: number): number => {
    const first = secondsOf('RestartSec');
    const last = secondsOf('RestartMaxDelaySec');
    const steps = secondsOf('RestartSteps');
    return first * (last / first) ** (Math.min(restarts, steps) / steps);
};

describe('the unit when Mabel cannot start (LINUXINSTALL-76)', () => {
    it('LINUXINSTALL-76: still restarts on failure, the first time after 3 seconds', () => {
        expect(valueOf('Restart')).toBe('on-failure');
        expect(valueOf('RestartSec')).toBe('3');
    });

    it('LINUXINSTALL-76: each restart waits longer, up to a minute, and goes on at that pace', () => {
        expect(valueOf('RestartMaxDelaySec')).toBe('60');
        const steps = secondsOf('RestartSteps');
        expect(Number.isInteger(steps)).toBe(true);
        expect(steps).toBeGreaterThanOrEqual(2);
        expect(steps).toBeLessThanOrEqual(10);
        expect(delayAfter(1)).toBeGreaterThan(delayAfter(0));
        expect(delayAfter(steps)).toBeCloseTo(60);
        expect(delayAfter(steps + 100)).toBeCloseTo(60);
    });

    it('LINUXINSTALL-76: no start limit ends the trying, so a cause that passes brings Mabel back', () => {
        expect(unit).not.toMatch(/^StartLimit(Burst|IntervalSec)=/m);
    });

    it('LINUXINSTALL-76: a taken port still stays stopped (LINUXINSTALL-38)', () => {
        expect(valueOf('RestartPreventExitStatus')).toBe('98');
    });
});
