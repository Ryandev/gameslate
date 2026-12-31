/* The Chat message typed and not sent, kept over the one load a player asks for with "Show it here"
 * (GUIDES-22). The tab's sessionStorage, cleared as the page opens. */

export const CHAT_DRAFT_KEY = 'mabel.chatDraft';

export const keepDraft = (draft: string): void => {
    if (draft.trim() !== '') sessionStorage.setItem(CHAT_DRAFT_KEY, draft);
};
export const keptDraft = (): string => sessionStorage.getItem(CHAT_DRAFT_KEY) ?? '';
export const forgetDraft = (): void => sessionStorage.removeItem(CHAT_DRAFT_KEY);
