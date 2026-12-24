import type { LevelProgressView } from '../levelProgress.js';

/** The level bar and "320 to level 14" (MAP-123, ITEMS-55): text only where there is no bar. */
export function LevelBar({
    progress,
    className = '',
}: {
    progress: LevelProgressView;
    className?: string;
}) {
    const { fill, text } = progress;
    return (
        <div
            className={`level-bar ${className}`}
            role={fill === null ? undefined : 'meter'}
            aria-label="Level progress"
            aria-valuemin={fill === null ? undefined : 0}
            aria-valuemax={fill === null ? undefined : 100}
            aria-valuenow={fill === null ? undefined : Math.round(fill * 100)}
            aria-valuetext={fill === null ? undefined : text}
        >
            {fill !== null && (
                <span className="level-bar-track" aria-hidden="true">
                    <span className="level-bar-fill" style={{ width: `${fill * 100}%` }} />
                </span>
            )}
            <span className="level-bar-text">{text}</span>
        </div>
    );
}
