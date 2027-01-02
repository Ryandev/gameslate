import { createRef } from 'react';
import { guardNotNull, type MapLayer } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapFloorPicker } from '../map/MapFloorPicker.js';
import { MapViewedTabs } from '../map/MapViewedTabs.js';
import { ChatPanel } from '../panels/ChatPanel.js';
import { SubTabs } from '../panels/MissionsSubTabs.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { stubFloorWidths } from '../testing/floorWidths.js';
import { focusButton, focusedLabel, pressOnFocus } from '../testing/groupKeys.js';
import { render } from '../testing/render.js';

/* STEAMENTRY-33: a group of buttons that says it is tabs or choices moves with Left and Right, Home and
 * End, wrapping; only while a button of the group has the focus, and never for a controller's arrows. */

afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
});

/** what each group's keys are tried on: its buttons, in order, found in the rendered container */
type Group = { name: string; draw: () => HTMLElement; buttons: string };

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

const GROUPS: Group[] = [
    {
        name: 'Chat Hint style',
        draw: () => render(<ChatPanel {...chatProps} />, { attached: true }).container,
        buttons: '[aria-label="Hint style"] button',
    },
    {
        name: 'Map floors',
        draw: () => {
            stubFloorWidths({ rowPx: 100, roomPx: 300 });
            return render(
                <MapFloorPicker
                    floors={layers}
                    activeFloorId="f2"
                    onSelectFloor={() => undefined}
                    placeTitle="Mill"
                />,
                { attached: true },
            ).container;
        },
        buttons: '[role=tablist] button',
    },
    {
        name: 'Map viewed places',
        draw: () => {
            stubFloorWidths({ rowPx: 100, roomPx: 300 });
            const viewed = {
                tabs: [
                    { id: 'a', label: '1F' },
                    { id: 'b', label: 'B1' },
                ],
                onPick: () => undefined,
            };
            return render(<MapViewedTabs title="Zora Cape" viewed={viewed} />, { attached: true })
                .container;
        },
        buttons: '[role=tablist] button',
    },
    {
        name: 'Missions tabs',
        draw: () =>
            render(<SubTabs subTab="main" onChange={() => undefined} sideEmpty={false} />, {
                attached: true,
            }).container,
        buttons: '[role=tablist] button',
    },
];

describe.each(GROUPS)('$name', group => {
    const setup = () => {
        const container = group.draw();
        const buttons = [...container.querySelectorAll<HTMLElement>(group.buttons)];
        expect(buttons.length).toBeGreaterThan(1);
        return { container, buttons, labels: buttons.map(button => button.textContent?.trim()) };
    };

    it('STEAMENTRY-33: Right moves the focus to the next button, and wraps from the last to the first', () => {
        const { buttons, labels } = setup();
        focusButton(buttons[0]);
        const first = pressOnFocus('ArrowRight');
        expect(focusedLabel()).toBe(labels[1]);
        expect(first.defaultPrevented).toBe(true);
        focusButton(buttons.at(-1));
        pressOnFocus('ArrowRight');
        expect(focusedLabel()).toBe(labels[0]);
    });

    it('STEAMENTRY-33: Left moves back, and wraps from the first to the last', () => {
        const { buttons, labels } = setup();
        focusButton(buttons[1]);
        pressOnFocus('ArrowLeft');
        expect(focusedLabel()).toBe(labels[0]);
        pressOnFocus('ArrowLeft');
        expect(focusedLabel()).toBe(labels.at(-1));
    });

    it('STEAMENTRY-33: Home goes to the first button and End to the last', () => {
        const { buttons, labels } = setup();
        focusButton(buttons[1]);
        pressOnFocus('End');
        expect(focusedLabel()).toBe(labels.at(-1));
        pressOnFocus('Home');
        expect(focusedLabel()).toBe(labels[0]);
    });

    it('STEAMENTRY-33: moving the focus picks nothing, and Tab still reaches every button', () => {
        const { buttons } = setup();
        focusButton(buttons[0]);
        pressOnFocus('ArrowRight');
        expect(buttons.every(button => button.tabIndex === 0)).toBe(true);
    });

    it('STEAMENTRY-33: a controller’s arrows and a modified arrow are left alone', () => {
        const { buttons } = setup();
        focusButton(buttons[0]);
        const pad = pressOnFocus('ArrowRight', { pad: true });
        expect(pad.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(buttons[0]);
        const shifted = pressOnFocus('ArrowRight', { shift: true });
        expect(shifted.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(buttons[0]);
    });

    it('STEAMENTRY-33: Up and Down are left to the page', () => {
        const { buttons } = setup();
        focusButton(buttons[0]);
        expect(pressOnFocus('ArrowDown').defaultPrevented).toBe(false);
        expect(pressOnFocus('ArrowUp').defaultPrevented).toBe(false);
    });
});
