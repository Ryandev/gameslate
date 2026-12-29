import { describe, expect, it } from 'vitest';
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
        expect(text).toContain("that's your own files");
        expect(text).toContain('found');
        expect(text).not.toContain(FILES_NOT_FOUND);
        expect(text).not.toContain("couldn't find");
        r.click(r.button("Open the game's page in Settings"));
        expect(opened).toEqual(['oot']);
    });

    it('FIRSTRUN-100: a game with no folder at all still says its files were not found', () => {
        const r = render(<MapQuestionNote said={said([])} onOpenGame={() => {}} />);
        expect(r.container.textContent).toContain(FILES_NOT_FOUND);
    });
});
