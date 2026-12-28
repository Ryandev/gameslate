export interface PopupButton {
    what: string | null;
    left: number;
    right: number;
    top: number;
    bottom: number;
    h: number;
}
export interface PopupMeasure {
    cancel: PopupButton | undefined;
    action: PopupButton | undefined;
    inner: number;
    popupLeft: number;
    viewport: number;
}
export function judge(label: string, m: PopupMeasure, stacked: boolean): string[];
