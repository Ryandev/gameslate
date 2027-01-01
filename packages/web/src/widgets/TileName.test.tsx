import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { PictureGrid } from './PictureGrid.js';
import { SlotName } from './ReferenceSlots.js';
import { TileName, widestPartEm } from './TileName.js';

/* each word that may break, as the parts it breaks into */
const seams = (container: Element) =>
    [...container.querySelectorAll('.tile-word')].map(word =>
        [...word.children].map(part => part.textContent),
    );

describe('QUEST-107: where a name under a picture may go to a new line', () => {
    it.each([
        ['ShadowDog', [['Shadow', 'Dog']]],
        ['Elder McWarden', [['Mc', 'Warden']]],
        ['Half-ManBeast', [['Man', 'Beast']]],
        ['oldMossKing', [['old', 'Moss', 'King']]],
        ['Iron·Hound', [['Iron·', 'Hound']]],
        ['Claw(Left)', [['Claw', '(Left)']]],
        ['Woodpecker', []],
        ['Reed Newt', []],
        ['HQ Guard', []],
        ['R2 Unit', []],
    ])('%s', (name, want) => {
        const { container } = render(<TileName name={name} />);
        expect(container.textContent).toBe(name);
        expect(seams(container)).toEqual(want);
    });

    it('the letters are sized by the widest part left, not by the word', () => {
        expect(widestPartEm('ShadowDog')).toBe(widestPartEm('Shadow'));
        expect(widestPartEm('')).toBe(0);
    });

    it('a tile of the grid and a slot of Ref are both drawn so', () => {
        const name = 'ShadowDog';
        const grid = render(
            <PictureGrid
                tiles={[{ key: 'a', dom: 'a', name, mark: 'done', picture: null }]}
                openKey={null}
                onOpen={() => undefined}
                showMark={false}
                details={() => null}
            />,
        );
        const slot = render(<SlotName title={name} />);
        for (const { container } of [grid, slot]) {
            expect(seams(container)).toEqual([['Shadow', 'Dog']]);
            const label = container.querySelector<HTMLElement>('.actor-tile-name, .slot-name');
            expect(label?.style.getPropertyValue('--word-em')).toBe(widestPartEm(name).toFixed(2));
        }
    });
});
