import { busyWords, type Busy } from '../settings/busy.js';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { SettingsIcon } from './SettingsIcons.js';

/* The job at the top of Settings (NOTICE-07): what is being built, how far, and a bar; one tap to the
 * page of the plugin that is working. It is the progress bar a screen reader meets. */

/** The address of the page the row opens: the working plugin's, else the list. */
export const busyHash = (busy: Busy): string =>
    hashOfPluginPlace(busy.pluginId === null ? null : { id: busy.pluginId, credits: false });

/** The row's bar, as full as the job is done; no value before the parts are counted. */
export function BusyBar(props: { busy: Busy; label: string; detail: string }) {
    const { fraction } = props.busy;
    return (
        <span
            className={`busy-bar${fraction === null ? ' is-unknown' : ''}`}
            role="progressbar"
            aria-label={props.label}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={fraction === null ? undefined : Math.round(fraction * 100)}
            aria-valuetext={props.detail}
        >
            <span
                style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
            />
        </span>
    );
}

export function BusyRow(props: { busy: Busy; onOpen: (busy: Busy) => void }) {
    const { title, detail } = busyWords(props.busy);
    return (
        <section className="settings-busy">
            <a
                className="settings-row settings-busy-row"
                href={busyHash(props.busy)}
                onClick={e => {
                    e.preventDefault();
                    props.onOpen(props.busy);
                }}
            >
                <span className="plugin-row-text">
                    <span className="settings-row-title">{title}</span>
                    <span className="plugin-row-line">{detail}</span>
                </span>
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
                <BusyBar busy={props.busy} label={title} detail={detail} />
            </a>
        </section>
    );
}
