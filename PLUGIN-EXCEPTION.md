# GameSlate's licence, and the plugin exception

Copyright (C) 2026 Ryan Powell

GameSlate is free software: you can redistribute it and/or modify it under the terms of the GNU
General Public License as published by the Free Software Foundation, either version 3 of the License
(the `LICENSE` file), or (at your option) any later version, with the additional permission below.
It comes with NO WARRANTY, to the extent the law allows. Its source is at
<https://github.com/Ryandev/gameslate>; each release's source is that repository at the release's
tag.

## Plugins may carry any licence

This is an additional permission under section 7 of the GNU General Public License, version 3:

> The copyright holders of GameSlate hereby grant permission for plugins that are not compatible
> with the GPL, closed ones included, to be used and distributed together with GameSlate, where they
> communicate with GameSlate solely through its plugin interface. This permission is above and beyond
> the permissions granted by the GPL license by which GameSlate is covered. If you modify this code,
> you may extend this exception to your version of the code, but you are not obligated to do so. If
> you do not wish to do so, delete this exception statement from your version.

The plugin interface is the one `@gameslate/sdk` defines, as published in GameSlate's repository: a
plugin's manifest and files, and the functions and data that a plugin and GameSlate exchange through
it. A plugin's licence covers the plugin; the GPL still covers GameSlate.

## What isn't under the GPL

- `packages/sdk` (`@gameslate/sdk`, and the template a new plugin starts from) is under the MIT
  licence in `packages/sdk/LICENSE`. That includes the template's copies of files that this
  repository also keeps in `tools/` and `tests/`: take them from there, under MIT.
- Work by others keeps its own licence: `THIRD_PARTY_NOTICES.md`, the fonts' `OFL.txt`, and
  `THIRD_PARTY_LICENSES.txt` in each release.
- Everything published before this licence, GameSlate 2.4.2 included, was under the MIT licence and
  stays under it.

The exception's wording follows the GStreamer exception of 2008
(<https://spdx.org/licenses/GStreamer-exception-2008.html>), and "solely through" its interface the
FSF's own example (<https://www.gnu.org/licenses/gpl-faq.html#LinkingOverControlledInterface>).

Only GameSlate's own copyright holders can give this permission, and only for their own code, so
the app takes in no one else's GPL code. The demo page's game engine (Chocolate Doom) and
`tools/demo-engine/gameslate.patch`, our changes to it, are GPL-2.0-or-later, without this exception:
they run on the website only and are no part of the app.
