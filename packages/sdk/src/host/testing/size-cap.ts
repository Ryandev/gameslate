/* in every file Stryker rewrites for the nightly mutation run, and so in what is built from one: its counting
 * code's own name, a property that no minifier renames */
const STRYKER_MARK = '__stryker__';

/** The most bytes a built file may weigh: `bytes`, or no limit where the build took in Stryker's counting code
 * (MUTATION-13). */
export const sizeCap = (built: string, bytes: number): number =>
    built.includes(STRYKER_MARK) ? Infinity : bytes;
