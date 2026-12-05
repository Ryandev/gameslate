import { describe, expect, it } from 'vitest';
import type { CatalogueMission, TimelineView } from '@gameslate/sdk';
import { packData } from '../testing/fixtures.js';
import { hasSideContent } from './MissionsPanel.js';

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
