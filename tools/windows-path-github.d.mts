export const GITHUB_HERE: string;
export const LATEST_FILE: string;
export const MADE_UP_REPO: string;
export const MADE_UP_FOLDER: string;
export function ownReleaseFile(releases: string, pathname: string): string | null;
export interface NotedRequest {
    at: number;
    from: 'here' | 'GitHub';
    pathname: string;
}
export function requestsIn(log: string): NotedRequest[];
export function askedHere(requests: NotedRequest[], ending: string): number;
export function looksIn(requests: NotedRequest[]): number;
export function answerWith(deps: {
    releases: string;
    note: (line: { at: number; from: string; pathname: string; status?: number }) => void;
    askGitHub: (request: { url: string }, response: object) => Promise<number>;
}): (request: { url: string }, response: object) => Promise<void>;
