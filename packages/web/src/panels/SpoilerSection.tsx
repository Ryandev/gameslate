import { SPOILER_LEVEL_LABELS, SPOILER_LEVELS, type SpoilerLevel } from '@gameslate/sdk';
import { ChoiceRows, type ChoiceOption } from './ChoiceRows.js';

/*
 * The game's spoiler level in Settings (SPOILERS-01): a row per level, each with its sentence
 * (SETTINGS-354), the same rows the first-open pop-up (SpoilerFirstOpen.tsx) asks with.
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
    left: 'Shows what to do next. Everything after that stays a “?”.',
    all: 'Everything the guide knows, ahead or not.',
};

/** The three levels as rows, in order, each with its line (here and in the first-open question). */
export const SPOILER_LEVEL_OPTIONS: readonly ChoiceOption<SpoilerLevel>[] = SPOILER_LEVELS.map(
    l => ({ value: l, label: SPOILER_LEVEL_LABELS[l], help: SPOILER_LEVEL_HELP[l] }),
);

export function SpoilerLevelPicker(props: {
    level: SpoilerLevel;
    onChange: (level: SpoilerLevel) => void;
}) {
    return (
        <ChoiceRows
            legend="How much to show"
            look="settings"
            options={SPOILER_LEVEL_OPTIONS}
            value={props.level}
            onChange={props.onChange}
        />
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
            {/* on a plate: the rows' words read on any theme's page (THEME-02) */}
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
