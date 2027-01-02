// @vitest-environment jsdom
import { createRef } from 'react';
import { guard, guardNotNull, type MapLayer } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapFloorPicker } from '../map/MapFloorPicker.js';
import { MapViewedTabs } from '../map/MapViewedTabs.js';
import { ChatPanel } from '../panels/ChatPanel.js';
import { SubTabs } from '../panels/MissionsSubTabs.js';
import { ArrowPage, layOut } from '../testing/arrowRows.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { stubFloorWidths } from '../testing/floorWidths.js';
import { focusButton, pressOnFocus } from '../testing/groupKeys.js';
import { render } from '../testing/render.js';

/* STEAMENTRY-34: Up and Down leave a horizontal row of tabs or choices, as they leave any other control;
 * Left and Right stay the row's own (STEAMENTRY-33). The page's own focus handler is mounted beside each
 * row, as in the app, so the keys take the road they take there. */

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

const layers: MapLayer[] = (() => {
    const [layer] = oneLayerMap([]).layers;
    guardNotNull(layer, 'the fixture map has a layer');
    return ['1F', '2F', '3F'].map((name, index) => ({ ...layer, id: `f${index + 1}`, name }));
})();

const chatProps = {
    titleStrip: null,
    openPanelOptions: null,
    setOpenPanelOptions: vi.fn(),
    gameTitle: 'A Hand-made Game',
    locationTitle: 'The Old Mill',
    options: { hintTier: 2 as const, drawMapTrails: true },
    onChangeOptions: vi.fn(),
    turns: [],
    onClearChat: vi.fn(),
    streaming: false,
    draft: '',
    onChangeDraft: vi.fn(),
    chatLogRef: createRef<HTMLDivElement>(),
    composerInputRef: createRef<HTMLInputElement>(),
    activeTrail: null,
    mapEnabled: true,
    onShowMap: vi.fn(),
    onSetWaypoint: vi.fn(),
    onClearTrail: vi.fn(),
    contextualPrompts: [],
    askCompanion: vi.fn(),
    aiReady: true,
    aiNeedsLimit: false,
    onOpenSettings: vi.fn(),
};

const ROWS = [
    {
        name: 'Missions tabs',
        draw: () => <SubTabs subTab="main" onChange={() => undefined} sideEmpty={false} />,
        row: '[role=tablist] button',
    },
    {
        name: 'Map floors',
        draw: () => {
            stubFloorWidths({ rowPx: 100, roomPx: 300 });
            return (
                <MapFloorPicker
                    floors={layers}
                    activeFloorId="f2"
                    onSelectFloor={() => undefined}
                    placeTitle="Mill"
                />
            );
        },
        row: '[role=tablist] button',
    },
    {
        name: 'Map viewed places',
        draw: () => {
            stubFloorWidths({ rowPx: 100, roomPx: 300 });
            const tabs = [
                { id: 'a', label: '1F' },
                { id: 'b', label: 'B1' },
            ];
            return <MapViewedTabs title="Zora Cape" viewed={{ tabs, onPick: () => undefined }} />;
        },
        row: '[role=tablist] button',
    },
    {
        name: 'Chat Hint style',
        draw: () => <ChatPanel {...chatProps} />,
        row: '[aria-label="Hint style"] button',
    },
];

const topOf = (el: Element | null) => el?.getBoundingClientRect().top ?? Number.NaN;

describe.each(ROWS)('$name', ({ draw, row }) => {
    const setup = () => {
        const { container } = render(<ArrowPage>{draw()}</ArrowPage>, { attached: true });
        layOut(container);
        const tabs = [...container.querySelectorAll<HTMLElement>(row)];
        expect(tabs.length).toBeGreaterThan(1);
        const middle = tabs[1];
        guardNotNull(middle, 'the row has a second button');
        return { tabs, middle };
    };

    it('STEAMENTRY-34: Up from a button leaves the row for a control above it, Down for one below it', () => {
        const { tabs, middle } = setup();
        focusButton(middle);
        const up = pressOnFocus('ArrowUp');
        expect(up.defaultPrevented).toBe(true);
        guard(document.activeElement !== null, 'something has the focus');
        expect(tabs).not.toContain(document.activeElement);
        expect(topOf(document.activeElement)).toBeLessThan(topOf(middle));
        focusButton(middle);
        const down = pressOnFocus('ArrowDown');
        expect(down.defaultPrevented).toBe(true);
        expect(tabs).not.toContain(document.activeElement);
        expect(topOf(document.activeElement)).toBeGreaterThan(topOf(middle));
    });

    it('STEAMENTRY-34: Left and Right still move along the row', () => {
        const { tabs, middle } = setup();
        focusButton(middle);
        pressOnFocus('ArrowLeft');
        expect(document.activeElement).toBe(tabs[0]);
        pressOnFocus('ArrowRight');
        expect(document.activeElement).toBe(middle);
    });
});

describe('a row that says it is vertical', () => {
    const column = () =>
        render(
            <ArrowPage>
                <div role="tablist" aria-orientation="vertical">
                    <button type="button" role="tab">
                        One
                    </button>
                    <button type="button" role="tab">
                        Two
                    </button>
                </div>
            </ArrowPage>,
            { attached: true },
        ).container;

    it('STEAMENTRY-34: keeps Up and Down for itself, and lets Left and Right go', () => {
        const container = column();
        const two = [...container.querySelectorAll('button')].find(
            button => button.textContent === 'Two',
        );
        focusButton(two);
        expect(pressOnFocus('ArrowUp').defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(two);
        expect(pressOnFocus('ArrowDown').defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(two);
    });
});

describe('a choice among radio buttons that are not inputs', () => {
    it('STEAMENTRY-34: a horizontal row of role=radio buttons lets Up and Down through too', () => {
        const { container } = render(
            <ArrowPage>
                <div role="radiogroup">
                    <button type="button" role="radio" aria-checked="true">
                        Yes
                    </button>
                    <button type="button" role="radio" aria-checked="false">
                        No
                    </button>
                </div>
            </ArrowPage>,
            { attached: true },
        );
        layOut(container);
        const yes = container.querySelector<HTMLElement>('[role=radio]') ?? undefined;
        focusButton(yes);
        pressOnFocus('ArrowDown');
        expect(document.activeElement?.textContent).toBe('Below');
    });
});
