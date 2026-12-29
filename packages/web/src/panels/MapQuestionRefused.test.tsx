import { describe, expect, it, vi } from 'vitest';
import { questionData, questionGame, questionPlugin } from '../testing/buildQuestion.js';
import { render } from '../testing/render.js';
import { MapQuestionNote } from './MapQuestionNote.js';
import { FILES_NOT_FOUND, questionFor } from './buildQuestionRules.js';

/* what the empty Map says when the PC found the game's folder and refuses to read it (FIRSTRUN-100) */

const said = (unoffered: Array<{ folder: string; reason: string }>) => {
    const facts = questionFor({
        data: questionData(
            questionPlugin({
                games: [
                    questionGame({
                        sources: [],
                        unoffered,
                        build: { folder: null, missing: true, declined: false, ended: null },
                    }),
                ],
            }),
        ),
        gameId: 'oot',
        reading: true,
        consent: null,
    });
    if (facts === null) throw new Error('the question is not asked');
    return facts;
};

describe('a folder the PC refuses to read is not "not found" (FIRSTRUN-100)', () => {
    it('FIRSTRUN-100: says the folder was found and why it is not read, in the PC’s words, with the way to Settings', () => {
        const opened: string[] = [];
        const r = render(
            <MapQuestionNote
                said={said([{ folder: '~/Desktop/oot', reason: "that's your own files" }])}
                onOpenGame={id => opened.push(id)}
            />,
        );
        const text = r.container.textContent ?? '';
        expect(text).toContain("That's your own files.");
        expect(text).toContain('found');
        expect(text).not.toContain(FILES_NOT_FOUND);
        expect(text).not.toContain("couldn't find");
        r.click(r.button("Open the game's page in Settings"));
        expect(opened).toEqual(['oot']);
    });

    /* the reasons the PC really gives (agreed-folders.ts, game-folders.ts): some begin "asks to
     * read ~/x: ...", one ends in a full stop (a plugin's own sentence), one is a bare clause */
    const REAL = [
        "asks to read ~/Desktop/oot: that's your own files",
        "asks to read ~/Games/oot, which can't be read (permission denied)",
        '~/Games/oot is not offered',
        'GameSlate reads nothing from ~/Games/oot: you said no; Remove permissions on the game’s page asks again',
        'GameSlate needs your yes again for ~/Games/oot: start the game, then answer on its permissions page',
        '~/Games/oot holds none of the files Ocarina of Time is built from',
        'oot now leads elsewhere.',
    ];

    it.each(REAL)('FIRSTRUN-100: reads as sentences for the PC’s reason "%s"', reason => {
        const r = render(
            <MapQuestionNote said={said([{ folder: '~/x', reason }])} onOpenGame={() => {}} />,
        );
        const text = r.container.textContent ?? '';
        expect(text).toContain("GameSlate found a folder for this game but won't read it.");
        /* the reason is its own sentence: a capital, one full stop, no stray ": " before it, no ".." */
        const shown = r.container.querySelector('.build-question-reasons li')?.textContent ?? '';
        expect(shown).toBe(`${reason[0]?.toUpperCase()}${reason.slice(1).replace(/\.$/, '')}.`);
        expect(text).not.toContain('..');
        expect(text).toContain("The game's page in Settings says more.");
    });

    it('FIRSTRUN-100: two refused folders say the sentence once and list both reasons', () => {
        const r = render(
            <MapQuestionNote
                said={said([
                    { folder: '~/Games/oot', reason: '~/Games/oot is not offered' },
                    {
                        folder: '~/Desktop/oot',
                        reason: "asks to read ~/Desktop/oot: that's your own files",
                    },
                ])}
                onOpenGame={() => {}}
            />,
        );
        const text = r.container.textContent ?? '';
        expect(text.split('but won').length - 1).toBe(1);
        expect(text).toContain("GameSlate found folders for this game but won't read them.");
        expect(
            [...r.container.querySelectorAll('.build-question-reasons li')].map(
                li => li.textContent,
            ),
        ).toEqual([
            '~/Games/oot is not offered.',
            "Asks to read ~/Desktop/oot: that's your own files.",
        ]);
    });

    it('FIRSTRUN-100: two refused folders of one name draw both, with no duplicate keys', () => {
        const errors: unknown[][] = [];
        const spy = vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a));
        const r = render(
            <MapQuestionNote
                said={said([
                    { folder: 'oot', reason: 'oot is not offered' },
                    { folder: 'oot', reason: 'oot now leads elsewhere' },
                ])}
                onOpenGame={() => {}}
            />,
        );
        expect(r.container.querySelectorAll('.build-question-reasons li')).toHaveLength(2);
        expect(errors).toEqual([]);
        spy.mockRestore();
    });

    it('FIRSTRUN-100: a game with no folder at all still says its files were not found', () => {
        const r = render(<MapQuestionNote said={said([])} onOpenGame={() => {}} />);
        expect(r.container.textContent).toContain(FILES_NOT_FOUND);
    });
});
