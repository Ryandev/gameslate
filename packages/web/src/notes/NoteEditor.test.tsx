import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { NoteEditor } from './NoteEditor.js';
import type { NoteDraft } from './note-draft.js';

const EMPTY: NoteDraft = {
    id: 'n',
    layerId: 'field',
    u: 1,
    v: 2,
    world: [0, 0, 0],
    label: '',
    note: '',
    createdAt: 0,
    isEdit: false,
};

function Editor() {
    const [draft, setDraft] = useState<NoteDraft | null>(EMPTY);
    const titleInputRef = useRef<HTMLInputElement | null>(null);
    if (!draft) return null;
    return <NoteEditor {...{ draft, setDraft, titleInputRef }} onSubmit={() => undefined} />;
}

it('MAP-648: a note’s ready words fit any game, and a tap writes them', () => {
    const { container, button, click } = render(<Editor />);
    const labels = [...container.querySelectorAll('.note-quick-chip')].map(b => b.textContent);
    expect(labels).toEqual(['Locked', 'Come back', 'Can’t reach yet', 'Need an item']);
    const field = container.querySelector('input');
    expect(field?.placeholder).toBe('Label (e.g. Locked, needs a key)');
    click(button('Need an item'));
    expect(field?.value).toBe('Need an item');
});
