import { describe, expect, it } from 'vitest';
import {
    addGuide,
    GUIDE_NAME_MAX_CHARS,
    guideFrameOrigins,
    MAX_GUIDES_PER_GAME,
    removeGuide,
    type Guides,
} from './guide-store.js';

const added = (
    guides: Guides,
    gameId: string,
    url: string,
    more: { name?: string; id?: string } = {},
) => {
    const input = more.name ? { url, name: more.name } : { url };
    const r = addGuide(guides, gameId, input, more.id ?? 'id');
    if (!r.ok) throw new Error(r.problem);
    return r.guides;
};

describe('addGuide', () => {
    it('GUIDES-03: names the guide for its site when no name is given, without www.', () => {
        const g = added({}, 'oot', 'https://www.ign.com/wikis/x');
        expect(g.oot?.[0]?.name).toBe('ign.com');
    });

    it('GUIDES-03: keeps the name the player typed, trimmed', () => {
        expect(
            added({}, 'oot', 'https://example.org/a', { name: '  My notes ' }).oot?.[0]?.name,
        ).toBe('My notes');
    });

    it.each([['x'.repeat(GUIDE_NAME_MAX_CHARS + 1)], ['<b>bold</b>'], ['two\nlines']])(
        'GUIDES-03: refuses the name %j',
        name => {
            expect(addGuide({}, 'oot', { url: 'https://example.org/a', name }, 'i').ok).toBe(false);
        },
    );

    it('GUIDES-03: takes a name of exactly the limit', () => {
        const name = 'x'.repeat(GUIDE_NAME_MAX_CHARS);
        expect(addGuide({}, 'oot', { url: 'https://example.org/a', name }, 'i').ok).toBe(true);
    });

    it('GUIDES-04: keeps several guides per game, in the order added', () => {
        let g: Guides = {};
        g = added(g, 'oot', 'https://example.org/a', { id: 'a' });
        g = added(g, 'oot', 'https://example.org/b', { id: 'b' });
        expect(g.oot?.map(x => x.id)).toEqual(['a', 'b']);
    });

    it('GUIDES-04: refuses the same address twice for a game, not for another game', () => {
        const g = added({}, 'oot', 'https://example.org/a');
        expect(addGuide(g, 'oot', { url: 'https://example.org/a#top' }, 'x').ok).toBe(false);
        expect(addGuide(g, 'mm', { url: 'https://example.org/a' }, 'x').ok).toBe(true);
    });

    it('GUIDES-04: holds at most the limit per game, and says so', () => {
        let g: Guides = {};
        for (let i = 0; i < MAX_GUIDES_PER_GAME; i++)
            g = added(g, 'oot', `https://example.org/${i}`, { id: `i${i}` });
        const r = addGuide(g, 'oot', { url: 'https://example.org/more' }, 'z');
        expect(r.ok).toBe(false);
        expect(addGuide(g, 'mm', { url: 'https://example.org/more' }, 'z').ok).toBe(true);
    });

    it('GUIDES-01: refuses an address that is not allowed, leaving the guides as they were', () => {
        const g = added({}, 'oot', 'https://example.org/a');
        expect(addGuide(g, 'oot', { url: 'http://example.org/b' }, 'x').ok).toBe(false);
        expect(Object.keys(g)).toEqual(['oot']);
    });

    it('GUIDES-04: refuses a game with no name', () => {
        expect(addGuide({}, '  ', { url: 'https://example.org/a' }, 'x').ok).toBe(false);
    });
});

describe('removeGuide', () => {
    it('GUIDES-05: removes one guide, and the game once it has none', () => {
        let g: Guides = {};
        g = added(g, 'oot', 'https://example.org/a', { id: 'a' });
        g = added(g, 'oot', 'https://example.org/b', { id: 'b' });
        const one = removeGuide(g, 'oot', 'a');
        expect(one?.oot?.map(x => x.id)).toEqual(['b']);
        expect(removeGuide(one ?? {}, 'oot', 'b')).toEqual({});
    });

    it('GUIDES-05: changes nothing for a guide or game that is not there', () => {
        const g = added({}, 'oot', 'https://example.org/a', { id: 'a' });
        expect(removeGuide(g, 'oot', 'nope')).toBeNull();
        expect(removeGuide(g, 'mm', 'a')).toBeNull();
    });
});

describe('guideFrameOrigins', () => {
    it('GUIDES-06: lists each saved origin once, across games', () => {
        let g: Guides = {};
        g = added(g, 'oot', 'https://www.ign.com/a', { id: 'a' });
        g = added(g, 'mm', 'https://www.ign.com/b', { id: 'b' });
        g = added(g, 'mm', 'https://zeldadungeon.net/c', { id: 'c' });
        expect(guideFrameOrigins(g)).toEqual(['https://www.ign.com', 'https://zeldadungeon.net']);
    });

    it('GUIDES-06: is empty with no guides', () => {
        expect(guideFrameOrigins({})).toEqual([]);
    });
});

describe('a guide that redirects (GUIDES-07)', () => {
    it('GUIDES-07: keeps the origins its frame passes through, and frame-src has them all', () => {
        const r = addGuide(
            {},
            'oot',
            { url: 'https://ign.com/g', via: ['https://www.ign.com'] },
            'a',
        );
        if (!r.ok) throw new Error(r.problem);
        expect(guideFrameOrigins(r.guides)).toEqual(['https://ign.com', 'https://www.ign.com']);
    });

    it('GUIDES-07: no more redirect origins are kept than a check follows', () => {
        const via = [1, 2, 3, 4, 5, 6, 7].map(i => `https://h${i}.example.org`);
        const r = addGuide({}, 'oot', { url: 'https://ign.com/g', via }, 'a');
        if (!r.ok) throw new Error(r.problem);
        expect(r.guide.via).toEqual(via.slice(0, 5));
    });

    it('GUIDES-07: a redirect origin that is not a plain https origin is dropped, not framed', () => {
        const r = addGuide(
            {},
            'oot',
            {
                url: 'https://ign.com/g',
                via: ['https://a.com;sandbox', 'http://x.com', 'https://www.ign.com'],
            },
            'a',
        );
        if (!r.ok) throw new Error(r.problem);
        expect(r.guide.via).toEqual(['https://www.ign.com']);
        const stored: Guides = {
            oot: [
                {
                    id: 'a',
                    name: 'n',
                    url: 'https://ign.com/g',
                    frame: 'unknown',
                    icon: false,
                    via: ['https://*.com'],
                },
            ],
        };
        expect(guideFrameOrigins(stored)).toEqual(['https://ign.com']);
    });
});

describe('the default name', () => {
    it('GUIDES-03: a host longer than a name may be is cut to the limit, not refused', () => {
        const host = `${'a'.repeat(60)}.example.com`;
        const r = addGuide({}, 'oot', { url: `https://${host}/g` }, 'a');
        expect(r).toMatchObject({ ok: true });
        if (r.ok) expect(r.guide.name).toBe(host.slice(0, GUIDE_NAME_MAX_CHARS));
    });
});
