export interface LandingFrame {
    checking: boolean;
    steps: boolean;
    bg: string;
    body: boolean;
}
export function firstFrameWithBody(frames: LandingFrame[]): LandingFrame | undefined;
export function framesThatDrewMore(
    frames: LandingFrame[],
    isDark: (css: string) => boolean,
): LandingFrame[];
export function firstFrameFault(
    frames: LandingFrame[],
    isDark: (css: string) => boolean,
): string | null;
