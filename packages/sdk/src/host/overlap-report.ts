/*
 * What `mabel-plugin overlap` says about its files and its ending (OVERLAP-18 to 20), apart from the
 * checks themselves (overlap.ts, overlap-order.ts): the words are held by `overlap-report.test.ts`.
 */

const PDF_NAME = /\.pdf$/i;
const PDF_START = '%PDF-';

/** Whether a file is a PDF: by its name, or by its first bytes whatever it is called (OVERLAP-18). */
export function isPdf(name: string, text: string): boolean {
    return PDF_NAME.test(name) || text.replace(/^\uFEFF/, '').startsWith(PDF_START);
}

/** The one line that refuses a PDF, with what to do instead (OVERLAP-18). */
export const pdfProblem = (file: string): string =>
    `overlap: ${file} is a PDF: turn it into text first (pdftotext does), then check the text; a PDF in the sources folder has to be moved out of it`;

/** Whether a text holds no letter or digit at all: a scan read by pdftotext can come out as page breaks only (OVERLAP-21). */
export const hasNoWords = (text: string): boolean => !/[\p{L}\p{N}]/u.test(text);

/** The one line that refuses a text with no words, as a file to check or as a source (OVERLAP-21). */
export const blankProblem = (file: string): string =>
    `overlap: ${file} has no words in it: a scan turned into text can come out blank, so nothing was checked against it; read the scan into text with a tool that reads pictures of pages, then check the text`;

/** What is wrong with a file to check or a source, if anything: a PDF first, then a blank text (OVERLAP-18, 21). */
export function fileProblem(file: string, name: string, text: string): string | undefined {
    if (isPdf(name, text)) return pdfProblem(file);
    if (hasNoWords(text)) return blankProblem(file);
    return undefined;
}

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
