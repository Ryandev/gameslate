import type { ReactNode } from 'react';
import type { PanelId } from '../appConfig.js';
import { IconCheck, IconClose, IconSliders } from '../icons.js';

/** Which panel's inline options are open, shared by every panel's header. */
export interface PanelChromeProps {
    openPanelOptions: PanelId | null;
    setOpenPanelOptions: (next: PanelId | null) => void;
}

function OptionsButton(
    props: PanelChromeProps & {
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

/** A panel's options button, at the top of its page (the bar holds only the pages and the cog). */
export function PanelHeader(
    props: PanelChromeProps & {
        /** the panel whose options the sliders button toggles */
        optionsFor: { id: PanelId; label: string };
    },
) {
    return (
        <div className="p-page-tools">
            <OptionsButton {...props} />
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

/** A labelled on/off row with a check box. */
export function OptionToggle(props: { label: string; checked: boolean; onToggle: () => void }) {
    return (
        <button type="button" className="opt-row-btn" onClick={props.onToggle}>
            <span>{props.label}</span>
            <span className={`chk ${props.checked ? 'on' : ''}`}>
                {props.checked ? <IconCheck /> : null}
            </span>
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
