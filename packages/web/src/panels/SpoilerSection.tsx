import {
    SPOILER_LEVEL_LABELS,
    SPOILER_LEVELS,
    SpoilerLevelSchema,
    type SpoilerLevel,
} from '@gameslate/sdk';

/*
 * The game's spoiler level in Settings (SPOILERS-01): a dropdown, with the level's sentence under
 * it. The first-open pop-up (SpoilerFirstOpen.tsx) asks with radio buttons instead.
 */

export interface SpoilerSettings {
    /** the game it applies to; null with no game */
    gameTitle: string | null;
    level: SpoilerLevel;
    /** how many things the player revealed in this game */
    revealed: number;
    onLevel: (level: SpoilerLevel) => void;
    onHideRevealed: () => void;
}

/** One sentence per level: what the pages draw at it (SPOILERS-01, SPOILERS-03). */
export const SPOILER_LEVEL_HELP: Record<SpoilerLevel, string> = {
    found: 'Only what you’ve found or reached is named. The rest stays out of sight.',
    left: 'What’s left shows as “?” and counts, never what it is. Tap Reveal under one to see it.',
    all: 'Everything the guide knows, ahead or not.',
};

export function SpoilerLevelPicker(props: {
    level: SpoilerLevel;
    onChange: (level: SpoilerLevel) => void;
}) {
    return (
        <label className="ai-field spoiler-level">
            <span>How much to show</span>
            <select
                className="fm-input"
                value={props.level}
                onChange={e => {
                    const level = SpoilerLevelSchema.safeParse(e.currentTarget.value);
                    if (level.success) props.onChange(level.data);
                }}
            >
                {SPOILER_LEVELS.map(l => (
                    <option key={l} value={l}>
                        {SPOILER_LEVEL_LABELS[l]}
                    </option>
                ))}
            </select>
            <span className="spoiler-level-help">{SPOILER_LEVEL_HELP[props.level]}</span>
        </label>
    );
}

/** Settings → Spoilers (SPOILERS-01, SPOILERS-14). */
export function SpoilerSection(props: SpoilerSettings) {
    if (props.gameTitle === null) {
        return (
            <div className="settings-section spoiler-section">
                <p className="qr-help">Open a game to choose how much of it GameSlate shows.</p>
            </div>
        );
    }
    return (
        <div className="settings-section spoiler-section">
            <p className="qr-help">For {props.gameTitle}, on this device.</p>
            {/* on a plate: the dropdown's words read on any theme's page (THEME-02) */}
            <div className="settings-plate ai-fields">
                <SpoilerLevelPicker level={props.level} onChange={props.onLevel} />
                {props.revealed > 0 && (
                    <button type="button" className="tool-btn" onClick={props.onHideRevealed}>
                        {`Hide revealed again (${props.revealed})`}
                    </button>
                )}
            </div>
        </div>
    );
}
