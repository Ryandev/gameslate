export interface ExpectedAnswer {
    question: string;
    holds: string[];
}
export const ANSWERS: ExpectedAnswer[];
export function missingFromAnswer(answer: ExpectedAnswer, words: string): string[];
