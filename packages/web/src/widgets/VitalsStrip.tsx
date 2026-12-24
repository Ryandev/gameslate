import type { LevelProgressView } from '../levelProgress.js';
import { vitalFillPct, type Vital } from '../vitals.js';
import { LevelBar } from './LevelBar.js';

/** Health and magic meters at the head of the Items page, for any pack with vital counters. */
export function VitalsStrip({
    vitals,
    context,
    levelProgress = null,
}: {
    vitals: Vital[];
    context?: string;
    /** the pack's level bar, after the meters (ITEMS-55) */
    levelProgress?: LevelProgressView | null;
}) {
    return (
        <div className={levelProgress ? 'vitals-strip has-level' : 'vitals-strip'}>
            {vitals.map(v => (
                <div
                    key={v.role}
                    className={`vital vital-${v.role}`}
                    role="meter"
                    aria-label={v.label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={vitalFillPct(v.pct)}
                    aria-valuetext={`${v.pct}%`}
                >
                    <span className="vital-label">{v.label}</span>
                    <span className="vital-track" aria-hidden="true">
                        <span className="vital-fill" style={{ width: `${vitalFillPct(v.pct)}%` }} />
                    </span>
                    <span className="vital-pct">{v.pct}%</span>
                </div>
            ))}
            {levelProgress && <LevelBar progress={levelProgress} className="vital" />}
            {context && <span className="vital-context">{context}</span>}
        </div>
    );
}
