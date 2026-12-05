import type { GameState, PackData } from '@gameslate/sdk';

/** A meter for a counter whose role is a vital (health, magic). */
export interface Vital {
    role: 'health' | 'magic';
    label: string;
    /** 0–100 */
    pct: number;
}

const VITAL_ROLES = ['health', 'magic'] as const;
type VitalRole = (typeof VITAL_ROLES)[number];
const isVital = (role: string | undefined): role is VitalRole => VITAL_ROLES.some(r => r === role);

/**
 * The pack's health and magic meters for this state, found by counter role (any game). A counter
 * the state doesn't report is untracked, so it has no meter, and neither does one without a
 * usable maximum.
 */
export function vitalsFor(pack: PackData | undefined, state: GameState | null): Vital[] {
    const counters = state?.counters ?? {};
    return (pack?.catalogue.counters ?? []).flatMap(c => {
        const role = c.role;
        if (!isVital(role)) return [];
        const value = counters[c.id];
        const max = typeof c.max === 'string' ? counters[c.max] : c.max;
        if (value === undefined || max === undefined || max <= 0) return [];
        const pct = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
        return [{ role, label: c.label, pct }];
    });
}
