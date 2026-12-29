import { focusFirstControlWhenReady } from '../gamepad/firstControl.js';
import { usedKeys } from '../gamepad/keyedInput.js';
import { isSteamEntry } from '../gamepad/steamEntry.js';
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from 'react';
import type { SpoilerLevel, UpdatesResponse } from '@gameslate/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { postConsentAnswer } from '../session/consent-answer.js';
import { limitNeeded } from '../ai/ai-settings.js';
import { useSettingsPlace } from '../hooks/useSettingsPlace.js';
import {
    hashOfPlace,
    isCanonicalHash,
    isSettingsHash,
    SETTINGS_PAGES,
    type SettingsPageId,
    type SettingsPlace,
} from '../settings/settings-route.js';
import { PluginsPage } from './PluginsPage.js';
import { busyHash } from './BusyRow.js';
import type { Busy } from '../settings/busy.js';
import { useBusy } from '../hooks/useBusy.js';
import { usePluginPlace } from '../hooks/usePluginPlace.js';
import type { pluginCrumbs } from '../settings/plugin-crumbs.js';
import { useGamePlace } from '../hooks/useGamePlace.js';
import { GamesPage } from './GamesPage.js';
import { gamesOf } from '../settings/games-list.js';
import { PermissionsPage } from './PermissionsPage.js';
import { useKeptGameRow } from '../hooks/useKeptGameRow.js';
import { useGamesKept, type GamesKept } from '../hooks/useGamesKept.js';
import { PermissionStates } from './GamePermissionRow.js';
import {
    filesAgainOf,
    headingOf,
    laterCrumbs,
    ownTitled,
    useSettingsPermissions,
} from './settingsLater.js';
import { AboutSection } from './AboutSection.js';
import { useSettingsInput } from './useSettingsInput.js';
import { ReportSection } from './ReportSection.js';
import { StoragePage } from './StoragePage.js';
import { ReadingKeySection } from './ReadingKeySection.js';
import { ShareSheet } from './ShareSheet.js';
import { SettingsBreadcrumbs } from './SettingsBreadcrumbs.js';
import { shareAddressLink, shareLink, useNetwork } from './NetworkSwitch.js';
import { SettingsHome, type HomeRow } from './SettingsHome.js';
import { CORE_VERSION } from '../connection/version.js';
import { useNeedsYou } from '../hooks/useNeedsYou.js';
import { NeedsYouPage } from './NeedsYouPage.js';
import { SpoilerSection } from './SpoilerSection.js';
import { DiscLine, useDisc } from './DiscLine.js';
import { UpdatesSection, UpdatesUnread, useUpdates } from './UpdatesSection.js';
import { PRODUCT_NAME } from '../brand.js';
import { mayChangeOf } from '../hooks/usePairing.js';
import { updateBadge } from '../connection/updates.js';
import {
    AiSection,
    ShareSection,
    StatusSummary,
    type ConnStatus,
    type SettingsPageProps,
} from './SettingsSections.js';

export { type SettingsPageProps } from './SettingsSections.js';

/** What the shell tells Settings beyond its prefs: where a stopped line or a pause's link opened it, and the PC's first-time read prompt. */
export function shellSettingsProps(
    m: AppModel,
): Pick<SettingsPageProps, 'problemFocus' | 'consent' | 'pluginFocus' | 'onAnswerConsent'> {
    return {
        problemFocus: m.shell.problemFocus,
        consent: m.live.consent,
        pluginFocus: m.shell.pluginFocus,
        onAnswerConsent: postConsentAnswer,
    };
}

/* the plugins section's share of Settings' props (SETTINGS-107, 115) */
const consentOf = (p: SettingsPageProps) => ({
    consent: p.consent ?? null,
    onAnswerConsent: p.onAnswerConsent,
    focusPluginId: p.pluginFocus?.pluginId ?? null,
    focusSeq: p.pluginFocus?.seq,
});

/* the word beside Spoilers (SETTINGS-170): short, since the page has the long sentence */
const SPOILER_WORD: Record<SpoilerLevel, string> = {
    found: 'Only found',
    left: 'What’s left',
    all: 'Everything',
};

const CONN_BADGE: Record<ConnStatus, string> = {
    live: 'Connected',
    connecting: 'Connecting',
    offline: 'Offline',
};

/** Share with another device's state: the switch, the links another device opens, and whether
 * the QR code's pop-up is open. */
function useShare() {
    const [showQr, setShowQr] = useState(false);
    const { network, set: setNetwork } = useNetwork();
    const link = shareLink(network.view);
    const addressLink = shareAddressLink(network.view);
    /* a sheet closed by the switch going off doesn't open again by itself when it's back on */
    useEffect(() => {
        if (link === null) setShowQr(false);
    }, [link]);
    return { network, setNetwork, link, addressLink, showQr, setShowQr };
}

/** A page's row in the home list and what it opens: a word beside the title, with a mark when it
 * is a state (SETTINGS-165). */
interface Row extends HomeRow {
    body: ReactNode;
}

/** Runs `onNew` when `seq` changes to a value after the first render: the shell's ask, again on
 * a second tap, never at the start (the page was opened at its place then). */
function useOnNewSeq(seq: number | undefined, onNew: () => void) {
    const seen = useRef(seq);
    useEffect(() => {
        if (seq === undefined || seq === seen.current) return;
        seen.current = seq;
        onNew();
    }, [seq, onNew]);
}

/** The page the shell asked Settings to start at: a pause's link opens Plugins (SETTINGS-115),
 * a stopped line's Details opens About (REPORTS-25). */
function askedPlace({ problemFocus, pluginFocus }: SettingsPageProps): SettingsPlace {
    if (pluginFocus) return 'plugins';
    if (problemFocus) return 'report';
    return null;
}

/** What the home list returns to (SETTINGS-159): its scroll position, and the row that was
 * opened, which takes the focus again. */
function useKeptPlace(place: SettingsPlace, page: RefObject<HTMLDivElement | null>) {
    const left = useRef<{ from: SettingsPageId; scrollTop: number } | null>(null);
    const last = useRef<SettingsPlace | undefined>(undefined);
    const stopFirst = useRef<() => void>(() => undefined);
    useEffect(() => () => stopFirst.current(), []);
    useLayoutEffect(() => {
        const el = page.current;
        if (el === null) return;
        stopFirst.current();
        const started = last.current === undefined;
        /* a key or a controller opened it (or the Steam entry did): the first control of the page, or of
         * the list, is in focus, ringed (STEAMENTRY-14, 18, 19); a touch or a click leaves it as it was */
        const focusFirst = () => {
            if (usedKeys() || isSteamEntry()) stopFirst.current = focusFirstControlWhenReady(el);
        };
        if (place === null) {
            const kept = left.current;
            left.current = null;
            if (kept !== null) {
                el.scrollTop = kept.scrollTop;
                const row = el.querySelector<HTMLElement>(`[data-page="${kept.from}"]`);
                row?.focus({ preventScroll: true });
                /* a page that was short or long leaves the row off screen: the ring must show (STEAMENTRY-03) */
                row?.scrollIntoView({ block: 'nearest' });
            } else if (started) focusFirst();
        } else if (last.current !== place) {
            if (!last.current) left.current = { from: place, scrollTop: el.scrollTop };
            el.scrollTop = 0;
            if (usedKeys()) stopFirst.current = focusFirstControlWhenReady(el);
        }
        last.current = place;
    }, [place, page]);
}

/* Settings, the page, then its later steps, on the shared breadcrumbs (one line, SETTINGS-444) */
function PageCrumbs(props: {
    place: NonNullable<SettingsPlace>;
    title: string;
    later: ReturnType<typeof pluginCrumbs>;
    go: (place: SettingsPlace) => void;
}) {
    const { place, go } = props;
    return (
        <SettingsBreadcrumbs
            steps={[
                { label: 'Settings', href: hashOfPlace(null), onGo: () => go(null) },
                { label: props.title, href: hashOfPlace(place), onGo: () => go(place) },
                ...props.later,
            ]}
        />
    );
}

/* What waits on the player, as the home, the page and the cog's number all list it. Where the page
 * may not change things "waiting on you" is untrue: nothing is listed (SETTINGS-204). */
function useSettingsNeeds(props: SettingsPageProps, updates: UpdatesResponse | null) {
    const acts = mayChangeOf(props.pairing.view) === true;
    return useNeedsYou({
        plugins: acts ? props.plugins.data : null,
        consent: acts ? props.consent : null,
        updates: acts ? updates : null,
    });
}

/* Keep the screen awake, as the front page's row takes it (SETTINGS-553) */
const awakeOf = (props: SettingsPageProps) => ({
    on: props.stayAwakeOn,
    held: props.stayAwakeHeld,
    onToggle: props.onToggleStayAwake,
});

/* the busy row is a link to the game's page: a tap goes there (SETTINGS-550) */
const openBusy = (busy: Busy): void => {
    window.location.hash = busyHash(busy);
};

/** Settings, behind the bar's cog: a list of pages (connection, plugins, sharing, this screen,
 * spoilers, the AI, how to read the marks, About ...) and the page opened from it, each with
 * breadcrumbs and its own `#` address (docs/game-skins.md). */
export function SettingsPage(props: SettingsPageProps) {
    const { place, go, correct } = useSettingsPlace(askedPlace(props));
    /* already in Plugins, its page takes the link to a plugin from there (SETTINGS-324) */
    useOnNewSeq(props.pluginFocus?.seq, () => {
        if (place !== 'plugins') go('plugins');
    });
    useOnNewSeq(props.problemFocus?.seq, () => go('report'));
    const plugin = usePluginPlace();
    const game = useGamePlace();
    const share = useShare();
    const updates = useUpdates();
    const needs = useSettingsNeeds(props, updates.data);
    const permissions = useSettingsPermissions(place, game.place.game, props.pairing.view);
    const gamesKept = useGamesKept(place);
    const { rows, settled } = useSettingsRows(props, share, updates, {
        gamesKept,
        needs: <NeedsYouPage rows={needs.rows} onGo={go} onDismiss={needs.dismiss} />,
        permissions: (
            <PermissionsPage
                api={permissions.api}
                gameId={permissions.place.gameId}
                filesOf={pluginId => filesAgainOf(props.plugins, pluginId)}
                plugins={props.plugins.data}
                answerFolder={props.plugins.answerFolder}
                buildApi={props.plugins}
                mayChange={mayChangeOf(props.pairing.view)}
                onGo={permissions.place.go}
            />
        ),
    });
    /* an address for a page that isn't there (Updates outside the tester's build) shows the list,
     * and the address says so, once the list is known */
    useEffect(() => {
        /* an address that names no page of the list at all is corrected at once */
        const hash = window.location.hash;
        if (isSettingsHash(hash) && !isCanonicalHash(hash, place)) correct(place);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at the start: `place` then is what the address read as
    }, []);
    useEffect(() => {
        if (settled && place !== null && !rows.has(place)) correct(null);
    }, [settled, place, rows, correct]);
    const page = useRef<HTMLDivElement>(null);
    useKeptPlace(place, page);
    useKeptGameRow(permissions.place.gameId, place === 'permissions', page);
    const row = place === null ? undefined : rows.get(place);
    const { busy } = useBusy(props.plugins.data, props.connStatus === 'live');
    const later = laterCrumbs(place, { plugin, game, permissions, data: props.plugins.data });
    useSettingsInput(page, { place, later, go });
    const heading = headingOf(place, later, row);
    return (
        <PermissionStates.Provider value={permissions.api.data}>
            <div className="settings-page settings-own" ref={page}>
                {props.titleStrip}
                {share.showQr && share.link !== null && (
                    <ShareSheet
                        url={share.link}
                        addressLink={share.addressLink}
                        onClose={() => share.setShowQr(false)}
                    />
                )}
                {/* the home is titled once, by the shell's heading (SETTINGS-300): crumbs lead back to it */}
                {place !== null && row && (
                    <PageCrumbs place={place} title={row.title} later={later} go={go} />
                )}
                {place !== null && row ? (
                    <section className="settings-card is-open" id={`settings-${place}`}>
                        {/* a game's permissions page is titled by the game alone (SETTINGS-460) */}
                        {!ownTitled(place, later) && (
                            <h2 className="settings-page-title">{heading}</h2>
                        )}
                        <div className="settings-card-body">{row.body}</div>
                    </section>
                ) : (
                    <SettingsHome
                        rows={rows}
                        playing={props.isGameRunning ? (props.gameTitle ?? props.gameId) : null}
                        devices={props.connStatus === 'live' ? props.connectedClients : 0}
                        needs={needs}
                        pairing={props.pairing}
                        awake={awakeOf(props)}
                        busy={busy}
                        onOpenBusy={openBusy}
                        onGo={go}
                    />
                )}
            </div>
        </PermissionStates.Provider>
    );
}

/** Every page's row, in the home list's order: the closed list's pages that exist now (Updates
 * only in the tester's build, UPDATES-08), and whether the list is settled (the Updates row is
 * not still waiting for the PC's answer). */
function useSettingsRows(
    props: SettingsPageProps,
    share: ReturnType<typeof useShare>,
    updates: ReturnType<typeof useUpdates>,
    bodies: { needs: ReactNode; permissions: ReactNode; gamesKept: GamesKept },
): { rows: ReadonlyMap<SettingsPageId, Row>; settled: boolean } {
    const disc = useDisc(props.connStatus === 'live');
    const mayChange = mayChangeOf(props.pairing.view);
    const made: Record<Exclude<SettingsPageId, 'updates'>, Row> = {
        needs: { title: 'Needs you', body: bodies.needs },
        permissions: { title: 'Permissions', body: bodies.permissions },
        ...firstRows(props, share, disc, { mayChange, gamesKept: bodies.gamesKept }),
        ...lastRows(props),
    };
    const updatesRow = updatesRowOf(updates, mayChange);
    const rows = new Map(
        SETTINGS_PAGES.flatMap((id): [SettingsPageId, Row][] => {
            if (id !== 'updates') return [[id, made[id]]];
            return updatesRow ? [[id, updatesRow]] : [];
        }),
    );
    return { rows, settled: updates.data !== null || updates.error !== null };
}

type RowsOf<K extends SettingsPageId> = Record<K, Row>;

/** Connection to Spoilers. */
function firstRows(
    props: SettingsPageProps,
    share: ReturnType<typeof useShare>,
    disc: ReturnType<typeof useDisc>,
    ctx: { mayChange: boolean | undefined; gamesKept: GamesKept },
): RowsOf<'connection' | 'games' | 'plugins' | 'share' | 'spoilers'> {
    const { mayChange } = ctx;
    const plugins = props.plugins.data?.plugins;
    return {
        games: {
            title: 'Supported games',
            badge: plugins === undefined ? undefined : String(gamesOf(plugins).length),
            body: (
                <GamesPage
                    api={props.plugins}
                    playingId={props.isGameRunning ? (props.gameId ?? null) : null}
                    mayChange={mayChange}
                    kept={ctx.gamesKept}
                />
            ),
        },
        connection: {
            title: 'Connection',
            badge: CONN_BADGE[props.connStatus],
            isState: true,
            body: (
                <>
                    <StatusSummary {...props} />
                    <DiscLine disc={disc} show="read" live={props.connStatus === 'live'} />
                </>
            ),
        },
        plugins: {
            title: 'Plugins',
            badge: plugins === undefined ? undefined : String(plugins.length),
            body: (
                <PluginsPage
                    api={props.plugins}
                    gameId={props.gameId}
                    mayChange={mayChange}
                    {...consentOf(props)}
                />
            ),
        },
        share: {
            title: 'Share with another device',
            badge: props.connStatus === 'live' ? String(props.connectedClients) : undefined,
            body: (
                <ShareSection
                    {...share}
                    onShowQr={() => share.setShowQr(true)}
                    disc={disc}
                    pairing={props.pairing}
                />
            ),
        },
        spoilers: {
            title: 'Spoilers',
            badge: SPOILER_WORD[props.spoilers.level],
            body: <SpoilerSection {...props.spoilers} />,
        },
    };
}

/** Chat AI to About (Updates is its own). */
function lastRows(p: SettingsPageProps): RowsOf<'ai' | 'reading' | 'storage' | 'report' | 'about'> {
    return {
        ai: {
            title: 'Chat AI',
            badge: limitNeeded(p.llmSettings) ? 'Limit needed' : undefined,
            isState: true,
            body: <AiSection {...p} />,
        },
        reading: { title: `How to read ${PRODUCT_NAME}`, body: <ReadingKeySection /> },
        storage: {
            title: 'Storage',
            body: (
                <StoragePage
                    plugins={p.plugins.data?.plugins ?? null}
                    mayChange={mayChangeOf(p.pairing.view) === true}
                />
            ),
        },
        report: {
            title: 'Report a problem',
            body: <ReportSection view={p.pairing.view} focus={p.problemFocus} />,
        },
        about: {
            title: 'About',
            badge: CORE_VERSION,
            body: <AboutSection plugins={p.plugins.data?.plugins} />,
        },
    };
}

/* Updates, in the tester's build only (UPDATES-08); a PC that didn't answer shows why, since a
 * hidden page would read as "no updater" */
function updatesRowOf(updates: ReturnType<typeof useUpdates>, mayChange: boolean | undefined) {
    const { data, error } = updates;
    if (data === null)
        return error === null ? null : { title: 'Updates', body: <UpdatesUnread error={error} /> };
    if (!data.updater) return null;
    return {
        title: 'Updates',
        badge: updateBadge(data.status),
        isState: true,
        body: <UpdatesSection view={data} error={error} act={updates.act} mayChange={mayChange} />,
    };
}
