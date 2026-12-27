import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { PluginsResponse } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { usePluginPlace } from '../hooks/usePluginPlace.js';
import type { PluginPlace } from '../settings/settings-route.js';
import type { ConsentAnswer, ConsentState } from '../session/consent-messages.js';
import { ConsentAnswers } from './ConsentAnswersList.js';
import { ConsentDialogs, promptsOf } from './ConsentDialog.js';
import { KnownPluginPage } from './KnownPluginPage.js';
import { SwitchInWords } from './PanelChrome.js';
import { UNPAIRED_NOTE } from './PairingSection.js';
import { useBuildStarts } from './PluginBuilds.js';
import { HiddenRow, MayChange } from './PluginFiles.js';
import { AddPlugin } from './PluginInstall.js';
import { InstalledPluginPage, PluginCreditsPage } from './PluginPage.js';
import { BlocksNotOffered, NeverRead, ReadingNow } from './PluginReading.js';
import { InstalledRow, KnownRow, RowGroup } from './PluginRows.js';
import { SectionNotes } from './SectionNotes.js';
import { playingFirst, playsGame } from '../settings/plugin-state.js';

/*
 * Settings → Plugins (docs/specs/settings.md, SETTINGS-310 to 321): a list of the installed
 * plugins and of the known ones that aren't, and a page for each, at its own address. Everything
 * the old section held is on one of these pages; the update screens wait for #547.
 */

export interface PluginsPageProps {
    api: PluginsApi;
    gameId?: string | null;
    /** the PC or a paired device (PAIRING-16); undefined while the PC hasn't said */
    mayChange: boolean | undefined;
    consent?: ConsentState | null;
    onAnswerConsent?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
    /** the plugin a pause's link opened Settings at, and the tap's number */
    focusPluginId?: string | null;
    focusSeq?: number;
}

const byName = <T extends { name: string }>(list: readonly T[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name));

/** The list's scroll is kept while a plugin's page is open and comes back with the list
 * (SETTINGS-313): the page's scroller is Settings' own. */
function useKeptListScroll(onList: boolean, root: RefObject<HTMLElement | null>) {
    const kept = useRef<number | null>(null);
    const scroller = () => root.current?.closest<HTMLElement>('.settings-page') ?? null;
    useLayoutEffect(() => {
        const el = scroller();
        if (el === null) return;
        if (!onList) {
            el.scrollTop = 0;
            return;
        }
        if (kept.current !== null) el.scrollTop = kept.current;
        kept.current = null;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `scroller` only reads the ref
    }, [onList]);
    /** Called as the list is left: what the list's scroll was. */
    return () => {
        kept.current = scroller()?.scrollTop ?? null;
    };
}

/** Arriving at the list while a game is played opens that game's plugin, once and in place of the
 * list's address, so Back leaves Plugins (SETTINGS-323). An address naming a plugin is left alone.
 * True from when the list has arrived until that is done, so the list is never drawn for a moment
 * only to be taken away under a tap. */
function useOpenPlaying(
    props: Pick<PluginsPageProps, 'gameId'> & { data: PluginsResponse | null; skip: boolean },
    place: PluginPlace | null,
    go: (to: PluginPlace, how: 'replace') => void,
): boolean {
    const [decided, setDecided] = useState(false);
    const { data, gameId, skip } = props;
    const playing = data?.plugins.find(p => playsGame(p, gameId));
    useEffect(() => {
        if (decided || data === null) return;
        setDecided(true);
        if (place === null && !skip && playing) go({ id: playing.id, credits: false }, 'replace');
    }, [decided, data, skip, place, playing, go]);
    return !decided && data !== null && place === null && !skip && playing !== undefined;
}

/** A pause's link opens that plugin's page, from wherever Plugins is (SETTINGS-115, 324): on each
 * tap, and once the list has loaded if it hadn't. Where the player is now is read, not watched, so
 * going back to the list afterwards isn't undone. */
function useOpenFocused(
    props: Pick<PluginsPageProps, 'focusPluginId' | 'focusSeq'>,
    data: PluginsResponse | null,
    place: PluginPlace | null,
    go: (to: PluginPlace) => void,
) {
    const now = useRef(place);
    useEffect(() => {
        now.current = place;
    });
    const id = props.focusPluginId ?? null;
    const listed = id !== null && (data?.plugins.some(p => p.id === id) ?? false);
    useEffect(() => {
        if (id === null || !listed) return;
        if (now.current?.id === id && !now.current.credits) return;
        go({ id, credits: false });
    }, [id, listed, props.focusSeq, go]);
}

/** A plugin whose page is open and that the PC stops listing (removed here or elsewhere, a built-in
 * one hidden) takes its address back to the list, in its place (SETTINGS-325). A plugin never listed
 * isn't this: that address opens the list by itself (SETTINGS-313). */
function useLeaveGone(
    data: PluginsResponse | null,
    place: PluginPlace | null,
    go: (to: null, how: 'replace') => void,
) {
    const listed = useRef(new Set<string>());
    useEffect(() => {
        if (data === null) return;
        for (const p of data.plugins) listed.current.add(p.id);
        if (place && listed.current.has(place.id) && !data.plugins.some(p => p.id === place.id))
            go(null, 'replace');
    }, [data, place, go]);
}

/** What follows the two lists: what is being read, the player's answers and blocks, presets
 * hidden, plugins not loaded, and Add a plugin from a link (SETTINGS-319). */
function Others(props: { data: PluginsResponse; api: PluginsApi; mayChange: boolean }) {
    const { data, api } = props;
    return (
        <>
            <ReadingNow reading={data.reading} />
            <BlocksNotOffered blocks={data.blocks} api={api} />
            <NeverRead />
            {data.hidden.map(h => (
                <HiddenRow key={h.id} hidden={h} api={api} />
            ))}
            {data.refused.map((r, i) => (
                /* two folders may share a name: the list has no other key */
                <p key={i} className="plugin-job-note is-error">
                    Not loaded: {r.name}
                    {r.version ? ` ${r.version}` : ''}: {r.reason}
                </p>
            ))}
            {!data.installError && props.mayChange && <AddPlugin api={api} />}
        </>
    );
}

function PluginList(props: {
    data: PluginsResponse;
    api: PluginsApi;
    gameId: string | null | undefined;
    mayChange: boolean;
    onGo: (place: PluginPlace) => void;
}) {
    const { data, gameId } = props;
    return (
        <>
            {data.plugins.length > 0 && (
                <RowGroup title={`${data.plugins.length} installed`}>
                    {playingFirst(data.plugins, gameId).map(p => (
                        <InstalledRow
                            key={p.id}
                            plugin={p}
                            playing={playsGame(p, gameId)}
                            onGo={props.onGo}
                        />
                    ))}
                </RowGroup>
            )}
            {!data.installError && data.known.length > 0 && (
                <RowGroup title="Not installed">
                    {byName(data.known).map(k => (
                        <KnownRow key={k.id} known={k} onGo={props.onGo} />
                    ))}
                </RowGroup>
            )}
            <Others data={data} api={props.api} mayChange={props.mayChange} />
        </>
    );
}

/** Where the page is, against what the PC lists: a plugin it doesn't list opens the list. */
function Body(props: {
    data: PluginsResponse;
    place: PluginPlace | null;
    api: PluginsApi;
    gameId: string | null | undefined;
    mayChange: boolean;
    onGo: (place: PluginPlace | null) => void;
    onLeaveList: () => void;
}) {
    const { data, place } = props;
    const builds = useBuildStarts(props.api);
    const installed = place && data.plugins.find(p => p.id === place.id);
    const known = place && data.known.find(k => k.id === place.id);
    const open = (to: PluginPlace) => {
        props.onLeaveList();
        props.onGo(to);
    };
    if (installed && place?.credits) return <PluginCreditsPage plugin={installed} />;
    if (installed)
        return (
            <InstalledPluginPage
                plugin={installed}
                playing={playsGame(installed, props.gameId)}
                api={props.api}
                job={data.job}
                builds={builds}
                installError={data.installError}
                onGo={props.onGo}
            />
        );
    if (known && !data.installError) return <KnownPluginPage known={known} api={props.api} />;
    return (
        <PluginList
            data={data}
            api={props.api}
            gameId={props.gameId}
            mayChange={props.mayChange}
            onGo={open}
        />
    );
}

export function PluginsPage(props: PluginsPageProps) {
    const { data, error } = props.api;
    const { place, go } = usePluginPlace();
    const root = useRef<HTMLDivElement>(null);
    const mayChange = props.mayChange === true;
    const onList =
        place === null ||
        (data !== null &&
            !data.plugins.some(p => p.id === place.id) &&
            !data.known.some(k => k.id === place.id));
    const leaveList = useKeptListScroll(onList, root);
    const opening = useOpenPlaying(
        { data, gameId: props.gameId, skip: props.focusPluginId != null },
        place,
        go,
    );
    useOpenFocused(props, data, place, go);
    useLeaveGone(data, place, go);
    /* SETTINGS-174: each press of a banner's link brings that plugin's question into view */
    useEffect(() => {
        if (props.focusPluginId == null) return;
        [...(root.current?.querySelectorAll('[data-consent-plugin]') ?? [])]
            .find(el => el.getAttribute('data-consent-plugin') === props.focusPluginId)
            ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, [props.focusPluginId, props.focusSeq]);
    return (
        <MayChange.Provider value={mayChange}>
            <SwitchInWords.Provider value>
                <div className="settings-section plugins-page" ref={root}>
                    {props.mayChange === false && (
                        <p className="plugin-job-note">{UNPAIRED_NOTE}</p>
                    )}
                    {/* SETTINGS-174, 319: the questions are the first thing, on every Plugins page */}
                    <ConsentDialogs
                        prompts={promptsOf(props.consent)}
                        onAnswer={props.onAnswerConsent}
                    />
                    <SectionNotes data={data} error={error} />
                    {data && !opening && (
                        <Body
                            data={data}
                            place={place}
                            api={props.api}
                            gameId={props.gameId}
                            mayChange={mayChange}
                            onGo={go}
                            onLeaveList={leaveList}
                        />
                    )}
                    {/* SETTINGS-119: what the player answered, with Forget, read from the PC on its
                     * own: it shows before the plugins have been read */}
                    {onList && mayChange && <ConsentAnswers />}
                </div>
            </SwitchInWords.Provider>
        </MayChange.Provider>
    );
}
