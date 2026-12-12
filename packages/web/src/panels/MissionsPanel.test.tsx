import { render } from '../testing/render.js';
import { describe, expect, it } from 'vitest';
import type { CatalogueMission, TimelineView } from '@gameslate/sdk';
import { packData, state } from '../testing/fixtures.js';
import { hasSideContent, MissionsPanel, type MissionsSubTab } from './MissionsPanel.js';

const mission = (group: 'main' | 'side'): CatalogueMission => ({
    id: `m_${group}`,
    title: group,
    group,
    done: { flag: 'x' },
});
const mainOnly = packData({ missions: [mission('main')] });
const withSide = packData({ missions: [mission('main'), mission('side')] });
const timeline: TimelineView = { id: 't', title: 'Schedule', entries: [] };
const side = (over: Partial<Parameters<typeof hasSideContent>[0]>) =>
    hasSideContent({
        pack: mainOnly,
        timelines: [],
        showPersonalNotes: true,
        customPinCount: 0,
        ...over,
    });

describe('hasSideContent', () => {
    it('is empty with no side missions, timelines or notes, so the tab is disabled', () => {
        expect(side({})).toBe(false);
        expect(side({ pack: undefined })).toBe(false);
    });

    it("has content with side missions, the daemon's timelines, or personal notes to show", () => {
        expect(side({ pack: withSide })).toBe(true);
        expect(side({ timelines: [timeline] })).toBe(true);
        expect(side({ customPinCount: 2 })).toBe(true);
        expect(side({ customPinCount: 2, showPersonalNotes: false })).toBe(false);
    });
});

/* MISSIONS-20: the panel hands the pack's section notes to its lists, on both tabs */
describe("the Missions panel's section notes", () => {
    const cup = (id: string, group: 'main' | 'side'): CatalogueMission => ({
        id,
        title: id,
        group,
        section: group === 'main' ? 'Grand Prix' : 'Time Trials',
        done: { flag: id },
    });
    const pack = packData({
        missions: [cup('jack', 'main'), cup('queen', 'main'), cup('ghost', 'side')],
        missionSections: [
            { section: 'Grand Prix', note: 'The hardest class won ticks the easier ones.' },
            { section: 'Time Trials', note: 'Beat the staff ghost.' },
        ],
    });
    const notes = (subTab: MissionsSubTab) =>
        [
            ...render(
                <MissionsPanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    pack={pack}
                    timelines={[]}
                    gameState={state()}
                    manifest={null}
                    locationTitle="Here"
                    contextLabel=""
                    options={{
                        hideCompletedSideQuests: false,
                        showPersonalNotes: false,
                        hideFinishedChapters: false,
                        hideAhead: false,
                    }}
                    onChangeOptions={() => undefined}
                    subTab={subTab}
                    onChangeSubTab={() => undefined}
                    activeObjectives={[]}
                    pinnableObjectiveIds={new Set()}
                    spotlight={null}
                    activeTrail={null}
                    sendSpotlight={() => undefined}
                    askCompanion={() => Promise.resolve()}
                    customPins={[]}
                    onPlotRouteToLandmark={() => undefined}
                    guide={{
                        iconFor: () => null,
                        itemLabel: id => id,
                        pinHere: () => null,
                        routeTo: () => undefined,
                        locationName: () => undefined,
                        isHere: () => false,
                        ask: () => undefined,
                        keyNames: [],
                    }}
                />,
            ).container.querySelectorAll('.goal-section-note'),
        ].map(n => n.textContent);

    it('says each section note once, under its section, on Main and Side', () => {
        expect(notes('main')).toEqual(['The hardest class won ticks the easier ones.']);
        expect(notes('side')).toEqual(['Beat the staff ghost.']);
    });
});
