import { createContext, useContext, type ReactNode } from 'react';
import type { PanelId } from '../settings/appConfig.js';
import { IconClose, IconSliders } from '../icons.js';

/** Which panel's inline options are open, shared by every page's title strip. */
export interface PanelOptionsState {
    openPanelOptions: PanelId | null;
    setOpenPanelOptions: (next: PanelId | null) => void;
}

export interface PanelChromeProps extends PanelOptionsState {
    /** the page's title strip, drawn first in its scrolling column so it scrolls with the cards
     * (SHELL-08); required, so a page can't drop its title unnoticed (null in a component test) */
    titleStrip: ReactNode;
}

function OptionsButton(
    props: PanelOptionsState & {
        optionsFor: { id: PanelId; label: string };
    },
) {
    const { optionsFor, openPanelOptions, setOpenPanelOptions } = props;
    return (
        <button
            type="button"
            className={`tool-btn icon-only ${openPanelOptions === optionsFor.id ? 'active' : ''}`}
            aria-label={`${optionsFor.label} panel options`}
            title={`${optionsFor.label} panel options`}
            onClick={() =>
                setOpenPanelOptions(openPanelOptions === optionsFor.id ? null : optionsFor.id)
            }
        >
            <IconSliders />
        </button>
    );
}

/** The pages with options of their own, opened from their title strip (the Map's are in its
 * toolbar). */
export const PAGES_WITH_OPTIONS: ReadonlySet<PanelId> = new Set<PanelId>([
    'inventory',
    'missions',
    'chat',
]);

/**
 * A page's title strip (SHELL-08): its name, and its options button at the right end where it
 * has options. Every page but the Map has one.
 */
export function PageTitleStrip(
    props: PanelOptionsState & {
        title: string;
        /** the panel whose options the button opens, with the app's name for it; none, no button */
        optionsFor: { id: PanelId; label: string } | null;
    },
) {
    return (
        <div className="p-page-tools">
            <h1 className="p-page-title">{props.title}</h1>
            {props.optionsFor && <OptionsButton {...props} optionsFor={props.optionsFor} />}
        </div>
    );
}

/** The options block that opens under a panel's header. */
export function InlineOptions(props: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <div className="inline-panel-options">
            <div className="pop-title">
                <span>{props.title}</span>
                <button
                    type="button"
                    className="plain-icon-btn"
                    aria-label="Close"
                    onClick={props.onClose}
                >
                    <IconClose />
                </button>
            </div>
            {props.children}
        </div>
    );
}

/** Under Settings' pages a switch says "On" or "Off" in words, with a mark, and draws no icon
 * (SETTINGS-163, 165, 320); everywhere else it is the check box it was. */
export const SwitchInWords = createContext(false);

/** A labelled on/off row with a green switch (SETTINGS-500), announced as a switch with its state
 * and named by its label (SETTINGS-505); a button's own keys (Space, Enter) turn it. */
export function OptionToggle(props: {
    label: string;
    checked: boolean;
    onToggle: () => void;
    /** shown as it is, but can't be changed here (PAIRING-17) */
    disabled?: boolean;
    /** a line of help under the label */
    line?: string;
    /** a picture before the words, as a row of the front page has (SETTINGS-553) */
    icon?: ReactNode;
}) {
    const inWords = useContext(SwitchInWords);
    return (
        <button
            type="button"
            className={`opt-row-btn${props.icon !== undefined ? ' settings-row' : ''}`}
            onClick={props.onToggle}
            disabled={props.disabled}
            role="switch"
            aria-checked={props.checked}
        >
            {props.icon !== undefined && (
                <span className="settings-row-icon" aria-hidden="true">
                    {props.icon}
                </span>
            )}
            {props.line === undefined ? (
                <span
                    className={`opt-row-label${props.icon !== undefined ? ' settings-row-title' : ''}`}
                >
                    {props.label}
                </span>
            ) : (
                <span className="plugin-row-text">
                    <span className="opt-row-label has-line">{props.label}</span>
                    <span className="plugin-row-line">{props.line}</span>
                </span>
            )}
            {inWords ? (
                <span className="opt-word">{props.checked ? '● On' : '○ Off'}</span>
            ) : (
                <span className={`switch ${props.checked ? 'on' : ''}`} aria-hidden="true" />
            )}
        </button>
    );
}

/** A panel's options popover: one on/off row per boolean option. */
export function OptionTogglesPopover<
    T extends Partial<Record<K, boolean>>,
    K extends keyof T & string,
>(props: {
    title: string;
    rows: ReadonlyArray<readonly [K, string]>;
    options: T;
    onChange: (next: T) => void;
    onClose: () => void;
}) {
    const { options } = props;
    return (
        <InlineOptions title={props.title} onClose={props.onClose}>
            {props.rows.map(([key, label]) => {
                const checked = Boolean(options[key]);
                return (
                    <OptionToggle
                        key={key}
                        label={label}
                        checked={checked}
                        onToggle={() => props.onChange({ ...options, [key]: !checked })}
                    />
                );
            })}
        </InlineOptions>
    );
}
