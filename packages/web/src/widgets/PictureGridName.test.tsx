import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render } from '../testing/render.js';
import { describe, expect, it } from 'vitest';
import { PictureGrid } from './PictureGrid.js';
import { widestPartEm } from './TileName.js';

const read = (file: string) => readFileSync(path.resolve(__dirname, file), 'utf8');

describe('REFMAN-43: a tile’s name is sized by its widest word', () => {
    it('measures the widest word alone, a narrow letter as less than a wide one', () => {
        expect(widestPartEm('Alucard Shield')).toBe(widestPartEm('Alucard'));
        expect(widestPartEm('Blade-soldier')).toBe(widestPartEm('soldier'));
        expect(widestPartEm('till')).toBeLessThan(widestPartEm('seen'));
        expect(widestPartEm('seen')).toBeLessThan(widestPartEm('mown'));
    });

    it('hands its width to the stylesheet, which draws the manual’s phone tiles by it', () => {
        const { container } = render(
            <PictureGrid
                tiles={[
                    { key: 'a', dom: 'a', name: 'Thunderstaff10', mark: 'done', picture: null },
                ]}
                openKey={null}
                onOpen={() => {}}
                showMark={false}
                details={() => null}
            />,
        );
        const name = container.querySelector<HTMLElement>('.actor-tile-name');
        expect(name?.style.getPropertyValue('--word-em')).toBe(
            widestPartEm('Thunderstaff10').toFixed(2),
        );
        expect(read('../manual/manual.css')).toMatch(/font-size: clamp\([^;]*var\(--word-em/);
    });
});

describe('ITEMS-92: a slot’s count on a game’s page', () => {
    it('has the slot’s own colour under it, whatever the theme', () => {
        expect(read('../styles.css')).toMatch(
            /\[data-frame='page'\] \.slot-count \{\s*background: var\(--slot-bg\)/,
        );
    });
});
