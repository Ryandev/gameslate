import type { StatusStripView } from '@mabelguide/sdk';
import { IconMoon, IconSun } from '../icons.js';

/** A pack's thin status strip under the tab bar (e.g. MM's clock + Moonfall countdown). */
export function StatusStrip({ view }: { view: StatusStripView }) {
    return (
        <div
            className={`mm-moonfall-strip ${view.tone === 'warning' ? 'is-final-day' : ''}`}
            aria-label={view.label}
        >
            <div className="mm-moonfall-left">
                {view.icon === 'night' ? (
                    <IconMoon size={12} />
                ) : view.icon === 'day' ? (
                    <IconSun size={12} />
                ) : null}
                <span className="mm-moonfall-phase">{view.label}</span>
                {view.detail && (
                    <>
                        <span className="mm-moonfall-sep">·</span>
                        <span
                            className={`mm-moonfall-clock ${view.detailShort !== undefined ? 'strip-detail-wide' : ''}`}
                        >
                            {view.detail}
                        </span>
                        {view.detailShort !== undefined && (
                            <span className="mm-moonfall-clock strip-detail-narrow">
                                {view.detailShort}
                            </span>
                        )}
                    </>
                )}
            </div>
            {view.right && (
                <div className="mm-moonfall-right">
                    <span>{view.right}</span>
                </div>
            )}
            {view.progressPct !== undefined && (
                <div className="mm-moonfall-track" aria-hidden="true">
                    <div className="mm-moonfall-fill" style={{ width: `${view.progressPct}%` }} />
                </div>
            )}
        </div>
    );
}
