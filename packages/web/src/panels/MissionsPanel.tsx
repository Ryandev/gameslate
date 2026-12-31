import { DoneMark, UnknownMark } from '../widgets/GuideBits.js';
import { AskGuideButton } from '../widgets/AskGuideButton.js';
import type {
    CustomMapPin,
    GameManifest,
    PackData,
    TimelineView,
    GameState,
    MapLandmark,
    MapTrail,
    ObjectiveMeta,
    SpotlightTarget,
} from '@mabelguide/sdk';
import { createEvaluationContext, getObjectiveStatus, variantShuffling } from '@mabelguide/sdk';
import { findObjectiveNumber } from '../map/objective-number.js';
import { NumberSquare } from '../widgets/NumberSquare.js';
import type { AskCompanion, MissionsOptions } from '../settings/appConfig.js';
import { missionsOptionRows } from './missions-options.js';
import { humanizeId } from '../settings/appConfig.js';
import { hasSideContent } from './missionsSide.js';
import { isSideTimeline, MissionList, TabTimelines } from '../widgets/MissionList.js';
import type { PanelChromeProps } from './PanelChrome.js';
import { OptionTogglesPopover } from './PanelChrome.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { Walkthrough } from '../widgets/Walkthrough.js';
import { PackPending } from '../widgets/PackPending.js';

export type MissionsSubTab = 'main' | 'side';

interface MissionsPanelProps extends PanelChromeProps {
    pack: PackData | undefined;
    /** the pack has not answered yet: the objectives say so, not "none here" (SHELL-30) */
    packLoading: boolean;
    /** the pack's timelines for the live state (e.g. the Bombers' Notebook), from the daemon */
    timelines: readonly TimelineView[];
    gameState: GameState | null;
    manifest: GameManifest | null;
    locationTitle: string;
    options: MissionsOptions;
    onChangeOptions: (next: MissionsOptions) => void;
    subTab: MissionsSubTab;
    onChangeSubTab: (next: MissionsSubTab) => void;
    activeObjectives: ObjectiveMeta[];
    /** objectives with a pin on the current map */
    pinnableObjectiveIds: Set<string>;
    spotlight: { target: SpotlightTarget | null; seq: number } | null;
    activeTrail: { trail: MapTrail | null; seq: number } | null;
    sendSpotlight: (target: SpotlightTarget | null, switchToMapIfEnabled?: boolean) => void;
    askCompanion: AskCompanion;
    customPins: CustomMapPin[];
    onPlotRouteToLandmark: (lm: MapLandmark) => void;
    guide: GuideContext;
}

/** What an objective row shows, from the objective and the live state. */
export function objectiveRowView({
    obj,
    gameState,
    canPinBase,
    locationTitle,
    shuffled,
}: Pick<ObjectiveRowProps, 'obj' | 'gameState' | 'canPinBase' | 'locationTitle' | 'shuffled'>) {
    const status = getObjectiveStatus(obj, gameState, shuffled);
    const prog = gameState?.objectiveProgress?.[obj.id];
    return {
        status,
        prog,
        remaining: prog ? Math.max(0, prog.target - prog.current) : 0,
        pct:
            prog && prog.target > 0
                ? Math.min(100, Math.round((prog.current / prog.target) * 100))
                : 0,
        /* an objective that may be done (unknown) shows the unknown mark, not a map pin to chase */
        canPin: (status === 'incomplete' || status === 'failed') && canPinBase,
        showBar: prog !== undefined && status === 'incomplete' && prog.current > 0,
        askPrompt:
            status === 'failed'
                ? `Objective "${obj.label}" failed in ${locationTitle}. What caused that and how do I prevent it?`
                : `How do I complete "${obj.label}" from where I am in ${locationTitle} right now?`,
    };
}

interface ObjectiveRowProps {
    obj: ObjectiveMeta;
    gameState: GameState | null;
    locationTitle: string;
    canPinBase: boolean;
    isPinned: boolean;
    shuffled: boolean;
    sendSpotlight: MissionsPanelProps['sendSpotlight'];
    askCompanion: AskCompanion;
}

/* Done tag, an On Map pin toggle, or (when it can't be pinned) its status and Ask Guide. */
function ObjectiveControl(
    props: ObjectiveRowProps & { view: ReturnType<typeof objectiveRowView> },
) {
    const { obj, isPinned, view } = props;
    if (view.status === 'complete') {
        return (
            <DoneMark
                label={view.prog ? `Done (${view.prog.target}/${view.prog.target})` : 'Done'}
            />
        );
    }
    if (view.canPin) {
        return (
            <button
                type="button"
                className={`goal-map-btn ${isPinned ? 'active' : ''}`}
                onClick={() =>
                    props.sendSpotlight(
                        isPinned ? null : { objectiveId: obj.id, label: obj.label },
                        true,
                    )
                }
            >
                {isPinned ? 'Pinned' : 'On Map'}
            </button>
        );
    }
    return (
        <>
            {/* an open objective needs no word: its missing tick says it (MISSIONS-09) */}
            {view.status === 'failed' && <span className="goal-open-tag">Failed</span>}
            {view.status === 'unknown' && <UnknownMark />}
            <AskGuideButton onAsk={() => void props.askCompanion(view.askPrompt)} />
        </>
    );
}

export function ObjectiveRow(props: ObjectiveRowProps) {
    const { obj } = props;
    const view = objectiveRowView(props);
    const { prog } = view;
    /* the square its pin has (MAP-512), so none on a row without a pin here */
    const numbered = props.canPinBase ? findObjectiveNumber(obj.label) : undefined;
    return (
        <div className={`goal-item ${view.status === 'complete' ? 'is-done' : ''}`}>
            {numbered && <NumberSquare number={numbered.number} />}
            <div className="goal-item-main">
                {/* the square is a picture, so its number is said with the words (MAP-515) */}
                <span aria-hidden={numbered && 'true'}>{numbered?.words ?? obj.label}</span>
                {numbered && <span className="visually-hidden">{obj.label}</span>}
                {prog && view.status !== 'complete' && (
                    <span className="goal-prog-pill">
                        {prog.current}/{prog.target} · {view.remaining} left
                    </span>
                )}
            </div>
            <div className="goal-item-right">
                <ObjectiveControl {...props} view={view} />
            </div>
            {obj.detail && <p className="sq-fairy-reward goal-item-detail">{obj.detail}</p>}
            {view.showBar && (
                <div className="goal-prog-bar" aria-hidden="true">
                    <div className="goal-prog-fill" style={{ width: `${view.pct}%` }} />
                </div>
            )}
        </div>
    );
}

type AreaObjectivesProps = Pick<
    MissionsPanelProps,
    | 'pack'
    | 'gameState'
    | 'locationTitle'
    | 'activeObjectives'
    | 'spotlight'
    | 'activeTrail'
    | 'pinnableObjectiveIds'
    | 'sendSpotlight'
    | 'askCompanion'
> & {
    /* other sections stand on the page, so an empty card is left out (MISSIONS-74) */
    othersOnPage?: boolean;
};

/* The page's heading names the place (the game when the place is unknown), so the card doesn't
 * repeat it (MISSIONS-13). */
export function AreaObjectives(props: AreaObjectivesProps) {
    const { pack, gameState, locationTitle, activeObjectives, spotlight, activeTrail } = props;
    if (activeObjectives.length === 0 && props.othersOnPage) return null;
    const shuffled = gameState ? variantShuffling(gameState, pack?.catalogue) !== 'plain' : false;
    const doneCount = activeObjectives.filter(
        o => getObjectiveStatus(o, gameState, shuffled) === 'complete',
    ).length;
    return (
        <div className="goal-section">
            <div className="sec-kicker">
                <span>
                    {pack && pack.catalogue.missions.length > 0
                        ? 'Current Area Objectives'
                        : 'Mission Objectives'}
                </span>
                {activeObjectives.length > 0 && (
                    <span>{`${doneCount}/${activeObjectives.length}`}</span>
                )}
            </div>
            {activeObjectives.length > 0 ? (
                <div className="goal-list">
                    {activeObjectives.map(obj => (
                        <ObjectiveRow
                            key={obj.id}
                            obj={obj}
                            gameState={gameState}
                            locationTitle={locationTitle}
                            shuffled={shuffled}
                            canPinBase={props.pinnableObjectiveIds.has(obj.id)}
                            isPinned={
                                spotlight?.target?.objectiveId === obj.id ||
                                activeTrail?.trail?.objectiveId === obj.id
                            }
                            sendSpotlight={props.sendSpotlight}
                            askCompanion={props.askCompanion}
                        />
                    ))}
                </div>
            ) : (
                <p className="empty-note">No objectives here yet. Ask about it in Chat.</p>
            )}
        </div>
    );
}

function PersonalNotes(props: MissionsPanelProps) {
    const { customPins, manifest, gameState } = props;
    return (
        <div className="goal-section">
            <div className="sec-kicker">
                <span>Personal Field Notes</span>
                <span>{customPins.length} Saved</span>
            </div>
            <div className="goal-list">
                {customPins.map(cp => {
                    const cpLocName =
                        manifest?.locations[cp.locationId]?.name ?? humanizeId(cp.locationId);
                    const isHere = cp.locationId === gameState?.locationId;
                    return (
                        <div key={cp.id} className="goal-item">
                            <div className="goal-item-main">
                                <span>{cp.label}</span>
                                <span className="sq-fairy-reward">
                                    {cpLocName}
                                    {cp.note ? ` · ${cp.note}` : ''}
                                </span>
                            </div>
                            <div className="goal-item-right">
                                {isHere && (
                                    <button
                                        type="button"
                                        className="goal-map-btn"
                                        onClick={() =>
                                            props.onPlotRouteToLandmark({
                                                id: cp.id,
                                                label: cp.label,
                                                world: cp.world,
                                                kind: 'note',
                                            })
                                        }
                                    >
                                        On Map
                                    </button>
                                )}
                                <AskGuideButton
                                    onAsk={() =>
                                        void props.askCompanion(
                                            `Regarding my field note "${cp.label}"${
                                                cp.note ? ` (${cp.note})` : ''
                                            } in ${cpLocName}: can I resolve this with my current items?`,
                                        )
                                    }
                                />
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/* Main and Side Quests, only when Side has something: a dead tab is noise (MISSIONS-10) */
export function SubTabs(props: {
    subTab: MissionsSubTab;
    onChange: (next: MissionsSubTab) => void;
    sideEmpty: boolean;
}) {
    const tab = (id: MissionsSubTab, label: string) => (
        <button
            type="button"
            role="tab"
            aria-selected={props.subTab === id}
            className={`inv-subtab ${props.subTab === id ? 'active' : ''}`}
            onClick={() => props.onChange(id)}
        >
            <span>{label}</span>
        </button>
    );
    if (props.sideEmpty) return null;
    return (
        <div className="inv-subtabs" role="tablist" aria-label="Missions Views">
            {tab('main', 'Main Quests')}
            {tab('side', 'Side Quests')}
        </div>
    );
}

function MissionsOptionsPopover(props: MissionsPanelProps) {
    return (
        <OptionTogglesPopover
            title="Missions Options"
            rows={missionsOptionRows(Boolean(props.pack?.catalogue.walkthrough))}
            options={props.options}
            onChange={props.onChangeOptions}
            onClose={() => props.setOpenPanelOptions(null)}
        />
    );
}

type TabProps = MissionsPanelProps & {
    ctx: ReturnType<typeof createEvaluationContext> | null;
    onAsk: (prompt: string) => void;
};

export function MainQuests(props: TabProps) {
    const { pack, gameState, ctx, onAsk: ask } = props;
    const walkthrough = pack?.catalogue.walkthrough;
    if (!pack && props.packLoading) return <PackPending what="missions" />;
    const othersOnPage =
        Boolean(pack?.catalogue.missions.some(m => m.group === 'main')) ||
        props.timelines.some(t => !isSideTimeline(t));
    return (
        <>
            {pack && walkthrough && gameState && ctx && (
                <Walkthrough
                    walkthrough={walkthrough}
                    state={gameState}
                    ctx={ctx}
                    guide={props.guide}
                    shuffling={variantShuffling(gameState, pack.catalogue)}
                    hideFinished={props.options.hideFinishedChapters}
                />
            )}
            {/* the walkthrough's open chapter is the area's steps: a second list repeated them
                in other words, and the missions its chapters (MISSIONS-08) */}
            {!walkthrough && <AreaObjectives {...props} othersOnPage={othersOnPage} />}
            {!walkthrough && pack && gameState && ctx && (
                <MissionList
                    missions={pack.catalogue.missions}
                    sections={pack.catalogue.missionSections}
                    group="main"
                    state={gameState}
                    ctx={ctx}
                    hideDone={props.options.hideFinishedChapters}
                    onAsk={ask}
                    guide={props.guide}
                />
            )}
            <TabTimelines {...props} tab="main" />
        </>
    );
}

function SideQuests(props: TabProps) {
    const { pack, gameState, ctx, options, onAsk: ask } = props;
    /* the line is for a page with nothing else on it: no timeline, no personal note */
    const sideAlone =
        !props.timelines.some(isSideTimeline) &&
        !(options.showPersonalNotes && props.customPins.length > 0);
    return (
        <>
            <TabTimelines {...props} tab="side" />
            {pack && gameState && ctx && (
                <MissionList
                    missions={pack.catalogue.missions}
                    sections={pack.catalogue.missionSections}
                    group="side"
                    noneDrawnNote={
                        sideAlone
                            ? 'Side quests show up here as the story reaches them.'
                            : undefined
                    }
                    state={gameState}
                    ctx={ctx}
                    hideDone={options.hideCompletedSideQuests}
                    onAsk={ask}
                    guide={props.guide}
                />
            )}
            {options.showPersonalNotes && props.customPins.length > 0 && (
                <PersonalNotes {...props} />
            )}
        </>
    );
}

/** Missions: stage objectives and main missions, or timelines, side missions and field notes. */
export function MissionsPanel(props: MissionsPanelProps) {
    const { pack, gameState } = props;
    const ask = (prompt: string) => void props.askCompanion(prompt);
    const ctx = pack && gameState ? createEvaluationContext(pack.catalogue, gameState) : null;
    const sideEmpty = !hasSideContent({
        pack,
        timelines: props.timelines,
        showPersonalNotes: props.options.showPersonalNotes,
        customPinCount: props.customPins.length,
        state: gameState,
        ctx,
    });
    /* a remembered Side Quests choice falls back to Main Quests for a game without any */
    const shown: MissionsSubTab = sideEmpty ? 'main' : props.subTab;
    return (
        <section className="standalone-panel inv-panel missions-panel">
            <div className="p-body">
                {props.titleStrip}
                {/* the options open in the column under the title, never pinned (SHELL-14) */}
                {props.openPanelOptions === 'missions' && <MissionsOptionsPopover {...props} />}
                <SubTabs subTab={shown} onChange={props.onChangeSubTab} sideEmpty={sideEmpty} />

                {shown === 'main' && <MainQuests {...props} ctx={ctx} onAsk={ask} />}
                {shown === 'side' && <SideQuests {...props} ctx={ctx} onAsk={ask} />}
            </div>
        </section>
    );
}
