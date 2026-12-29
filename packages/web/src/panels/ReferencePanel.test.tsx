import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../notes/actorNotes.js';
import { packData, state } from '../testing/fixtures.js';
import type { ReactNode } from 'react';
import { RebuildNotice } from './RebuildNotice.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferencePanel } from './ReferencePanel.js';

const actorsOnly = packData({
    actorNotes: { file: 'notes/enemies.json', reference: { id: 'enemies', title: 'Enemies' } },
});
const NOTES: ActorNotes = { zombie: { name: 'Zombie', seenWhen: { flag: 'z' } } };

function panel(
    actorNotes: ActorNotes | null,
    toggled: string[] = [],
    packLoading = false,
    rebuildNotice: ReactNode = null,
) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                rebuildNotice={rebuildNotice}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={packLoading ? undefined : actorsOnly}
                packLoading={packLoading}
                gameState={state({ flags: { z: true } })}
                refOpen={{}}
                onToggleSection={key => toggled.push(key)}
                guide={stubGuide()}
                actorNotes={actorNotes}
                actorPictureSrc={() => null}
            />,
            scopeAt('all'),
        ),
    );
}

describe('ReferencePanel: the actor list (QUEST-09)', () => {
    it('QUEST-09: a pack whose only Ref is its actor list draws it once the notes are built', () => {
        expect(panel(NOTES).text()).toContain('Enemies');
    });

    it('QUEST-09: draws nothing before the notes are built', () => {
        expect(panel(null).container.textContent).toBe('');
    });

    it("QUEST-09: opening it keeps its state by the pack's id and the section's", () => {
        const toggled: string[] = [];
        const r = panel(NOTES, toggled);
        r.click(r.button(/^Enemies/));
        expect(toggled).toEqual([`${actorsOnly.id}:enemies`]);
    });
});

describe('ReferencePanel: a when (QUEST-43)', () => {
    const variants = packData({
        items: [{ id: 'pistol', label: 'Pistol' }],
        reference: [
            {
                id: 'play',
                title: 'How to play',
                defaultOpen: true,
                entries: [
                    { id: 'a', title: 'Shown entry', when: { has: 'pistol' } },
                    { id: 'b', title: 'Left-out entry', when: { not: { has: 'pistol' } } },
                ],
            },
            {
                id: 'story',
                title: 'Left-out section',
                when: { not: { has: 'pistol' } },
                entries: [{ id: 's', title: 'S' }],
            },
        ],
    });
    const draw = (inventory: string[] | null) =>
        render(
            underSpoilers(
                <ReferencePanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    pack={variants}
                    packLoading={false}
                    gameState={inventory ? state({ inventory }) : null}
                    refOpen={{}}
                    onToggleSection={() => undefined}
                    guide={stubGuide()}
                    actorNotes={null}
                    actorPictureSrc={() => null}
                />,
                scopeAt('all'),
            ),
        ).text();

    it('QUEST-43: leaves out an entry and a section whose when is unmet', () => {
        const text = draw(['pistol']);
        expect(text).toContain('Shown entry');
        expect(text).not.toContain('Left-out entry');
        expect(text).not.toContain('Left-out section');
    });
    it('QUEST-41: with no state read, both are drawn', () => {
        const text = draw(null);
        expect(text).toContain('Left-out section');
        expect(text).toContain('Left-out entry');
    });
});

describe('ReferencePanel while the pack loads (SHELL-30)', () => {
    it('SHELL-30: the page says its reference is loading rather than stand blank', () => {
        const { container } = panel(NOTES, [], true);
        expect(container.querySelector('.pack-pending')?.textContent).toBe(
            "Loading this game's reference…",
        );
    });

    it('SHELL-30: a game no plugin covers has no reference to wait for: nothing is drawn', () => {
        const { container } = render(
            underSpoilers(
                <ReferencePanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    pack={undefined}
                    packLoading={false}
                    gameState={state()}
                    refOpen={{}}
                    onToggleSection={() => undefined}
                    guide={stubGuide()}
                    actorNotes={null}
                    actorPictureSrc={() => null}
                />,
                scopeAt('all'),
            ),
        );
        expect(container.textContent).toBe('');
    });
});

describe('ReferencePanel: pictures from older maps (MAP-101)', () => {
    it('MAP-101: says once that a rebuild redraws them, and the line opens the cog on the plugin', () => {
        const opened: string[] = [];
        const r = panel(
            NOTES,
            [],
            false,
            <RebuildNotice pluginId="plugin-a" gameId="zelda" onOpen={id => opened.push(id)} />,
        );
        expect(r.container.querySelectorAll('.plugin-job-note')).toHaveLength(1);
        expect(r.text()).toContain('maps and pictures were built with an older version');
        r.click(r.button(/Rebuild in the cog/));
        expect(opened).toEqual(['zelda']);
    });

    it('MAP-100: says nothing when the build is current or none was built', () => {
        const r = panel(
            NOTES,
            [],
            false,
            <RebuildNotice pluginId={null} gameId="zelda" onOpen={() => undefined} />,
        );
        expect(r.text()).not.toContain('older version');
    });
});
