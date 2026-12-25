export function turnOf(pr: {
    headRefOid: string;
    headRefName: string;
    mergeStateStatus: string;
    comments: readonly { body: string }[];
}): { turn: 'lead' | 'author'; why: string };
