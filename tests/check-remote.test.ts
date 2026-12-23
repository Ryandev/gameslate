import { describe, expect, it, vi } from 'vitest';
import { checkHead } from '../tools/check-remote.mjs';

function run(answers: Record<string, string>, failing?: string) {
    const remote = vi.fn(() => ({ passed: true }));
    const local = vi.fn(() => ({ passed: true }));
    const git = (args: string[]) => {
        const asked = args.join(' ');
        return asked === failing
            ? { status: 128, stdout: '', why: 'exit 128' }
            : { status: 0, stdout: `${answers[asked] ?? ''}\n`, why: 'exit 0' };
    };
    const result = checkHead({ git, remote, local, log: () => {} });
    return { result, remote, local };
}
const HEAD = { 'rev-parse HEAD': 'c0ffee', 'rev-parse HEAD^{tree}': '7ree' };

describe('the check of HEAD on the gaming PC', () => {
    it("REMOTE-15: sends HEAD's own tree when nothing here differs from it", () => {
        const { result, remote, local } = run(HEAD);
        expect(result.passed).toBe(true);
        expect(remote).toHaveBeenCalledWith({ paths: [], head: 'c0ffee', tree: '7ree' });
        expect(local).not.toHaveBeenCalled();
    });

    it.each([' M tools/verify.mjs', '?? new-file.ts'])(
        'REMOTE-15: checks here when the files differ from HEAD (%s): the PC would check another tree',
        status => {
            const { remote, local } = run({ ...HEAD, 'status --porcelain': status });
            expect(remote).not.toHaveBeenCalled();
            expect(local).toHaveBeenCalledOnce();
        },
    );

    it("fails, checking nothing, when git can't say what is here", () => {
        const { result, remote, local } = run(HEAD, 'status --porcelain');
        expect(result.passed).toBe(false);
        expect(remote).not.toHaveBeenCalled();
        expect(local).not.toHaveBeenCalled();
    });
});
