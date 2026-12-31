import { guardNotNull, type PinCategory, type PlacedActor } from '@mabelguide/sdk';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { oneLayerMap, pin } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { foughtBossPins } from './bossPins.js';
import { labelPriority } from './map-labels.js';
import { glyphFor } from './map-glyphs.js';
import { MapMarkers } from './MapMarkers.js';
import { localPinArt } from './pin-token.js';
import { LiveActorPin, MapPinButton } from './MapPins.js';

/* MAP-364 to MAP-366: a boss's pin reads as a boss, from its category alone. */

const first = oneLayerMap([]).layers[0];
guardNotNull(first, 'the fixture map has a layer');
const view = { layer: first, vbW: 100, vbH: 100, angles: { yawDeg: 0, pitchDeg: 90 } };
const css = readFileSync('packages/web/src/styles.css', 'utf8');
const categories: PinCategory[] = [
    { id: 'bosses', label: 'Bosses', shownByDefault: true, icon: 'key' },
    { id: 'chests', label: 'Chests', shownByDefault: true, icon: 'item' },
];
const bossPin = pin('slogra', { category: 'bosses', label: 'Slogra and Gaibon' });
const live = (over: Partial<PlacedActor> = {}): PlacedActor => ({
    id: 'e1',
    label: 'Slogra and Gaibon',
    x: 10,
    y: 0,
    z: 10,
    boss: true,
    ...over,
});
const rule = (selector: string) =>
    new RegExp(`${selector.replace(/[.[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

describe('MAP-364: a boss pin is drawn as a boss', () => {
    it('is a boss skull by its category, whatever glyph the category names', () => {
        expect(glyphFor(bossPin, 'poi', categories)).toEqual({ glyph: 'enemy', role: 'boss' });
        expect(glyphFor(pin('c', { category: 'chests' }), 'poi', categories)).toEqual({
            glyph: 'item',
            role: 'item',
        });
    });

    const button = (tokenUrl: string | null) =>
        render(
            <MapPinButton
                lm={bossPin}
                label="Slogra and Gaibon"
                kind="poi"
                left="1%"
                top="1%"
                tokenUrl={tokenUrl}
                isSpotlighted={false}
                done={{ done: false, auto: false, manual: false }}
                doneWord="Beaten"
                onOpen={() => undefined}
                glyph={{ glyph: 'enemy', role: 'boss' }}
            />,
        ).container;

    it('rings a glyph and a picture token in the boss ring', () => {
        expect(button(null).querySelector('.landmark-token.is-glyph.is-boss-ring')).not.toBeNull();
        expect(button('/x.webp').querySelector('.landmark-token.is-boss-ring img')).not.toBeNull();
        expect(button(null).querySelector('.map-landmark.role-boss')).not.toBeNull();
    });

    it('is red and larger than an ordinary glyph token', () => {
        const ring = rule('.landmark-token.is-boss-ring');
        expect(ring).toMatch(/#c83e2b/);
        const size = (body: string) => Number(/width:\s*(\d+)px/.exec(body)?.[1]);
        expect(size(rule('.landmark-token.is-glyph.is-boss-ring'))).toBeGreaterThan(
            size(rule('.landmark-token.is-glyph')),
        );
    });

    it('is not a boss when the level holds it back as "?"', () => {
        const m = render(
            <MapMarkers
                view={view}
                npcs={[]}
                enemies={[]}
                partners={[]}
                landmarks={[bossPin]}
                notes={[]}
                noteDraft={null}
                art={localPinArt(
                    {
                        gameId: 'g',
                        localActors: undefined,
                        localIcons: undefined,
                        localImageExt: 'webp',
                        pinRules: [],
                        activeObjectives: [],
                    },
                    null,
                )}
                categories={categories}
                isSpotlit={() => false}
                doneState={() => ({ done: false, auto: false, manual: false })}
                onOpen={() => undefined}
                playerPinRef={{ current: null }}
                grouping={null}
                unseen={new Set(['slogra'])}
                placeNames={false}
            />,
        ).container;
        expect(m.querySelector('.map-landmark .is-glyph, .role-boss, .is-boss-ring')).toBeNull();
    });
});

describe('MAP-365: a boss keeps its name and its place in the label order', () => {
    it('is not among the names that wait for a closer zoom', () => {
        expect(css).toMatch(/\.map-landmark\.role-item:not/);
        expect(css).not.toMatch(/\.map-landmark\.role-boss:not\(\.is-spotlight\)/);
    });

    it('is placed after a spotlit pin and before the others, until it is done', () => {
        const el = (cls: string) => {
            const e = document.createElement('button');
            e.className = cls;
            return e;
        };
        const rank = (cls: string) => labelPriority(el(cls));
        expect(rank('map-landmark is-spotlight role-item')).toBeLessThan(
            rank('map-landmark role-boss'),
        );
        expect(rank('map-landmark role-boss')).toBeLessThan(rank('map-landmark role-item'));
        expect(rank('map-landmark role-boss is-done')).toBe(rank('map-landmark role-item is-done'));
        expect(rank('map-landmark role-item')).toBeLessThan(rank('map-landmark role-item is-done'));
    });
});

describe('MAP-366: a live boss and its pin say the name once', () => {
    const at = (a: Partial<PlacedActor>) => foughtBossPins([bossPin], [live(a)], view);

    const [px, py, pz] = bossPin.world;
    it.each([
        ['has the pin’s name, far away', { x: px + 90 }, true],
        ['stands 20 units from the pin', { label: 'Other', x: px + 20 }, true],
        ['is another boss 60 units away', { label: 'Other', x: px + 60 }, false],
        ['is not a boss, on the pin', { label: 'Other', boss: undefined }, false],
    ])('a live enemy that %s', (_n, over, fought) => {
        expect(at({ x: px, y: py, z: pz, ...over }).has('slogra')).toBe(fought);
    });

    it('steps back for each of a pair’s two live bosses, 40 units away (Slogra and Gaibon)', () => {
        const [x, y, z] = bossPin.world;
        const one = (label: string) =>
            foughtBossPins([bossPin], [live({ label, x: x + 40, y, z })], view);
        expect(one('Slogra').has('slogra')).toBe(true);
        expect(one('GAIBON').has('slogra')).toBe(true);
        expect(one('Medusa').has('slogra')).toBe(false);
    });

    it.each([
        ['Death', 'Deathstroke', false],
        ['Gai', 'Slogra and Gaibon', false],
        ['Slogra Prime', 'Slogra and Gaibon', false],
        ['Slogra', 'Slogra and Gaibon', true],
        ['Slogra', 'Slogra, Gaibon', true],
        ['Gaibon and Slogra', 'Slogra and Gaibon', true],
        ['Éclair', 'Le Éclair-Noir', true],
        ['Eclair', 'Éclair', false],
    ])('a live “%s” on a pin “%s” (a far-off boss): %s', (liveName, pinName, fought) => {
        const lm = pin('far', { category: 'bosses', label: pinName, world: [0, 0, 0] });
        const e = live({ label: liveName, x: 900, y: 0, z: 900 });
        expect(foughtBossPins([lm], [e], view).has('far')).toBe(fought);
    });

    it('draws the pin faint and nameless while fought', () => {
        const { container } = render(
            <MapPinButton
                lm={bossPin}
                label="Slogra and Gaibon"
                kind="poi"
                left="1%"
                top="1%"
                tokenUrl={null}
                isSpotlighted={false}
                done={{ done: false, auto: false, manual: false }}
                doneWord="Beaten"
                onOpen={() => undefined}
                glyph={{ glyph: 'enemy', role: 'boss' }}
                fought={['e1']}
            />,
        );
        expect(container.querySelector('.map-landmark.is-boss-fought')).not.toBeNull();
        expect(rule('.map-landmark.is-boss-fought:not([data-name-kept]) .landmark-tag')).toMatch(
            /display:\s*none/,
        );
        expect(rule('.map-landmark.is-boss-fought .landmark-token')).toMatch(/opacity/);
    });

    /* The live boss's name is drawn at every zoom (MAP-374), so the pin's never is. */
    describe.each([
        ['at the opening zoom', ''],
        ['at the detail zoom', 'is-detail-zoom'],
    ])('%s', (_where, zoomClass) => {
        const liveNameDrawn = true;
        it('names the boss once: the live boss’s name shows and the pin’s does not', () => {
            const style = document.createElement('style');
            style.textContent = css;
            document.head.appendChild(style);
            try {
                const { container } = render(
                    <div className={`map-stage ${zoomClass}`}>
                        <LiveActorPin
                            actor={live()}
                            kind="enemy"
                            view={view}
                            tokenUrl={null}
                            onOpen={() => undefined}
                        />
                        <MapPinButton
                            lm={bossPin}
                            label="Slogra and Gaibon"
                            kind="poi"
                            left="1%"
                            top="1%"
                            tokenUrl={null}
                            isSpotlighted={false}
                            done={{ done: false, auto: false, manual: false }}
                            doneWord="Beaten"
                            onOpen={() => undefined}
                            glyph={{ glyph: 'enemy', role: 'boss' }}
                            fought={['e1']}
                        />
                    </div>,
                );
                const shown = (sel: string) => {
                    const tag = container.querySelector(sel);
                    guardNotNull(tag, `${sel} is drawn`);
                    return window.getComputedStyle(tag).display !== 'none';
                };
                expect(shown('.kind-enemy .landmark-tag')).toBe(liveNameDrawn);
                expect(shown('.is-boss-fought .landmark-tag')).toBe(!liveNameDrawn);
            } finally {
                style.remove();
            }
        });
    });
});

describe('MAP-374: a live boss is drawn at the boss pin’s size and keeps its name', () => {
    const drawn = (actor: PlacedActor, zoomClass: string, tokenUrl: string | null = null) => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        const { container } = render(
            <div className={`map-stage ${zoomClass}`}>
                <LiveActorPin
                    actor={actor}
                    kind="enemy"
                    view={view}
                    tokenUrl={tokenUrl}
                    onOpen={() => undefined}
                />
            </div>,
        );
        const tag = container.querySelector('.landmark-tag');
        const token = container.querySelector('.landmark-token');
        guardNotNull(tag, 'the name is drawn');
        guardNotNull(token, 'the token is drawn');
        const out = {
            nameShown: window.getComputedStyle(tag).display !== 'none',
            tokenClass: token.className,
        };
        style.remove();
        return out;
    };

    it.each(['', 'is-detail-zoom'])('a boss keeps its name at zoom “%s”', zoom => {
        expect(drawn(live(), zoom).nameShown).toBe(true);
    });

    it('an ordinary enemy’s name still waits for the detail zoom', () => {
        expect(drawn(live({ boss: undefined }), '').nameShown).toBe(false);
        expect(drawn(live({ boss: undefined }), 'is-detail-zoom').nameShown).toBe(true);
    });

    it.each([null, 'token.png'])(
        'a boss’s token (picture %s) wears the boss pin’s size class',
        url => {
            expect(drawn(live(), '', url).tokenClass).toContain('is-boss-ring');
            expect(drawn(live({ boss: undefined }), '', url).tokenClass).not.toContain(
                'is-boss-ring',
            );
        },
    );

    it('a boss named “?” reads as any “?” enemy: no boss size, its name waits', () => {
        const held = live({ label: '?' });
        expect(drawn(held, '').tokenClass).not.toContain('is-boss-ring');
        expect(drawn(held, '').nameShown).toBe(false);
    });
});

describe('MAP-385: a tap on a boss in its fight opens the live boss', () => {
    const tap = (el: Element | null) =>
        el?.dispatchEvent(
            new MouseEvent('click', { bubbles: true, detail: 1, clientX: 5, clientY: 5 }),
        );
    const drawn = (enemies: PlacedActor[]) => {
        const opened: Array<{ id: string; kind: string | undefined }> = [];
        const m = render(
            <MapMarkers
                view={view}
                npcs={[]}
                enemies={enemies}
                partners={[]}
                landmarks={[{ ...bossPin, world: [10, 0, 10] }]}
                notes={[]}
                noteDraft={null}
                art={localPinArt(
                    {
                        gameId: 'g',
                        localActors: undefined,
                        localIcons: undefined,
                        localImageExt: 'webp',
                        pinRules: [],
                        activeObjectives: [],
                    },
                    null,
                )}
                categories={categories}
                isSpotlit={() => false}
                doneState={() => ({ done: false, auto: false, manual: false })}
                onOpen={lm => opened.push({ id: lm.id, kind: lm.kind })}
                playerPinRef={{ current: null }}
                grouping={null}
                unseen={new Set()}
                placeNames={false}
            />,
        ).container;
        return { m, opened };
    };

    it('MAP-385: the tap on the stepped-back pin opens the live boss, as a tap on the boss does', () => {
        const { m, opened } = drawn([live({ id: 'e1', x: 10, z: 10 })]);
        const pinEl = m.querySelector('.map-landmark.is-boss-fought');
        expect(pinEl).not.toBeNull();
        tap(pinEl);
        tap(m.querySelector('[data-actor-id="e1"]'));
        expect(opened).toEqual([
            { id: 'e1', kind: 'enemy' },
            { id: 'e1', kind: 'enemy' },
        ]);
    });

    it('MAP-385: with the boss gone the pin is tapped as before', () => {
        const { m, opened } = drawn([]);
        tap(m.querySelector('.map-landmark'));
        expect(opened).toEqual([{ id: 'slogra', kind: undefined }]);
    });
});
