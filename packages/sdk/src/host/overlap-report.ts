/*
 * What `mabel-plugin overlap` says about its files and its ending (OVERLAP-18 to 20), apart from the
 * checks themselves (overlap.ts, overlap-order.ts): the words are held by `overlap-report.test.ts`.
 */

const PDF_NAME = /\.pdf$/i;
const PDF_START = '%PDF-';

/** Whether a file is a PDF: by its name, or by its first bytes whatever it is called (OVERLAP-18). */
export function isPdf(name: string, text: string): boolean {
    return PDF_NAME.test(name) || text.startsWith(PDF_START);
}

/** The one line that refuses a PDF, with what to do instead (OVERLAP-18). */
export const pdfProblem = (file: string): string =>
    `overlap: ${file} is a PDF: turn it into text first (pdftotext does), then check the text`;

/** Said before `--paraphrase` compares a file (OVERLAP-19), on the error output. */
export const comparing = (file: string, at: number, all: number): string =>
    `overlap: comparing ${file} (${at} of ${all})`;

/** The last line of `--paraphrase` (OVERLAP-19): it ended, and over what. */
export const paraphraseClosing = (input: {
    listed: number;
    texts: number;
    sources: number;
}): string =>
    `${input.listed} sentence(s) to read, from ${input.texts} text(s) compared against ${input.sources} source file(s): done`;

/** What the default mode and `--paraphrase` miss (OVERLAP-20). */
export const SAME_ORDER_MISSED =
    "neither the default mode nor --paraphrase sees a retelling that tells a source's points in its order in other words: run --order, and read the guide for one";
