/* The guide a page comes back on after it loads itself for that guide's site (GUIDES-20): its id
 * alone, for one load. A tab's sessionStorage, so no other screen and no later visit sees it. */

export const GUIDE_TO_SHOW_KEY = 'mabel.guideToShow';

export const rememberGuide = (id: string): void => sessionStorage.setItem(GUIDE_TO_SHOW_KEY, id);
export const rememberedGuide = (): string | null => sessionStorage.getItem(GUIDE_TO_SHOW_KEY);
export const forgetGuide = (): void => sessionStorage.removeItem(GUIDE_TO_SHOW_KEY);
