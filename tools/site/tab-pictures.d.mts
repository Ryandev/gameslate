export interface TabPicture {
    credit: string;
    alt: string;
    tablet: string;
    phone?: string;
}
export const TAB_PICTURES: Readonly<Record<string, TabPicture>>;
export function missingTabPictures(folder: string | null): string[];
