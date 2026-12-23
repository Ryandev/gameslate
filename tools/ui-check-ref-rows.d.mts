export function rowProblems(
    sections: readonly {
        title: string;
        list: { left: number; width: number };
        rows: readonly { left: number; width: number }[];
    }[],
): string[];
