/*
 * What Settings → Updates should show after each step of the Linux path run (docs/specs/linux-install.md,
 * LINUXINSTALL-77, 78). A test holds each against the page's own code, so a changed word fails there and
 * not at the end of a long run.
 */
import { TEST_NOTES } from './windows-path-throwaway.mjs';

const notesOf = version => ({ version, items: [TEST_NOTES] });
const QUIET = { warnings: [], notes: null, press: [] };

/** Switched off from the start, and nothing ever looked for. */
export const neverChecked = installed => ({
    ...QUIET,
    on: false,
    installed,
    says: 'Not checked yet.',
});

/** With the switch off, a newer version found by Check now. */
export const found = ({ installed, version }) => ({
    ...QUIET,
    on: false,
    installed,
    says: `Mabel ${version} is available.`,
    notes: notesOf(version),
    press: ['Install'],
});

export const upToDate = ({ on, installed }) => ({
    ...QUIET,
    on,
    installed,
    says: 'Up to date.',
    notes: notesOf(installed),
});

const PUT_BACK_WORDS = {
    crashed: (version, installed) =>
        `Mabel ${version} didn't start, so Mabel ${installed} was put back. It won't install by itself again.`,
    'no-answer': (version, installed) =>
        `Mabel ${version} started but didn't answer in time, so Mabel ${installed} was put back. It won't install by itself again.`,
    interrupted: (version, installed) =>
        `Mabel ${version} didn't finish installing. You still have ${installed}.`,
};

export function putBack({ on, installed, version, why }) {
    const says = PUT_BACK_WORDS[why](version, installed);
    return { ...QUIET, on, installed, says, warnings: [says], press: ['Try again'] };
}
