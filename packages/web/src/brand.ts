/* The name a person sees for the app, written once for the web app (docs/specs/display-name.md,
 * BRAND-01). index.html's title and the manifest can't import it: tests/display-name.test.ts
 * holds them equal. */
export const PRODUCT_NAME = 'GameSlate';

/* The new name, on the browser's tab and the home screen first (BRAND-05): an icon keeps the name it
 * was added with. It goes when PRODUCT_NAME says the same. */
export const HOME_SCREEN_NAME = 'Mabel';
