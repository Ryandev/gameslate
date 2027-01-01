import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { MapLayer } from '@mabelguide/sdk';
import { CameraTools, MapTopBar } from './MapChrome.js';
import { MapOptionsPopover } from './MapOptions.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import type { MapOptions } from './map-types.js';
import { MAP_MODES, MAP_MODE_LABEL, type MapMode } from './map-mode.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* MAP-211: the switch says Render, Outline and Hybrid in every game (it replaced MAP-28's Drawn and Outline). */

interface ToolsOptions {
    zoomPct?: number;
    offMiddle?: boolean;
    onResetView?: () => void;
    onChangeMode?: (m: MapMode) => void;
    modes?: readonly MapMode[];
}

function tools(
    mode: MapMode,
    {
        zoomPct = 100,
        offMiddle = false,
        onResetView = () => {},
        onChangeMode = () => {},
        modes = MAP_MODES,
    }: ToolsOptions = {},
) {
    return render(
        <CameraTools
            hasMeshLayer={false}
            isTiltedOrRotated={false}
            angles={{ yawDeg: 0, pitchDeg: 90 }}
            setAngles={() => {}}
            modes={modes}
            mode={mode}
            onChangeMode={onChangeMode}
            follow={false}
            onToggleFollow={() => {}}
            zoomPct={zoomPct}
            offMiddle={offMiddle}
            onResetView={onResetView}
        />,
    );
}

describe('MAP-255: the Map’s corner buttons read over bright ground', () => {
    it('MAP-255: an active tool button has the floor buttons’ solid backing, not a see-through one', () => {
        const css = readFileSync('packages/web/src/styles.css', 'utf8');
        const rule = (sel: string) =>
            new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        const active = rule('.tool-btn.active');
        expect(active).toMatch(/background:\s*var\(--active-bg\)/);
        expect(active).toMatch(/color:\s*var\(--active-ink\)/);
        expect(active).not.toMatch(/accent-soft/);
        /* the same pair the floor buttons use */
        const floor = rule('.fl-btn.active');
        expect(floor).toMatch(/var\(--active-bg\)/);
        expect(floor).toMatch(/var\(--active-ink\)/);
    });
});

describe('the Render / Outline / Hybrid switch (MAP-211)', () => {
    it.each([
        ['render', 'Render'],
        ['outline', 'Outline'],
        ['hybrid', 'Hybrid'],
    ] as const)('in mode %s, the switch reads %s', (mode, label) => {
        const ui = tools(mode);
        expect(ui.button(label)).toBeDefined();
        expect(ui.text()).not.toMatch(/3D|Line|Drawn/);
    });

    it.each([
        ['render', 'outline'],
        ['outline', 'hybrid'],
        ['hybrid', 'render'],
    ] as const)('MAP-211: a tap in %s goes to %s', (from, to) => {
        const change = vi.fn();
        const ui = tools(from, { onChangeMode: change });
        ui.click(ui.button(MAP_MODE_LABEL[from]));
        expect(change).toHaveBeenCalledExactlyOnceWith(to);
    });

    it('MAP-211: the button steps through only the modes the level has', () => {
        const change = vi.fn();
        const ui = tools('render', { onChangeMode: change, modes: ['render', 'hybrid'] });
        ui.click(ui.button('Render'));
        expect(change).toHaveBeenCalledExactlyOnceWith('hybrid');
    });

    it('MAP-211: a level with one kind shows no switch', () => {
        const ui = tools('outline', { modes: [] });
        expect(ui.button('Outline')).toBeUndefined();
        expect(ui.button('Render')).toBeUndefined();
        expect(ui.button('Follow')).toBeDefined();
    });

    it('MAP-43: the zoom button is not in the tools’ row, which a phone has no room for', () => {
        const names = [...tools('render').container.querySelectorAll('button')].map(
            b => b.getAttribute('aria-label') ?? b.textContent,
        );
        expect(names).toEqual(['Render', 'Follow']);
    });

    it('MAP-43: zoomed, the readout is a whole number, says it goes back to the whole map, and does', () => {
        const reset = vi.fn();
        const ui = tools('render', { zoomPct: 278, onResetView: reset });
        const names = [...ui.container.querySelectorAll('button')].map(
            b => b.getAttribute('aria-label') ?? b.textContent,
        );
        expect(names).toEqual(['3×: back to the whole map', 'Render', 'Follow']);
        const readout = ui.button('3×');
        expect(readout?.title).toMatch(/^Back to the whole map/);
        ui.click(readout);
        expect(reset).toHaveBeenCalledOnce();
    });

    it('MAP-583: a whole map dragged off its middle can be put back too', () => {
        const reset = vi.fn();
        const ui = tools('render', { offMiddle: true, onResetView: reset });
        ui.click(ui.button('1×'));
        expect(reset).toHaveBeenCalledOnce();
    });

    it('MAP-218: Map Options offers no mode row where the level has one mode or none', () => {
        for (const modes of [[], ['render']] as const) {
            const ui = render(
                <MapOptionsPopover
                    options={mapOptionsFromSaved({})}
                    onChange={() => {}}
                    modes={modes}
                    hasPlaceNames={false}
                    markedPinCount={0}
                    onResetMarkedPins={() => {}}
                    onClose={() => {}}
                    categories={[]}
                    onToggleCategory={() => {}}
                    cellLists={[]}
                    onToggleCellList={() => {}}
                />,
            );
            expect(ui.text()).not.toMatch(/Render|Outline|Hybrid/);
        }
    });

    it('MAP-211: Map Options names all three modes, Render ticked by default', () => {
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                modes={MAP_MODES}
                hasPlaceNames={false}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[]}
                onToggleCellList={() => {}}
            />,
        );
        expect(ui.text()).toContain('RenderOutlineHybrid');
        expect(ui.text()).not.toMatch(/Drawn|Illustrated 3D map/);
        const ticked = [...ui.container.querySelectorAll('.opt-row-btn')]
            .filter(b => b.querySelector('.switch.on'))
            .map(b => b.textContent);
        expect(ticked).toContain('Render');
    });
});

describe('MAP-29: a list of map cells is a Map Options switch', () => {
    it('MAP-29, MAP-33: named "Areas not explored", off until turned on, and turned by a tap', () => {
        const turned: Array<[string, boolean]> = [];
        const ui = render(
            <MapOptionsPopover
                options={mapOptionsFromSaved({})}
                onChange={() => {}}
                modes={[]}
                hasPlaceNames={false}
                markedPinCount={0}
                onResetMarkedPins={() => {}}
                onClose={() => {}}
                categories={[]}
                onToggleCategory={() => {}}
                cellLists={[{ id: 'rooms', title: 'Rooms', shown: false }]}
                onToggleCellList={(id, shown) => turned.push([id, shown])}
            />,
        );
        const row = ui.button('Areas not explored');
        if (!row) throw new Error('no "Areas not explored" row');
        expect(row.querySelector('.switch.on')).toBeNull();
        row.click();
        expect(turned).toEqual([['rooms', true]]);
    });

    it('MAP-29: a device that never saved the switch has it off', () => {
        expect(mapOptionsFromSaved({}).cellsLeft).toBeUndefined();
        expect(mapOptionsFromSaved({ cellsLeft: { 'g:rooms': true } }).cellsLeft).toEqual({
            'g:rooms': true,
        });
        expect(mapOptionsFromSaved({ cellsLeft: 'yes' }).cellsLeft).toBeUndefined();
    });
});

/* MAP-33: Map Options keeps how the map is drawn apart from which pins show */
function popoverWith(over: Partial<Parameters<typeof MapOptionsPopover>[0]> = {}) {
    const changes: MapOptions[] = [];
    const ui = render(
        <MapOptionsPopover
            options={mapOptionsFromSaved({})}
            onChange={next => changes.push(next)}
            modes={MAP_MODES}
            hasPlaceNames
            markedPinCount={0}
            onResetMarkedPins={() => {}}
            onClose={() => {}}
            categories={[{ id: 'rooms-unexplored', label: 'Rooms Not Explored', shown: true }]}
            onToggleCategory={() => {}}
            cellLists={[{ id: 'rooms', title: 'Rooms', shown: false }]}
            onToggleCellList={() => {}}
            {...over}
        />,
    );
    return { ui, changes };
}

/* each row's text under the heading it follows (tools/ui-check-place-names.mjs reads the same
 * in the running app) */
function rowsByHeading(container: HTMLElement): Record<string, string[]> {
    const groups: Record<string, string[]> = { '': [] };
    let heading = '';
    for (const el of container.querySelectorAll('.pop-subtitle, .opt-row-btn, .opt-slider-head')) {
        if (el.classList.contains('pop-subtitle')) {
            heading = el.textContent ?? '';
            groups[heading] = [];
        } else groups[heading]?.push(el.firstElementChild?.textContent ?? '');
    }
    return groups;
}

describe('MAP-33: Map Options in two groups, "Map view" and "POIs"', () => {
    it('MAP-33: the drawing switches under "Map view", the pin switches under "POIs"', () => {
        const { ui } = popoverWith();
        expect(rowsByHeading(ui.container)).toEqual({
            '': [],
            'Map view': [
                'Render',
                'Outline',
                'Hybrid',
                'Area names',
                'Areas not explored',
                'Walked trail',
                'Two-finger rotate & 3D tilt',
                'Group nearby pins',
            ],
            POIs: [
                'Objective & item chests',
                'Secrets & collectibles',
                'Personal notes',
                'NPCs',
                'Enemies',
                'Entrances & warps',
                'Hide completed markers',
                'Rooms Not Explored',
            ],
        });
        expect(ui.text()).not.toMatch(/Show on map|Rooms left/i);
    });

    it('MAP-33: "Area names" is on for a device that never saved it, and a tap turns it off', () => {
        const { ui, changes } = popoverWith();
        const row = ui.button('Area names');
        if (!row) throw new Error('no "Area names" row');
        expect(row.querySelector('.switch.on')).not.toBeNull();
        ui.click(row);
        expect(changes.map(c => c.showPlaceNames)).toEqual([false]);
    });

    it('MAP-33: "Area names" is offered only on a floor that names its places', () => {
        expect(popoverWith({ hasPlaceNames: false }).ui.button('Area names')).toBeUndefined();
    });

    it('MAP-33: "Areas not explored" is offered only for a list of map cells', () => {
        const { ui } = popoverWith({ cellLists: [] });
        expect(ui.text()).not.toContain('Areas not explored');
    });

    it('MAP-33: with several lists of map cells, each switch names its list', () => {
        const turned: Array<[string, boolean]> = [];
        const { ui } = popoverWith({
            onToggleCellList: (id, shown) => turned.push([id, shown]),
            cellLists: [
                { id: 'rooms', title: 'Rooms', shown: false },
                { id: 'caves', title: 'Caves', shown: true },
            ],
        });
        expect(ui.button('Areas not explored: Rooms')).toBeDefined();
        ui.click(ui.button('Areas not explored: Caves'));
        expect(turned).toEqual([['caves', false]]);
    });

    it('MAP-33: "Area names" is saved per device, on unless saved off', () => {
        expect(mapOptionsFromSaved({}).showPlaceNames).toBe(true);
        expect(mapOptionsFromSaved({ showPlaceNames: false }).showPlaceNames).toBe(false);
        expect(mapOptionsFromSaved({ showPlaceNames: 'no' }).showPlaceNames).toBe(true);
    });
});

describe('MAP-33: the groups are read out as groups', () => {
    it('MAP-33: each group is labelled by its heading', () => {
        const { ui } = popoverWith();
        const groups = [...ui.container.querySelectorAll('[role="group"]')].map(g => {
            const id = g.getAttribute('aria-labelledby') ?? '';
            return ui.container.querySelector(`[id="${id}"]`)?.textContent;
        });
        expect(groups).toEqual(['Map view', 'POIs']);
    });
});

describe('SETTINGS-508: the Map’s option rows are announced as switches', () => {
    it('every row is a switch named by its label, with its state in aria-checked', () => {
        const { ui } = popoverWith();
        const rows = [...ui.container.querySelectorAll<HTMLElement>('.opt-row-btn')];
        expect(rows.length).toBeGreaterThan(5);
        for (const row of rows) {
            expect(row.getAttribute('role')).toBe('switch');
            expect(['true', 'false']).toContain(row.getAttribute('aria-checked'));
        }
        const on = (row: HTMLElement) => row.getAttribute('aria-checked') === 'true';
        const marked = (row: HTMLElement) => row.querySelector('.switch.on') !== null;
        for (const row of rows) expect(on(row)).toBe(marked(row));
        const cells = rows.find(r => r.textContent?.includes('not explored'));
        expect(cells?.getAttribute('aria-checked')).toBe('false');
    });
});

/* MAP-627: a place whose other floors wait to be found says the floor shown beside its name. */
function floorsNamed(...names: string[]): MapLayer[] {
    const [layer] = oneLayerMap([]).layers;
    if (!layer) throw new Error('no layer');
    return names.map((name, i) => ({ ...layer, id: `f${i + 1}`, name }));
}

function topBar(floors: MapLayer[], otherFloorsHeldBack: boolean, title = 'Laboratory') {
    return render(
        <MapTopBar
            floors={floors}
            otherFloorsHeldBack={otherFloorsHeldBack}
            activeFloorId="f1"
            onSelectFloor={() => undefined}
            noteActive={false}
            onNote={() => undefined}
            nudgeActive={false}
            onNudge={() => undefined}
            place={{ title }}
            optionsOpen={false}
            onToggleOptions={() => undefined}
        />,
    );
}

describe('MAP-627: the corner names the floor when a place’s other floors are held back', () => {
    it('says "Laboratory, B4" as text, with no button and no count', () => {
        const r = topBar(floorsNamed('Laboratory - B4'), true);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Laboratory, B4');
        expect(r.container.querySelector('.map-floors-and-place button')).toBeNull();
        expect(r.container.textContent).not.toMatch(/\d+ (more|other|floors)/);
    });

    it('a floor named as its place says the name once, and one that begins with it is not prefixed again', () => {
        const same = topBar(floorsNamed('Laboratory'), true);
        expect(same.container.querySelector('.map-place-caption')?.textContent).toBe('Laboratory');
        const begins = topBar(floorsNamed('laboratory, east side'), true);
        expect(begins.container.querySelector('.map-place-caption')?.textContent).toBe(
            'laboratory, east side',
        );
    });

    it('a place whose name begins with the floor’s, as a whole word, says its own name once', () => {
        const r = topBar(floorsNamed('Indoors'), true, 'Indoors, Old Silent Hill');
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe(
            'Indoors, Old Silent Hill',
        );
        /* not a whole word: "Indoor" begins "Indoors" but is another word, so both names are said */
        const r2 = topBar(floorsNamed('Indoor'), true, 'Indoors, Old Silent Hill');
        expect(r2.container.querySelector('.map-place-caption')?.textContent).toBe(
            'Indoors, Old Silent Hill, Indoor',
        );
    });

    it('a place with one floor says only its name (MAP-09)', () => {
        const r = topBar(floorsNamed('Laboratory - B4'), false);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Laboratory');
    });

    it('a floor with no name leaves the place’s name', () => {
        const r = topBar(floorsNamed(''), true);
        expect(r.container.querySelector('.map-place-caption')?.textContent).toBe('Laboratory');
    });

    it('with every floor listed the buttons are there as before (MAP-06)', () => {
        const r = topBar(floorsNamed('Laboratory - B4', 'Laboratory - B5'), false);
        expect(r.container.querySelectorAll('.map-floors-and-place button').length).toBeGreaterThan(
            0,
        );
    });
});
