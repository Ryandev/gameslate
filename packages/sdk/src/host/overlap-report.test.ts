import { describe, expect, it } from 'vitest';
import {
    comparing,
    isPdf,
    paraphraseClosing,
    pdfProblem,
    SAME_ORDER_MISSED,
} from './overlap-report.js';

describe('overlap: its words and its PDFs', () => {
    it.each([
        ['guide.pdf', 'text', true],
        ['GUIDE.PDF', 'text', true],
        ['guide.txt', '%PDF-1.7\n%\u00e2\u00e3', true],
        ['guide.txt', 'a line\n%PDF-1.7', false],
        ['guide.pdf.txt', 'words', false],
        ['pdf-notes.md', 'about PDF files', false],
    ])('OVERLAP-18: %s holding %j is a PDF: %s', (name, text, expected) => {
        expect(isPdf(name, text)).toBe(expected);
    });

    it('OVERLAP-18: the refusal names the file and what to do', () => {
        expect(pdfProblem('/g/ff7.pdf')).toBe(
            'overlap: /g/ff7.pdf is a PDF: turn it into text first (pdftotext does), then check the text',
        );
    });

    it('OVERLAP-19: the progress line names the file and its place', () => {
        expect(comparing('a.md', 2, 5)).toBe('overlap: comparing a.md (2 of 5)');
    });

    it('OVERLAP-19: the last line says the run is done, and over how many texts', () => {
        expect(paraphraseClosing({ listed: 0, texts: 3, sources: 12 })).toBe(
            '0 sentence(s) to read, from 3 text(s) compared against 12 source file(s): done',
        );
    });

    it('OVERLAP-20: says a retelling in the source order is missed, and where to look', () => {
        expect(SAME_ORDER_MISSED).toContain('--order');
        expect(SAME_ORDER_MISSED).toContain('source');
    });
});
