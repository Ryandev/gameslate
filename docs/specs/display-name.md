# The product's display name

The name a person sees is written once per package that shows it, and every place that shows it
reads it from there: the page's title and manifest, the shell's headings, the tray, the landing,
reset and pairing pages, the certificate's name, the installer's texts and the site's header. A
plain refactor (#904): nothing on screen changes.

What is not a display name stays literal, each with its reason in `tests/display-name.test.ts`:
the package scope, `GAMESLATE_*` variables, paths and folder names, the service and command names,
the update address, hostnames, repository links, test fixtures and `docs/`. Running prose that
names the product in a sentence elsewhere is left as it is: only the files the test lists are held.

## Criteria

- **BRAND-01** The web app's name comes from `packages/web/src/brand.ts`; the page's `index.html`
  title and the manifest's `name` and `short_name` equal what it says.
- _BRAND-02 (not built: the daemon follows in the next commit) The daemon reads its name from `packages/daemon/src/brand.ts`: the tray, the landing and reset pages and the certificate authority._
- _BRAND-03 (not built: the tools follow in the last commit) The site header and the installer script name the product as `tools/brand.mjs` says, the script held equal by a test._
- **BRAND-04** A hard-coded display name in a listed file fails `tests/display-name.test.ts`, unless
  it is on the test's short allowlist, each entry with its reason.
