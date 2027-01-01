import { useEffect, useState } from 'react';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { hashOfPlace, type SettingsPageId } from '../settings/settings-route.js';
import type { NeedItem } from '../settings/settings-needs.js';
import type { ConnStatus } from '../session/liveMessages.js';
import type { PairingApi } from '../hooks/usePairing.js';
import { DangerZone } from './DangerZone.js';
import { SettingsIcon } from './SettingsIcons.js';
import { OptionToggle } from './PanelChrome.js';
import { STAY_AWAKE_REFUSED } from './SettingsSections.js';
import { BusyRow } from './BusyRow.js';
import type { Busy } from '../settings/busy.js';

/** A page's row in the home list: a word beside the title, with a mark when it is a state
 * (SETTINGS-165, 170). */
export interface HomeRow {
    title: string;
    badge?: string;
    isState?: boolean;
}

/** The home list's groups, in order (SETTINGS-157): the page ids each holds. */
export const GROUPS: readonly { name: string; ids: readonly SettingsPageId[] }[] = [
    { name: 'This device', ids: ['spoilers', 'ai', 'tabs'] },
    { name: 'Your PC', ids: ['connection', 'games', 'plugins', 'permissions', 'share', 'updates'] },
    { name: 'Help', ids: ['help', 'reading', 'storage', 'report', 'about'] },
];

function HeaderCard(props: { playing: string | null; devices: number; onAdd: () => void }) {
    return (
        <section className="settings-head" aria-label="Now">
            <p className="settings-head-line">
                {props.playing === null ? (
                    'No game playing'
                ) : (
                    <>
                        <span className="settings-head-dot" aria-hidden="true" />
                        Playing {props.playing}
                    </>
                )}
            </p>
            <p className="settings-head-sub">
                {props.devices === 1 ? '1 device connected' : `${props.devices} devices connected`}
            </p>
            <button
                type="button"
                className="settings-btn settings-btn-next settings-lead"
                onClick={props.onAdd}
            >
                <SettingsIcon name="phone" size={20} />
                Add a phone or tablet
            </button>
        </section>
    );
}

function NeedsYou(props: {
    items: readonly NeedItem[];
    onOpen: (page: SettingsPageId) => void;
    onDismiss: (key: string) => void;
}) {
    if (props.items.length === 0) return null;
    return (
        <section className="settings-needs" aria-labelledby="settings-needs-title">
            <h2 className="settings-group-title" id="settings-needs-title">
                Needs you
            </h2>
            <ul className="settings-needs-list">
                {props.items.map(n => (
                    <li key={n.key} className="settings-need">
                        <a
                            className="settings-need-open"
                            href={
                                n.game === undefined ? hashOfPlace(n.page) : hashOfGamePlace(n.game)
                            }
                            onClick={e => {
                                e.preventDefault();
                                if (n.game === undefined) props.onOpen(n.page);
                                else window.location.hash = hashOfGamePlace(n.game);
                            }}
                        >
                            <span className="settings-need-title">{n.title}</span>
                            <span className="settings-need-why">{n.why}</span>
                        </a>
                        <button
                            type="button"
                            className="settings-need-dismiss"
                            aria-label={`Dismiss: ${n.title}`}
                            onClick={() => props.onDismiss(n.key)}
                        >
                            Dismiss
                        </button>
                    </li>
                ))}
            </ul>
            <a
                className="settings-need-all"
                href={hashOfPlace('needs')}
                onClick={e => {
                    e.preventDefault();
                    props.onOpen('needs');
                }}
            >
                Everything that needs you
            </a>
            <p className="settings-need-note">
                Dismissed items come back only when there’s something new.
            </p>
        </section>
    );
}

function Row(props: {
    id: SettingsPageId;
    row: HomeRow;
    dot: boolean;
    onGo: (id: SettingsPageId) => void;
}) {
    const { id, row, dot } = props;
    return (
        <li>
            <a
                className="settings-row"
                data-page={id}
                href={hashOfPlace(id)}
                onClick={e => {
                    e.preventDefault();
                    props.onGo(id);
                }}
            >
                <span className="settings-row-icon">
                    <SettingsIcon name={id} />
                </span>
                <span className="settings-row-title">{row.title}</span>
                {dot && (
                    <span className="settings-dot">
                        <span aria-hidden="true">●</span>
                        <span className="visually-hidden">Needs you</span>
                    </span>
                )}
                {row.badge && (
                    <span className="settings-state">
                        {row.isState && <span aria-hidden="true">● </span>}
                        {row.badge}
                    </span>
                )}
                <span className="settings-chevron">
                    <SettingsIcon name="chevron" size={16} />
                </span>
            </a>
        </li>
    );
}

/* longer than a browser takes to answer: until then nothing is held, and nothing is refused */
const AWAKE_ANSWER_MS = 1000;

/** True once `now` has been true for `ms` without a break; false as soon as it isn't. */
function useLasting(now: boolean, ms: number): boolean {
    const [lasted, setLasted] = useState(false);
    useEffect(() => {
        if (!now) return undefined;
        const timer = window.setTimeout(() => setLasted(true), ms);
        return () => {
            window.clearTimeout(timer);
            setLasted(false);
        };
    }, [now, ms]);
    return now && lasted;
}

/* "Keep the screen awake" as its own row, the shared switch row with its icon (SETTINGS-553); where
 * the browser lets no lock be held, the row says so (SETTINGS-363) */
function AwakeRow(props: { on: boolean; held: boolean; onToggle: () => void }) {
    const refused = useLasting(props.on && !props.held, AWAKE_ANSWER_MS);
    return (
        <li>
            <OptionToggle
                label="Keep the screen awake"
                checked={props.on}
                onToggle={props.onToggle}
                icon={<SettingsIcon name="awake" />}
            />
            {refused && <p className="settings-row-note">{STAY_AWAKE_REFUSED}</p>}
        </li>
    );
}

/** Settings' home: the header card, "Needs you" and the grouped rows (SETTINGS-167 to 170). */
export function SettingsHome(props: {
    rows: ReadonlyMap<SettingsPageId, HomeRow>;
    playing: string | null;
    devices: number;
    needs: { rows: readonly NeedItem[]; dismiss: (key: string) => void };
    pairing: Pick<PairingApi, 'view' | 'reset'>;
    /** the live connection: a restart is over once it is back (STEAMENTRY-32) */
    connStatus: ConnStatus;
    /** what Mabel is busy with: the first row (NOTICE-07) */
    busy?: Busy | null;
    onOpenBusy?: (busy: Busy) => void;
    /** "Keep the screen awake": the last row under This device (SETTINGS-553) */
    awake?: { on: boolean; held: boolean; onToggle: () => void };
    onGo: (id: SettingsPageId) => void;
}) {
    const { rows: items, dismiss } = props.needs;
    const dotted = new Set<string>(items.map(n => n.page));
    return (
        <>
            {props.busy && <BusyRow busy={props.busy} onOpen={b => props.onOpenBusy?.(b)} />}
            <HeaderCard
                playing={props.playing}
                devices={props.devices}
                onAdd={() => props.onGo('share')}
            />
            <NeedsYou items={items} onOpen={props.onGo} onDismiss={dismiss} />
            {GROUPS.map(g => {
                const rows = g.ids.flatMap(id => {
                    const row = props.rows.get(id);
                    return row ? [{ id, row }] : [];
                });
                const awake = g.name === 'This device' ? props.awake : undefined;
                if (rows.length === 0 && !awake) return null;
                return (
                    <section key={g.name} className="settings-group">
                        <h2 className="settings-group-title">{g.name}</h2>
                        <ul className="settings-list">
                            {rows.map(r => (
                                <Row
                                    key={r.id}
                                    id={r.id}
                                    row={r.row}
                                    dot={dotted.has(r.id)}
                                    onGo={props.onGo}
                                />
                            ))}
                            {awake && <AwakeRow {...awake} />}
                        </ul>
                    </section>
                );
            })}
            <DangerZone pairing={props.pairing} connStatus={props.connStatus} />
        </>
    );
}
