import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PluginView, SpoilerLevel, UpdatesResponse } from '@mabelguide/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { postConsentAnswer } from '../session/consent-answer.js';
import { limitNeeded } from '../ai/ai-settings.js';
import { nowView } from './now-view.js';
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
import { useKeptPlace } from './useKeptPlace.js';
import { ReportSection } from './ReportSection.js';
import { StoragePage } from './StoragePage.js';
import { TabsPage } from './TabsPage.js';
import { ReadingKeySection } from './ReadingKeySection.js';
import { HelpFromAddress } from './HelpPage.js';
import { SharePage } from './SharePage.js';
import { SettingsBreadcrumbs } from './SettingsBreadcrumbs.js';
import { useNetwork } from './NetworkSwitch.js';
import { useShareStep } from '../hooks/useShareStep.js';
import { SettingsHome, type HomeRow } from './SettingsHome.js';
import { CORE_VERSION } from '../connection/version.js';
import { useNeedsYou } from '../hooks/useNeedsYou.js';
import { NeedsYouPage } from './NeedsYouPage.js';
import { SpoilerSection } from './SpoilerSection.js';
import { DiscLine, useDisc } from './DiscLine.js';
import { UpdatesSection, UpdatesUnread, useUpdates } from './UpdatesSection.js';
import { PRODUCT_NAME } from '../brand.js';
import { mayChangeOf } from '../hooks/usePairing.js';
import { mabelPart } from '../connection/updates-mabel.js';
import {
    AiSection,
    StatusSummary,
    type ConnStatus,
    type SettingsPageProps,
} from './SettingsSections.js';

export { type SettingsPageProps } from './SettingsSections.js';

/** What the shell tells Settings beyond its prefs: where a stopped line or a pause's link opened it, and the PC's first-time read prompt. */
export function shellSettingsProps(
    m: AppModel,
): Pick<
    SettingsPageProps,
    'problemFocus' | 'consent' | 'pluginFocus' | 'onAnswerConsent' | 'now' | 'onFront'
> {
    return {
        problemFocus: m.shell.problemFocus,
        consent: m.live.consent,
        pluginFocus: m.shell.pluginFocus,
        onAnswerConsent: postConsentAnswer,
        now: m.live.now,
        onFront: m.shell.setSettingsFront,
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

/** Share with another device's state: the switch, and which page under Share is open. */
function useShare() {
    const { network, set: setNetwork } = useNetwork();
    const { step, go } = useShareStep();
    return { network, setNetwork, step, go };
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

/* tells the shell the front page is on screen, before it is painted: the strip above says less then */
function useToldFront(front: boolean, tell: ((front: boolean) => void) | undefined) {
    useLayoutEffect(() => {
        tell?.(front);
        return () => tell?.(false);
    }, [front, tell]);
}

/** The page the shell asked Settings to start at: a pause's link opens Plugins (SETTINGS-115),
 * a stopped line's Details opens About (REPORTS-25). */
function askedPlace({ problemFocus, pluginFocus }: SettingsPageProps): SettingsPlace {
    if (pluginFocus) return 'plugins';
    if (problemFocus) return 'report';
    return null;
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
    /* an address for a page that isn't there (Updates before the PC answers) shows the list,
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
    useKeptGameRow(permissions.place.gameId, place === 'permissions', page);
    const row = place === null ? undefined : rows.get(place);
    const now = nowView(props);
    useToldFront(row === undefined, props.onFront);
    const { busy } = useBusy(props.plugins.data, props.connStatus === 'live');
    const later = laterCrumbs(place, {
        plugin,
        game,
        permissions,
        share,
        data: props.plugins.data,
    });
    useKeptPlace(place, later, page);
    useSettingsInput(page, { place, later, go });
    const heading = headingOf(place, later, row);
    return (
        <PermissionStates.Provider value={permissions.api.data}>
            <div className="settings-page settings-own" ref={page}>
                {props.titleStrip}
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
                        now={now}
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
 * once the PC has answered, UPDATES-40), and whether the list is settled (the Updates row is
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
    const updatesRow = updatesRowOf(updates, mayChange, props.plugins.data?.plugins);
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
                    /* the last game's id stays after it is closed: only a running one is "Playing" */
                    gameId={props.isGameRunning ? props.gameId : null}
                    mayChange={mayChange}
                    {...consentOf(props)}
                />
            ),
        },
        share: {
            title: 'Share with another device',
            badge: props.connStatus === 'live' ? String(props.connectedClients) : undefined,
            body: (
                <SharePage
                    network={share.network}
                    setNetwork={share.setNetwork}
                    step={share.step}
                    goStep={share.go}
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
function lastRows(
    p: SettingsPageProps,
): RowsOf<'ai' | 'tabs' | 'help' | 'reading' | 'storage' | 'report' | 'about'> {
    return {
        tabs: {
            title: 'Tabs',
            body: (
                <TabsPage
                    {...p.tabs}
                    onSetUpAi={() => {
                        window.location.hash = hashOfPlace('ai');
                    }}
                />
            ),
        },
        ai: {
            title: 'Chat AI',
            badge: limitNeeded(p.llmSettings) ? 'Limit needed' : undefined,
            isState: true,
            body: <AiSection {...p} />,
        },
        help: { title: 'Help', body: <HelpFromAddress /> },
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

/* Updates, whenever the PC answers (UPDATES-40); a PC that didn't answer shows why, since a
 * hidden page would read as "no updater" */
function updatesRowOf(
    updates: ReturnType<typeof useUpdates>,
    mayChange: boolean | undefined,
    plugins: readonly PluginView[] | undefined,
) {
    const { data, error } = updates;
    if (data === null)
        return error === null ? null : { title: 'Updates', body: <UpdatesUnread error={error} /> };
    return {
        title: 'Updates',
        badge: data.updater ? mabelPart(data).badge : undefined,
        isState: true,
        body: (
            <UpdatesSection
                data={data}
                error={error}
                act={updates.act}
                settledChecks={updates.settledChecks}
                mayChange={mayChange}
                plugins={plugins}
            />
        ),
    };
}
