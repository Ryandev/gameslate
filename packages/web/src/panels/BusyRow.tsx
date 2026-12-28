import { busyWords, type Busy } from '../settings/busy.js';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { SettingsIcon } from './SettingsIcons.js';

/* The job at the top of Settings (NOTICE-07): what is being built, how far, and a bar; one tap to the
 * page of the game being built, where its maps are (SETTINGS-550). It is the progress bar a screen
 * reader meets. */

/** The address of the page the row opens: the game's page in Games. The job names a game, and a
 * game's page is where its maps and its Build and Stop are; a game no loaded plugin lists has no
 * page, so the Games list opens (SETTINGS-552). */
export const busyHash = (busy: Busy): string =>
    hashOfGamePlace(busy.pluginId === null ? null : busy.job.gameId);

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
