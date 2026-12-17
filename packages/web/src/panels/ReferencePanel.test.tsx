import { describe, expect, it } from 'vitest';
import type { ActorNotes } from '../actorNotes.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { ReferencePanel } from './ReferencePanel.js';

const actorsOnly = packData({
    actorNotes: { file: 'notes/enemies.json', reference: { id: 'enemies', title: 'Enemies' } },
});
const NOTES: ActorNotes = { zombie: { name: 'Zombie', seenWhen: { flag: 'z' } } };

function panel(actorNotes: ActorNotes | null, toggled: string[] = []) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={actorsOnly}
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
