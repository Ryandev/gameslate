# Settings and plugins

- _SETTINGS-01 (the order of Settings' sections) is replaced by SETTINGS-157, which lists the
  same pages as rows; its id stays unused._ _(#546, 2026-12-25)_
- _SETTINGS-02 (two levels, no sub-pages) and SETTINGS-03 (sections start closed, Connection
  opens itself, open sections remembered) are withdrawn and their ids stay unused: Settings is a
  list of pages with breadcrumbs (SETTINGS-157 to 159), and a state shows beside its row
  (SETTINGS-165). The maintainer approved the mock-up on 2026-12-25, #546._
- _SETTINGS-04 (an unpaired screen is warned in Connection and in Plugins) is withdrawn and its id
  stays unused: pairing came back on 2026-12-18 with its own criteria (`pairing.md`, PAIRING-17)._
- **SETTINGS-05** Each plugin is its own dark card. The plugin of the game being played comes
  first, open, tagged "Playing"; one plugin is open at a time. _(the maintainer, 2026-12-09)_
- _SETTINGS-06 (not built any more: the plugin's page lists no folders, SETTINGS-590; a game's folders are on its permissions page, SETTINGS-857) A game's folder is shown only when the game has more than one. (the maintainer, 2026-12-09)_
- **SETTINGS-07** "Keep the screen awake" is a switch, on Settings' front page (SETTINGS-553; it
  was in its own "This screen" section, whose card said "Awake"). _(the maintainer, 2026-12-09)_
- **SETTINGS-361** "Keep the screen awake" is remembered on the device, with the app's other
  saved device settings. After a reload it is as the player left it, with no visit to Settings.
  Where the browser wants a tap first, the first tap anywhere takes the lock, and a tap while
  it is refused tries again. _(#838, the maintainer, 2026-12-27)_
- **SETTINGS-362** Each time the page comes back into view the lock is taken again, and when
  the browser lets it go while the page is in view. The silent video used on plain http pages is
  played again if it stopped. _(#838)_
- **SETTINGS-363** The switch shows the player's choice. When the choice is on and nothing is held,
  the row says "The browser isn't letting this screen stay awake. Tap anywhere to try again." once that
  has lasted a second: a browser takes a moment to answer, and the words flashed up at each turning on
  (the maintainer, 2026-12-28: "draws text underneath for a split second only").
  (the switch itself is the state otherwise; the "This screen" card's "Awake" and "Tap to retry"
  went with that page, SETTINGS-553). _(#838)_
- **SETTINGS-631** On an iPhone or iPad before iOS or iPadOS 18.4, from its Home Screen icon and in a Safari tab, a
  silent video with a sound track keeps the screen on, started by the first tap and never reaching its end, and only
  its playing counts as holding the screen. From an icon those versions grant the lock and let the screen sleep all the
  same. It plays beside the player's own music. This replaces SETTINGS-630, which told them to update: an iPad on 16.7
  can't. _(#838, the maintainer on an iPad with 16.7.16, 2026-12-28: "i still turns off, but its running in
  fullscreen/pwa mode ... under the browser same result")_
- **SETTINGS-364** Turned off, it stays off: after a reload, and on a page that shows only the
  Map. Before the player has chosen, a Map-only page turns it on. _(#838)_
- **SETTINGS-365** Turning it off lets the lock go and stops the retries: later views of the page
  and taps take no lock. _(#838)_
- **SETTINGS-366** A choice nobody can read (storage blocked, a saved value that isn't yes or
  no) counts as not yet chosen. _(#838)_
- **SETTINGS-369** Where the browser has a screen lock to ask for, but for SETTINGS-631's devices, only that lock counts as holding the screen: the
  silent video is for plain http pages, where there is none. Safari refuses the lock until a tap, plays a silent video
  without one, and lets the screen sleep all the same, so the app took itself for awake and no tap asked again.
  _(#838, the maintainer on an iPad, 2026-12-28: "keep awake fails")_
- **SETTINGS-08** The address another device opens leads to the landing page, whose steps install
  Mabel's certificate and then continue to the whole app on https (PAIRING-04, 05). _(the
  maintainer, 2026-12-09; the landing page, the maintainer 2026-12-18, `pairing.md`: "Can the http
  link read like instructions prompting the user to install and trust the certificate before
  clicking the redirect link?")_ Share has no page switches, no "Show QR code" pop-up and no "Copy
  link" (until 2026-12-29 it had the last two: Add a device's own page shows the one code there is,
  PAIRING-141).
- **SETTINGS-09** A map build shows its state: the button says Build or Rebuild, and while a
  build runs it shows progress and can't be pressed again. _(the maintainer, 2026-12-06)_
- **SETTINGS-10** A map build is offered only folders holding a file the game takes, so an
  emulator front-end's placeholder folder (EmuDeck's `~/Emulation/roms/n64`, only `.txt` files)
  isn't picked over the folder with the ROMs; with no such file anywhere yet, every folder that
  exists is offered. _(the maintainer, 2026-12-10: approved fixing the duplicate N64 folder,
  overnight item 5)_
- **SETTINGS-11** Usage is shown wherever the provider reports it (OpenRouter: its key's usage
  and limit; LiteLLM: the key's spend and budget); otherwise the device counts the tokens each
  reply reports, per day and month, and the player sets limits per day and/or per month, in
  tokens (required for a type that charges, SETTINGS-34). Chat warns near a limit and stops at
  it, saying why. A reply from an AI that may charge but reports no size (a stopped or cut
  stream, an "Other" server that ignores the usage request) is counted from its text, the
  question and the reply at about four characters a token, and Settings says how many tokens
  were estimated that way. Only a question the provider refused is free (an HTTP error status, or an
  overload as the first event of the answer), or one that never left: the device was offline and no
  answer came. One given up on (SETTINGS-839), whose connection was
  lost once it was sent, or that the player stopped may be charged, so it counts, estimated when no
  size came, and tries repeated without an answer reach the limit. The test question counts the
  same way. _(the maintainer,
  2026-12-12: replaces the quota line of 2026-12-11; "optional limits" replaced the same day by
  SETTINGS-34; the estimate, review 2026-12-12; the question turned away, the lead 2026-12-29)_
- **SETTINGS-12** Chat AI starts with a row per type under "Which AI do you use?" (SETTINGS-354),
  not a dropdown: Google Gemini; Anthropic API key; OpenAI API key; OpenRouter; LiteLLM
  (self-hosted); Ollama / LM Studio (local); Other OpenAI-compatible. A line under a name says what
  is free or whose server it is. _(the maintainer, 2026-12-12; Google Gemini added the same day; the
  question and the order from the picture the maintainer approved, 2026-12-29)_
- **SETTINGS-13** Each type shows only the fields it needs: a key (none for Ollama / LM Studio;
  optional for Other), an address (LiteLLM, Ollama / LM Studio, Other; filled in where there's a
  usual one). The model and the limit are asked after it (SETTINGS-837). _(the maintainer,
  2026-12-12)_
- **SETTINGS-15** The model is picked from rows, out of the provider's own list. A name is typed only
  where there is no list, and the field says why there is none. _(the maintainer, 2026-12-29: asked
  to type a name with no list to pick from, "we need to rethink this workflow"; replaces
  "typing a name is always possible", 2026-12-12)_
- **SETTINGS-16** Once the setup is finished, "Ask it a test question" sends one short request, only
  when tapped, and shows "Connected" or the provider's own error words. _(the maintainer, 2026-12-12;
  a small link since the key is checked by itself, SETTINGS-842, 2026-12-29)_
- **SETTINGS-17** The key and these settings stay on that device; they are never sent to the
  gaming PC. _(the maintainer, 2026-12-12)_
- **SETTINGS-18** A key saved on a device before carries over as the matching type (an
  Anthropic key as the Anthropic API key, a Gemini key as Google Gemini, an OpenRouter key as
  OpenRouter), except a Claude subscription token (`sk-ant-oat…`), which isn't carried over:
  Settings says in one line that a new key is needed and why. _(the maintainer, 2026-12-12: the
  subscription type was dropped, Anthropic's terms don't allow subscriptions in other apps;
  SETTINGS-14 is withdrawn and its id stays unused)_
- **SETTINGS-19** Each type has a "How to set this up" link opening its setup steps inside the app
  (a pop-up over the page, served by the PC with the web app, so it works with no internet beyond
  the provider): where to get the key, the LiteLLM virtual key with a budget and allowing
  Mabel's address (CORS), Ollama's `OLLAMA_ORIGINS`, LM Studio's server and CORS switches,
  and the http note (Mabel is served over http from the PC; a server of your own must be
  reachable from the phone). Every fact is from the provider's own page, named beside it.
  _(the maintainer, 2026-12-12; a pop-up, not a sub-page, per SETTINGS-02)_
- **SETTINGS-20** About, the last section, says in one block of text (not a card each, the maintainer
  2026-12-12): what Mabel is; its version
  (the core's, from the build, never typed in the UI); that it is free and open source, with no
  warranty, and anyone who charged for it should refund; where its source, issues and plugins are (GitHub);
  that no game's publisher made or endorses it, game names belong to their owners and pictures
  are built on the PC from the player's own game files; and credits, each a
  row a tap reaches: Mabel's licence (the GNU GPL, version 3 or later) and the plugin exception
  (`licence.md`), the fonts' licence, the
  licences of the packages in the app, and each installed plugin's credits under its name
  (SETTINGS-53). _(the maintainer, 2026-12-12; the plugins' credits replace their notices-only
  lines, the maintainer 2026-12-14, #32)_
- **SETTINGS-21** A type whose address Settings doesn't show (Anthropic, OpenAI, Google Gemini,
  OpenRouter) always talks to its provider's own address, whatever the device has stored, so
  stored or carried settings can't send the key somewhere the player can't see. _(security audit,
  2026-12-12, H1)_
- _SETTINGS-22 (the "unsecured" notice under the links) is withdrawn and its id stays unused:
  PAIRING-21 replaced its text on 2026-12-18, when the network got https (`pairing.md`)._
- _SETTINGS-23 (no pairing token anywhere; every screen may change plugins and builds) is
  withdrawn and its id stays unused: pairing came back over https on 2026-12-18 (`pairing.md`).
  An old link's `#token=` is still stripped and an old app's `auth` still ignored (PAIRING-23),
  and only the PC or a paired device may change plugins, builds and updates (PAIRING-16)._
- **SETTINGS-24** One door for the AI key: a single web module reads the key and the stored AI
  settings and attaches the key to requests; Settings edits it only through that module, and the
  lint refuses the key or the storage entry in any other file. _(the maintainer, 2026-12-12)_
- **SETTINGS-25** The key goes only to its own provider: Anthropic, OpenAI, Google Gemini and
  OpenRouter to their own fixed addresses; LiteLLM, Ollama / LM Studio and Other only to the
  address saved in Settings. Any other request is refused before it is sent, saying why in plain
  words, and a request carrying the key never follows a redirect. A key that is plainly another
  AI's by its first letters (`AIza` Google's, `sk-ant-` Anthropic's, `sk-or-` OpenRouter's) is
  refused before anything is sent to a fixed address: "This looks like a Google key: pick Google
  Gemini above." A server of the player's own may take any key, so none is refused there.
  _(the maintainer, 2026-12-12; the redirect, review 2026-12-12; another AI's key, review
  2026-12-29)_
- **SETTINGS-26** The key is never sent to the gaming PC: a request carrying it to Mabel's own
  port is refused, under any of the PC's names (its address, its `.local` name).
  _(the maintainer, 2026-12-12)_
- **SETTINGS-27** The key doesn't travel in the link that moves settings to a new address; the
  rest of the AI settings do, and Settings on the new address says the key needs typing again
  when the device had one. A self-hosted type's address starts from its default there (a link
  can't choose where the key typed next goes). A link from an older version is read without its
  token or key; one that can't be read is taken out of the address, and the page says so.
  The usage limits don't travel either: they arrive "not chosen", for the player to choose on
  the new address (SETTINGS-34). Carried AI settings never replace AI settings the new address already
  holds (PAIRING-06). _(the maintainer, 2026-12-12; the older links, the address and
  the limits, review 2026-12-12)_
- **SETTINGS-28** The key is never shown or logged: Settings masks it, and a provider's error or
  a network failure is shown with the key (and anything shaped like a key) taken out, before a long
  one is cut, so no part of a key is left at the cut.
  _(the maintainer, 2026-12-12)_
- **SETTINGS-29** The web app refuses an https address for a server of the player's own, and the four
  fixed-address providers are the https origins the page names; the browser's policy itself also lets
  an https address through, because its `http:` source covers https too, and no policy can name the
  local network's addresses (decided 2026-12-12, and kept). http stays
  open for a server of the player's own on the local network, which only the PC's own page
  (plain http on loopback) can reach: a phone or tablet's page is on https since 2026-12-18, and
  a browser lets an https page call no plain-http server (PAIRING-38). It runs only its own
  scripts (no inline script, no eval), and loads images, fonts and media only from the PC
  itself. An https address saved for LiteLLM, Ollama / LM Studio or Other is refused before a
  request, in plain words, rather than left to fail at the browser.
  _(the maintainer, 2026-12-12; the refusal, review 2026-12-12; "Self-hosted AI on http is not a
  requirement", the maintainer 2026-12-18, `pairing.md`)_
- **SETTINGS-30** Text from plugins, the registry or the AI is shown as text, never rendered as
  HTML. _(the maintainer, 2026-12-12)_
- **SETTINGS-31** Each provider's setup page recommends a key with a spending limit (an Anthropic
  workspace's spend limit, an OpenAI project's, a Gemini project's spend cap, an OpenRouter key's
  credit limit, a LiteLLM key's budget), each fact from the provider's own page, linked beside it.
  _(the maintainer, 2026-12-12)_
- **SETTINGS-32** Chat AI's usage shows a bar for each figure that has a limit: this device's
  tokens today against the daily limit, this month against the monthly limit, and the
  provider's own figure against its limit where it reports both (OpenRouter: the key's use of
  its credit limit; LiteLLM: the key's spend of its budget). The words stay beside each bar; a
  figure with no limit has its words and no bar. A bar turns to the warning colour where chat
  starts warning and to the limit colour once the limit is reached, and a screen reader hears it
  as a meter with its label and amounts; a limit of 0 is a full bar, reached. Each figure is said once: a period with a bar is
  counted only in the bar's words, so the device's line names only the periods without a limit
  and goes when both have one; the near or reached line says only the state and what happens
  ("Nearly at today's limit on this device.", "Today's limit reached: chat is stopped until
  tomorrow."), no figures; the provider's line leaves its limit to the bar (OpenRouter keeps
  today and this month; LiteLLM's spend and budget are all in its bar). Chat's own warning and
  stop message keep their figures (SETTINGS-11). _(the maintainer, 2026-12-12; said once, the
  same day after the first picture)_
- **SETTINGS-33** With OpenRouter, Chat AI shows what this device's replies cost today and this
  month, in credits, as OpenRouter reported each reply's charge ("0.12 credits today, 0.40
  credits this month for this device's replies, as OpenRouter reported"): reported, not
  estimated, so another model's or another type's tokens are never priced at this one's rate.
  Tokens counted without a reported cost (another type of AI, or before the device kept costs)
  are said to be left out, never guessed. Other types show no cost: a reply's cost is never priced
  from a table (the estimate beside a limit, SETTINGS-37, is the one use of prices, and says it
  is an estimate). Limits stay in tokens. _(the maintainer, 2026-12-12; reported rather than
  estimated, review 2026-12-12)_
- **SETTINGS-34** Every type of AI that costs money needs a usage limit before chat sends
  anything: at least one of the daily or monthly limit. Ollama / LM Studio (local) needs none
  while its address is on the player's own machine or network (this machine, a private or
  link-local address, a `.local` name, or the PC itself), and the section says why ("This AI
  runs on your own machine: no charge."); at any other address it needs a limit like the rest,
  and says the address may charge. It refuses a paid provider's own address outright (choose that
  provider's type). An empty field means "not chosen", never "unlimited", and no limit is chosen
  for the player: no row is marked until they pick one (SETTINGS-836) or type their own.
  _(the maintainer, 2026-12-12, decided: "not infinite & force the user to choose, maybe if you
  specify as tokens, provide an estimate for what that number is in dollars"; replaces
  SETTINGS-11's optional limits)_
- **SETTINGS-35** A limit is a whole number of tokens above 0 (spaces and commas allowed): 0, a
  negative, a fraction or anything else is refused with a message by the field ("A limit is a
  whole number of tokens, more than 0.") and is not a limit. _(the maintainer, 2026-12-12)_
- **SETTINGS-36** The limit is enforced at the one door (SETTINGS-24): a request that spends (a
  chat reply, the test question) is refused there before it is sent, whoever asks, when a type
  that charges has no limit or a limit is reached. Only a GET of the model list or the key's
  usage (a path ending `/models`, `/key` or `/key/info`) goes through the door for requests that
  cost nothing; anything else needs the limit check. Chat says "Set a usage limit in Settings →
  Chat AI to start chatting." in place of the question box, with a button to Settings, where
  Chat AI opens by itself, tagged "Limit needed", and one line in ordinary muted text (red means
  a limit reached) says "One limit is enough, daily or monthly: chat sends nothing until one is
  set." beside the two fields of "Set my own limit" until one is. A device that saved a key before limits were required stops the same way
  until one is set. _(the maintainer, 2026-12-12; the line's colour, the allowlist and the
  reached limit at the door, review 2026-12-12)_
- **SETTINGS-37** Beside each limit the player types, an estimate in dollars: "About $X a day / a
  month at <model>'s prices: an estimate, …". Prices come from OpenRouter's model list
  (its per-token prompt and completion prices) or, for Anthropic, OpenAI and Google Gemini, from
  one table in the web app of their current main chat models, each price from the provider's own
  pricing page. A dated snapshot (`<model>-YYYYMMDD`), the `-latest` alias and Gemini's
  `models/` prefix are read as the table's model; any other name is never matched to a near
  one. LiteLLM and Other say "No price known for this model"; a model the table or list doesn't
  have says so by name. A price is never guessed. A model that costs nothing says "No charge at
  <model>'s prices." With Fast AI responses on, the estimate is at the dearer of the
  chosen and the fast model's prices, and says that fast replies cost less only where they do. Until
  the device has replies of its own to go by, 9 in 10 tokens are taken to be input, and 7 in 10 for a
  model that always thinks (SETTINGS-850), whose line says why. The list's prices are used only for the address and key it was
  fetched for. _(the maintainer, 2026-12-12; the names, free models, fast replies and the list's
  address, review 2026-12-12)_
- **SETTINGS-38** The price table names each provider's pricing page and the day it was read,
  and a test fails 180 days after that day, saying how to refresh it. A price the page gives
  only until a date is followed by its next price from the day after, and the estimate uses the
  one covering today; a test fails when a price has ended with nothing after it. _(the
  maintainer, 2026-12-12: the drift guard; dated prices, review 2026-12-12)_
- **SETTINGS-39** The estimate splits the limit into input and output by this device's own
  replies once ten completed replies have reported both (a stopped reply's split is left out),
  and says so ("from this device's replies so far (60%
  input)"); before that it states its assumption ("assuming 9 in 10 tokens are input, as
  Mabel's chats mostly are"). _(the maintainer, 2026-12-12)_
- **SETTINGS-40** A plugin may ask to read only game folders: a game's folder in a Steam library
  (Steam's own and every library its `libraryfolders.vdf` lists), ChimeraOS content
  (`~/.local/share/chimera/content`), and emulator, ROM and port folders (`~/Games`, `~/ROMs`,
  `~/roms`, `~/Emulation`, `~/retrodeck`), and since 2026-12-24 Ship of Harkinian's own folder
  (`~/.local/share/soh`, SETTINGS-142). _(the maintainer, 2026-12-12, #17: "Narrow what a
  plugin may ask to read to game folders: the Steam library, ChimeraOS content, emulator and
  port data. Never a bare home folder, Steam's config or the keyrings. This is worth doing even
  before HTTPS lands.")_
- **SETTINGS-142** Ship of Harkinian's own folder, `~/.local/share/soh`, is a game folder too:
  from 9.3 its Linux AppImage keeps a new install's files there (`oot.o2r`, `mods/`, saves,
  settings) instead of beside the game. It is that folder alone and its named subfolders: not
  `~/.local/share`, not `~/.local/share/soh2`, nothing else beside it. _(the maintainer,
  2026-12-24, #341: yes, "Add `.local/share/soh` to the game folders"; a decision under SETTINGS-40)_
- **SETTINGS-143** The rule around that folder is SETTINGS-41 and 42 unchanged: a link in it is
  judged where it leads (one to `~/.ssh` is refused), the folder itself led by a link into
  another hidden folder is left out, no hidden folder below it is offered, and a never-readable
  place wins. A folder `$XDG_DATA_HOME` names is never read: it is a game folder only when it is
  `~/.local/share/soh` itself. _(#341, the lead's limits)_
- **SETTINGS-144** A plugin asking for that folder names the files it reads (`files`, FILES-01:
  `*.o2r`, `*.otr`, `shipofharkinian.json`, `mods/*.o2r`) and not a type such as `.json`, which
  would take in every `.json` file the game or a mod keeps there. A manifest can say so already,
  so nothing is added: a location lists its `files`, or its `subfolders` and `extensions`, never
  both, so a type of the same location can't widen a name. _(#341)_
- **SETTINGS-145** The screen that asks the player (install, update, Review files) shows that
  folder as written, `~/.local/share/soh`, with each file asked for in it, as for any folder
  (FILES-06). _(#341)_
- **SETTINGS-146** An update whose manifest adds that folder asks again, for its grants alone,
  and does not install itself even with automatic updates on (FILES-10, 48). _(#341)_
- **SETTINGS-41** Never readable, even inside a game folder, and wherever a link has put it: the
  home folder or anything holding it; Steam's settings and logins (its `userdata` and `config`,
  and the Steam folder holding them with its `ssfn` files); keys and keyrings (`~/.ssh`,
  `~/.gnupg`, `~/.local/share/keyrings`); browser profiles; Mabel's own config and data
  (`~/.config/mabel`, `~/.local/share/mabel`); a Wine or Proton prefix's `drive_c/users`
  and a Windows Steam's `config` and `userdata` anywhere in `drive_c` (`Program Files…/Steam`
  whole), in any letter case, or a folder holding them, and the registry files beside a prefix's
  `drive_c` (Wine's Credential Manager), which a build from that folder leaves out (Lutris and
  Heroic keep launcher logins there, under `~/Games`); and anything a link moves into a hidden
  part of the home folder (`~/.local`, `~/.config`, `~/.var`): a game folder led there isn't one.
  _(the maintainer, 2026-12-12, #17; the links, the prefixes and the hidden folders, review
  2026-12-12)_
- **SETTINGS-42** A folder is judged by where it really leads: links and `..` are followed
  first, so a link from a game folder (or one of its named subfolders) to a refused folder is
  refused, and a file swapped for a link, or listed from a folder that leads elsewhere by the time
  it opens, isn't read: the file opened must be the very one (device and inode) found in the
  checked folder. _(the maintainer, 2026-12-12, #17; the swaps, review 2026-12-12)_
- **SETTINGS-43** A plugin asking for a folder that leads somewhere never readable, or that can't
  be read (no permission, a loop of links, an unreadable Steam library list it needs), is refused
  when it is installed and every time plugins load, and the cog says which folder and why in
  plain words ("asks to read ~/Games/keys, a link to ~/.ssh: that's your SSH keys"). A folder
  that leads outside the game folders but nowhere never readable (`~/ROMs/n64` linked to an SD
  card) doesn't refuse the plugin or stop its live reading: that folder alone isn't offered for
  map builds, and the cog says why under the game. Screens name a path as `~/…`, or only its last
  part outside the home folder; the full path goes to the journal. A map build checks its folder
  again when it starts. One folder that can't be read never stops Mabel. _(the maintainer, 2026-12-12,
  #17; the SD card, the maintainer's call on review, 2026-12-12)_
- **SETTINGS-45** When a game's maps were built by other asset code than its installed plugin's,
  the game's page says so, in its Maps block, in one line in the attention colour, under the
  headline (which says the maps need rebuilding, never that every map is built), naming the version that built them: "Maps built with Ship of Harkinian 0.5.11, not the installed
  0.7.0: rebuild to update them." The row is shown even when no folder for the game is found, and
  then says how to build its maps on the PC. The code is told apart by its hash with those of the
  WebAssembly modules it may load, so a release that changed neither asks for no rebuild. Where
  the installed plugin has no asset code for the game, nothing says to rebuild (MAP-17 says it
  can't). Maps built before builds recorded this say "Built with an
  older version: rebuild to get the latest maps."; a build record that can't be read is shown as a
  problem ("Can't tell whether maps are built: …"), never as up to date. _(the maintainer,
  2026-12-13: maps built before Ship of Harkinian 0.6.0 carry no walk data, so routes drew straight
  lines and nothing said to rebuild)_
- **SETTINGS-46** A build records the asset code that built the maps only when all of the maps
  came from it: a build with nothing failed or cancelled that replaced every earlier map (not a
  partial source, such as icons from a cartridge, added over maps built before). Otherwise the
  earlier record stands, so a partial or failed build never hides that the rest is older.
  _(the maintainer, 2026-12-13, with SETTINGS-45)_
- **SETTINGS-190** A build that ends with nothing failed records its asset code as what built the
  maps when every part stamped in the folder, listed this run or not, carries
  this run's key (this code, with its inputs), and every map the manifest then lists is one of
  those parts', even from a partial source, whether the run kept parts or rebuilt them all: a retry
  after a failed part, or a build of everything from a file named on the command line, is not called
  older for good (SETTINGS-46 left it without a record). A stamp of another code keeps the earlier
  record, so does a map no stamp of this code lists (built before stamps, or its stamp deleted) and a
  part that failed. _(2026-12-30: until then a run that kept nothing was left out, so a build with
  `--input` that rebuilt all 100 parts still said "Rebuild its maps".)_ Why: on 2026-12-27 one part ran out of time, the player pressed Build maps
  again, it said done, and the maps were still called older (#756).
- **SETTINGS-151** A game in the manifest may carry `mapsSince`, the first plugin version whose
  maps and pictures for that game come out as the installed ones do. When the hash of the asset
  code differs, maps are told apart by it: built by the same plugin, at a version from
  `mapsSince` up to the installed version, they are current; built before `mapsSince`, by another
  plugin, or with no version recorded, they are older, as the hash said. The same hash is current
  whatever `mapsSince` says. Why: on 2026-12-26 a release that changed one game's Ref text
  changed the bundled asset code's hash, and Mabel asked to rebuild maps that were the same
  (a Zelda build takes 40 minutes; #708).
- **SETTINGS-152** A release that changes only a game's text asks for no rebuild: with
  `mapsSince` left where it was, maps built by an earlier release from `mapsSince` on read
  current. One that changes a game's maps raises that game's `mapsSince` to its own version, and
  the maps built before it read older. Another game's change in the same plugin raises only that
  game's `mapsSince`: the other game's maps read current. _(#708)_
- **SETTINGS-153** Maps built before a plugin first carried `mapsSince` ask nobody again: their
  record names the version that built them, which is judged against it. A game with no
  `mapsSince`, and maps whose record names another plugin, are judged by the hash alone. The cog's
  build button, and the build's own check of what it has already built, keep comparing the code.
  _(#708)_
- **SETTINGS-154** `mapsSince` is a plain `major.minor.patch` version, not later than the
  plugin's own, and a manifest carrying it declares `minSdk` 0.44.0 or later (an older core's
  strict schema refuses the key). It is a number to compare, never text shown. _(#708)_
- **SETTINGS-140** Whether a game's last build failed is read from its build record, not from the
  running job, so it survives a daemon restart: `maps` (`MapsBuilt`, `built` and `none`) carries
  `lastBuildFailed: true` when the record's last run failed and no newer run has started or ended
  otherwise, and leaves it out otherwise (a cancelled run is not a failure). Older daemons omit
  it, and the schema allows that. _(#478, from #465's review: after a restart the cog stopped
  saying the last build failed)_
- **SETTINGS-141** With `lastBuildFailed` and no failed job on screen for the game, the game's page says "The last build failed." in the attention colour in its Maps block, even with no folder found. A failed job on screen for the game keeps its own line with the reason (MAP-119), and the page then adds no second one. _(#478)_
- **SETTINGS-103** A build from the command line never drops maps another source built, as the
  cog's doesn't: `extract-assets --input` names only some of the game's files, so it is partial;
  a folder build (`--input-dir`, or the folder the plugin offers) is partial when the manifest
  location it reads from is. _(#168, found on the gaming PC: Freedoom's `--input` build dropped
  the nine Steam campaigns' 319 maps from the index)_
- _SETTINGS-44 (not built: no screen lets the player choose a folder yet) A folder the player
  chooses for a game in the cog may be read for it, as a game folder, though never a place
  SETTINGS-41 names. (the maintainer, 2026-12-12, #17)_
- **SETTINGS-47** No plugin reads a game's memory without listing what it will read: a plugin
  whose code reads a game must list that game's builds, and may read no build it doesn't list.
  One that doesn't is refused when it is installed and every time plugins load, at every contract
  version, with the reason shown in Settings → Plugins; `mabel-plugin validate` (and so the
  plugin template's check) refuses it when it is built. _(the maintainer, 2026-12-13: "no plugin
  gets carte blanche access, it must list what it will access"; security audit 2026-12-12, M3)_
- **SETTINGS-48** Each build a plugin lists says what kind it is: a program (matched by its build
  id) or a game image read inside an emulator (matched by its header id and its sha1). Which
  emulators count is Mabel's to decide, not the plugin's. The permission says which: "Read
  the memory of soh.elf (Ship of Harkinian, build 0cd3fd52…)" for a program, "Read Ocarina of
  Time running in an emulator (THE LEGEND OF ZELDA, CZLE.2, sha1 1a2b3c4d…)" for an image. An
  update that turns an image into a program asks the player again (SETTINGS-905, 906); one that turns a
  program into an image, or pins another image, asks for nothing (SETTINGS-905). An Allow goes by its build id
  (SETTINGS-830, 906): pinning another image leaves it; turning a program into an image forgets the one
  given for that id, so the game asks before it is first read as an image. _(the maintainer, 2026-12-13; asking again, review
  2026-12-13; an image asks nothing, 2027-01-01)_
- **SETTINGS-49** A game image is read only when both its header id and its sha1 match a build
  its plugin lists: an N64 ROM's sha1 is of its big-endian (.z64) bytes whichever order the
  player's file is in, a PlayStation disc's of its data track. A matching header on an image
  whose sha1 differs, or an image that can't be hashed, is refused with the reason shown to the
  player (while it is checked, the player is told so), never read on the header alone. Hashing
  doesn't hold Mabel up, and an unchanged file (same path, size and change times) isn't
  hashed again when the game is relaunched. A build may list several sha1s, any of which is the
  image (SETTINGS-827, 828).
  _(the maintainer, 2026-12-13)_
- **SETTINGS-50** A plugin built for the previous contract (4) is refused, at install and every
  time plugins load, with the reason "built for plugin contract 4, this core speaks 5", as any
  contract but this core's is (SETTINGS-832 says why). It loaded from 2026-12-13, its emulated
  games read by their header only, until a security review (#1067) found its permission key could be
  imitated. _(the maintainer, 2026-12-13: the transition, until the next contract version; ended by
  the lead, 2026-12-29)_
- **SETTINGS-51** What a plugin hands Mabel, and what it reads, is bounded: its live state,
  its views (the AI's facts, the status strip, timelines) and its game-memory reads stay within
  the limits `docs/plugin-architecture.md` lists, and the game's command line reaches it without
  its folders. Over a limit the reading is refused and the plugin's log names the field and the
  limit, never cut down to fit; a plugin that reads past its budget is switched off, even if its
  code catches the error. _(security audit 2026-12-12, M2: the architecture's "size- and
  rate-limited" promise)_
- **SETTINGS-52** A map build hands the plugin's asset code only game files: no manifest may
  name Steam's `config` or `userdata`, the keyrings, `~/.ssh`, `~/.gnupg`, a browser's or another
  app's profile (`~/.var/app/<app>/config`, `~/.mozilla`, `~/.config/…`), `~/Documents`,
  `~/Downloads`, `~/Desktop` or `~/Pictures` (none is a game folder, SETTINGS-40, 41); from a
  folder it may read, a location that names its file types (`.z64`) gets only files of those
  types, from the folder and its named subfolders; a link is never handed over, wherever it leads;
  and a folder holding more than 4,096 such files, or a file over 4 GiB (64 GiB from a location
  that names its file types: a port's HD texture pack), isn't built from: the cog says which file
  or how many, and a file over 4 GiB from a location naming no types says naming them would raise
  the limit; nothing is cut down to fit (the folder stays offered, so picking it says why;
  `extract-assets --input-dir` says it in one line, and takes the game's named types when every
  location names some). The size limit stops only a file over it, never how much a plugin reads
  (SETTINGS-64). The type filter only narrows a plugin that declares its types: against a hostile
  plugin the boundary is the folder rule (SETTINGS-40..43). A hard link or bind mount the
  player's own account makes into a game folder is beyond any path check. _(security audit
  2026-12-12, M1; review 2026-12-13; 64 GiB for a location naming its types since 2026-12-16: a
  port's 22.6 GiB 4K texture pack refused a whole Majora's Mask build, and the review of that fix
  kept 4 GiB for the rest)_
- **SETTINGS-53** A plugin says who made what it's built on. Its card in Settings → Plugins has a
  Credits dropdown (closed until tapped) listing its author, each credit's name and what it's
  credited for, and its third-party notices link; About links to the plugin's page instead (SETTINGS-824).
  A credit's name may be a link: it opens in a new tab sending no referrer, with the site's real
  host beside it (as the address spells it, punycode never decoded, whole and wrapping, never
  cut short, left to right whatever the text around it). The manifest's credits are optional
  until the next contract: at most 40, each a name (up to 80 characters) and what it's for (up
  to 160), and the author and the plugin's own name (up to 80) are each one plain line: trimmed,
  not empty, with no control, format (bidi, zero-width), line- or paragraph-separator
  characters. A link is https, up to 300 characters with a host up to 100, written exactly as a
  browser writes it, with no credentials, port, query (`?`) or fragment (`#`), and never to an IP
  address, this machine (`localhost`), a single-label name or a home-network name (`.local`,
  `.lan`, `.home.arpa`, `.internal`). The web re-checks each credit when the list arrives, one at
  a time, so the rest of the list still shows: a credit whose link fails the rule is shown as
  plain text without it, one whose text fails is left out, as is an author that isn't one plain
  line. Credits never go into the AI prompt.
  _(the maintainer, 2026-12-14, #32 and its security review; one credit at a time, the review of
  the change, 2026-12-14)_
- **SETTINGS-54** A PlayStation 3 game run in RPCS3 through `ps3-mabel` is identified by the
  `TITLE_ID` and `APP_VER` of the `PARAM.SFO` beside its executable's `USRDIR`
  (`BLES00932.01.00`), never from memory; a game whose files are there but can't be read is
  said to the player, not taken for no game, and a game with an update installed in RPCS3 is
  refused (RPCS3 runs the update's executable), never read as the disc's version. The update is
  looked for in the dev_hdd0 of the RPCS3 that runs, found from that process's own environment
  as RPCS3 finds it (a headless run's profile, not the player's); an environment that can't be
  read is said, not guessed.
  _(the maintainer, 2026-12-14, #34: "the easiest route first", no RPCS3 config change; updates,
  the correctness review of the change)_
- **SETTINGS-55** The core finds a running PS3 game's memory in RPCS3 by its executable's
  header, wherever RPCS3 reserved it, and a plugin reads it by 32-bit guest address,
  big-endian, including memory the game allocates later; two candidate places are refused, never
  guessed between. _(the maintainer, 2026-12-14, #34)_
- **SETTINGS-56** A console game no plugin reads stays quiet in the app; while its launcher's log
  is on, the log says which game it is and whether the core found its RAM, once.
  _(#34: the PS3's first step, 2026-12-14)_
- **SETTINGS-57** A GameCube game run in RetroArch's Dolphin core through `ngc-mabel` is
  identified by its disc image's header (`.iso` or `.gcm`): the game id and the revision
  (`GZLE01.00`), and the disc after a two-disc game's first (`GXXE01.00.d2`); a plugin pins the
  whole image's sha1 beside it; a GameCube disc whose header
  can't be named is said to the player, not taken for no game. _(#34: the GameCube's first step,
  2026-12-14)_
- **SETTINGS-58** The core finds a running GameCube game's main memory (MEM1, 24 MiB) in Dolphin's
  own shared-memory object, never in a copy elsewhere in the emulator, and only once it starts with
  the disc's header; a plugin reads it by `0x80000000` address, big-endian, and nothing outside
  it. Two Dolphin memory objects are refused, never guessed between. _(#34, 2026-12-14)_
- **SETTINGS-59** A Dreamcast game run in RetroArch's Flycast core through `dreamcast-mabel`
  is identified by the IP.BIN at the start of its `.gdi`'s high-density area: the product number
  and version (`T-00001.V1.002`), and the disc after a game's first (`.d2`); a plugin pins the
  sha1 of the high-density area's data tracks, one after another, beside it; a `.gdi` whose
  tracks or IP.BIN can't be read is said to the player, by its file's name, not taken for no
  game. _(#34, mabelguide-dreamcast#1, 2026-12-14)_
- **SETTINGS-60** The core finds a running Dreamcast game's main RAM (16 MiB) in Flycast's own
  shared-memory object, never in a copy elsewhere in the emulator, and only once it holds the
  disc's IP.BIN at `0x8C008000`; a plugin reads it by `0x8C000000` address, little-endian, and
  nothing outside it. Two Flycast memory objects are refused, never guessed between (their name
  is fixed, so it can't say which Flycast made which). _(#34, 2026-12-14)_
- **SETTINGS-61** An Xbox 360 game run in Xenia through `xbox360-mabel` is identified by its
  `.iso`'s `default.xex`: the title id and the disc's media id (`53450812.77A0CF1B`), read only
  from Xenia's own command line, never its launchers'; a plugin pins the whole image's sha1
  beside it; an Xbox disc whose executable can't be read is said to the player, by its file's
  name, not taken for no game. _(#34, mabelguide-xbox360#1, 2026-12-14)_
- **SETTINGS-62** The core finds a running Xbox 360 game's memory in Xenia's views of its guest,
  at the power of two Xenia chose, only once the code at the executable's load address is the
  disc's (its PE checksum and timestamp); a plugin reads it by 32-bit guest address, big-endian,
  0xE0000000 up where Xenia keeps it. Another executable there (a title update) and two guests
  are refused, never guessed between. _(#34, mabelguide-xbox360#1, 2026-12-14)_
- **SETTINGS-854** A Super Nintendo game run in Snes9x is identified by its `.sfc` or `.smc`'s own
  header: the title, checksum and version (`SNES-<title>.<checksum>.v<version>`), the same with or
  without a copier's 512 bytes in front, and its sha1 too; a file whose checksum doesn't match its
  complement is no game, and a cartridge with a Super FX chip is refused by the chip's name. An SA-1
  one is read (SETTINGS-880). _(#34, 2026-12-29, 2026-12-31)_
- **SETTINGS-855** The core finds a running Super Nintendo game's work RAM (128 KB) through Snes9x's
  own table of the console's addresses, found by the cartridge's header, never by a copy of RAM no
  table names; a plugin reads it by `0x7E0000` address, little-endian, and nothing outside it. Two
  consoles running the cartridge are refused, never guessed between. The emulator's memory is
  searched for one thing at a time. _(#34, 2026-12-30)_
- **SETTINGS-856** A Super Nintendo game closed and loaded again in the same emulator is read on,
  wherever the emulator put the cartridge this time. While the table names other RAM, or leads to
  another game or none, nothing is read; after five seconds of that in a row the game is said to
  have stopped, and is looked for afresh. _(#34, 2026-12-30)_
- **SETTINGS-880** A Super Nintendo cartridge with an SA-1 chip has two areas more, read by the console's own
  addresses as work RAM is: the chip's 2 KB at `0x003000`, and the cartridge's RAM at `0x400000`, as much
  as its header says. Both are found through the table that names work RAM, and only where the table
  names one place for the whole of each; nothing beside them is read. No other cartridge has them. When the table is there and an area isn't, the
  message says that, and not that Snes9x is missing.
  _(the lead, 2026-12-31)_
- **SETTINGS-881** The emulator may move those two areas when a game is loaded again, so where they are is
  asked of the table for every read. While it names no place for one, or a new one during the read,
  nothing is given. _(the lead, 2026-12-31)_
- **SETTINGS-63** "How to read Mabel", closed at first like every section, explains each mark
  the app uses in one short line beside the mark itself, drawn by the app's own code: the green
  tick (done), the to-do ring, the unknown mark (not tracked), a picture in colour, dimmed and
  grey in a dashed frame, the empty slot of an item not found yet and kept back (SPOILERS-08), the "?" a level draws in its place, with how to reveal it (SPOILERS-13), the "?" frame of an entry with no picture, and the counts with the unknown
  mark (a slot grid's or a checklist's on one line, Missions' under the count; each total leaves
  the unread out, so its line says "2 more"). Its picture is a neutral one, no
  game's. It is the one place the marks are explained: no mark in this card is tappable, and no
  tappable "?" is added beside a mark elsewhere. _(the maintainer, 2026-12-15: "I'd drop that (?) tappable & instead
  we should put something under settings describing how to read the UI"; "we just need to
  express them in a single place")_
- **SETTINGS-64** A map build reads each of the player's files at most 3 times over, plus one
  largest read (64 MB), in each sandbox it runs (one per builder thread; one replaced after it
  broke a limit gets a fresh budget): past that the read is refused, and the asset fails
  naming the file, its sandbox switched off even if its code caught the refusal. A plugin can't
  sweep a file again and again, asset after asset, until only the time limit stops it.
  _(review of 6387e83, 2026-12-16: with 64 GiB inputs only the 600 s per asset bounded the reads;
  measured per builder, Ocarina of Time's build reads at most 0.24 of oot.o2r and 0.07 of its
  3.8 GiB HD pack, The Wind Waker's 0.12 of its disc)_
- **OUTLIM-01** A map build whose output goes past the output limit (256 MB for one asset) fails
  with the limit's own words: the asset (the part), how many bytes it had written and the limit,
  and that the part should be split or its pictures made smaller. The error is the one the build
  reports, not a schema error from what came back.
- **OUTLIM-02** The sandbox is switched off once it breaks the output limit, even if the asset's
  code caught the refusal, as for the read budget (SETTINGS-64): a build made from refused output
  isn't the plugin's whole build.
- **SETTINGS-65** A plugin manifest may carry `minSdk` (major.minor.patch): the oldest core sdk
  whose features the plugin uses. A malformed one, or one below 0.14.0 (the first sdk that reads it), fails the manifest schema; the builder never
  stamps it, so a plugin that uses nothing new still loads on an older core. _(#19, raised from
  the nav-floors review, 2026-12-12)_
- **SETTINGS-66** A core refuses a plugin whose `minSdk` is newer than its own sdk, at install
  and at every load, and the cog's reason names both versions: "This plugin needs a newer
  Mabel: update Mabel and try again (it needs sdk X or later; this one has Y)." _(#19,
  worded for a player, #707)_
- **SETTINGS-147** That refusal is made **before** the manifest's schema is parsed, from the
  manifest's own `minSdk` when it is a plain `major.minor.patch` string, at install and at load: a
  plugin made for a newer Mabel may carry a shape an older core's schema refuses ("games.0.inputs.0.folders.2
  not a game folder…"), and the player is told to update Mabel, not shown the schema's words.
  A manifest with no such `minSdk` is judged by the schema as before. A version's parts are
  at most 9 digits each, so the sentence is short and the compare never reads a number too big
  to order (one longer is no version: the schema refuses it). _(#707)_
- **SETTINGS-148** A map build whose listing finds nothing in the folder (no part built and none
  kept up to date) ends **Failed**, never Done, and says "Nothing in that folder is a <game
  title> file." A folder with no file for the game is not "Maps built": the record stays as it
  was (the build's `recordEnded` 'failed'), and the maps line says no maps are built yet. _(#707)_
- **SETTINGS-149** A build whose plugin listing throws (a file it can't read as the game's, such
  as a zip error) fails with "This isn't a <game title> file." The plugin's own error text is
  never shown: it goes to the log only (`mabel:assets`), since it is the plugin's text
  (`.claude/rules/security-design.md`). Only the plugin's own throw reads that way: what the host
  stopped (the time or memory limit, a read budget, a switched-off sandbox, a file refused as not
  the player's own) keeps its own words, and the worker carries the case as a code, not as words.
  Any other failure of a job keeps its own words. _(#707)_
- **SETTINGS-150** A plugin's card says "not tested with this version" only where the player can
  do something about it, which is updating Mabel: the plugin's `testedWith` lists a core
  version **newer** than this core's and does not list this core's. A plugin that lists no
  versions, or only older cores (not re-tested yet: the 2.4.2 tester build marked every
  plugin), is not marked; nor is one whose entries are not plain `major.minor.patch` versions
  (not comparable), or a core with no plain version. The plugin author's log line (the loader's
  "wasn't tested with core X") is unchanged: `testedWith` stays exact versions (decided
  2026-12-19, `docs/plugin-architecture.md`). _(#707)_
- **SETTINGS-67** A plugin with no `minSdk`, or one at or below the core's sdk, installs and loads
  as before. _(#19)_
- **SETTINGS-68** The core's sdk version (`SDK_VERSION`) is the sdk package's own version: a test
  fails when they drift. _(#19)_
- **SETTINGS-69** The plugin build skill says when to set `minSdk` (only for a feature the sdk
  README marks with its version), and the sdk README marks such features. _(#19)_
- **SETTINGS-70** A plugin's `program` pin never takes a process that is Wine's own (its server and
  preloaders, and the PE programs under a prefix's `drive_c/windows/` or a Wine build's `lib/wine/`:
  Proton's `steam.exe`, `explorer.exe`) or a platform's emulator (RetroArch, RPCS3, Xenia, and the
  rest a platform names): whatever build id it pins, no plugin reads them as a whole process, and
  an emulator is read only through its platform's view of the game it runs. A game's own program
  mapped beside them still matches. _(#35)_
- **SETTINGS-80** Beside Add, a camera button ("Scan a QR code") opens the device's camera for
  one photo (a file input with `capture`; a laptop gets a file picker): no camera permission and no
  live stream. A live `getUserMedia` scanner, possible now the network side is https, is a follow-up.
  The QR in the photo is read in the page: the photo is never uploaded or stored, and a decoded
  address fills the plugin field and moves focus to Add. Nothing is fetched until the player
  presses Add, and nothing installs without Install. The button exists only where the field
  does (a device that may change plugins, PAIRING-17). _(#33)_
- **SETTINGS-81** Text from a QR is hostile and takes the path a typed address takes. Text that
  isn't an http(s) address of at most 2000 characters shows "That QR code isn't a plugin
  address." and leaves the field and any preview as they were; an http address fills the field
  and Add refuses it as it does a typed one. A photo with no QR shows "No QR code found in
  that photo. Try again, closer and in good light."; one the browser can't decode shows "Couldn't
  read that photo. Try taking it again." Neither echoes the decoder's own text. _(#33)_
- **SETTINGS-82** The camera button is a 44 px touch area, on the same row as the field and Add at
  phone width. _(#33)_
- **SETTINGS-83** The decoder (jsQR, Apache-2.0, pinned, bundled, no CDN, no worker or eval, so
  the CSP is unchanged) reads a photo shrunk to 1600 px on its longest side. _(#33, security
  review)_

## What Mabel reads: Reading now, May read, Allow and Block (#25)

Built in two parts. This slice holds SETTINGS-71 to SETTINGS-79 and SETTINGS-84. The first-time prompt the
maintainer decided on 2026-12-12 ("ask the first time, remember the answer": #25's first
comment) and the warnings beside the program line are SETTINGS-85, not built yet; the
never-readable programs are SETTINGS-104 to 106. Security audit M3 (a plugin listing no builds) is already closed by SETTINGS-47,
so no "any build" row exists to show in red.

### Security design (`.claude/rules/security-design.md`)

Nothing here sends anything off the PC: no request, report, link or log line carries a block or a
reading record. What changes is a trust decision on the PC, so each field and consent is listed.

| Field or consent that changes | Who controls it | Who receives it, and how |
|---|---|---|
| A game's block (its game id, in `<configDir>/reading-blocks.json`) | the player, from a paired screen or the PC (the route's level, `paired`, from Mabel's own page); a plugin never, and only the daemon writes it | the daemon and each launch wrapper, which read the file themselves (the wrapper at each poll; the daemon also drops a blocked game's state messages); every reader is given only the sources not blocked |
| A folder's block (the folder path as the cog offers it, same file) | the player, as above | the daemon: a map build is refused; a block never reaches a plugin or its asset code |
| The reading record (game, program name, PID, build name, how, plugin, since) | the daemon makes the record: PID and how from the reader that attached; the program's name is **the game's own** process name (hostile text: shown as text, cut at 64 characters); the game, build and plugin names are the plugin's manifest text (hostile: shown as text, SETTINGS-30) | any screen that may call `GET /api/plugins` (the same audience as the plugin list today, no more); never written to disk, never sent off the PC |
| The program's file path and command line | the game | **nobody**: the record has no path and no arguments. A game's command line holds the player's folders and sometimes tokens; showing the executable's path is left for the follow-up (SETTINGS-85) |
| "May read" lists (builds, download hosts, folders) | the plugin's manifest (hostile text, shown as text); what is offered is the core's judgement (SETTINGS-40..43) | the same screens |

Assumptions applied: a plugin is hostile, so it can name any game but cannot block, unblock or
read the lists, and a game id it adds later is allowed as a new game is today (the consent was at
install). A request to block a game or a folder no loaded plugin offers is refused, so the file
can't be filled with text a hostile caller chose, and holds at most 500 entries (unblocking any
entry is always allowed). The blocks fail closed (SETTINGS-76). A block is by game id, not by
plugin: a plugin installed later that serves a blocked game finds it blocked.

### Criteria

- **SETTINGS-71** Settings → Permissions, on each game's page, has "Reading now" at the end while a game is being read (SETTINGS-592; SETTINGS-593 moved it from Plugins; a screen that may not change things no longer sees it, as that page isn't shown to it): each game being read, with the
  program (its process name and PID), the build it matched, how it is read ("launch wrapper",
  "emulator's memory", "program's memory" (a PC game) or "through RetroArch's network commands"), the plugin (name and version) and since when.
  With none being read it isn't drawn (the maintainer, 2026-12-29). A game whose state the daemon has received
  while no reader has recorded attaching to it is listed as "reading, program unknown", never left
  out or shown as not reading; a record goes when its reader detaches or its game stops. The
  record is the daemon's. It is shown to every device that may read the plugin list: a process
  name and PID are new to that audience (the running game was already visible to it).
  _(the maintainer, 2026-12-12, #25)_
- **SETTINGS-72** Each plugin card lists what it may read and fetch ("May read"), in the lines
  Settings shows before an install (`pluginPermissions`): each build of each game (a program by
  its build id, or a game image by its header id and sha1, SETTINGS-48) and the files it
  downloads; its folders are the ones its game rows list (SETTINGS-40). A manifest's words show
  as text. The card does not say a game is read only when launched through Mabel: a reader
  that needs no wrapper (the Windows emulator reader, RetroArch's commands) is named by "how it
  is read" in Reading now. A program a manifest lists that is a browser or a
  keyring is refused (SETTINGS-104). _(the maintainer, 2026-12-12, #25)_
- **SETTINGS-73** Each game's "Let Mabel read this game" switch on its permissions page (SETTINGS-590 moved it from the plugin's page) is Block reading / Allow reading, allowed by default. A blocked
  game is attached by no reader: every source with its game id is left out of what the launch
  wrapper, direct attach, the Windows emulator reader and RetroArch's commands are given, whichever
  plugin offers it, and the file is read again for each (not only when plugins reload), so a
  plugin loaded later is judged as it attaches. The block holds after a restart, and blocking one
  game leaves the plugin's other games and its "Read the live game" switch as they are.
  _(the maintainer, 2026-12-12, #25)_
- **SETTINGS-74** A launch wrapper already running when its game is blocked stops reading within
  a second and sends no more state: the wrapper reads the block file at each poll, and the daemon
  drops every state message for a blocked game, whatever sends it, so the daemon's answer holds
  where a wrapper doesn't. A wrapper started with the game blocked, or with the file damaged,
  passes the game through untouched and opens nothing. _(the maintainer, 2026-12-12, #25;
  security review, 2026-12-20)_
- **SETTINGS-75** A blocked game that is running shows "Not read: <game> is blocked in
  Settings." where the app shows why a running game isn't read (the notice the screens already
  carry, replacing "Launch <game> through Mabel"), and the game's row in Settings says it is
  blocked. The launch wrapper and direct attach say it, and so do the Windows emulator reader and
  RetroArch's commands while an emulator runs (#1027), who never say the blocked game's disc is
  missing. A blocked game that isn't running shows only its row. _(the maintainer, 2026-12-12, #25)_
- **SETTINGS-76** Each folder offered for a game's maps has a switch on the game's permissions page (SETTINGS-590 moved it from the plugin's page): Block folder / Allow folder. A blocked
  folder is refused when a build starts (checked again at that start, not only when listed): "blocked
  in Settings", and its row says so; a build already running isn't stopped; the game's other folders
  and its live reading are unchanged. A block is stored as the folder is named to the screens
  (`~/…`, SETTINGS-43) and only a folder the cog offers (SETTINGS-40..43) can be blocked; a folder
  that is refused for leading somewhere never readable isn't offered, so isn't blockable.
  The block is kept as named, but a folder is also blocked when it is the same real folder under
  another name (a link beside the folder it leads to, Steam's `~/.steam/steam` and
  `~/.local/share/Steam`): both are compared by their real path, and by their names when a path
  can't be resolved (it doesn't exist). A folder the player names to
  `mabel extract-assets --input-dir` is theirs and isn't checked, while the folder that
  command offers is (SETTINGS-76, 78).
  _(the maintainer, 2026-12-12, #25)_
- **SETTINGS-77** Only a request from the PC's own page by a paired screen changes a block (the
  cog's other switches' level). Blocking a game or folder no loaded plugin offers is refused with
  the reason; allowing any name always succeeds; more than 500 of either, or a name over 200
  (game) or 1000 (folder) characters, is refused. The file is written only by the daemon.
  _(security review, 2026-12-20)_
- **SETTINGS-78** `reading-blocks.json` that is absent means nothing is blocked (first run). One
  that can't be read, is empty or truncated, or doesn't parse blocks everything: no game is read
  by any reader, no map is built, and no block can be changed until the file is fixed or removed,
  and the cog's error line says so and names the file (`reading-blocks.json`, in its config folder); the log carries the parser's
  words, never the file's contents. _(security review, 2026-12-20)_
- **SETTINGS-79** A block outlives what it names: a block on a game or folder whose plugin is
  later removed stays in the file and applies again if it returns, counts toward the 500, and
  Settings lists each such block under "Blocked, not offered now" with Allow, so it can be
  undone. _(design call 3)_
- **SETTINGS-84** Everything the screens show in these lists is text and can't pose as a core
  label: a process name over 64 characters is cut, anything but printable characters (control and
  bidirectional marks, zero-width characters) dropped, and it sits in its own slot after the core's
  label; the record has no path or arguments. _(security review, 2026-12-20; SETTINGS-30)_
- _SETTINGS-85 (not built: the prompt, the never-readable programs and the warnings each need
  their own design and tests) "Ask the first time, remember the answer": the first time a plugin
  would read a program, nothing is read until the player answers Allow, Not now or Never on any
  open device, with the program's own name, path, build and how it started, from the daemon; the
  warnings (program on a never-readable list, outside the game folders, claimed by two plugins, not
  started through Mabel) sit under the program line; the file path joins the reading record.
  Until it is built, Block is the only guard beyond the manifest's listed builds. Its never-readable
  programs are split out as SETTINGS-104 to 106, the first slice.
  The prompt, the warnings, the pause banner and where answers live are SETTINGS-107 to 120.
  (the maintainer, 2026-12-12, #25 comments)_
- **SETTINGS-104** A program on the core's
  never-readable list is read by no plugin, whatever build id a manifest pins and whichever
  reader finds it (launch wrapper, direct attach, the Windows emulator reader): browsers (Firefox,
  Chrome, Chromium, Edge, Brave, Opera, Vivaldi, Safari, and the Firefox forks and Debian and Tor
  names: LibreWolf, Waterfox, Floorp, `firefox-esr`, `firefox.real`), password managers and
  keyrings (KeePass, KeePassXC, Bitwarden, 1Password, `gnome-keyring-daemon`, `kwalletd`),
  `ssh-agent`, `gpg-agent`, `gcr-ssh-agent`, Steam's own client (`steam`, `steamwebhelper`,
  `steam.exe`, `steamservice.exe`), chat apps (Discord with its Canary and PTB builds, Vesktop,
  Slack, Telegram, Signal, Element, Teams, Zoom), mail (Thunderbird) and Mabel's own
  processes. It is judged by the name of the program's executable file, as the system reports it
  (case ignored, a `.exe` ending dropped, Linux's ` (deleted)` ending, for a file replaced while
  it runs, dropped), and for a Wine or Proton program by the names of the PEs mapped into it: one
  listed PE refuses the process, whatever else is mapped beside it, and the check runs once,
  before any way of matching it (its command line included). A name check can't catch a program
  run through another (KeePass under `mono` runs as `mono`). Mabel itself is refused by
  identity, not by name: the daemon's pid, a launch wrapper (Node runs the daemon's script, straight
  away or after the flag Mabel starts Node with, MEMORY-01, or after a listed option of Node's that takes the next
  word as its value; known so too once an update has moved the Node it
  runs on) and any
  process running the daemon's own Node binary (by real path: the deployed Node is
  `.../mabel/node/bin/node`, `app\node\node.exe` on older Windows builds). It
  is refused outright, with no prompt and no Allow: the player can't turn it off, as the folder
  list's refusals can't be (SETTINGS-41). The list is in the core, a plugin can't add to it or
  take from it, and it is the core's judgement and not a promise against a game that renames its
  own program: the boundary against a hostile plugin stays the builds it lists (SETTINGS-47).
  The refusal is per process, not per subtree: a refused program is never read, but the walk
  down from a launch wrapper still passes through it to its children. Under Proton a game starts
  through a `steam.exe` stub in the prefix (with Steam's `reaper` above both) that launches the
  game's own program, so the stub is refused and the game below it is still found and read.
  Holds with a test for each name's kind and for the case, the `.exe` ending and the Wine PE;
  and, when built, one row for a wrapper, then the `steam.exe` stub, then the game: the game is
  read and the stub is not opened.
  (the maintainer, 2026-12-12, #25: "These are refused outright, not asked about")
- **SETTINGS-105** A refused program leaves no trace of being read:
  no record in "Reading now" (SETTINGS-71), no state taken from it, nothing opened in it, nothing
  written to disk, and nothing off the PC; a refused process's children are still walked to
  (SETTINGS-104). Where the app shows why a running game isn't read
  (SETTINGS-75) it says "Not read: <program> is never read by Mabel." The program's name is
  the game's own text (hostile): shown as text, cleaned and cut at 64 characters (SETTINGS-84),
  in its own slot after the core's label; no path and no arguments are shown or kept. The PC's log
  carries the name and the word refused, not the command line. (#25, security lens)
- **SETTINGS-106** Settings → Permissions shows "Never read" once, at the bottom of the list of games, and no
  game's page repeats it (the maintainer, 2026-12-29): the list of
  SETTINGS-104 by kind (browsers, password managers and keyrings, Steam's client, chat apps,
  mail, Mabel itself). It is the same on every device, holds only the core's own fixed text (no process, no plugin text, nothing of this PC), and
  is never sent anywhere. (#25: "the list in this ticket", security lens)

### The first-time read prompt, its warnings, the pause banner and where answers live (#25, decisions 1 to 12)

Everything here is the maintainer's recorded decisions (#25: 1 to 6 relayed on
2026-12-21, 7 to 12 on 2026-12-22), written as criteria. SETTINGS-85 above is the umbrella these
split out of; the built never-readable refusal (SETTINGS-104 to 106) is unchanged.

**Built so far (2026-12-22): the daemon's side, and the web's dialog, toast and banner.**
SETTINGS-107 to 113, 117 and 118 are built as the daemon's question and rules: the prompt as a
message to every open screen (`consent:state`, with the answer route `POST /api/plugins/consent`,
the first answer winning, buttons only on a screen that may change settings), the answers file,
the four warnings as facts, the pause, and Block winning. The web draws them: the dialog in the
plugin's card in Settings (SETTINGS-107, 110, 111, 112), the toast and the permanent banner
(SETTINGS-114, 115, 117), every sentence in `consent-words.ts` (SETTINGS-116). Not built: the
path joining "Reading now" (SETTINGS-110's last sentence). The emulator readers ask since
2026-12-29 (SETTINGS-120). The Settings list of answers with Forget answer (SETTINGS-119) is built apart from
`consent:state`: a read route and a forget route, below. The launch wrapper's own
process still opens a game's memory before the daemon says yes (it has no way to ask): what it
reads is dropped by the daemon (SETTINGS-74's way), not stopped at its source.

#### Security design (`.claude/rules/security-design.md`)

**Fields that go out: none.** The prompt, the answers, the warnings, the toast and the banner stay
on the PC and the devices paired to it. No request, report, link, log line or AI prompt carries
an answer, a path or a warning, and `reading-consents.json` is never sent anywhere. What changes
is a trust decision, so each field and consent is listed.

| Field or consent | Who controls it | Who receives it, and how |
|---|---|---|
| The prompt's words (title, buttons, warning sentences, the toast, the banner) | the core: fixed text, the same for every plugin | every screen showing the prompt or the banner, over the daemon's own socket; nothing else |
| Program name, process id | the daemon makes the record; the name is **the game's own** process name (hostile text: cleaned, cut at 64 characters, shown as text in its own slot, SETTINGS-84) | screens that may read the plugin list |
| The program's file path (as `~/…`, SETTINGS-43; last part only outside home) | the game's process, read by the daemon; never the command line, never an argument | **only screens that may change settings** (a paired screen, or the PC's own page); other screens get the program's name and process id, as today |
| Build id and name, game name, plugin name and version | the plugin's manifest (hostile text, shown as text in its own slot after the core's label, SETTINGS-30); the build the program matched is the daemon's finding | screens that may read the plugin list |
| How it started ("through Mabel", "found running") | the daemon, from which reader attached | the same screens |
| Each warning line | the daemon, written from facts it observed (where the executable is, who else claims the program, how it started); **never plugin text, never game text** | the same screens as the prompt |
| The answer (Allow, Never) and the plugin, game and build ids it is for | the player, from a screen that may change settings; a plugin never answers, asks, or sees the answer | the daemon only, in `reading-consents.json`; never sent anywhere |
| "Not now" | the player | the daemon's memory only, lost at restart, never written |

Assumptions applied. A plugin is hostile: it can name any program in its manifest, but it can't
word the prompt, add or remove a warning, answer for the player, or see what was answered, so it
gains nothing by wording its manifest to look innocent; the never-readable list refuses before any
prompt (SETTINGS-104). The game is hostile too: its process name and its path are its own, so they
are cleaned, cut and shown as text, and the path is never shown to a screen that can't change
settings. The receiver of nothing is nobody, so there is no author to leak to; the one new
exposure is the path on screens that may change settings, which is already the audience that may
change what is read.

#### Criteria

- **SETTINGS-107** The first time a plugin would read a
  program for a game and build, nothing is read until the player answers. A prompt appears on
  every open screen, with three answers: **Allow**, **Not now** and **Never**. The first answer
  from any screen wins and the prompt closes on the others. Only a screen that may change settings
  (the level of Block, SETTINGS-77) has the buttons; a read-only screen sees the same prompt with
  no buttons and the line "Answer on the PC or a paired screen." The game itself never waits on
  the prompt: it starts as usual and reading begins once Allow is answered. _(the maintainer,
  2026-12-12, "ask the first time, remember the answer"; decision 3, 2026-12-21)_
- **SETTINGS-108** **Allow** is remembered for the plugin, the game and the build
  together (plugin id, game id, build id). A new build, a different plugin asking for the same
  program, or a different game asks again. **Never** is remembered the same way, shows the player
  "Not read: you chose Never for <game> with <plugin>." where the app shows why a running game
  isn't read (SETTINGS-75, 105), and asks nothing again until the player forgets it in Settings
  (SETTINGS-119). **Not now** reads nothing until the daemon restarts, writes nothing to disk, and
  asks again at the next restart or the next time the game is started. _(decisions 1 and 2,
  2026-12-21)_
- **SETTINGS-109** With no screen open, nothing is read, the PC's log says so once (the
  game and the plugin, never the path). Both names are manifest text, so the line writes them as text with control characters and newlines stripped, as SETTINGS-30 does for the screens, and it stays in the PC's journal, never in the problem log, which is the one that can travel in a report. The first screen to connect shows the prompt. A prompt
  not yet answered is held in memory only and is lost at restart; the next attach asks again.
  Whether the daemon may also open its own page in a browser on the PC to get the answer is not
  decided (#25 decision 4, still open): this criterion holds without it. _(decision 4, 2026-12-21,
  part open)_
- **SETTINGS-110** The prompt's words, program, path, build and how the program started
  are written by the daemon, never by the plugin. It shows: the title "Read <game>?" and a fixed
  sentence naming the plugin and its version ("<plugin> (<version>) wants to read this program's
  memory. It reads only this program, and doesn't change it."); **Program:** the process name and
  id; **File:** the path as `~/…` (SETTINGS-43; last part only outside home), shown only on a
  screen that may change settings, never the command line; **Build:** the build's version when the plugin gives one, else its name, and how it matched
  ("matched by its build id", SETTINGS-621); **Started:** "through Mabel" or "found running". The game,
  plugin and build names are the manifest's text, shown as text in their own slots (SETTINGS-30,
  84). The same program line, with the path under the same rule, joins "Reading now" (SETTINGS-71),
  which replaces "the record has no path" in this slice's table for those screens only.
  _(decision 7, 2026-12-22; the ticket's second comment, 2026-12-12)_
- **SETTINGS-111** Warnings sit directly under the program line they are about, in the
  attention colour, as short plain sentences the daemon writes from what it observed. Exactly
  these five (a sixth, where the path can't be seen, is SETTINGS-368, and a seventh, where the folder
  can't be checked, is SETTINGS-624), and never a sentence from a plugin or a game. Two changed
  after this: "outside your game folders" is plain text (SETTINGS-623), and a Windows run carries no
  "found running" (SETTINGS-622):
  "This build isn't one <plugin> lists for <game>." (the matched build or program name is not in
  the plugin's listed builds, SETTINGS-47);
  "This file is outside your game folders." or "This file is in a hidden folder in your home
  folder." (SETTINGS-40, 41; the executable's real path, judged as SETTINGS-42 judges a folder);
  "<other plugin> also wants to read this program." (another loaded plugin lists the same
  program, by name as the manifest gives it, as text);
  "This program was already running; Mabel didn't start it." (found running).
  More than one can show. A warning never blocks the prompt and never answers it; a program on the
  never-readable list gets no prompt and no warning, only the refusal (SETTINGS-104, 105). An
  Allow never widens what the plugin may read: a build the manifest doesn't list stays unread
  (SETTINGS-47). _(decision 8, 2026-12-22)_
- **SETTINGS-368** Where the OS refuses the daemon the program's path (`EACCES`, `EPERM`: an installed
  Linux service's sandbox refuses it for every program, #851), the question puts a fifth fixed
  sentence where the File line would be, in the attention colour: "Mabel can't see which file
  this is, so it can't tell whether it is in your game folders." It stands for the File line and for
  the two folder warnings of SETTINGS-111, which can't be decided: an unknown path is never taken
  as safe (SETTINGS-104). It is a warning of kind `path-unseen`, so like the others it never
  blocks and never answers the prompt; Allow stays and reads exactly what it would. It carries no OS
  error text. A process that has gone (`ENOENT`, `ESRCH`) gets no such sentence: it has no path to
  show (SETTINGS-540 says what a question already asked keeps). Any other failure to read the path (an OS layer that can't
  say, such as Windows', or an I/O error) is the same sentence, never an error out of the consent
  desk: the question is still asked and the other programs still settled. A refused read is
  journaled once per process id, as a debug line with the id (and an errno's own code for an
  unexpected one) and no path; debug lines are off in the installed service, so there the journal
  says nothing and the sentence on the question is the only trace; the record is forgotten when the process is seen gone and is
  capped. A page that doesn't know a warning's kind draws the sentence of SETTINGS-544
  rather than dropping the question. Not built: a path the launch wrapper reads for the daemon.
- **SETTINGS-540** A question whose program has gone by the next look (`ENOENT`, `ESRCH`) keeps the
  File line and the warnings it was last shown, so the player isn't told less than they were. It
  ends only as before: with the game or the run (`gameStopped`, `runEnded`). A failed look does not
  end it: the desk has no other sign that a launch wrapper's program left, and an Allow stores what
  an Allow stores (the plugin, game and build, SETTINGS-108) and reads nothing of a program that
  isn't there. A question first asked of a program already gone has no File line and no such
  warning. _(#868, the lead session, 2026-12-28)_
- **SETTINGS-541** A question with no process id (a state with no attach before it) is a program
  the daemon has not seen, not one that has gone: it carries the sentence of SETTINGS-368.
- **SETTINGS-545** The program a launch wrapper names is looked at only when its process id is proved
  the host's: it descends from a launch wrapper the daemon knows (the proof that decides what may be
  read). Otherwise the question is the one of SETTINGS-541 (the unseen-file sentence, no File line)
  and the daemon looks at no process for it: no file, no folder. A pid never proved is not looked at, whether or not such a process is here; one proved stays proved while it is the same process, so a program that exits, or whose wrapper's connection closes, while its question is open keeps the File line shown (SETTINGS-540). A wrapper that is not in another
  process namespace is asked about as before once it has introduced itself (`bridge:hello`); an older one that has not gets the
  unseen-file sentence. The proof trusts a same-user wrapper's own pid, as the memory-read gate does.
- **SETTINGS-542** The daemon's own look at a program's file, wired as the daemon wires it (no
  replacement given), is held by a test: where the OS refuses, the question carries the sentence of
  SETTINGS-368, never none.
- **SETTINGS-543** The warning kinds the page knows are exactly the daemon's: a kind either lacks
  fails a test that compares the two lists.
- **SETTINGS-544** For a warning kind the page doesn't know, the question says what is wrong and
  what to do: "There is a warning here this page is too old to show. Reload it." It draws nothing
  else the daemon sent.
- **SETTINGS-112** When a plugin update adds a program, the dialog is shown again for
  the game and lists **everything** the plugin wants to read for it, with what is new in
  **bold**: each program and build, as in "May read" (SETTINGS-72), not only the new one. The
  answer replaces the earlier one for that plugin and game, and the earlier Allow covers nothing
  new until then (SETTINGS-113). A Windows program is narrowed out of this: SETTINGS-610. _(decision 9,
  2026-12-22)_
- **SETTINGS-610** A Windows program (a program build named `*.exe`,
  WINGAME-12) that a plugin update adds does not count as added, for the pause (SETTINGS-113) and
  for the question (SETTINGS-112), until it is started: an update that only adds one leaves a
  player who allowed the game's other builds read, with no question. Everything else an update
  adds (another Linux build, a game in an emulator) pauses and asks as SETTINGS-112 says. The name decides:
  a Linux build called `x.exe` skips the pause but still asks at its own first start. Why: the
  Allow that question takes already leaves the Windows program out (WINGAME-12), so it asked for
  what the answer doesn't give. Narrows decision 9 of 2026-12-22. Decided (the maintainer,
  2026-12-28): "only flag differences in permissions that concern the player" (#876).
- **SETTINGS-611** A Linux player who allowed a game and gets an
  update that only adds its `.exe` build goes on being read, and no pause or toast says otherwise.
- **SETTINGS-612** The same player starting that `.exe` (under
  Proton too) is asked at its own first start, and nothing of it is kept or shown before the
  answer (on Linux the launch wrapper may have opened the game's memory already; what it sends is
  dropped, SETTINGS-120). An Allow for another build never covers it.
- **SETTINGS-665** The Allow that answers an update's question (SETTINGS-112) turns no earlier
  **Never** into an Allow: a build the player answered Never for stays refused, and keeps its
  Never, beside the new Allow that covers the rest. The question lists the build as it does any
  other; the player takes a Never back only by forgetting it in Settings (SETTINGS-119).
  SETTINGS-108's "asks nothing again until the player forgets it" holds across an update. The
  update's own **Never** still replaces every earlier answer for the game. _(#910)_
- **SETTINGS-666** A launch wrapper's state is read only while it comes from the program that
  wrapper last told the daemon it opened (`bridge:reading`: its process and build), as for a
  Windows run (WINGAME-10). With two copies of one game running at once, each under its own
  wrapper, the Allow given for one build never lets the other's state through, whichever opened
  last. A wrapper that never said what it opened (one from before `bridge:reading`) is asked
  about as a program no one named, as before, and is not read at all while the game's question
  already names a process (a second copy whose wrapper is older never rides on an allowed copy's
  Allow). When a copy closes and takes the game's question with it, the other copy's next state
  is asked about as the program its own wrapper opened. Two copies of one allowed build show only
  the last one opened in the question and in Settings. _(#910)_
- **SETTINGS-613** An update that adds a Linux build as well as a
  Windows program still pauses and asks, and the question lists everything, the Windows program
  too. The Windows program is not drawn as new, since this Allow doesn't cover it (SETTINGS-112): its
  row says it asks when it is started, unless an earlier Allow already covered it.
- **SETTINGS-614** A player who answered Never for the game stays
  refused after an update that adds a Windows program. A Never is for the builds it was given
  for: the added program, when it is started, asks at its own first start (SETTINGS-612), and
  nothing of it is read before the answer.
- **SETTINGS-650** On a PC that is not Windows, a Windows program (a build that writes
  `kind: "program"`, is named `*.exe` in any case, and has no `gameCodeSha1`; SETTINGS-610) an
  update adds is not a new permission: the update of a plugin the player added installs itself,
  as one that adds nothing. Only that build is left out, for its id is the program itself, so an
  Allow by id is sound. Everything else it adds is still asked, as before: another Linux build, a
  file or a download, and an `.exe` that carries a `gameCodeSha1` (another game's code on a shared player program), or keeps an allowed
  id but changes what it covers (a new pin; a Linux build renamed `*.exe`), in one update or in
  two. A game in an emulator is no longer among them (SETTINGS-905), and an `.exe` that writes no
  kind is read as an image, so it is not either. Why: "so under your scenario linux users would not be bothered" (the maintainer, #876);
  and a permission key holds the pin where an Allow holds only build ids, so a filter that
  drops more than the program lets an update read what the player never allowed. Follows #909.
- **SETTINGS-651** The same update does not make the Plugins list say "Update wants a new
  permission" on that PC.
- **SETTINGS-652** Nor does Settings list a "Review" item for it ("It wants to read something new").
- **SETTINGS-653** A Mabel update names no plugin (PLUGINS-71), so it lists none as asking for more; and
  an index pin that only adds one is not a newer ask.
- **SETTINGS-654** On Windows, where that program is what would be read, an update of a plugin added by URL still asks for
  it; so does a PC that is not Windows for an update that adds a Windows program and anything
  else, which lists what is read there (the Linux build), not the Windows program, and not a game in
  an emulator either, even when its file is named `*.exe` (SETTINGS-905).
- **SETTINGS-667** On a Windows PC, a Linux build (a `kind: "program"` build not named `*.exe`)
  cannot run there, so it is not one of the builds an Allow must cover: a game whose Windows
  program was allowed is Allowed, not Partly allowed, though the Linux build was never answered.
  The reverse of SETTINGS-255's rule for a Windows program off Windows. A console image counts
  there when the emulator reader can ask about it (SETTINGS-120): for a game with a disc to look
  for (a folder it declares holds a disc's file type, DISC-01). A cartridge's image isn't waited for: the
  disc search never finds one, and the launch wrapper, which asks for one, doesn't run on Windows. A file
  the player names (`MABEL_DISC`) can still be asked about. Off
  Windows an image with no answer is still counted. An Allow that covers none of the builds
  listed now (an update replaced the allowed `.exe` by another) is not Allowed. Why: #920, a
  Windows run of Ship of Harkinian showed "Partly allowed" straight after a full Allow, and the
  game's own console image, a cartridge's, was the build left over.
- **SETTINGS-668** In Settings → Plugins, the list of answers (SETTINGS-119) says "Blocked, so
  nothing is read (you allowed it before)" for a game that is blocked and whose answer is Allow
  (or Allow for some versions), in place of "Allowed to read": a block wins over an Allow
  (SETTINGS-253), and the page must not say the game is read. A Never row is unchanged. Why:
  #920, with a blocked game running the Plugins page still said "Allowed to read".
- **SETTINGS-710** The Plugins page's answers list says a game is Blocked on the same word
  Permissions gives: the PC's status for the game (`/api/permissions`, SETTINGS-296), so a game
  whose live reading is on but whose every folder is off, which Permissions says is Blocked, is
  Blocked here too, not "Allowed to read" (SETTINGS-668 counted only the main switch). A game
  Permissions does not list is not blocked. Why: #951, the lows of PR 948's review.
- **SETTINGS-711** While the PC has not yet said what the status is (the permissions have not
  answered, or keep failing), an Allow row says "Not known yet whether it is blocked", never
  "Allowed to read"; a Never row reads as before. It reads Allowed or Blocked as soon as the PC
  answers. Why: #951, the page said "Allowed to read" for a blocked game until the PC answered, and
  for good when the read kept failing.
- **SETTINGS-113** Until that dialog is answered the plugin reads nothing for the game:
  no reader attaches, no state is taken from a program already attached (a launch wrapper stops
  sending, as SETTINGS-74 does for a block), and no map build for the game starts. Answering
  Allow resumes at once; Not now keeps it paused until the daemon restarts; Never ends it
  (SETTINGS-108). The plugin's other games, whose answers stand, are unaffected. _(decision 9b,
  2026-12-22)_
- **SETTINGS-114** When a pause begins (SETTINGS-113), every open screen shows a toast
  in the notification area (as the map build's toast, MAP-53): "Reading paused: <plugin> wants
  to read more of <game>." with a link "Settings → <plugin>". It shows once per pause, on each
  screen open at that moment and on one connecting later, and goes by itself after the toast's
  usual time. _(decision 9b, 2026-12-22)_
- **SETTINGS-115** While a game is paused, in every page and on every screen, a
  permanent banner (no close button, until the dialog is answered) says: "Not read: <game> is
  paused until you decide what <plugin> may read." with a link "Settings → <plugin>" that opens
  Settings at Plugins with that plugin's dialog in view (SETTINGS-174). It sits where the "Not read"
  notice sits (SETTINGS-75, the banner under the bar) and replaces "Launch <game> through
  Mabel" there. On a read-only screen the link goes to the same place, which shows the
  question without buttons (SETTINGS-107). A first-time question a screen may answer is drawn as a
  pop-up instead where it can be (FIRSTRUN-16 to 18). _(decision 9b, 2026-12-22)_
- **SETTINGS-116** Every word of SETTINGS-107 to 115 comes from the core's own fixed
  text, with the plugin's, game's and program's names in their own slots as text. **What the app
  does today:** the web app has no translation system and no UI language setting: every word of
  the interface is English, written in the code, with no catalogue, locale or library, so there is
  no "set language" to follow. This criterion does not invent one. It holds that each of these
  sentences lives in one place in the web package, in full with its slots, not built from pieces
  in the daemon, so a translation system, when the maintainer decides to build one, translates
  them as it does the rest; and that the daemon sends the facts (which warning, which plugin,
  which game), not the sentence. Whether to build a translation system is the maintainer's call,
  not decided here. _(decision 9b, 2026-12-22: "in whatever UI language is set")_
- **SETTINGS-117** Block always wins. A blocked game gets no prompt and no reading,
  whatever the plugin's answer is; both are kept: the remembered Allow stays in
  `reading-consents.json` and the block stays in `reading-blocks.json`. Unblocking returns to the
  remembered answer (reading resumes if Allow is remembered, or the prompt shows if none is).
  While a game is blocked and the plugin's Allow is remembered, the banner (SETTINGS-115)
  says "Not read: <game> is blocked, although <plugin> is allowed to read it." with the link
  "Settings → <plugin>", which opens the plugin's page; the game's permissions page says both and offers Allow reading (SETTINGS-73, SETTINGS-591).
  A game blocked with no answer remembered keeps SETTINGS-75's line. _(decision 10, 2026-12-22,
  decision 1, 2026-12-21)_
- **SETTINGS-118** Answers live in `reading-consents.json` in the config folder, beside
  `reading-blocks.json`, a separate file, written only by the daemon, with at most 500 entries
  (a new one past the limit is refused with the reason and nothing is read for it; forgetting any
  is always allowed). An entry holds the plugin id, the game id, the build id (or the set of
  programs it covered, SETTINGS-112) and the answer: no name, path, process id or plugin text.
  Absent means nothing has been answered: ask about everything (first run). One that can't be
  read, is empty or truncated, or doesn't parse is fail-closed: it asks about everything and
  allows nothing, no earlier Allow is honoured, the error line names the file and the log carries
  the parser's words, never its contents. While it is damaged an answer given in a prompt holds
  for this session only, in memory, and never overwrites the damaged file. It is never sent
  anywhere. _(decision 11, 2026-12-22; the fail-closed rule of SETTINGS-78)_
- **SETTINGS-119** Settings → Plugins, in each plugin's card, shows each game's
  answer ("Allowed", "Never", "Asks", or "Paused: waiting for your answer") with Forget answer,
  the way Never is undone ("shown and undone in Settings"). Forgetting asks again at the next
  attach. Only a screen that may change settings can forget one; a request from a plugin never
  can. Never answers for a plugin that is removed stay in the file and count toward the 500, and
  show under "Answers, not offered now" with Forget, as SETTINGS-79 does for blocks; its Allows go
  with it (SETTINGS-125). _(the ticket's first comment; design call 3)_
  Built so far: a list under the plugins (not yet inside each card) of each plugin and game with
  "Allowed to read" or "Never read" and Forget answer, and "Answers, not offered now" for a plugin
  that is gone; the daemon tells it only to a screen that may change settings
  (`GET /api/plugins/answers`) and forgets through `POST /api/plugins/consent-forget`. A game with
  Allow for some builds and Never for others says "Allowed for some versions, never for others"; a
  damaged answers file is said above the list; forgetting a Never takes its "Not read" line off the
  screens. Forgetting an answer ends a pause the update dialog began (SETTINGS-113) and lets map
  builds start: with no answer there is only the first-time question, which holds reading, not
  builds. A game being read stops being read at once, and its live session ends with it
  (SETTINGS-121). Not built: the
  "Asks" and "Paused" words, and the place inside each card.
- **SETTINGS-120** The Windows emulator reader (`windows-memory.md`) and RetroArch's network
  commands (`netcmd.md`) ask the same question the same way, on the same desk and in the same
  answers file: the program is the emulator ("**Program:** `retroarch.exe`, process 5120"), the
  title names the game, and the build is the game's image, read from the disc file
  ("SLUS-00067 (...) (matched by its game image)", SETTINGS-48). Until Allow neither reader reads
  anything of the emulator: on Windows no emulator is opened for reading (it is listed by name, and
  opened with the limited query right alone for its file's path and start time, as a PC game is,
  WINGAME-05), and RetroArch is sent `VERSION` and no memory command. So the question comes when a
  known emulator runs and the disc is known, before Mabel can tell whether that emulator holds
  that game; after Allow, an emulator holding another game is quiet (WINMEM-05).
  The question and every sample are for that run: a process id, start time, build and path, or for
  RetroArch's commands, which show no process, the RetroArch that has answered since (three looks
  with no answer end it); there the question says Mabel can't see the file (SETTINGS-368) and
  that the program was already running. Two emulators are one question. Never, Not now, Block and an
  update's pause (SETTINGS-108, 113, 117) open nothing; any of them, or Forget, while the game plays
  closes the memory in that step and ends the live game (SETTINGS-121). On Windows the same holds
  during the search: an emulator opened to look for an allowed game is closed in the step that takes
  the yes away, or when a launch wrapper connects, not at the next look. While a file the gate
  reads can't be used (SETTINGS-78, 290, 367) nothing is asked, since no answer could be acted on: the
  screens give the file's reason. An emulator whose file is not on a drive letter (a network share)
  is asked about as a file Mabel can't see (SETTINGS-368). A blocked game is said to be blocked
  even when Windows won't say which program its emulator is. The question goes when the
  emulator closes, when the disc is another's, and, with no game said to have stopped, when a
  launch wrapper connects (NETCMD-15). The emulator's own folder is never offered for map builds.
  Seen on Windows 11, with DuckStation and one PlayStation game: the question, Allow, the kept Allow at
  the next start, Never, Not now, and Block and Forget while the game was read. Held by tests only: an
  update's pause, RetroArch on either system, an emulator run as administrator, two emulators at once.
  _(decision 12, 2026-12-22; built 2026-12-29, #1027)_
- **SETTINGS-121** When the daemon stops reading a game that is running, because the player
  forgot its answer (SETTINGS-119), chose Never, or an update paused it (SETTINGS-113), the game's
  live session ends at once, as when the game quits: every screen is told it stopped and shows the
  page for no game (SHELL-57), not the last state as if live. The question about the game is kept:
  it is asked again, and Allow starts a new live session. _(#264, found in the review of #262)_
- **SETTINGS-125** Removing a plugin forgets every Allow the player gave it, for every game, as it
  forgets its file permissions (FILES-22): Settings no longer lists them, and a game it was
  reading stops (SETTINGS-121). Another plugin's answers are untouched. _(#392)_
- **SETTINGS-126** Adding a plugin by URL, or a known plugin the index installs where none is
  held, starts with no Allow, whatever `reading-consents.json` holds for its id (a plugin removed
  by hand, or an earlier plugin under the id). Its first read asks. _(#392)_
- **SETTINGS-127** Only an add counts: an update of the installed plugin (the player's Update, or
  one that installs itself) keeps its Allow. A plugin whose source changes, a known plugin now
  from a URL or one URL's plugin from another, is an add. _(#392)_
- **SETTINGS-128** A removal or an add whose Allows can't be forgotten, because
  `reading-consents.json` can't be read, is damaged or can't be written, is refused, with
  the reason in fixed words naming the file. The plugin stays installed as it was, and nothing is
  read for a plugin that was not there; the folders agreement (GAMEDIR-15) may already be
  forgotten, and so may the Allows, if the file permissions' own record can't be read or written
  after the folders agreement went; either only means asking again. _(#392, #440)_
- **SETTINGS-129** Never answers stay when the plugin goes or is added again. Decided here
  (2026-12-24, from #392's suggestion): keeping one can only refuse, and the player undoes it with
  Forget answer (SETTINGS-119). _(#392)_

#### What the prompt and banner look like (words only)

The prompt, on the PC's own page or a paired screen:

> **Read Majora's Mask?**
> Ship of Harkinian (0.7.0) wants to read this program's memory. It reads only this program, and
> doesn't change it.
>
> **Program:** `2s2h.elf` · process 4123
> **File:** `~/Games/2ship/2s2h.elf`
> **Build:** 1.1.2 (matched by its build id)
> **Started:** through Mabel
>
> [Allow] [Not now] [Never]

With a warning, directly under the line it is about:

> **File:** `~/.cache/x/2s2h.elf`
> This file is in a hidden folder in your home folder.
> **Started:** found running
> This program was already running; Mabel didn't start it.

On a read-only screen the buttons are replaced by "Answer on the PC or a paired
screen", and the File line is left out (the program's name and process id stay).

An emulator:

> **Read Banjo-Kazooie?**
> N64 Banjo plugin (1.2.0) wants to read this program's memory. It reads only this program, and
> doesn't change it.
> **Program:** `retroarch` · process 5120
> **Running:** Banjo-Kazooie (NBKE, rev 0)

After an update adds a program, the same dialog with everything listed, the new in bold:

> **Read Majora's Mask again?**
> Ship of Harkinian (0.8.0) now wants to read:
> 2s2h.elf, build 1.1.2
> **2s2h-debug.elf, build 1.1.2**
> [Allow] [Not now] [Never]

The toast, when reading pauses:

> Reading paused: Ship of Harkinian wants to read more of Majora's Mask. **Settings → Ship of Harkinian**

The permanent banner, under the bar on every page until answered:

> Not read: Majora's Mask is paused until you decide what Ship of Harkinian may read. **Settings → Ship of Harkinian**

The banner when the game is blocked and the plugin is allowed:

> Not read: Majora's Mask is blocked, although Ship of Harkinian is allowed to read it. **Settings → Ship of Harkinian**

The words are English, as every word of the app is today (SETTINGS-116).

#### Tests each criterion implies

| Criterion | Test row |
|---|---|
| SETTINGS-107 | no answer: a reader's attach reads nothing and the game starts; the first of two screens' answers wins and closes the other's prompt; a read-only screen has no buttons and its answer is refused by the route |
| SETTINGS-108 | Allow for (plugin, game, build) is kept after restart; a new build, a different plugin and a different game each ask; Never shows its "Not read" line and asks no more; Not now writes no file and asks again after a restart |
| SETTINGS-109 | no screen open: nothing read, one journal line with no path, names stripped of control characters, none in the problem log; a screen connecting later gets the prompt; a restart loses the pending prompt |
| SETTINGS-110 | each field comes from the daemon's record; a manifest naming a game "Allow all" appears as text in its slot; a read-only screen's reply has no path; a command line is in no reply |
| SETTINGS-111 | one row per warning (build not listed, outside game folders, hidden home, another plugin claims, found running), with the fixed sentence; a plugin's own text in the manifest never reaches a warning; Allow on an unlisted build still reads nothing |
| SETTINGS-540 | a program gone at a refresh keeps its File line and warnings; one first seen gone has none; the question ends with the game or run |
| SETTINGS-541 | a state with no process id carries the unseen-file sentence, not none |
| SETTINGS-545 | a wrapper's named process id that descends from no known wrapper is not looked at (unseen-file sentence, no folder); one that does is named as before |
| SETTINGS-542 | `daemonConsent` given no `exePathOf`, on an OS that refuses, asks with the unseen-file sentence |
| SETTINGS-543 | the page's warning kinds equal the daemon's |
| SETTINGS-544 | an unknown kind draws the reload sentence and nothing else of what was sent |
| SETTINGS-368 | a refused path shows the fixed sentence, no File line, no OS text, and Allow still works; a gone process shows none; a code-less or `OsUnsupportedError` failure through the real desk (attach and refresh) is the same sentence; a refused read is journaled once per pid; an unknown warning kind reads as a generic sentence |
| SETTINGS-112 | an update adding a program re-asks and lists all of them with the new marked; Allow replaces the old answer |
| SETTINGS-665 | an update's Allow keeps a Never beside it: the Never build stays refused and stored, the rest is allowed; the update's own Never still replaces all |
| SETTINGS-666 | two wrappers, one game, an Allow for one build: the other's state is kept by nothing, in either order of opening; a wrapper that said nothing is asked about as before, and not read while an allowed copy's question is open; the other copy is still read when the copy opened last closes |
| SETTINGS-610 | a Windows program (`*.exe` program build) an update adds is not counted as added; a Linux build or an image still is |
| SETTINGS-611 | an update that only adds the `.exe` leaves an allowed game read, with no pause and no question |
| SETTINGS-612 | the `.exe` asks at its own first start, nothing of it is kept or shown before the answer, an Allow for another build never covers it |
| SETTINGS-613 | an update adding a Linux build as well pauses, whichever build runs, and the question lists every build with only the new one marked, the `.exe` saying it asks when started |
| SETTINGS-650 | on Linux an update adding only a `*.exe` program build installs itself with nothing wanted; an added Linux build, file or download, or an `.exe` with a `gameCodeSha1` (also one keeping an allowed id, over two updates), still holds it; an added image, or an `.exe` with no written kind, does not (SETTINGS-905) |
| SETTINGS-667 | on a Windows PC a game whose `.exe` was allowed is Allowed with its Linux build and its console image unanswered (Ship of Harkinian's and 2 Ship's real build lists); on another PC the same answers are Partly allowed, and the image counts there; on a Windows PC a disc game's unanswered image counts (its second disc too); an Allow covering none of the builds listed now is not Allowed |
| SETTINGS-668 | the Plugins page's answers list says Blocked, not "Allowed to read", for a blocked game with an Allow; a game not blocked, and a Never, read as before |
| SETTINGS-710 | the Plugins answers list says Blocked for a game Permissions says is Blocked, folders all off with live reading on included; a game Permissions doesn't list, and a game not blocked, read as before |
| SETTINGS-711 | before the permissions answer, or while they keep failing, an Allow row says it isn't known whether it is blocked and never "Allowed to read"; a Never row is unchanged |
| SETTINGS-651 | the Plugins list's answer for such an update carries no wants, so no "Update wants a new permission" (and the index pin's) |
| SETTINGS-652 | Settings lists no "Review" item for it |
| SETTINGS-653 | an index pin adding only the `.exe` adds nothing (a Mabel update names no plugin, PLUGINS-71) |
| SETTINGS-654 | on Windows the same update still asks; on Linux an update adding a Windows program and a Linux build asks for the Linux build only |
| SETTINGS-614 | Never stays refused after an update that adds the `.exe`, with no pause or question; the `.exe` itself asks at its own first start and nothing is read before the answer |
| SETTINGS-113 | while unanswered a wrapper sends no state, a reader attaches nothing, a map build for the game is refused; another game of the plugin still reads; Allow resumes |
| SETTINGS-114 | the toast text and link on a pause, once per pause, on a screen connecting later |
| SETTINGS-115 | the banner shows on every page, has no close button, its link opens the plugin's card, and it goes when the dialog is answered |
| SETTINGS-116 | each sentence is one string in the web package with slots for names; the daemon's payload holds ids and the warning's kind, no sentence |
| SETTINGS-117 | a blocked game with Allow remembered reads nothing and is never prompted; both entries stay in their files; unblocking resumes; the banner says blocked although allowed |
| SETTINGS-118 | absent file asks; damaged, empty and truncated files ask about everything and allow nothing; the 501st entry is refused; no name or path in an entry; the file is written only by the daemon |
| SETTINGS-119 | Forget answer asks again at the next attach; a read-only screen can't forget; a removed plugin's answers are listed and can be forgotten |
| SETTINGS-120 | over both readers, with the real desk: the question names the emulator, the game and the disc's build, and nothing is opened or asked before Allow, nor after Never, Not now or Block; Block, Forget and an update's pause close the memory in that step, and during the search too; a damaged file gives its reason and asks nothing; an emulator on a share, or one Windows refuses, doesn't stop the next being looked at; Not now ends with the run; a wrapper takes over quietly; two emulators are one question |
| SETTINGS-121 | a game being read, then forgotten, Never, or paused by an update: every screen gets `game:stopped`, no game is active, the question is still asked, and Allow reads again |
| SETTINGS-125 to 129 | removing or adding a plugin forgets its Allows (not an update's, not a Never); a file that can't be saved refuses it; the daemon's wiring (`forgetWithGrants`) does it through the installer |

#### Not decided (the maintainer's)

- Decision 4's open part: whether the daemon opens its own page in a browser on the PC to get the
  prompt answered (SETTINGS-109 holds without it).
- Whether "paused" covers a game's map builds too, or only live reading (SETTINGS-113 says both).
- Whether an answer given while `reading-consents.json` is damaged may last the session
  (SETTINGS-118 says yes, in memory only) or nothing can be answered until the file is fixed, as
  with blocks (SETTINGS-78).
- Whether to build a translation system (SETTINGS-116).

### Design calls (the maintainer's to change: defaults picked from the ticket's own words)

1. **Reading now sits first in Settings → Plugins**, a dark card above the plugin list, one line
   per game: "Majora's Mask · 2s2h.elf (process 4123) · build 1.1.2 · launch wrapper · Ship of
   Harkinian 0.7.0 · since 14:02". Why: the ticket names the list first.
2. **The button says "Block reading" on a game and "Allow reading" when it is blocked**, on the
   game's own row in the plugin card, the ticket's words ("Allow / Block reading"). The blocked
   line is "Not read: blocked in Settings", in the attention colour.
3. **A block stays when its plugin is removed** (SETTINGS-79): safer than forgetting a "no".
4. **A folder's button reads "Block folder" / "Allow folder"** beside its Build button, and a blocked
   folder's Build button is replaced by the word "Blocked".
5. **The program's path isn't shown yet** (SETTINGS-85): the ticket's example shows it, but the
   screens name a path as `~/…` (SETTINGS-43) and a PC with several users shows more in a full
   path than a phone needs; it joins the record when the prompt is built.

## Known plugins: an index, and install, update and remove from it (#36)

Built in slices. This one holds SETTINGS-86 to SETTINGS-98: the index the core carries, and
installing, updating and removing a known plugin from Settings → Plugins. Not built yet
(SETTINGS-99 to 102): dropping the bundled plugins from the release, migrating a bundled install,
the offer when a matching game runs, and Remove's question about built maps. Until then the
presets still ship, so the Known plugins list holds only a preset the player hid
(SETTINGS-89); migration stays out of this slice.

### Security design (`.claude/rules/security-design.md`)

| What goes out | Who controls it | Who receives it, how |
|---|---|---|
| The request for a known plugin's zip: its URL (repo, version, file name), a GET with no query string, cookie or referrer | the core: the URL is read from its own index, which is built from `plugins.lock.json`; the player chooses when | github.com, over https; its redirects (a release asset goes on to a signed CDN URL) are followed up to 5 hops, each https and on github.com or a `githubusercontent.com` host, any other refused |
| The PC's IP address, the time, TLS client details | the network and the player's PC | the same |
| User-Agent | the core: the generic value every fetch of the daemon already sends | the same |
| Nothing else: no game id, build id, image hash, path or save data | - | - |

| Consent or field that changes | Who controls it | Who receives it |
|---|---|---|
| Which plugin code runs (a known plugin installed, updated or removed) | the player, through a paired screen or the PC (the route's level, `paired`); any such screen can press Install, so the pinned set bounds the harm, and that is no wider than install-by-URL | the daemon's loader, from a zip whose sha256 the index pinned |
| The permissions shown before an install (the memory of each game, each download) | the core, from the index; its words come from the pinned zip's manifest (hostile text, shown as text, SETTINGS-30) | the player, before any request; the manifest installed must grant exactly these |
| What the daemon records (`installed.json`: `kind: 'index'`, the zip's URL and sha256, the accepted permissions) | the daemon | itself; never sent anywhere |

Assumptions applied. A plugin is hostile: an uninstalled plugin's code never runs and none of its
words reach the PC beyond the index, which a release builds from pinned, reviewed releases. The
receiver may be the plugin's author: GitHub's download count shows that a zip was fetched, not by
whom, and nothing about a game goes out (no match is made in this slice). An author has no channel
to an index install: no manifest URL is kept, no update check is made and nothing installs by
itself, so the code that runs is always a release the core pinned. The index is a constant of the
core: an older core carries older pins, and moving a PC to an older core is the updater's to stop
(UPDATES-17), not this list's.

### Criteria

- **SETTINGS-86** The core carries an index of known plugins and no plugin code: each entry has
  the plugin's id, name and repo, its pinned version, its zip's URL and sha256, its games with
  their builds (id, name, kind, image sha1) and its permissions (key and label).
  _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-87** An entry's URL is `https://github.com/<repo>/releases/download/v<version>/<id>-<version>.zip`:
  any other shape fails the core's build check. _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-88** The index is generated from `plugins.lock.json` and the pinned releases'
  manifests, and a test fails when it differs from that generation, when an entry's manifest
  needs a newer sdk than the core ships (`minSdk`, SETTINGS-65), or when a pinned manifest's
  copy isn't the one the index was made from, so a pin can't be committed with a stale index.
  _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-89** Settings → Plugins lists "Known plugins": each index entry with no loaded copy
  (while presets ship, a preset the player hid), with its name, its games and Install. An id
  that is installed or loaded never appears there, so an install can't land over another one;
  the daemon refuses an Install for it with "already installed". Unhiding a preset that has an
  installed copy is refused: "remove the installed copy of <id> first". _(the maintainer, 2026-12-15,
  #36)_
- **SETTINGS-90** Install shows the plugin's version and permissions from the index, in the
  core's words, and asks; nothing is fetched until the player confirms, and Cancel fetches
  nothing. _(the maintainer, 2026-12-15, #36; review finding 3)_
- **SETTINGS-91** Install makes exactly one request, a GET of the index's zip URL with nothing
  else in it: no manifest, no `.sha256` file, no query. Its redirects are followed only to
  github.com and `githubusercontent.com` hosts. The request names an id and the sha256 the
  player was shown, never a URL. _(the maintainer, 2026-12-15, #36; review finding 2)_
- **SETTINGS-92** Install installs nothing when the bytes' sha256 isn't the index's, when the
  zip's own manifest isn't that id and version, or when the permissions it grants aren't exactly
  the ones shown. _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-93** _(its "never checked for updates" goes when PLUGINS-97 is built: #1434)_ An index install is recorded as `kind: 'index'` with the zip's URL and sha256
  and no manifest URL. It is never checked for updates, never installs by itself, has no
  auto-update switch. No plugin keeps a version to go back to (PLUGINS-09). _(the maintainer,
  2026-12-15, #36; review finding 1; last sentence 2026-12-25, #547)_
- **SETTINGS-94** A plugin added by URL under a known plugin's id isn't shown as the known one:
  its preview says "uses the id of the known plugin <the index's name>; it is not that plugin",
  and installing it replaces the known plugin's record by the URL's. _(the maintainer,
  2026-12-15, #36; review finding 4)_
- **SETTINGS-905** An update waits for the player's yes only for a new folder or file line (FILES-10,
  48), a new download, or a new program (`kind: program`, a PC game, or an image turned into a program). A
  game read inside an emulator (`kind: image`), added, changed or given another sha1, is no permission of
  its own: an update that adds only it installs by itself (after its day, PLUGINS-101), on the plugin's link
  and on this Mabel's pin alike. The manifest still lists every game and build (SETTINGS-47), "May read" still
  shows them, and the question Mabel asks before it first reads a game is unchanged: an update that
  installs itself answers it for nobody. One function (`addedHere`) gives this answer to the installer, the
  list, Settings and a Mabel update's ask. An image turned into a program waits, whatever its name, on every
  system. _(the maintainer, 2027-01-01, #1434: "a plugin just asks to
  read folders + files, thats the permissions")_
- **SETTINGS-907** A plugin's own page says what Settings → Updates (UPDATES-45) draws for it (#1316, drawn 2027-01-01): a
  plugin whose last check failed is "Not checked" in the list and on its page, with the sentence of the failure in
  the warning colour ("Mabel couldn't reach the plugin's page.", "The page no longer holds this plugin.", "Mabel
  couldn't read what the plugin's page holds.": the PC's sentences, never the plugin's or a server's text); a
  waiting update reads "Version 1.3.0 is available." with **Update** (the drawing said "Update now"; the lead kept "Update", 2027-01-01; **Allow and update** when it wants more,
  "Version 1.3.0 is available, wants:").
- **SETTINGS-908** **One offer, one button, one question** on a plugin's page (the lead, 2027-01-01): a waiting
  update and the core's newer pin of the same plugin are one offer, the newer of the two (the link's on a tie),
  never "Update available" over "Update to" with two buttons and its question listed twice. It reads "Version X is
  available." (", wants:" and the question once, with **Allow and update**, when it asks for something new). With the
  Updates switch on and nothing new asked, a line says what is true: "X installs by itself within a day.", and while
  its game runs "X installs by itself once you stop playing."; **Update** stays, the quiet way to have it at once
  (PLUGINS-101). With the switch off there is no such line (the PC sends `automatic` false, PLUGINS-110), only the
  button. "Installs itself shortly." is gone: it was said for the day's wait.
- **SETTINGS-906** An Allow to read a game holds a build id and no kind, so it never outlives either. When
  another version of a plugin is installed, by any road (its link, a pin, a zip, "Update now", or by itself), an
  Allow is kept only for a build id that the version before and the new version both list, as the same kind (a
  program or an image). Every other Allow of that plugin is forgotten, and the game asks again the next time it
  is read: one for an id the version before did not list, one for an id the new version lists as another kind or
  not at all, and all of them when the version before can't be read. An Allow given while the install is
  still loading is not carried over either. A Never stays.
  What `reading-consents.json` keeps is unchanged. A plugin added over an installed one (its link, or a
  known plugin installed anew) keeps none, one pressed while it loads included (SETTINGS-126); its
  Allows are forgotten when it starts, so an add this PC refuses, or that fails to load, has cost them
  (SETTINGS-125, 128). Only an update costs no Allow when it is refused or fails to load. When the
  answers of an update can't be saved, the new version is not installed: the plugin says so, the version
  before stays, and its Allows stay as they were.
- **SETTINGS-95** When the index pins a newer version than an index install holds, its card
  says "Update to <version>" and the update installs only when the player confirms, with the
  permissions it adds (the difference between the pin's and the accepted ones, downloads and
  memory both) listed first, bound to that pin's sha256: another pin since asks again. An older or
  equal pin offers nothing. _(the maintainer, 2026-12-15, #36; review finding 1)_
- **SETTINGS-96** Removing an index install deletes its files, its record and its permissions, as
  for a URL install, and returns it to the Known plugins list while its preset stays hidden.
  _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-97** An Install that is refused or fails (no network, a wrong hash, a manifest that
  doesn't match, a plugin that doesn't load) shows the reason at the plugin ("couldn't fetch <the
  zip> (<the network's words>)" with no network) and leaves its folder and its record as they
  were. The files its earlier yes covered are forgotten when an install starts, as for a URL
  install (FILES-22). _(the maintainer, 2026-12-15, #36)_
- **SETTINGS-98** Known plugins and a plugin's update are offered only to a screen that may
  change plugins (PAIRING-17); any other screen sees the list without Install. _(PAIRING-16)_
- _SETTINGS-99 (replaced by PLUGINS-69 and PLUGINS-70: the release holds no plugin code and the
  bundle's folder leaves the loader's list; the maintainer, 2026-12-25 and 2026-12-28, #547)_
- _SETTINGS-100 (withdrawn: no build holds a bundled preset to move, and a PC that has copies in its
  data folder keeps them, PLUGINS-72; the maintainer, 2026-12-28, #547)_
- _SETTINGS-101 (not built) A running game that an uninstalled known plugin serves shows one
  offer, Install or Not now; Not now silences it for that game until Settings; no request is made
  before Install. (the maintainer, 2026-12-15, #36)_
- _SETTINGS-102 (not built) Remove asks whether to also delete the maps and pictures built for
  the plugin's games. (the maintainer, 2026-12-15, #36)_

### Design calls (the maintainer's to change: defaults picked from the ticket's own words)

1. **Offline fallback: none** (the ticket's proposal). No plugin ships bundled once SETTINGS-99
   is built.
2. **Updates of plugins added by URL: checked when Settings → Plugins opens or Check is tapped,
   not hourly** (the ticket's proposal). Not changed in this slice: today's hourly check stays
   (the tester's build already re-reads no URL on a timer, UPDATES-17) until the maintainer says.
3. **"Known plugins" sits under the installed ones, inside Settings → Plugins**, each a dark card
   with the plugin's name, its games and an Install button; Install opens the permissions in the
   card itself, with Install and Cancel. An index install's card shows "Update to <version>" in
   the same way. Why: SETTINGS-02 allows two levels at most, and the add-by-URL form is already
   at the foot of the section.
4. **Not now** (SETTINGS-101): per game until Settings, as proposed.

## Settings as pages (#546, the maintainer approved the mock-up on 2026-12-25)

The shell only: the list of pages, breadcrumbs, addresses, the pop-up and the look. What each
page holds is the ticket's later changes. Replaces SETTINGS-01 to 03 and the rule "Two levels,
no sub-pages" (`docs/game-skins.md`).

- **SETTINGS-155** Settings always wears Mabel's own look, whatever game is playing:
  charcoal, white and the app icon's red. The red is named once (`--brand-red`) and is the
  icon's. Nothing a game's theme sets (its colours, its heading font) reaches Settings or its
  popups.
- **SETTINGS-156** Settings is one column on every screen, the phone's layout: on a tablet the
  page is no wider than a phone's column. The cog stays on the right, apart from the centred
  tabs (SHELL-01 to 06, unchanged).
- **SETTINGS-157** Settings opens at a list of its pages, one row each, in four groups: This
  device (Spoilers, Chat AI, then the Keep the screen awake switch, SETTINGS-553), Your PC (Connection, Plugins, Share with another
  device, Updates whenever the PC answers, UPDATES-40), Help (Help, SETTINGS-846, How to read Mabel, Storage, Report a problem, About: SETTINGS-410, 820)
  and Danger zone (Factory reset, Uninstall Mabel). A row says a state or a count in a word beside the
  title (Connected, Offline, Awake, Limit needed, a number of plugins). A page is shown alone,
  under breadcrumbs: Settings, then the page's title. The step Settings returns to the list.
  There is no back button. The page the shell asks for (a stopped line's Details: Report a problem, REPORTS-25;
  a pause's link: Plugins, SETTINGS-115) opens at once, again on a second ask. Every control the
  sections held is on its page.
- **SETTINGS-158** Each page has its own address, `#settings/<page>`, and the list is
  `#settings`. Going to a page adds a history step, a reload or a link opens Settings at the page (a pairing link or an older link's hash is no Settings address and is left as it is), and
  leaving Settings takes the address off. The address is read against the closed list of pages:
  anything else (an unknown page, a path, markup) opens the list, and is never used to build a
  path or HTML; the exceptions are a plugin's own page under Plugins (SETTINGS-313) and
  Share's two, `#settings/share/add` and `#settings/share/help` (PAIRING-141, SETTINGS-846), and Help's question `#settings/help/set-up` (SETTINGS-901), from closed lists too. A page that is not there (Updates, before the PC has answered) opens the list and the
  address says so. Back and Forward follow the address: a Settings address opens Settings at
  that page, an empty one (a Settings address going to none: Back out of Settings) closes it, and any other
  (a pairing link's, which its own reader takes) leaves Settings, and the page it is on, as it is.
  The shell reads what the event says changed, never the address as another listener left it. Whatever promises a page ("Settings → Chat AI")
  opens that page, named from the closed list.
- **SETTINGS-159** Returning to the list by a breadcrumb step, or Back, returns to the same
  place in it: the list is scrolled as it was and the row that was opened has the focus.
- **SETTINGS-160** A popup is for one short question or answer. Tapping outside it or pressing
  Escape cancels the popup and nothing else: Settings stays open behind it. A popup is never opened over a popup: that is a bug, and fails loudly.
- **SETTINGS-161** A popup puts the focus on Cancel first, keeps Tab inside it (over every link, button and field in
  it) and gives the focus back to what opened it when it closes. The page
  behind it doesn't scroll while it is open.
- **SETTINGS-162** A popup says what goes and what stays before it asks, and is the only
  confirmation: its button does the thing, with no second question.
- **SETTINGS-163** A Settings button is words only (no icon; the exceptions are "Add a phone or
  tablet", the page's one lead action, and × to close or dismiss). Solid red is the next step
  (Update, Install); outlined is everything else; a red outline and a red word is Delete and
  Remove, always and only. Buttons that belong together on a page are the same width, stacked, on
  the right; in a popup they are side by side (SETTINGS-585).
- **SETTINGS-164** No page of Settings has a tooltip (`title`): a phone or tablet can't hover.
  What a tooltip said is said on the page.
- **SETTINGS-166** Lettering on Settings' shell (the breadcrumbs, the rows, the buttons, the
  popup) is 4.5:1 or better against what it sits on, and everything tapped is at least 44 px
  high and wide.
- **SETTINGS-165** A state is a mark and a word, never a colour alone: a row's state shows
  "●" and its word; a plugin that isn't installed shows "○" and its word.
- **SETTINGS-167** The list opens with a header card: what is playing ("Playing" and the game's
  title, or why nothing is, SETTINGS-896 to 900), how many devices are connected, and the page's one
  lead action, "Add a phone or tablet", solid red, which opens Share with another device.
- **SETTINGS-168** Under the header card, "Needs you" lists only what the app knows waits on the
  player now: a plugin update that wants a new permission ("Review the <plugin> update", "It wants
  to read something new"), and the plugin updates that are ready to install ("Install <n>
  updates"). An update that cannot be installed yet is never listed. Each item is one tap from its
  fix (the Plugins page) and has a dismiss (x, at least 44 px). Dismissing removes the item, and
  the amber dot on the row that leads there, on this device, after a reload too; it returns only
  for something new (another version, another set). With nothing waiting nothing is drawn: no
  heading, no empty box and no dot. Amber (`--waiting`) is used for nothing else.
- **SETTINGS-169** Each row of the list has an icon, its title and, at the right, its value and a
  chevron; the rows of a group share one card, and the Danger zone's card and heading are red.
- **SETTINGS-170** A row's value is the live state of what it opens: Connection says Connected,
  Connecting or Offline; Plugins the number installed; Share with another device the number of
  devices connected; Spoilers the level; Chat AI
  "Limit needed" when it needs one; Updates its state; About the version. A value that is not
  known is left out, never made up.
- **SETTINGS-171** The shell's cog has the icon's red border and a white gear while Settings is
  open, not gold: with a game playing too, whatever the game's skin makes its own active buttons.
  _(white gear: #818, 2026-12-27)_
- _SETTINGS-172 (not built: the next stages of #546) The rest of the approved mock-up (the number
  on the cog is SETTINGS-200 to 203): Tabs, Games, Permissions, Devices, Storage, Restart Mabel
  and Factory reset rows and their pages. Each waits on its own security review or ticket._

- **SETTINGS-173** Each program in a plugin's "May read" says how the game gets read, by the PC's
  own system (the daemon says it, not the program's name): on a Windows PC a program named `*.exe`
  ends "when you start it, and Mabel asks" (a game is found running there), and an emulator's
  game (an image build) ends "when it runs in an emulator", since Mabel
  can't launch it there; on any other PC everything ends "when you launch it through Mabel", a
  `.exe` run under Proton included. The words are not part of the permission's key, so nothing asks
  again. _(#741 item 1; the lead's review)_
- **SETTINGS-174** The question of SETTINGS-107 is the first thing on Settings → Plugins, above
  every plugin's card and not inside one, so the banner's link ("Settings → <plugin>") lands with
  the question and its Allow in view at once, on a phone (390 x 844) and an iPad (820 x 1180), with
  no scrolling and each button at least 44 px. On each press of the link the plugin's question is
  brought into view, also with Plugins already open and scrolled; opening a card, or the last
  question going (an answer on another device included), never scrolls the page by itself.
  _(#741 item 2; the lead's review)_
- **SETTINGS-176** No answer is taken for 600 ms after a question appears, moves (another above it
  goes) or pushes the cards down: its buttons are off for that moment, so a tap meant for something
  that was there a moment ago can't answer. _(the lead's review of #741, an Allow under a finger)_
- **SETTINGS-177** `plugins.json` (each plugin's Live and Maps switches) that is absent means every
  switch is on (first run). One that can't be read, is empty or truncated, or doesn't parse reads
  as every switch OFF: the daemon lets no plugin read a game or build a map, and no switch can be
  changed (the change is refused with the reason, and the file is never overwritten) until the file
  is fixed or removed. The cog's Plugins section says so in one sentence that names `plugins.json`
  (the same for both faults); the log carries the difference and the parser's words, never the
  file's contents. The daemon reads the file once for each pass over the
  games (and at each other use), so a fix by hand takes effect there at once and a pass never sees
  two versions of it. A launch wrapper already
  running reads it once, as it starts: one that started with a damaged file reads nothing for that
  whole session, one that started with a good file goes on if the file is damaged later, and a file
  fixed while it runs is picked up the next time the game starts.
  _(security review, the lead's decision, 2026-12-27; as SETTINGS-78)_
- **SETTINGS-175** After **Not now** on the first-time question, the game keeps one line on every
  screen: "<game> is running, but not read. Start it again to be asked.", the game's name as text (the daemon
  sends it as `waiting`, ids and names only), with no link: the question comes again the next time
  the game starts (SETTINGS-108). It goes when the game stops or is answered another way.
  _(#741 item 3)_

## Permissions: one status, one switch set, one write function (#546 part 4, daemon half)

Decided by the lead session on 2026-12-27, against the approved mock-up (`design/settings`,
`4-permissions.png`). These decisions bind; the numbers are the lead's answers to the field list.
The web page is a later step: this section is the daemon's half, the status every screen will use
and the one way a permission changes. (SETTINGS-250 to SETTINGS-290 are reserved for it; checked
free on every remote branch on 2026-12-27.)

- **1** A game's switches are per game: "Let Mabel read this game" (the main one), "Follow the
  game live", and one per folder offered. No separate maps switch: with every folder off, maps are
  paused. The store becomes per game. Moving today's settings over may only keep or reduce what
  is read, with a test per old state.
- **2** Level `paired` for all of it, as today. Raising it is the maintainer's to decide
  (`pairing.md` leaves it open), not this page's.
- **3** A switch never records an Allow. On an unanswered game, or one answered Never, turning
  the main switch on means "Asks first"; the real question comes at the next start.
- **4** `paired`, computed by one function in the daemon that every screen uses. What `anyone`
  sees stays exactly what it is today.
- **5 and 6** Remove permissions: afterwards the game is "Asks first", whatever it was. Its Allow,
  its Never, its block and its live switch all go. Folder blocks stay (a folder can serve
  several games). Maps, notes, pins and progress stay.
- **7** Damaged file: a banner, the games shown as Blocked, the switches not usable. No fifth word.
- **8** A damaged `plugins.json` reading as off is its own small change (another session); this
  work does not touch that file's reader.
- **9** No plugin-wide loss: Remove for one game does not touch its siblings. The plugin's grant is
  kept; this game is marked as needing its files agreed again; the next build for it asks.

### The keys: every permission store, today and as it becomes

The word "permission" spans five stores with three different keys. Read this before touching one.

| Store (file in the config folder) | Key | Holds | Written by | Fails as | Target |
|---|---|---|---|---|---|
| `reading-blocks.json` `games` | game id | games blocked from reading | the daemon (`ReadingBlocks.setGame`) | damaged or unreadable: every game blocked, no change possible; absent: none | **moves to `permissions.json`** (the main switch). The old list is read by the migration only, and by nothing once `permissions.json` exists |
| `reading-blocks.json` `folders` | the folder as the cog names it (`~/…`), shared by every game that uses it | folders map builds may not use | the daemon | as above | **stays**: it is the per-folder switch of every game offering that folder, so one switch can serve several games and the page says so |
| `reading-consents.json` | plugin + game + build ids | Allow or Never, with the builds it covers | the first-time prompt, Forget answer, plugin removal | damaged: nothing is read at all, an answer held in memory included (SETTINGS-290); absent: nothing answered | **stays** (an answer is not a switch: SETTINGS-258). Remove permissions clears a game's entries through the form that throws on a damaged file |
| `plugins.json` `off` | plugin id | "live" and "assets" off for a whole plugin | `PluginSettings` | absent or damaged: everything on (another session changes the damaged case) | **moves** to per game: live to the game's "Follow the game live"; assets to its folders (SETTINGS-267, 268). Read by the migration only; the old routes write the per-game store |
| `plugin-files.json` | plugin id | the files the player let the plugin read (FILES-07) | `FileGrants` | damaged: every build stops | **stays**, plugin-wide, never reduced for one game (SETTINGS-276) |
| `game-folders.json` | plugin + game | folders agreed or declined for a game | the found-folder routes | damaged: nothing offered | **stays**; Remove permissions forgets this game's own entries |
| `permissions.json` (new) | game id | per game `read` (main), `live`, `filesAgain`; and `held`: plugin-wide off switches whose plugin is not loaded yet | the one write function only | damaged or unreadable: every game Blocked, switches unusable | the per-game store |
| memory only | game id | Not now, the question's id, update pauses, Reading now | the consent desk, the readers | lost at restart; asks again | unchanged |
| compiled in (`NEVER_READ`) | program | programs never read | nobody | n/a | unchanged |

### Security design (`.claude/rules/security-design.md`)

Nothing here leaves the PC: no report, link, export, AI prompt or log line carries a permission.
A permission decides what Mabel reads, so each field and consent is listed.

| Field | Who controls it | Who receives it |
|---|---|---|
| A game's main, live and folder switches (`permissions.json`, `reading-blocks.json` `folders`) | the player, from a paired screen or the PC, by the id of a game a loaded plugin offers; a plugin never, and no request names a path | the daemon, each reader (given only the sources not refused), each map build |
| The status of a game, its switches and why (computed) | the daemon, from the files above | a paired screen only (`GET /api/permissions`); ids and the plugin's own titles as text, never a path, program name, process id or build id |
| `filesAgain` | the daemon, set by Remove permissions | the next build for that game, which asks |
| Remove permissions | the player, a paired screen or the PC | clears the game's answers, block, live switch and agreed folders; one log line (game id and what was cleared) |
| The reading record, the exact files, Never read | as today (SETTINGS-71, 72, 104) | as today: `GET /api/plugins` (`anyone`), unchanged and gaining no field |

Assumptions applied. A plugin is hostile: its titles are shown as text; it cannot call a route, and
it cannot make the daemon store text it chose (a switch is for a game id a loaded plugin offers, a
folder one the cog offers, nothing else is stored, at most 500 games). A stolen paired phone can
already answer a prompt and unblock a game; a switch on its own gives it no more (SETTINGS-258: a
switch never records an Allow, so nothing is read until a prompt the player sees is answered). The
level is `paired`, as decided (answer 2).

### Status: one function (`permissionStatus`)

A game's status is one of four words, from one pure function the daemon owns; no screen works it
out again. Its inputs: the game's main, live and folder switches, the answers kept for it (none,
Allow, Never, or both across builds), a pause, and whether a file it depends on is damaged.

| Status | When |
|---|---|
| Blocked | a file is damaged; or the main switch is off; or the answer is Never; or nothing is on (live off and every folder off) |
| Asks first | the main switch is on, no Allow is held, an update's pause waits, and something is on that could read once the player says yes |
| Allowed | main on, an Allow covers the game, live on, and every folder offered on |
| Partly allowed | main on and an Allow held, but live is off, or a folder is off, or the Allow covers only some builds |

Rows of the field list's matrix: no block, Allow, live off (row 3) is Partly allowed, or Blocked when
no folder is on; block, Allow, live on (row 7) is Blocked; block, anything, live off (row 9) is
Blocked. "Allowed" is never the word while the live switch is off or a block stands.

### Criteria

Plain lines are not yet held by a test; each becomes bold in the commit that adds its test.

- SETTINGS-250 A game has three kinds of switch, and only these: "Let Mabel read this game"
  (the main), "Follow the game live", and one for each folder the game's maps may be built from.
  There is no maps switch: with every folder off, maps are paused.
- SETTINGS-251 The main switch off is Blocked: no reader is given the game, no state is taken, no
  map is built. Every switch off is Blocked too, however the last one was turned off.
- **SETTINGS-252** One pure function (`permissionStatus`) computes a game's status and what each of its
  switches shows and can do, from the stores; every screen asks it, none repeats its rules.
- **SETTINGS-253** "Allowed" is never the status while the live switch is off, a block stands, or any
  folder offered is off; those are Partly allowed, or Blocked when nothing is on.
- **SETTINGS-254** The first tests of the function are rows 3, 7 and 9 of the matrix: Allow with live
  off is not Allowed; a block with an Allow is Blocked; a block with live off is Blocked.
- **SETTINGS-255** Partly allowed: main on and an Allow held, with live off, or a folder off, or an
  Allow that covers only some of the game's builds. A Windows program (a program build named
  `*.exe`, WINGAME-12) that no answer holds yet is not one of the builds counted (SETTINGS-610): an
  update that only adds one leaves an Allowed game Allowed, since there is nothing to press until it
  is started. One that has an answer of its own is counted like any build.
- **SETTINGS-256** Asks first: main on and no Allow held, or an update pause; with at least one switch
  that could read once the player says yes. A game answered Never reads nothing and is Blocked.
- **SETTINGS-257** What `anyone` sees is unchanged: `GET /api/plugins` gains no field but one,
  `chosen` (PLUGINS-95), a single word (`coming`, `failed` or none) for the front page's plugin line,
  worked out on the PC and never an id or a plugin's or a failure's words: a device that isn't paired
  has no use for which plugins somebody chose. A game's `blocked` keeps its meaning (blocked, or a
  file that can't be used), and no route level moves. The status is only on a `paired` route.
- **SETTINGS-258** A switch never records an Allow. Nothing a switch does writes to the answers kept,
  except the removals SETTINGS-259 and SETTINGS-272 name.
- **SETTINGS-259** Turning the main switch on for a game answered Never forgets that Never and no more:
  the game is Asks first and the first-time question comes at its next start. A game with no
  answer is Asks first, the question comes at the next start. A game with an Allow is Allowed again.
- **SETTINGS-260** Every change of a permission goes through one write function: it writes, reads the
  file back, and only when the read-back is what was asked refreshes the consent desk and pushes
  the sources to the readers (`onLiveSources`).
- **SETTINGS-261** A write that did not hold (the disk refused, the read-back differs) returns its
  reason, refreshes nothing and pushes nothing, so no screen is told something that isn't so.
- **SETTINGS-262** A folder's block or allow goes through the same function, with the same refresh
  and push after a write that held.
- **SETTINGS-263** The write function refuses, changing nothing and saying why, when a file it must
  read is damaged or unreadable (the form that throws, never one that changes memory only).
- **SETTINGS-264** The per-game store is `permissions.json`, keyed by game id, at most 500 games, each
  `read`, `live` (both default on) and `filesAgain` (default off); a game with no record has the
  defaults. Written whole, by a temporary file and a rename, only by the write function.
- **SETTINGS-265** While `permissions.json`, `reading-blocks.json` or `reading-consents.json` is
  damaged or can't be read: every game's status is Blocked, every switch reads as unusable, no
  switch and no Remove can be used, and the status says why in fixed words for the banner (the
  path and the parser's text go to the log only). An absent file is the first run, not damage.
- **SETTINGS-266** The migration only keeps or reduces what is read; it is idempotent (a second run
  changes nothing), never deletes, edits or renames an old file (only the write function adds reductions
  to them, SETTINGS-295), and runs from the old files until
  `permissions.json` has been written; the old files stay readable.
- **SETTINGS-267** Migration of a plugin's "Read the live game" off: each game of that plugin has its
  live switch off; on or absent: each has it on.
- **SETTINGS-268** Migration of a plugin's maps switch off: each of its games has every folder the cog
  offers it blocked; on or absent: no folder is blocked by it.
- **SETTINGS-269** Migration of a game on the old block list: its main switch is off; a game not on it:
  on. A blocked game no plugin offers now stays blocked, so a plugin added later finds it so.
- **SETTINGS-270** A plugin's old switch off whose plugin isn't loaded at the time is kept as held, and
  applied to each of its games as soon as it loads; until then its games' live reading and map
  builds stay off.
- **SETTINGS-271** An old file that is damaged when the migration would read it is not migrated: the
  games are Blocked (SETTINGS-265) until it is fixed; nothing is guessed from it.
- **SETTINGS-272** Remove permissions for a game: afterwards its status is Asks first, from any state.
  It forgets the game's Allow, Never, block, live switch (back to on), the folders agreed for it,
  and a pending Not now or pause. It also ends the plugin's old live hold (SETTINGS-298), whatever
  the live switch was, so the game asks first now and after a restart, with or without maps; the
  plugin's other games stay off, as when one game is switched live on. Its read-back checks the
  hold too.
- **SETTINGS-273** Remove permissions keeps folder blocks, the game's maps, the player's notes, pins and
  progress, and the plugin's file grant. The pop-up says so (the page's).
- **SETTINGS-274** Pressing Remove permissions again, or on a game with nothing to forget, is not an
  error.
- **SETTINGS-275** Remove permissions on a damaged file refuses loudly, changes nothing and says why:
  it never answers done while the file still holds the Allow.
- **SETTINGS-276** Remove for one game touches none of its sibling games and none of the plugin's
  grant; it marks the game as needing its files agreed again, and the next build for that game
  asks the files question (REVIEW_FIRST) until the player answers it.
- **SETTINGS-277** A game that Asks first has nothing built for it by itself (no launch build, no
  build as you play); the player's own press on Build still works, with its files question.
- **SETTINGS-278** The routes the page needs are all `paired` and in the route-levels table. Each takes
  the id of a game a loaded plugin offers, never a path or a plugin id; an unknown game id answers
  404 and nothing is written.
- **SETTINGS-279** Every body is read once with zod at the boundary; a body that fails answers 400, a
  game id past 200 characters is refused, and a folder not offered to the game is refused.
- **SETTINGS-280** A change logs one line to the PC's journal: the game id and the switch or
  "removed", and nothing else (no path, no program, no plugin text).
- **SETTINGS-281** The old routes `feature`, `block-game` and `block-folder` go through the same
  write function and keep their levels; `consent-forget` stays as it is, since an answer is not a
  switch (SETTINGS-258). They go when no page that calls them can still be open (open question 4).
  A build started by the PC itself needs a status that reads (SETTINGS-277); with no consent desk
  nothing is built by itself unless a test control says so (SETTINGS-288).
- SETTINGS-282 Reading now, the exact files and folders, and Never read are untouched by this
  work and stay as `GET /api/plugins` gives them; the prompt's path appears in no payload of the
  new routes.
- **SETTINGS-283** The status payload carries ids, the game's and plugin's own titles as text, statuses
  and switch states; no path, program name, process id, build id or answer's builds.

### Review round: what the first review found, and the lead's answers (2026-12-27)

- **SETTINGS-284** Remove permissions does all of its steps or none: it copies the three files it
  touches first (the answers, the agreed folders, the store), and a step that fails puts them all
  back. A step that fails (the answers file, the record of agreed folders, the store's write, a read-back that
  differs) leaves every file as it was and refreshes and pushes nothing (SETTINGS-261). Tested
  for each failing step. What the desk shows of the answers forgotten (the "you chose Never" line,
  a Not now) is withdrawn only once the change has held, never before: a Remove that failed leaves
  the question where it was. An exception in the middle of a change rolls back the same way before it
  goes on, and the rollback tries every file, writes only those whose bytes differ, and names (by
  file name, no path) any it could not put back.
- **SETTINGS-285** Every way of changing a permission (main switch, live, one folder, a folder by name,
  the old plugin-wide live and maps switches, Remove) first asks the same question: can every file
  a switch depends on be used (`permissions.json`, `reading-blocks.json`, `reading-consents.json`,
  the record of agreed folders)? If not it returns the reason and writes nothing (SETTINGS-265).
  Tested for each entry point with a damaged answers file and with a damaged `permissions.json`.
- **SETTINGS-286** The move of a plugin's old maps switch off only keeps or reduces what is built.
  Its hold on the plugin's maps stands (no map is built for it) and every pass blocks each folder
  its games offer that isn't blocked yet, so a folder offered later is blocked at the next pass
  and no map is built that the old switch refused. The hold ends only when the player switches a
  folder on for one of the plugin's games: that choice ends it, and every other folder its games
  offer stays blocked. Folders shared with other plugins' games are blocked too (a reduction).
  Switching a folder on, by the page or by the old `block-folder` route, ends the hold of every
  plugin whose games offer that folder, not only the game's own, and blocks each such plugin's other
  folders; the folder is then still on at the next pass. Ending the plugin's hold does not free its
  other games: each game of the plugin that doesn't offer the chosen folder is held by its own
  "build no maps" hold (SETTINGS-670) before the plugin's is dropped, so after an upgrade with
  maps off, switching on one game's folder leaves the plugin's other games with no maps built.
- **SETTINGS-287** An old plugin-wide route touches only what the same old switch could have
  changed: maps on unblocks only folders no other plugin's game offers (and maps off also stands
  as a hold, SETTINGS-286); live on turns the games on only when every game of the plugin is off,
  which is the state the old off leaves, and is refused when the player set some games by
  themselves (a mixed state), so a game the player turned off by itself stays off.
- **SETTINGS-288** A daemon that has no consent desk is not allowed to build anything by itself: a
  missing desk is a refusal, not a yes (fail closed). A bare test control opts out through an
  explicit test-only option, never by leaving the desk out.
- **SETTINGS-289** Every write path is tested for a store that reads back as not what was asked
  (`setRead`, `setLive`, `setFolder`, `setFolderNamed`, `setPluginLive`, `setPluginMaps`, `remove`):
  each returns "not kept" and tells nobody. The answers are read back too: a Remove whose answers
  are still listed, or a main switch turned on with a Never still listed, is not kept. The route's 500 logs a fixed line, never the error's
  own text (it can hold a path).
- **SETTINGS-290** With `reading-consents.json` damaged or unreadable, no game is read at all: the
  desk's decision is Blocked for every game, answers given only in memory included, and a launch
  wrapper already running is refused at its next message and its next poll, within a second. When
  the file can be used again what it says holds; an answer that was given only in memory is gone
  and the game asks again.
- **SETTINGS-291** A folder switch belongs to every game that offers the folder. The payload says which
  (`sharedWith`: the ids and titles of the other games), so the page names them on the switch
  before it is pressed.
- **SETTINGS-292** Answering the files question for a game after Remove clears the "agree again"
  mark of that game only: `POST /api/plugins/files` takes the game's id beside the plugin's, and a
  game that plugin doesn't offer is refused. An answer with no game clears no game's mark. A
  sibling marked by its own Remove asks at its own next build. The question is worded for the
  game it is asked for ("Review the files this plugin reads for <title> again"), the title as
  text. For the web step (#546 finding 22): the page of today (`usePlugins.ts`) sends no game id
  with its files answer, so it clears no game's mark and a game that Remove marked asks again at
  every build. The new page must send the id of the game the question was asked for, and its
  test must show the mark gone for that game and kept for its sibling.
- **SETTINGS-293** The old routes (`feature`, `block-game`, `block-folder`) go one release after the
  Permissions page ships, and go through the one write function until then. (Held for the second
  half: the old routes' test. The first half is the lead's decision, to be done by a ticket when
  the page ships.)
- **SETTINGS-294** Turning the main switch on forgets Nevers and leaves Allows (SETTINGS-259), held by
  a test over a game with both.
- **SETTINGS-295** A player who goes back to an older Mabel (the updater keeps one) is not given a
  permission back that a newer one took away: nothing blocked, removed or switched off since the
  move is read as allowed by the older version. Held by the choice recorded under "Going back to an
  older version" below, and its test.

### Round 1 of the review of the daemon half (the lead, 2026-12-27; ids 296 to 309 and 329 to 340)

What the page says is what the daemon does: a question the page answers is asked once, in one
place, and every reader and builder is given that one answer.

- **SETTINGS-296** Whether a game is Blocked is asked in one place and given to everyone who reads
  or builds. A live reader (the daemon's ingest of any source, the launch wrapper's gate at its
  start and at each poll, `bridge:reading`) is refused while the game's main switch is off, its
  live switch is off, its plugin's old live switch is held off, or any file it depends on can't be
  used, the folders record (`game-folders.json`) included, so the page and the reader say the
  same with it damaged. A builder (the Build route, a launch build, `mabel extract-assets`) is refused whenever
  the game's status is Blocked, whoever pressed it; a game that Asks first is still built on the
  player's own press (SETTINGS-277). A launch wrapper has no desk and reads the answers file
  itself, so a damaged one stops it too (SETTINGS-290).

- **SETTINGS-367** Every file the Permissions page reads to say Blocked is a file the live reader
  reads, and the other way round: a test lists the files each one opens and fails when they
  differ, and each one damaged in turn gives the page and the reader the same answer. The reader
  asks at every poll, so its question is cheap (it asks the held agreed-folders record, never a
  new look-up of the game folders, so the journal doesn't refill) and fails closed (a question that
  throws is a refusal). A game no plugin offers and a build ask the same question as the gate.

- **SETTINGS-297** A folder is one switch under every name it is reached by: a link beside the
  folder it leads to is the same folder (SETTINGS-76). The page's switch and every write's read-back
  compare real paths, as a build does, so the page never says on where the build is refused;
  switching a folder on clears every name it is blocked by. A folder switched off by a link's name is
  saved under its real path too, as an agreed folder is (GAMEDIR-44), so it stays off when the link
  is removed or moved to another folder; Settings still lists it once, by the name that was pressed.
  Each time the plugins are loaded, the folder a saved link leads to then is saved too: one switched off
  before that was so gets its real path, and a link moved since adds the new place beside the old one.

- **SETTINGS-298** A plugin's old "Read the live game" switch off stands as a hold, as its maps
  switch does (SETTINGS-286): each loaded game of the plugin has its live switch written off, and
  a game a later version adds is off too, so no game is on while the old page says Off. The hold
  ends when the player switches one of its games on (every other game of the plugin stays off) or the
  old route turns the plugin on; after the first, the old page shows a mixed state and refuses to
  turn the plugin on as a whole (SETTINGS-287). The old plugin-wide off also stands as a hold.
- **SETTINGS-303** The store's text is checked against its own schema before it replaces the file,
  so a write that would not read back is refused with the store as it was, never renamed in and left
  damaged across restarts. A key of the old `plugins.json` that is no plugin id (a hand-made one) is
  left out of the migration and of what an older Mabel's change brings in, and the journal says
  once how many were left out, without their text.
- **SETTINGS-353** Agreeing a plugin's files again goes through the same commit as every other
  change: the games it covers are all written or none (a failure puts back what was written), the
  readers are told once, and the journal holds one line naming the games.
- **SETTINGS-352** Only the daemon moves the old plugin-wide switches to each game and writes the
  store at start: the launch wrapper's control and a command's (`extract-assets`) read the store
  and write none of it, so two processes never write it at once.
- **SETTINGS-351** A damaged record of agreed folders (`game-folders.json`) is a damaged file like
  the others (SETTINGS-263): the page names it, every game reads Blocked, and no switch is shown
  as usable, since every change is refused while it lasts.
- **SETTINGS-299** The journal holds one line per change that held (SETTINGS-280), whichever route
  made it: Remove writes one line, not one for the answers and one for the rest; a change that was
  rolled back writes none; and a change through an old route names the game ids it moved (the
  plugin-wide switches, each game of the plugin; a folder by name, the games whose maps may be built
  from it), never the plugin's id or a folder's path.

### Going back to an older version (SETTINGS-295)

The updater keeps the build before (`update\previous`) and puts a build that didn't start back
(`docs/specs/updates.md`, UPDATES-16, 21), so an older Mabel can start on this config folder.
It reads the old files, never `permissions.json`. Chosen, the smaller sound option: the write
function mirrors the reductions the old files can say into them, and only adds, never widens:

- a game's main switch turned off adds the game to `reading-blocks.json` `games`;
- a game's live switch turned off, or the old plugin-wide live switch turned off, adds `live` to
  its plugin's `off` in `plugins.json` (the older version has no per-game live switch, so it
  follows no game of that plugin live: more reduced there, never less); the old plugin-wide maps
  switch turned off adds `assets`;
- folder blocks already live in the old file, and Remove only forgets answers in the shared
  answers file, so an older version sees both as they are.

**Coming back.** The old files are not read by anything once `permissions.json` exists, which would
lose what the player blocked or switched off while the older version ran. So `permissions.json`
keeps, under `legacy`, what the old files held at our last write (the first write takes them as
they are, and every change of the write function takes them again once its mirror is written). At
each start, before anything else is moved, a game the old block list holds that the record did not
is turned off, and a plugin switch the old `plugins.json` holds off that the record did not is held
as the old switches are (SETTINGS-267, 268, 270); then the old files become the record. Only
reductions made since are applied, never a plain union: a game the player unblocked since, which the
mirror still holds, is not blocked again. Old files that are damaged, or a store with no record,
move nothing.

A `plugins.json` that is damaged is left exactly as it is, and the change still holds: an older
version reads it as everything off (SETTINGS-177), already as reduced as it can be, and writing one
entry over it would turn every other plugin on there. Only a file that is absent is written, with the
one entry.

Turning something back on never removes a mirrored entry: an older version stays at least as
reduced as it was. The mirror is written once the store file exists and has been written for this
change, and before the read-back is judged; if it can't be written, or the read-back differs,
every file is put back as it was and the change is refused (SETTINGS-261, 284). The migration
itself still never edits an old file (SETTINGS-266): only the write function adds to them, and
only after `permissions.json` exists, so the migration never reads its own mirror.

### Open questions (the lead's), now answered

1. **A damaged answers file.** Answered (2026-12-27): the page says Blocked, so nothing is read,
   an answer in memory included (SETTINGS-290).
2. **Folder switches are shared.** Answered: a switch belongs to every game that offers the folder,
   and the page names the others before it is pressed (SETTINGS-291).
3. **Files question after Remove.** Answered: it clears the mark of that game only (SETTINGS-292).
4. **When the old routes go.** Answered: one release after the page ships (SETTINGS-293).
5. **A Never with some builds Allowed.** Answered: turning the main switch on forgets only the
   Nevers; the Allows stay (SETTINGS-294).

## The number on the cog (#546, the home page's last piece)

The list's header card, "Needs you", its dots, the grouped rows and their values are
SETTINGS-167 to 170, built with the shell. The one thing the ticket asks of the home that was
missing is the number on the cog.

- **SETTINGS-200** The shell's cog carries a number: how many items "Needs you" lists now
  (SETTINGS-168), on every page of the app and not only in Settings, from what the PC says about
  its plugins. With nothing waiting there is no number and no badge, not a 0.
- **SETTINGS-201** The number is a word, never a colour alone: the cog is named "Settings, <n>
  waiting on you" to a screen reader, the badge is amber (`--waiting`, SETTINGS-168) with dark
  lettering, and the cog stays 44 px high and wide (SETTINGS-166). The number hangs off the gear's top
  corner, outside the cog's box, so the gear shows whole and its middle is never covered.
- **SETTINGS-202** The number and the list are one count: dismissing an item on the list lowers
  the cog's number at once, on the same screen.
- **SETTINGS-203** A dismissed item stays out of the number after a reload, and comes back only
  for something new (another version, another set), as in SETTINGS-168.
- **SETTINGS-204** The number is shown only where the page may change things (PAIRING-16: the PC,
  or a paired device), as "waiting on you" is untrue on a page that may not act, such as a
  visitor's phone that is not paired: there is no number, no badge and no "waiting" in the cog's
  name, and the plugins are not read for it (they are read for the bar, NOTICE-10).
- **SETTINGS-300** The home page is titled once, in the mock-up's words: one heading (an h1),
  "Mabel settings", and no second "Settings" under it. Breadcrumbs appear only on a page
  opened from the list (Settings, then the page's title); the home has none.
- **SETTINGS-301** The green dot in the header card ("Playing <game>") is a circle whatever the
  game's name does: with a name long enough for two lines it keeps its width equal to its height.
- **SETTINGS-896** With no game running the header card says so and what to do: "No game running",
  "Start a game and it’ll appear here.", an outlined button "How to set up a game" that opens Help
  in the app, at that question (SETTINGS-901), then "Add a phone or tablet", and the devices line under the buttons. The two buttons
  stand side by side where both fit and one under the other on a phone. The words are announced to a
  screen reader when they change (`role="status"`). With a game playing the card is as SETTINGS-167
  says. _(the maintainer, 2026-12-31: "What makes more sense is rolling it into the display where we
  show what game is currently playing & if no game is playing, we say that along with a hint/message
  to the help to set it up"; the drawing: "mock up looks good")_
- **SETTINGS-914** Where the PC says it isn't Windows, the card's second line with no game running is "On Linux, start
  your game through Mabel and it’ll appear here." (SHELL-83's reason); on Windows, and until the PC has
  said, it is SETTINGS-896's. _(#1618)_
- **SETTINGS-897** The card never says "No game running" when that isn't known or isn't so. While the
  page is still waiting for its first answer it says "Connecting…"; when the PC can't be reached,
  "Can’t reach your PC" and "Trying again…"; when this page can't read the PC's Mabel (SHELL-20),
  "Can’t read your PC"; when a game was allowed and its first data is on its way (FIRSTRUN-22),
  "Waiting for <game>…"; and when a game runs that isn't being read (started without Mabel, blocked,
  waiting for an answer, an unsupported version), "A game is running, but Mabel isn’t reading it", with the
  reason in the strip above. One whose plugin stopped before anything was read has the title and words of its
  page (REPORTS-60). Those last two have "What to try", which opens Help at
  "My game doesn’t show up" (SETTINGS-901), or, for a game started without Mabel, "How to set up a
  game". A game that was allowed and has sent nothing for 30 seconds
  (FIRSTRUN-22) is one that isn't being read. _(the maintainer, 2026-12-31, "mock up looks good"; the cases
  agreed the same day)_
- **SETTINGS-898** A dropped link changes nothing on the card for 5 seconds (SHELL-26), the number of
  devices included; after that, and before the first answer, the number isn't known and isn't said.
  The 5 seconds are the shell's: Settings opened while the link is down says what it would have said
  open all along, and a game being played stays named.
- **SETTINGS-899** While Settings is open the no-game strip above it doesn't say what the card does. On
  the front page it is empty; on the pages under it, it says only that the PC can't be reached and
  that no plugin is installed or could be (PLUGINS-94, 95). The strips about something else (a game that isn't read, a question, a
  stopped plugin, a page to reload) stay on every page. _(the maintainer, 2026-12-31: "I also think we
  need a rethink for this toast notification, its not that useful as we are stuck on the settings page
  anyway")_
- **SETTINGS-900** With no plugin installed the card says that instead of "No game running", since no
  game would appear: "No game plugins", why ("Mabel needs one to read a game." or "They couldn’t be
  installed.") and "Open Plugins", which opens Settings → Plugins; while the chosen ones are on their
  way, "No game plugins yet" and "They’re on their way.", with no such button. Until the PC has said
  which plugins it has the card says "Checking for a game…", and when it can't be read "Can’t tell if a
  game is running", "Your PC didn’t say which plugins it has. Trying again…": neither says anything of
  a plugin or that no game runs. What is known of a running game is said all the same.
- **SETTINGS-302** "Needs you" follows the cog's number (SETTINGS-202, 204): where the page may
  not change things (a visitor's phone that is not paired, or a page the PC has not answered
  yet) the list shows no items, no amber dot on a row and no "Needs you" wording.

## Settings → Plugins as pages (#546, part 7a)

The Plugins page is a list; each plugin has its own page. The update screens wait for #547: what
an update shows and does today is shown unchanged. Every function the old Plugins section held is
still reachable (the table in the commit that built this).

- **SETTINGS-310** Plugins lists the installed plugins, one row each: its name, its author ("Author
  not given" where its manifest names none, never a blank), its version and its state as a mark and
  a word. Tapping a row opens that plugin's page. The page says how many are installed.
- **SETTINGS-311** Under "Not installed" Plugins lists the known plugins with no copy here, one row
  each (name, version, the games it adds). Tapping one opens its page, where Install is the one
  solid red button. Nothing is fetched until Install is pressed and the player has seen what it may
  read (SETTINGS-90).
- **SETTINGS-312** A plugin's state is one of these words after a mark, the first that holds: "Update
  wants a new permission" (waiting on you, the only amber), "Update ready", "Needs an update", "Not
  tested with this version", "Not checked" (its last update check failed; SETTINGS-907), "Built in", "Up to date". A plain zip,
  which gets no update checks, says "No updates: added from a zip" and never "Up to date". A plugin from Mabel's own list is
  checked and updated too, so it never says that.
- **SETTINGS-313** Each plugin page has its own address, `#settings/plugins/<id>`, and its
  credits `#settings/plugins/<id>/credits`. The id is matched against the plugins the PC lists and
  is never used to build a path or HTML: an id the PC doesn't list opens the Plugins list. Breadcrumbs
  read Settings, Plugins, the plugin's name (then Credits). Back from a plugin returns to the same
  place in the list.
- **SETTINGS-314** An installed plugin's page says its version, where it was added from, who made
  it, its games (one row each, a link to that game's permissions: SETTINGS-591), what
  it may read (the plugin's "May read" lines) and a Credits row. The address it was added from
  (which may carry a token) is shown only on a screen that may change plugins; any other screen
  says "Added by link".
- **SETTINGS-315** The Credits row opens that plugin's credits directly: its author, its credits
  with their hosts, and its third-party notices.
- **SETTINGS-316** The page keeps what the old card did that is the plugin's own, unchanged: the update
  and its review ("Allow and update" with what it wants), the core's newer pin, "Update automatically",
  and Hide for a built-in plugin ("Go back to <version>" went with the rollback: PLUGINS-09). The switches (read the live game, build
  maps), the games' folders, builds and notes are no longer on it: a permission is changed on the
  game's permissions page and a build on the game's page (SETTINGS-590 to 594). _(changed in #895)_
- **SETTINGS-317** Remove plugin is the red-outline button, and opens a popup saying what goes (the
  plugin and its switches) and what stays (your games and their maps already built) before it asks;
  its button does the removing, with no second question. A plugin that can't be removed offers none.
- **SETTINGS-318** Install of a known plugin asks first, on its page, in the core's words (what the
  pinned release may read and the files it reads); Install is solid red and Cancel outlined; a
  refusal is shown at the plugin.
- **SETTINGS-319** The first thing on the Plugins list is still the first-time question of
  SETTINGS-107 (SETTINGS-174 holds); under the lists come what the player
  blocked, the answers with Forget, presets hidden, plugins not loaded and Add a
  plugin from a link, each as before.
- **SETTINGS-320** On the Plugins pages every button is words only and solid red, outlined or red
  outlined as SETTINGS-163 says, no element has a `title`, and what is tapped is 44 px high at least.
- **SETTINGS-321** The Plugins list and a plugin's page, drawn in the real built CSS at 390 and 820
  px wide, are one column with breadcrumbs, no tooltip and 44 px targets
  (`tools/ui-check-settings-plugins.mjs`; run on the PC or the Thinkpad).
- **SETTINGS-322** The plugin of the game being played comes first in the installed list (the rest
  by name) and its row carries a mark and the word "Playing" beside its state (SETTINGS-05 held
  on the list); its page says "Playing" too.
- **SETTINGS-893** On a phone (600 px wide or less) a plugin's "Playing" mark and its state stand under
  its name and version, never beside them, so the name has the row's width; and a plugin says
  "Playing" only while its game runs, never for the last game played. _(the maintainer, 2026-12-31, on
  their phone: "the playing badge is breaking the layout"; "Ryandev · 0.4.0" stood in a column two
  letters wide, and the mark was on with no game running)_
- **SETTINGS-894** "What you told Mabel to read" is a card of rows like the plugins above it: the game's
  name, its plugin and the answer under it, and a Forget answer button at the end; a plugin named as
  its game is said once. _(the maintainer, 2026-12-31: "look at the lack of indent on this card")_
- **SETTINGS-895** The button that takes a plugin's address reads "Add". With nothing typed or scanned it
  is off and drawn greyed. It fetches the plugin's details and shows what it may read; nothing is
  installed before Install. _(the maintainer, 2026-12-31: "that button should be greyed out until the
  text field is populated & rename the button"; it read "Look up")_
- **SETTINGS-323** Opening Plugins from Settings' list, while a game is played or not, shows the list
  of plugins: the plugin of the game being played comes first and is marked (SETTINGS-322), and
  nothing opens by itself, so a tap from the front page never lands on one plugin's page (#895; it
  did, once, as the front page's row opened the playing game's plugin). An address that names a
  plugin, or a pause's link (SETTINGS-115, 324), opens that page as before.
- **SETTINGS-324** A pause's link (SETTINGS-115) opens that plugin's own page,
  `#settings/plugins/<id>`, from anywhere: from the Settings list, from another Settings page,
  from the Plugins list, from another plugin's page or its credits, with the plugin list still
  loading, and again on a second tap after the player has gone elsewhere. The question
  (SETTINGS-174) stays at the top of that page and is scrolled into view.
- **SETTINGS-325** Plugins goes back to the list when the PC stops listing a plugin whose page is
  open (removed here or elsewhere, or a built-in one hidden), in place of that page's address; a
  Remove the PC refuses leaves the page where it is, with the PC's reason shown at the top.
- **SETTINGS-326** A plugin that isn't installed says so on its page as a mark and the word "Not
  installed", like an installed plugin's state (SETTINGS-312), never as the word alone.
- **SETTINGS-327** The camera button beside Add in "Add a plugin from a link" is the words
  "Scan a QR code" with no icon and no `title` (SETTINGS-320). It appears nowhere else: that
  field is its only caller, and it is on the Plugins list.
- **SETTINGS-328** One change at a time on a plugin's page (the old card's rule): while an update,
  the core's newer pin, Update automatically or Remove is being sent, those buttons and Remove
  plugin are all off, so a double tap can't send two and a Remove can't overtake an update.
- **SETTINGS-360** The address a plugin was added by link from can carry a private token, so the
  PC sends it, and any text made from it (a failed update check's reason), only to the PC's own
  browser and to paired devices. To any other device `GET /api/plugins` says the plugin was added
  by link (`installed` is there, its `url` empty) and that its last check failed (a fixed
  sentence, not the reason), and the page reads "Added by link" (SETTINGS-314). No other route or
  live message that anyone may read carries an installed plugin's address or check error.

## Needs you, the page (#546, part 7b)

- **SETTINGS-341** "Needs you" is a page of Settings with its own address, `#settings/needs`, and
  breadcrumbs "Settings" then "Needs you". It is not a row of the home list: the home list's
  "Needs you" box ends in a link to it, "Everything that needs you".
- **SETTINGS-342** The page lists only what the app knows waits on the player now, from what the PC
  and the shell already say: a plugin update that wants a new permission, the plugin updates that
  are ready, a first-time read question the PC asks and this screen may answer, Mabel's own
  update that is ready, needs a yes or didn't install (the tester's build), and a game whose last
  map build failed. Nothing is made up: with no such data there is no row.
- **SETTINGS-343** Never listed: a game blocked on purpose (its failed build included), an update
  that cannot be installed yet or installs itself, Mabel's own update still being fetched, and
  Hint chat not being set up.
- **SETTINGS-344** Each row says what waits (title and a line of why), its state as a mark and a
  word ("●" and "Waiting on you", the dot amber), and has ONE solid red button, the next step,
  worded for what it does ("Review", "Install", "Answer", "Try again"), which opens the page that
  fixes it: for a failed build, the game's own page (SETTINGS-374), where its Build is. Its words are the button's only content, and no row has a tooltip.
- **SETTINGS-345** Each row has a "Dismiss" button: outlined, words only, at least 44 px, beside
  the next step and the same width. Dismissing removes the row from the page, the home list, the
  dots and the count at once, on this device, after a reload too, and changes nothing else.
- **SETTINGS-346** A dismissal names the thing, not the kind: it returns for another version, another
  set of updates, another question the PC asks (each has its own id) and for another failed
  build; the same thing stays dismissed.
- **SETTINGS-347** One hook, `useNeedsYou(inputs)`, makes the list: the rows not dismissed and their
  count. The home list and the page read it, a second reader (the cog's number) gets the same
  answer, and a dismissal in one reader reaches the others on the same device at once.
- **SETTINGS-348** With nothing waiting the page says "Nothing needs you." and draws no rows, no
  number and no dot.
- **SETTINGS-349** A home row that leads to a row of the list (Plugins, Updates) wears the amber dot
  and the word "Needs you" while that row is not dismissed.
- **SETTINGS-350** On a phone (390 px) and an iPad the page is one column, every tap is at least 44 px,
  the breadcrumbs are there and nothing has a `title`: `tools/ui-check-settings-needs-you.mjs`.

## Settings: every choice shown, one tapped (#833)

**Decided (the maintainer, 2026-12-27):** "the spoiler level selection, when we have an enum/radio
form, lets use multiple choices with a single selection style, not a dropdown, we have lots of
space, lets use it". It changes the 2026-12-16 "dropdown" decision for Settings (SPOILERS-01). The
rule: one choice out of a short, fixed list shows every choice at once, one marked, each with its
line of explanation where it has one. No dropdown (`docs/game-skins.md`, UI checklist). The Map's
floors and places stay tabs, a dropdown only where they don't fit (the maintainer, 2026-12-25).

- **SETTINGS-354** Settings → Spoilers "How much to show" and Settings → Chat AI "Which AI do
  you use?" are rows, one per choice, drawn by ONE shared component (`ChoiceRows`) that the first-open
  spoiler question uses too. On a Settings page the rows wear Settings' own look, not the pop-up's.
- **SETTINGS-355** A tap anywhere on a row picks it at once, with no Save. Rows are at least 44 px
  high, in one column, and neither clip nor scroll sideways at 360 px.
- **SETTINGS-356** The rows are real radio buttons: the group is named (a fieldset and its legend),
  the arrow keys move the choice (Up and Down stop at the ends, never round to the other one), Enter chooses the row in focus (a browser gives it no meaning on a
  radio button, and Steam's layouts send it for A, STEAMENTRY-03), a screen reader hears the name and its line, and the choice is
  marked by more than colour (a tick and a heavier name beside the outline).
- **SETTINGS-357** Changing the type of AI key does what the dropdown did (`switchKind`: the new
  type's address and model, the device's limits kept, the old type's key never carried over).
  An arrow key picks every row it passes, so each type's own typed key is kept while Settings is
  open: moving across rows and back finds the key still there. It is held in memory only, and
  only the chosen type's settings are ever saved or sent.
- **SETTINGS-358** SPOILERS-01, SETTINGS-12, CHAT-05 and the UI checklist say rows, not a dropdown;
  the tests that expected a `<select>` expect the rows (a decided change, not a weakened test).
- **SETTINGS-359** No Settings panel draws a `<select>`: a test reads their source and fails on one.
  The Map's pickers are outside it.

## Games and a game's page (#546, part 7c)

Games is a page of Settings, and each game has its own page. Plugins stay apart. The PC sends no
console field for a game: a game's system is the name of the plugin that provides it, which a
console plugin gives in full ("Nintendo 64"; the build skill's rule for a manifest's `name`). Deleting
built maps waits for a daemon route (none exists), and a game's permissions row waits for the
Permissions page (a separate job).

- **SETTINGS-370** Games, titled "Supported games" ("otherwise it hints at it being the games you
  have installed", the maintainer, 2026-12-28), is a page of Settings with its own address, `#settings/games`, and a row
  on the home list (under "Your PC") that says how many games the PC lists. Its breadcrumbs read
  Settings, Supported games.
- **SETTINGS-371** A game's row, wherever it is listed, says the title, its system (the plugin's
  name, left out when it is the title, SETTINGS-445) and, for the game being played, a mark and the
  word "Playing". Tapping a row opens the game's page. _(changed 2026-12-28, the approved
  mock-up: the list is no longer grouped under each plugin, SETTINGS-440)_
- **SETTINGS-372** The game being played is first, apart, under "Playing now"; with none playing
  there is no such group.
- **SETTINGS-373** "Find a game" filters the list as the player types: a game stays when its title
  or its plugin's name holds every word typed, ignoring case. With no match the page says "No game
  matches." and draws no group. Typing never changes the address.
- **SETTINGS-374** A game's page has its own address, `#settings/games/<id>`; the id is matched
  against the games the PC lists and is never used to build a path or markup, so an id it doesn't
  list opens the list. Breadcrumbs read Settings, Supported games, the game's title. Back from the game
  returns to the same place in the list.
- **SETTINGS-375** The game's page has a
  "Provided by" row, "<plugin name>" with its version, that opens that plugin's page
  (`#settings/plugins/<id>`).
- **SETTINGS-871** When a build finds every part already built (nothing built, nothing failed), the game's
  Maps block says "Your maps are already built. Nothing needed changing." and not "Up to date", which
  read as a word about the app. _(#1119, 2026-12-31)_
- **SETTINGS-872** The game's Maps block says what Rebuild does and what it found: the Rebuild button's
  words are "Checks every map, and makes again any that need it." (a build skips each part whose
  stamp is up to date and makes only the others: `assets/job.ts`), and once a Rebuild for this game
  has found everything built (nothing built, none failed, some up to date) the "Now" row reads
  "Checked. Nothing needed changing." and the job's own line is not drawn beside it, so the block
  does not say three times that all is built. Another game's job, a build that made something and a
  first build leave the block as it was. _(the lead, #1119, 2026-12-31)_
- **SETTINGS-376** The page's "Maps" block says how maps are being made now, as the headline, and
  the one button that follows: "Maps are built as you play" with Build; "Building every map…" with
  Stop while a build of this game runs; "Every map is built" with Rebuild; "Maps are paused (the
  game's files are off)" with no button, while the game, or every folder it builds from, is
  blocked. A game whose maps can't be told says so and offers Build. No folder to build from says
  so and offers no button.
- **SETTINGS-377** Build and Rebuild start the build the Plugins page starts (`/api/jobs/start`,
  with the game's id and its first folder that isn't blocked); Stop cancels the running job
  (`/api/jobs/cancel`). While the plugin's files aren't all accepted, Build reads "Review files"
  and asks first, as FILES-09 says. A device that may not change things sees no button.
  Under the headline come "Now" and, beside Build or Rebuild, what it does, in words.
- **SETTINGS-378** Every button on the Games pages is words only and outlined (SETTINGS-489, the approved mock-up: Build and Rebuild were solid red until 2026-12-28); nothing carries a `title`;
  a state is a mark and
  a word; what is tapped is 44 px high at least.
- **SETTINGS-379** A game page open while the PC stops listing its game goes back to the list,
  in place of that page's address.

### Systems, one title, one line of breadcrumbs (the approved mock-up, 2026-12-28)

- **SETTINGS-440** Under "Find a game" and "Playing now", Games has a "Systems" group: one row per
  system (the plugin's name), with the number of games it has and a chevron, in name order. There
  is no heading per plugin.
- **SETTINGS-441** A system's row opens its games, at its own address
  `#settings/games/system/<plugin id>`: the page is titled by the system's name, lists that
  system's games (rows as SETTINGS-371), and its breadcrumbs read Settings, Games, the system. An
  id the PC doesn't list opens the list.
- **SETTINGS-442** The search box reads "Name or console". With something typed, the games that
  match are listed as rows with no Systems group.
- **SETTINGS-443** A game's page is titled once, by the game's name, as the page's heading (not
  "Games" with the name again below it); the one line under it is its system, and is left out
  when it is the game's name.
- **SETTINGS-444** The breadcrumbs stay on one line with a chevron between steps; a step too long
  for the line is cut short with an ellipsis, never wrapped. It is the shared component, so every
  page that has them.
- **SETTINGS-445** A game and its plugin of the same name (ignoring case) are printed once, in a
  game's rows and under its page's title.

### Review of the Games pages (#865, 2026-12-28)

Where the approved mock-up and an earlier line here differ, the mock-up wins (SETTINGS-376, 378,
443 and 371 are changed below, not weakened).

- **SETTINGS-485** The breadcrumbs of every page fit a phone's 360 and 390 px: a step whose label is
  longer than ten letters (marked `long`), the middle ones as well as the last, is cut short with an
  ellipsis; every other step ("Settings", "Plugins", "Credits", "Games") keeps its words, with no
  floor and no padding, the last one too, on a phone or an iPad, in Chromium and WebKit.
  `tools/ui-check-settings-shell.mjs` measures Settings → Plugins → a plugin with a long name →
  Credits at 360 and 390 px (written on a machine with no browser, so its first run is the
  Thinkpad's). Measured by the lead, 2026-12-28: a width floor in `ch` padded the short steps and
  left the last one cut, and WebKit ran off the side.
- **SETTINGS-486** Back from a game to Games returns to the same place: what was typed in "Find a
  game", how far the page was scrolled, and the row that was opened, which takes the focus again.
- **SETTINGS-487** The same for a system's games: Back from one of its games returns to that
  system's list scrolled as it was, with the game's row focused; Back from the system to Games
  returns to the list with the system's row focused.
- **SETTINGS-488** "Now" says what is true under the headline: "Your PC builds them slowly while
  you play, starting with where you are." (the PC starts one build of every map when the game is first
  seen, the player's place first: MAP-80, MAP-86; #935) only under "Maps are built as you play"; "Every map is being
  built." while building; "Every map is already built." when built;
  where the PC starts no build by itself (the player said Not now, FIRSTRUN-12, or the last run of
  this asset code was cancelled or failed, MAP-81) the headline is "Maps are not built" and "Now"
  says "Your PC won’t build them by itself." with the Build button;
  and under "Maps are paused" and "No game files were found" no "Now" line, nor a line for a button.
- **SETTINGS-489** On a game's page the Maps button sits beside the headline, to its right, and is
  outlined like the rest (the approved mock-up; this replaces "solid red" in SETTINGS-378).
- **SETTINGS-490** A game's title and the one line under it sit together (no wide gap between the
  heading and the line).
- **SETTINGS-491** A system's own page doesn't repeat the system under each of its games.
- **SETTINGS-492** A search lists the game being played once, under "Playing now", not again among
  the matches (SETTINGS-372).
- **SETTINGS-493** A game page open while the PC stops listing its game replaces its history entry:
  Back does not return to it (SETTINGS-379).
- **SETTINGS-494** The game being played shows "Playing" on its own page.
- **SETTINGS-495** A screen reader doesn't read the chevron between breadcrumb steps as part of a
  step's name.

## A game started without Mabel's launch option, under the service's sandbox (#850)

On the installed Linux service the daemon runs in its own user namespace, where `/proc/<pid>/exe`,
`cwd`, `maps` and `environ` are refused (`EACCES`) while `cmdline`, `comm` and `stat` stay readable
(tried on the lead's laptop, 2026-12-28). Every program counted as "not a game", so the notice
"Launch <game> through Mabel" never showed. **Decided (the core session's pick, the lead's
security review, 2026-12-28):** the sandbox in `deploy/mabel.service` stays as it is; the
command line only ever gives the notice and is never a way to read. Native ports are out: their
names come from plugins, so a plugin could choose when a notice appears. **Widened (the lead,
2026-12-29):** a Windows game under Proton is named too, by its file and never by its name
(SHELL-73). **Widened again (the lead, 2027-01-02, #1618):** a Linux program is named too
(SETTINGS-910 to 913, 915). Its name does come from a plugin; what that lets a plugin do is make this notice, with
its own game's title, appear on the player's own devices while a program of that name runs, and
SETTINGS-911 asks for more than the name.

- **SETTINGS-530** A process whose program or mappings the system refuses (`EACCES`, `EPERM`: its
  `exe`, `maps` or anything else the match reads, even when the `exe` itself was readable) is its
  own result, `path-refused`, never `{}` and never "not a game". `ENOENT` and `ESRCH` mean the
  process is gone and stay "not a game"; any other system error is `unreadable`: skipped, said once
  per code (the code only, no path), never "not a game" and never given to the unclaimed-console
  check, never opened, and with no notice from its command line. The SETTINGS-104 never-read check needs the program's real
  path, so a refused path is never treated as readable.
- **SETTINGS-531** A `path-refused` process is never opened or attached to, whatever its command
  line says: the launch wrapper's scan goes on to the next process before its unclaimed-console
  check (which opens memory), direct attach only ever gives it a notice, and `attachTo` returns
  before `openMemory`. The SETTINGS-104 refusal of Mabel itself and of the listed programs is
  unchanged.
- **SETTINGS-532** For a `path-refused` process the notice is chosen from its command line, and
  only so (a Windows game's own rule is SHELL-73): the base name of `argv[0]` is a known emulator's program (a platform's
  `emulatorPrograms`) **and** one of the absolute arguments is a disc or ROM a loaded plugin
  supports; the base name splits on `/` and `\` (Wine gives `Z:\...\xenia_canary.exe`), proved for
  every emulator name each platform lists. Never a later argument's name, never an unpacked `sh -c`, never a relative argument, a
  working directory or an environment, and a Flatpak is matched by its inner emulator process, not
  `bwrap`. So Steam's `reaper` above a correctly launched game, KDE's file manager `dolphin` and an
  editor open on `retroarch.cfg` say nothing. The matcher is the one the process path uses
  (`matchConsole`), with no process id.
- **SETTINGS-533** The notice for such a game is today's sentence for its game: "Launch <title>
  through Mabel" with its platform's launcher hint, or the blocked game's "Not read" sentence
  when the player blocked its plugin (SETTINGS-75). The title is the plugin's manifest text, as
  before; the command line's text is never shown, and a refused program's `unsupportedDetail`
  (it can hold a file name) is never passed on.
- **SETTINGS-534** The first refusal of a run of the daemon is one ordinary line in its log: the
  error code and that the daemon can't see what some programs run, with no path and no command
  line; later ones add none. A ROM named on a command line is hashed to be told apart: its path,
  size, times and sha1 are kept in `image-hashes.json` (0600, on the PC only), and a ROM that can't
  be hashed is said once to the journal, by its base name with control characters taken out, and
  is not read again for a minute (on the monotonic clock) unless the file changes (its size or
  times) sooner, then it is tried again; the failure is kept in memory and never written to
  `image-hashes.json`.
- **SETTINGS-535** An N64 ROM named on a command line is read through a non-blocking open of a
  regular file, so a FIFO named like a ROM is not a ROM and does not hang the daemon.
- **SETTINGS-536** A process whose read fails with no system code is `unreadable` like any other
  failure of its own: that one process is skipped and never opened, the walk or scan goes on with
  the next, and nothing escapes `matchPluginForPid` to end the wrapper while a game runs. The
  journal hears of it once per run of the daemon, by the error's name only (no message, path or
  command line).
- **SETTINGS-537** (#888) RPCS3 on Linux is an AppImage, and its process is named `rpcs3.AppImage`
  (a download's name carries a version and platform: `rpcs3-v<version>_linux64.AppImage`). Both,
  case ignored, are RPCS3 to every user of a platform's `emulatorPrograms`: the notice of
  SETTINGS-532, the plugin-pin refusal (`isUnreadableProgram`) and the Windows program list
  (`isEmulatorName`). The wider name only refuses more, never less.
- **SETTINGS-538** (#888) A program is an emulator by its name's own rule, never by containing the
  emulator's word: `rpcs3-something-else`, `myrpcs3.AppImage`, a `.zsync` or `.sha256` beside the
  AppImage and the AppImage wrappers `AppRun` and `AppRun.wrapped` (any AppImage may use them)
  name no platform.
- **SETTINGS-539** (#888) The table of program names recorded from real emulators (the first
  test of SETTINGS-532) holds the AppImage names recorded on the gaming PC, and a second table
  holds the names that must match none; no name is in both.

- **SETTINGS-910** A PC game a plugin reads that runs on Linux without Mabel, its path refused
  (SETTINGS-530), gets the notice an emulator's game gets: "Launch <title> through Mabel to read it", or the
  blocked game's "Not read" sentence; how the page says it is SHELL-85. It goes at the next look after the game stops.
  Why: a newcomer started their game from its icon and was told nothing for six minutes. _(#1618)_
- **SETTINGS-911** Only `argv[0]` counts, as a whole path with no `..`, and only by a file name a
  plugin's source declares (`executableHints`) for a game it has builds for. Then one of these: the file there is a
  build the plugin pins, with the Unity game code it pins (MONO-01), as a readable process's has to be; or
  it is an AppImage by the format's own mark, named `<declared name>.AppImage`, with a version and anything
  joined to it between at most; or the path is in an
  AppImage's mount, `/tmp/.mount_…/`, which the service can't see into, and the name is exactly the declared one.
  **Accepted:** an AppImage's own build id is its runtime's, so an AppImage of a declared name, and a program of that
  name in a mount, is named by the plugin's title whatever it holds. A
  never-read program (SETTINGS-104) and an emulator are never named: before any of the above the file is judged by its
  own name, as it stands and without its version, processor and `.AppImage`. So a browser tab, an
  editor, a file manager, a script, Steam's `reaper` and a `sh -c` say nothing, and neither does a
  relative command (`./game`), whose folder is refused.
- **SETTINGS-912** It is a notice only: the process is never opened or attached to, and the
  command line gives no folder and no words of the notice. Of the program's file only its
  header, its build id and, beside a Unity game, its code's sha1 are read; where that sha1 can't be made or kept, the
  log names the file by its own name, never its path.
- **SETTINGS-913** A game started through Mabel never gets the notice of SETTINGS-532 or 910 from a process
  outside the wrapper's tree: an AppImage's runtime leaves one (it serves the
  game's files, and its parent is the init process), seen on the newcomer's PC. It is known by its command line: that of
  a process a connected wrapper launched, or what such a wrapper was itself given after `run --` (its end, where
  Steam puts a program of its own first), for a script in the AppImage may start the game by another command.
- **SETTINGS-915** "Launch <title> through Mabel" is said only once two looks in a row (1.2 s apart) find the game, and the
  count starts anew after a game has streamed: a game starting through Mabel is there before its wrapper has connected, and
  one that closes can outlast it. _(#1618, the lead's review, 2027-01-02)_

## Settings → Permissions: every game's state and switches (#546 part 4, the page)

The web half of the Permissions section above, against `4-permissions.png`, on the routes the daemon
already has (`GET /api/permissions`, `POST /api/permissions/read|live|folder|remove`; no new route).
The page works out nothing: the status word and each switch come from the daemon's payload
(SETTINGS-252). SETTINGS-390 to 409 are reserved for it. **Left for later, with the reason:** the
mock-up's "Exact details" row, its program and file-type lines and its Downloads group need fields
the payload doesn't carry (the plugin's plain names beside file names, a plugin-side change), and
the Games page's link from "A game" to its permissions waits for that page to land.

- **SETTINGS-390** Settings has a Permissions page at `#settings/permissions`, in the "Your PC" group of
  the home list. It lists every game `GET /api/permissions` names,
  one row each: the game's title, its plugin's name, and its status as a mark and a word.
- **SETTINGS-391** The word is the payload's status (Allowed, Partly allowed, Blocked, Asks first) and
  nothing else: the page repeats none of the status rules, so a payload whose switches disagree with
  its status still shows the status it was sent, on the list and on the game's page alike.
- **SETTINGS-392** A game has its own page at `#settings/permissions/<game id>`, with breadcrumbs
  Settings, Permissions, the game's title (a step returns to the list). It shows "Let Mabel read
  this game", then under "While you play" "Follow the game live", then under "Files, to build maps"
  one switch per folder the payload lists, each drawn as This screen's switches are (SETTINGS-462: a
  mark that is there only when on, and `aria-checked` for the rest), never by colour alone.
  An address naming no game the PC lists shows the list.
- **SETTINGS-393** A folder switch that is shared names the other games on its row, in the game's
  titles as text, before it is pressed (SETTINGS-291).
- **SETTINGS-394** Pressing a switch posts the opposite to the matching route with the game's id (and
  the folder for a folder) and shows what the PC answers, never what was asked: nothing changes
  on the screen until the PC's list says so, and a refusal's reason is written on the page.
- **SETTINGS-395** "Remove permissions" is a red-outlined button; it opens one popup that says what
  goes (this game's answers, block, live switch and the files it agreed) and what stays (folder
  blocks, the game's maps, notes, pins and progress) before it asks, and its confirm posts
  `remove` for that game. Cancel posts nothing.
- **SETTINGS-396** While the PC says a file can't be used (`problem`), the page says so in the PC's
  words at the top, and no switch or Remove is usable (the games show the Blocked the PC sends).
- **SETTINGS-397** A screen that is not paired (PAIRING-17) is not sent the list: `GET /api/permissions`
  is paired-only, so the page does not ask for it, and says in place of the switches how to add
  the device (the words of PAIRING-17's note: Settings → Share with another device → Add a
  device). It shows no switch and no Remove.
- **SETTINGS-398** The page reads the PC's list when it opens, every 5 seconds while it is open (so a
  game another device blocked or allowed shows here without a press), after each change and when
  another part of Settings has changed the PC's plugins, so a status shown here and elsewhere
  agree. A read that began before a change is dropped, so an older list never lands over the PC's
  answer to it; a refusal's reason stays until the next change, whatever a poll reads; while the
  last read failed the switches shown are unusable (they may not be the PC's now), and before the
  first answer the page says it is reading. On a Blocked game the live switch's line says nothing
  is followed while it is blocked.
- **SETTINGS-415** After Remove, a game with maps must agree to its plugin's files again before a map
  is built (SETTINGS-276, 292). Each game in the paired `GET /api/permissions` carries `filesAgain`
  (the PC's own mark, exact: true only while it holds that game's mark, false after its own files
  answer, never another game's; `GET /api/plugins` gains nothing for it, SETTINGS-257). A paired screen's
  game page shows, while it is true, the plugin's files with "Agree to these files", and the
  answer is sent with the game's id (`POST /api/plugins/files` with `gameId`), which clears that
  game's mark only. _(The Map's and the cog's own build buttons still refuse with the PC's
  "Review the files…" words and do not ask; the question is here, on the game's page.)_
- SETTINGS-399 On a phone (390 px) and an iPad the page is one column, every tap is at least 44 px,
  and nothing has a `title`: the Thinkpad's pictures (`tools/ui-check-nav.mjs` lists the page).

Fixes to the Permissions pages toward the approved `3-game.png` and `4-permissions.png` (SETTINGS-460
to 479 are reserved for them). **Left out, with the reason:** the line under a game's title is the
game's system in the mock-up, but neither `GET /api/permissions` nor the plugin list carries one, so
no system is written (the daemon is not widened); the breadcrumb's chevron is the shared
breadcrumb's styling, changed elsewhere.

- **SETTINGS-460** A game's permissions page has one title, the game's own name: the page's own
  "Permissions" heading is not drawn above it. The one line under it is the game's status as a mark
  and a word (SETTINGS-391), and its plugin's name only when that differs from the game's name.
- **SETTINGS-462** "Let Mabel read this game", "Follow the game live" and each folder switch
  are the same row as "Keep the screen awake" on This screen (`OptionToggle`), the words on the
  left and the mark on the right (a folder's words are its bullet's, SETTINGS-857), and are announced as switches (`role="switch"`, `aria-checked`).
- **SETTINGS-463** The list of games puts every game that is not Allowed (Blocked, Asks first,
  Partly allowed) first, then the Allowed ones, each group in the PC's order.
- **SETTINGS-464** A game row says its plugin's name only when it differs from the game's name:
  "Blasphemous" by "Blasphemous" is printed once.

Follow-ups from the lead's re-review of the Permissions pages (SETTINGS-500 to 519 are reserved).

- **SETTINGS-500** The shared on/off row (`OptionToggle`, and the Map's option rows) draws the
  approved mock-up's switch, not a tick box: a 52 by 30 px pill with a white 22 px knob that sits
  on the right when on, green when on (the one token `--switch-on`, the mock-up's green). Changed once,
  so every page that uses the row has it. The row stays a button of 44 px at least, works from the
  keyboard and keeps its focus ring, and a row announced as a switch keeps `aria-checked`.
  (Under Plugins' pages the row still says "On" or "Off" in words, SETTINGS-163.)
- **SETTINGS-501** Back from a game's page returns to the Permissions list where it was left:
  scrolled as before, with the game that was opened focused. A game opened by its address, with no
  list before it, takes no focus.
- **SETTINGS-502** A row's words (a long folder path) break anywhere and shrink, so the switch is
  never pushed off the screen.
- **SETTINGS-503** The Permissions breadcrumbs are kept on one line, a step too long cut short with
  an ellipsis, by the shared breadcrumbs (SETTINGS-444, there is no wrapper of Permissions' own),
  and a test of the stylesheet fails when they may wrap again.
- **SETTINGS-504** A row's label is at least as large as the help line under it.

A game's page links to its permissions (#546, the mock-up's `3-game.png`; SETTINGS-480, 481).

- **SETTINGS-480** A game's page in Games has, above "Provided by", a row "Permissions" that says the
  game's state as Settings → Permissions does (a mark and one of its four words, SETTINGS-391) and
  opens that game's permissions page (`#settings/permissions/<id>`).
- **SETTINGS-481** The state is the PC's own permissions list, read (and kept current, SETTINGS-398)
  while a game's page is open, for a paired screen only: a screen that is not paired asks the PC for
  no list and the page has no such row, and neither has a game the PC's list does not name.
- _SETTINGS-465 (not built: it would need the list read while the home list is open, one more
  request on every visit) The home list's "Permissions" row says a value ("All allowed", "2 need
  you"). Until then the row carries no value._
- **SETTINGS-482** Every on/off option row in the app is the one switch: the Map's option rows
  (Map view, POIs, areas, categories) are drawn by the shared `OptionToggle` (the green switch of
  SETTINGS-500), not a copy of it, so a change to the switch reaches them all.

- **SETTINGS-505** Every option row (`OptionToggle`: the Map's options, "Keep the screen awake", the
  permission switches) is announced as a switch with its state: `role="switch"` and `aria-checked`,
  where it read as a plain button with no state. Its name for a screen reader is the row's label.
- **SETTINGS-506** The row's green switch stays a picture (`aria-hidden`), so the state is said once, by
  the row.
- **SETTINGS-507** The row stays a focusable button, so Space and Enter turn it and the focus stays
  on it.
- **SETTINGS-508** The Map's option rows, every one, are switches as above, with `aria-checked`
  matching what the picture shows.

## Settings: Storage, and the Danger zone (#546)

Storage is a page under Help. The Danger zone is a group on Settings' list whose rows are not
pages: each opens a popup (`SettingsPopup`, SETTINGS-160 to 162). The maintainer approved the
mock-up on 2026-12-25; the ticket wins where the two differ.

- **SETTINGS-410** Help lists **Storage**, after "How to read Mabel" and before About. Its
  address is `#settings/storage` and its breadcrumbs are Settings, then Storage. Its row has no
  state word.
- **SETTINGS-411** The page says "Mabel uses `<size>` on your PC. Your own games aren't
  counted." The size is the PC's total for Mabel's own folders (its settings and notes, its
  plugins and its built maps): never the player's game folders, saves or discs.
- **SETTINGS-412** Below it, "Built maps by game" lists every game with built maps, largest
  first, each with its size, the game by its title where an installed plugin lists it. A game
  whose plugin isn't installed (so the PC has no title for it) shows "Its plugin isn't installed"
  (or whose plugin is hidden) shows "Its plugin isn't installed or is hidden" in place of a
  title, never its folder name; until the plugin list has arrived (or if it never does) the row
  says "Title unavailable" and claims nothing about the plugin. A game with no maps built isn't listed. With none
  built, the page says "No maps are built."
- **SETTINGS-413** The PC's answer comes from `GET /api/storage`, for a paired device or the PC
  and no one else (`who: 'paired'`): a visitor is refused. It holds sizes in bytes and each
  game's id, and no path, no file name and no text a plugin wrote. A folder under the map builds
  whose name isn't a plain game id is counted in the total and left out of the list. Read-only:
  it changes nothing. A request from another site's page is refused (`fromOwnPage`). The folders
  are walked asynchronously, once for both numbers, each hard-linked file counted once; a file
  that vanishes mid-walk counts 0; requests share one walk and its answer for 10 seconds; a walk
  that fails answers 500 in fixed words with no path. _(For the lead's security review: a new route, read-only.)_
- **SETTINGS-414** The page reads the PC's answer once, through its schema, and says when it
  couldn't ("The PC's storage couldn't be read."), never a size it made up.

## Settings: the Danger zone's rows and their popups (#546)

The Danger zone is the last group on Settings' list. Its rows are buttons that open a popup, never
links to a page (so no `#settings/…` address and no breadcrumbs). Uninstall is one of them and is
no longer a page. _(Restart Mabel is in the ticket's table but is **not built**: SETTINGS-421.)_

- **SETTINGS-430** `SettingsPopup` has two more shapes. A **notice** (`kind: 'notice'`) says one
  short thing, with no Goes and Stays and no confirm button, and one button, **Close**, which has
  the focus first; every other rule of SETTINGS-160 to 162 holds. A popup may also carry **extra
  content** between what it says and its buttons (a tickbox, a line of explanation); Tab stays
  inside the popup over it, as for any control (SETTINGS-161).
- **SETTINGS-420** The last group on Settings' list is **Danger zone**, marked red. Its rows are
  buttons (`aria-haspopup="dialog"`), not links: tapping one opens a popup and changes neither the
  address nor the page. Uninstall is not a page of Settings: there is no `#settings/uninstall` (an
  old address reads as the list), and About doesn't carry it.
- **SETTINGS-421** **Restart Mabel is not built.** Mabel on Linux has no way to start
  itself again (exit 75 is the Windows launcher's convention, not a daemon feature), so the
  Danger zone shows no Restart row and no Restart button. It is built when a restart exists on
  every OS Mabel runs on.
- **SETTINGS-422** **Factory reset** resets only where this device may (the primary device or
  the PC: PAIRING-60); anywhere else its row is there, greyed (SETTINGS-848; the maintainer, 2026-12-28: "Factory
  reset option from settings has gone?", on an icon added again, which is a new device). Its popup says what goes ("Every device
  is removed, the primary one too. The next device to open Mabel becomes the primary device.", as
  PAIRING-18 and 62 say) and what stays ("Your maps, notes, plugins and permissions. Your games and
  saves are never touched."), then asks with **Factory reset** (a red outline) and **Cancel**,
  which has the focus. The popup is the only confirmation: its button resets; Cancel and Escape
  do nothing.
- **SETTINGS-423** **Uninstall Mabel**, on the PC's own browser with the installer's
  Mabel: its popup asks "Uninstall Mabel from this computer?", says what goes (the
  folder, the tray icon, the Start menu entry and the desktop icon, its entry in Windows' Apps
  list, the certificates when it has them) and what stays, and carries **Keep my Mabel
  data**, ticked by default, saying what the choice means. It shows **no size** (Storage,
  SETTINGS-410 to 414, says how much space there is). Its buttons are **Uninstall** and
  **Cancel**; Uninstall sends the one POST of UNINSTALL-04 and 05 with the choice and covers the
  page as UNINSTALL-08 says. The popup is the only confirmation.
- **SETTINGS-424** Anywhere else the row opens a **notice** with nothing to tap but Close: another
  device, or the PC's own browser on its network name, is told to do it on the PC itself
  (Settings → Danger zone → Uninstall Mabel); an unpacked folder is told how to remove it; a
  computer where uninstalling isn't built (Linux: LINUXINSTALL-22) is told so, and on a PC that says it is not Windows is shown the commands (SETTINGS-770); a page loaded after
  an uninstall was started says so; an answer that couldn't be read says so.
- **SETTINGS-770** On the PC's own browser, on a PC that says its system is not Windows
  (`pcOs` `other`, `/api/network`: unknown or Windows shows none), the notice of SETTINGS-424 for
  a Mabel the page can't uninstall also shows the four commands that undo the one-line Linux
  install, in a block with a Copy button, and says to close Steam first:
  `systemctl --user disable --now mabel.service`,
  `rm -f ~/.config/systemd/user/mabel.service ~/.local/bin/mabel`,
  `systemctl --user daemon-reload` and
  `~/.local/share/mabel/gs-steam-entry shortcut remove && rm -rf ~/.local/share/mabel` (STEAMENTRY-07: the folder stays while the entry
  can't be taken out, since it holds the tool that does it), and says what stays: the
  notes, pins and settings in `~/.config/mabel` and the cache in `~/.cache/mabel`, and that
  the last command also removes the added plugins, the map builds and the downloads, which sit in
  `~/.local/share/mabel`. The page runs nothing, writes the clipboard only on the tap and
  sends nothing. A Windows PC's popups are unchanged. (the lead's order, #988, 2026-12-29) Proved
  by: a web test that the commands and Copy are there for `other` and the clipboard gets them on
  the tap, and are not for Windows or an unanswered PC.
- **SETTINGS-771** The commands are the ones that undo the install: `docs/install-linux-manual.md`
  step 7 holds the same lines, and each path in them is one `deploy/linux/install-release.sh`
  makes (its service name, unit folder, command folder and data folder). Proved by:
  `tests/linux-uninstall-commands.test.ts`.
- **SETTINGS-425** A start the PC refused or lost reopens the Uninstall popup with the reason in
  it (UNINSTALL-05) and the choice kept, so the player can try again or cancel; nothing is left
  covering the page.
- **SETTINGS-431** The Uninstall popup's **Goes** and **Stays** follow the data choice. With
  **Keep my Mabel data** ticked, Goes names none of the data and Stays says it is kept, with
  the line that another copy of Mabel on this account uses it. Unticked, Goes adds "your notes
  and pins, map builds, settings and logs (in `<folders>`)" and that same warning, and Stays says
  what does stay: the player's games and saves, a data folder an environment setting keeps
  elsewhere (by its path), and the firewall rule Windows made, never "nothing". Goes also says,
  either way, that once Mabel has stopped this browser's settings and AI key are cleared.
- **SETTINGS-432** A Factory reset the PC refused or couldn't do leaves its popup open with the
  reason in it ("The PC didn't reset: …"), so the player never believes the devices are out when
  they are not; they may try again or Cancel, and the reason is gone when the popup is opened
  again. A reset that worked closes the popup.
- **SETTINGS-433** Settings asks the PC for nothing about the size of the map builds: the
  uninstall answer (`GET /api/uninstall`) has no size and the daemon walks no folder to make it
  (Storage, SETTINGS-410 to 414, is where sizes are read).

Settings' busy row goes to the game (#842, #865).

- **SETTINGS-550** The busy row at the top of Settings ("Building maps for <game>") opens the page
  of the game being built, in Games (`#settings/games/<id>`), where its maps, Build and Stop are.
  The job names a game, not a plugin; the plugin's page is one tap further, by "Provided by".
- **SETTINGS-551** The row is a real link: its address is that game's, so it opens in a new tab too.
- **SETTINGS-552** A job for a game no loaded plugin lists has no page to open: the row opens the
  Games list.

"Keep the screen awake" on the front page (the approved mock-up `1-settings.png`; #546).

- **SETTINGS-553** Settings' front page shows "Keep the screen awake" itself, as the shared green
  switch row (`OptionToggle`, SETTINGS-500, 505) with its icon, as the last row under This device,
  after Chat AI. There is no "This screen" row: that page held only this switch, so it is gone.
- **SETTINGS-554** The address of the old page, `#settings/screen`, opens the front page and the
  address says so.
- **SETTINGS-555** The row is announced as a switch with its state (SETTINGS-505), and turns the
  screen-awake choice (SETTINGS-361).
- **SETTINGS-556** Where the browser lets no lock be held (no wake lock, or plain http) and the
  choice is on, the row says so in the words of SETTINGS-363, on the front page; held, or off, it says
  nothing.

- **SETTINGS-557** The row's icon is the approved mock-up's sun (a disc with eight rays), not a
  monitor.
- **SETTINGS-558** Where no lock can be held, the refusal (SETTINGS-363) is under the label, in the
  row's own box, with the row's inset: 16 px from each side and 8 px above the bottom. The switch's
  own name stays its label alone.
- **SETTINGS-559** An address that names no page (`#settings/screen`, typed while Settings is open)
  shows the front page and is corrected in the address bar too, as at the start (SETTINGS-158).

### Part A of #895: the look of the pages at 390 px

- **SETTINGS-580** On the Plugins page, the Reading now and Never read cards pad their words as the
  other cards do: 12 px from the top and bottom and 14 px from each side, in the strong border and
  the 16 px corner, so no word sits on a card's edge.
- **SETTINGS-581** On Settings' dark cards, a link (Google Gemini, OpenRouter, Ollama / LM Studio,
  How to choose, How to set this up) is the white link colour, not the 5c5c5c line colour a page
  theme's trim is in Settings: at least 4.5:1 on the card. The key box, the model box, the address
  box and Test are 44 px high.
- **SETTINGS-582** When two steps of a breadcrumb line are long and one must give way, the earlier one
  keeps its words and the last one is cut: on a game's page under Permissions at 390 px the line
  reads "Settings > Permissions > " and the game's title with an ellipsis, never "Per...". The one
  exception is Add a device: it keeps its words and "Share with another device" is the one cut (the
  maintainer's picture, 2026-12-29).
- **SETTINGS-583** On the Permissions list and a game's page, "Asks first" is in the page's ordinary
  colour: it is what most games say, and amber means only "waiting on you". It is amber only for a
  game with a question waiting for the player (the one Remove leaves, to agree to its plugin's files
  again, SETTINGS-415); the mark and the word are the same either way. Plainly: amber here means
  "the next build will ask" (`filesAgain`, set by Remove), the only field the PC sends for it; it does
  not mean a request is open on screen.
- **SETTINGS-584** A plugin's page, its Credits and a plugin not yet installed are titled once, by the
  plugin's name (the page's one heading); "Plugins" is in the breadcrumb, not a second title above it.
  The list of plugins is still titled "Plugins".
- **SETTINGS-585** In every Settings popup (Factory reset, Uninstall, Remove and the rest) the two
  buttons sit side by side at the bottom right, Cancel on the left and the action on the right, the
  same height. They stack, Cancel above the action and both on the right, only when the two don't
  fit on one line: a long label, a very narrow screen or large text. The buttons on a page keep their
  rule (SETTINGS-163): the same width, stacked, on the right.
- **SETTINGS-586** `tools/ui-check-settings-popup.mjs` measures it, in the real built CSS, with real
  positions at 360 and 390 px: side by side with the action to the right of Cancel on one row, the
  same height, the right edge on the popup's, and stacked with a label too long for one row. It
  needs a browser: written on a machine with none, its first run is the Thinkpad's.
- **SETTINGS-587** A Factory reset under way keeps its popup's action disabled, saying "Resetting…",
  until the PC answers, so two presses never send two resets. A reset whose answer is lost (the
  connection dropped, "Failed to fetch") doesn't say "The PC didn't reset": it says the PC didn't
  answer and may have reset, and to reload this page to see, as Uninstall's lost answer isn't taken
  for a refusal.
- **SETTINGS-588** The page reads the PC's answer about uninstalling (`GET /api/uninstall`) leniently:
  a key it doesn't know is ignored, so a page opened before Mabel was updated still shows
  Uninstall; and when the answer can't be read at all, the page says so and suggests reloading it.
  The choice the page sends (`POST /api/uninstall`) is still read strictly by the PC.

## A busy PC: one question at a time, folders looked at once (#919)

On a Windows PC a map build, a PC page and a phone page asked the PC for its plugins so often that
each answer waited for the last, and a Block took 23 seconds with nothing saying it was being saved.

- **SETTINGS-640** A page has at most one request for the PC's plugins (`GET /api/plugins`) going.
  The next is asked after the last was answered or failed, one polling period later (a second while a
  build runs, five otherwise), so a slow PC is never given more than one at a time by a page; a
  change the page made, or another part of Settings announcing one, asks again once the answer in
  flight has come, not beside it. _(#919)_
- **SETTINGS-641** That holds with the page's own clock: nothing in the page passes it a
  timer, and a slow answer that outlasts several polling periods still counts one request. _(#919)_
- **SETTINGS-642** The PC does not look at the disk again for every request of the list. A game's
  folder checks (which folders are offered or refused, the folder found for a running game, the
  folders a build could read), what its maps folder says is built and whether a plugin has notices are
  kept for 2 seconds: 50 requests in that time, one after another or at once, look at the disk
  once, not 50 times. What the list says of a build's progress (`job`) is never read from them. The
  Permissions page's list is made from that look too (SETTINGS-890); every decision whether a game may
  be read or built is not kept: it looks each time. The list may be up to 2 seconds behind the disk (SETTINGS-679); a build's start
  always looks again. _(#919)_
- **SETTINGS-643** What is kept never outlives a change to it. A folder the player agreed to or
  forgot, a game's remembered folders, and plugins installed, updated, rolled back or removed show
  in the very next request, with nothing to wait for. _(#919)_
- **SETTINGS-644** Blocks are never part of what is kept. A game or folder blocked or allowed shows
  in the very next list, and a blocked folder is never the one a build would use, whatever was kept
  before; the list makes that answer with no look at the disk of its own, but for a folder blocked
  under a name the last look never followed: that list waits for a new look, which finds where the
  name leads. _(#919, PRINCIPLES "We
  ask first")_
- **SETTINGS-645** A control that is saving an answer (Block reading, Allow, a switch on a game's
  permissions) says "Saving…" and cannot be pressed again until the PC has answered; when it
  fails, the PC's reason is shown as before and the control is pressable again. _(#919)_
- **SETTINGS-646** An answer that was pressed is sent whatever the page does next: the request is
  made when the control is pressed, not when the page next draws, and it is allowed to finish after the page is left
  (leaving Settings, closing the tab or switching to another app on a phone). _(#919)_
- **SETTINGS-647** A page has one poller for everything it reads from the PC (the plugins, the
  permissions), not one for each part of Settings that wants them: every reader subscribes to it. It
  asks each thing once, then again one period after that thing's last answer, the shortest period
  any reader of that thing wants (the plugins a second while a build runs and five otherwise, the
  permissions five), so a slow or costly read is never asked at a faster reader's pace, and a read
  is never asked while its last ask is still going. A reader that appears later is handed the
  answer already held, and a read made after a change is that answer too. Four readers mounted at
  different moments with answers taking 200 ms cost the PC what one reader costs it. _(#919)_
- **SETTINGS-648** A read of the PC that never answers does not stop the page asking or hold a
  control: the plugins' and the permissions' reads give up after 30 seconds and the next poll asks
  again. A change the player pressed is settled when the PC answers that change ("Saving…" ends, a
  refusal's reason is shown), not when the list has been read again behind it. _(#919)_
- **SETTINGS-649** Every control whose answer is being saved says "Saving…" and cannot be pressed
  again until the PC has answered (SETTINGS-645): a game's Block reading / Allow reading, a folder's
  Block / Allow, Remove permissions, Read the live game, and Build maps from your game files; not
  only some of them. _(#919)_
- **SETTINGS-701** One answer of the Permissions page's list, or one question whether a game is
  blocked, finds the PC's own folders, and looks at each folder and file, once, however many games it covers; the next answer
  finds them again (SETTINGS-642), so nothing a decision reads is older than the decision. The page's
  list holds this from the look it is made from (SETTINGS-890), which asks each thing once and whose
  making of the list asks the disk nothing. _(2026-12-28:
  with 45 games it found them 46 times, about 11,000 looks at the disk; a game's page in Settings asks
  every 5 seconds, and on a Windows PC building maps each held every page for about half a second)_
- **SETTINGS-655** A look that takes longer than the 2 seconds serves every request made in its first
  2 seconds, however long it then takes, so pages asking together never queue a look each; one made
  later waits for the next look (SETTINGS-679), which all such requests share. A game no installed
  plugin builds maps for is asked only which of its folders exist. _(#919; until 2026-12-29 it said a
  look was kept from when it ended, which SETTINGS-679 had already ended for the list)_
- **SETTINGS-851** The daemon is never held while the disk is looked at for the list: the look is made
  on a thread of its own, and until it is there the live game is read and every other page, request
  and the health check are answered. The daemon's own thread reads only the player's records (blocks,
  permissions, grants, agreed folders), each a fixed number of times however many games there are.
  The list is made when the look is there, from the blocks and grants as they are then, and a device
  removed meanwhile gets none of it. A look that fails is said to the page that asked and in the
  log, and the next request looks again; one the disk hasn't answered in 2 minutes is given up, and
  no other begins until that thread has ended. _(2026-12-29: on a PC busy with other work the look, 71,000 disk calls for
  12 plugins, held everything for up to 21.8 seconds during play)_
- **SETTINGS-852** One look asks the disk each thing once (a folder's entries, a file's size, where a
  path leads), however many games and rules want it. Looks are made one at a time: a request that
  can't use the one under way (something changed since it began, SETTINGS-643) waits for the next,
  and is never given what was found before the change.
- **SETTINGS-853** A build that ended, whatever its end, and a game's maps deleted, show in the very
  next list, as SETTINGS-643's changes do. A build run by hand in a terminal shows within the 2
  seconds.
- **SETTINGS-860** A look under way is not given to a request made after the PC's word on where the
  player's own folders are changed (FILES-19), on Windows too: a folder Windows now names differently,
  not only whether it can say. That request waits for the next look. _(#1134)_
- **SETTINGS-890** The Permissions page's list is made from the same look as the plugin list
  (SETTINGS-851, 852): the folders it names are found on the look's thread, the daemon answers
  every other request while that look is under way, and a look that fails is said to the page
  (500) and in the log, the next request looking again. A change made on the page answers with the
  list made the same way. The list may be as old as the look (SETTINGS-679, at most 2 seconds);
  the player's own answers are read after the wait, and a decision (whether a game may be read or
  built) still looks each time, on the daemon's own thread. _(#1134)_
- **SETTINGS-891** The daemon stops even when a look at the disk is held by a drive that stopped
  answering (a look under way, or given up on and its thread not ended): at the end of its
  shutdown it waits up to 5 seconds for the look to end, and exits as it always did, with the exit
  code asked for (75 to restart, 98), when it does. Only a look still held after that is ended by
  force, without waiting for its thread, with a line in the log. Ended so, the process's exit code
  is the system's: on Windows `Mabel.cmd` restarts only for exit code 75, so Restart or an update
  during a really stuck look stops Mabel in place of restarting it, where before it never stopped
  at all (the lead, #1305: that loss is accepted). _(#1134)_
- _SETTINGS-892 (not built: Windows, where a look already running notices the player's own folders moved, needs the stamp to ask Windows for them, `listing-looks.ts` `stamp`, #1134 item 3) A look under way on Windows is not given to a request made after the player's own folders moved._

### One place changes a permission: a plugin's page is links (#895 item 7)

The approved design (#546): a permission is changed on one page, the game's page under Permissions
(SETTINGS-392). A plugin's page says what the plugin is and links to each game's permissions; it
changes none. What a plugin page used to hold moves, nothing is dropped: the switches and the folder
blocks are on the game's permissions page, the build is on the game's page under Games
(SETTINGS-376), and the information moves to the page's own sections below.

- **SETTINGS-590** An installed plugin's page holds no switch and no button that changes a permission
  or starts or stops a build: not "Read the live game", not "Build maps from your game files", not
  Block reading or Allow reading, not a folder's Block, Allow or Build, not Review files, not a
  build's Cancel. What it holds is its name and state, what a build of its games is doing (words and
  a bar, no button), its version, where it was added from, who made it, its games, what it may read,
  its Credits row, the update controls and Remove or Hide (SETTINGS-316, 317, 328). The update
  controls and "Allow and update" stay as the update screens (#547) have them. The first-time read
  question (SETTINGS-107, FIRSTRUN) is not the page's: it still shows above a plugin's page, with its
  Allow and Not now.
- **SETTINGS-591** Under "Game" or "N games" the plugin's page has one row for each game of the
  plugin: the game's title, with a link to that game's permissions, `#settings/permissions/<game id>`
  (a game the PC doesn't list there opens the Permissions list, SETTINGS-392). The row is a link, not
  a button, 44 px high at least, and says no state of its own.
- **SETTINGS-592** A game's permissions page has no "Exact details" section (the maintainer,
  2026-12-29: each thing is said once). What it held is where it belongs: the files and folders with their
  switches under "Files, to build maps" (SETTINGS-857), "Never read" under the list (SETTINGS-106),
  and "Reading now" (SETTINGS-71) at the end of the page, drawn only while a game is being read. A
  screen that may not change things is shown none of it (SETTINGS-397). No new request is made.
- **SETTINGS-593** The Plugins list no longer carries "Reading now" and "Never read": they are under
  Settings → Permissions (SETTINGS-592, SETTINGS-106). The rest of its lower half is as SETTINGS-319 says.
- **SETTINGS-594** The offer of the folder the PC found a game running from (GAMEDIR-07, GAMEDIR-08:
  the folder, the files read, "Use this folder" and "Not this one") is asked on that game's
  permissions page, under "Folder found", for a screen that may change things, and no longer on the
  plugin's page: it is a permission, so it is changed in the one place that changes them. It sends the
  same answer to the same route; a refusal is said under it; a screen that may not change things is
  asked nothing.
- **SETTINGS-595** A game the player said "Not now" to when Mabel asked to build its maps
  (FIRSTRUN-12) says so on its permissions page, with "Ask again" (for a screen that may change
  things), and no longer on the plugin's page. It sends the same answer to the same route.
- **SETTINGS-596** A game's page in Games, with no folder offered to build its maps from, says why in
  its Maps block, in the core's words, from what `GET /api/plugins` already sends (`lookedFor`,
  `foldersError`, `found`): the files it looked for and where (FILES-32); nothing of that while the PC
  can't tell where it may look (FILES-19); where a folder was found for it, that one waits for the
  player's answer, with a link to the game's permissions page (SETTINGS-594), and "No game files were
  found" is not said then (GAMEDIR-07); and after the yes, a link back to the game's page, where its
  build is. A game that builds no maps says "Mabel builds no maps for this game". The Map's own
  words for files not found point to this page, not the plugin's.
- **SETTINGS-597** The game's Maps block carries what the plugin's row in the cog said (SETTINGS-45,
  SETTINGS-141, MAP-119): that other asset code built the maps, that the last build failed and why, and
  what a finished build left (its summary, its reason, its notes), each once, from what `GET /api/plugins`
  already sends. A record that can't be read is a problem, in the attention colour, never up to date.
- **SETTINGS-598** On a game's permissions page, the switch of a folder the player agreed to
  (named by an `@` code, GAMEDIR-07) is labelled with that folder as the PC shows it (its full path in the home folder, FILES-38, else its
  last part), never the code; a folder with no shown name is labelled as the listing names it.
  Pressing it posts the folder's own name, as before. The switch is the only place to block it, so
  two agreed folders must be told apart by their labels.
- **SETTINGS-599** "Build no maps" is no longer a switch of its own, so it is kept by the folder
  switches: switching off the last folder that is still on for a plugin's games (every folder their
  games' maps are built from is then off) sets that plugin's hold (SETTINGS-286), so a folder that
  turns up later starts off; switching any folder on ends the hold, as SETTINGS-286 says, and the
  others stay off. While one folder is still on, no hold is set. The hold is the plugin's, as it was
  for its old switch, so the game's last folder counts only when no other game of the plugin has a
  folder on. _(changed by SETTINGS-670: the hold is the game's, not the plugin's)_
- **SETTINGS-857** "Files, to build maps" on a game's permissions page lists what FILES-34 to 38 say for
  that game, and no other game's files: the kinds of file, then every folder, the found ones first.
  A folder its maps can be built from carries its switch (SETTINGS-76) and "Also used by …"
  (SETTINGS-393) on its own bullet. Why a folder found on the PC isn't offered (SETTINGS-43), and why
  the record of allowed files can't be read (FILES-07), are said there too. While the game's files are
  allowed, a page with a folder not found, and not switched off (FILES-41), says under the list what the question said (FIRSTRUN-93):
  "Folders not found on this PC are allowed too, if they appear later." _(the maintainer, 2026-12-29)_
- **SETTINGS-858** A folder drawn on more than one bullet (read for several kinds of file, or with a
  subfolder of its own) is one permission: each of its bullets shows the same switch in the same
  state, pressing any of them turns all of them, and all wait while it is saved. _(the maintainer, 2026-12-29)_
- **SETTINGS-859** Under what a game's page says of its files, one row, "What else this plugin may read or
  download", with the plugin's name, leads to the plugin's page, while that page lists any such line
  (SETTINGS-72): "Files, to build maps" covers files only. _(the security review of the built page, 2026-12-29)_
- **SETTINGS-670** "Build no maps" is kept for each game, not for the plugin (#921): switching off the
  last folder a game's maps are built from sets that game's hold, whatever the plugin's other games
  still have on; a folder offered to that game later starts off, and is never built from, while another
  game of the plugin builds on as before. Only switching on one of that game's own folders ends the
  hold, and the game's other folders stay off. With a plugin of two games, switching off the first
  game's only folder leaves the second game's folders and builds as they were.
- **SETTINGS-671** "Use this folder" (GAMEDIR-08) is the choice of that folder: with a hold on the
  game's maps (SETTINGS-670, or the plugin's old maps switch, SETTINGS-286), the yes ends it, the
  agreed folder is on, and the game's other folders stay off. So does a yes to a folder agreed to before
  and asked about again (GAMEDIR-46). Without a hold nothing else changes. A folder has one switch for
  every game that reads it, so where another game, of this plugin or another, is held and is offered that
  very folder too, its hold ends with it, and its other folders on the PC stay off (SETTINGS-286, 670);
  one that isn't there yet starts on when it appears. The
  question names only the game it is for and doesn't say so.
- **SETTINGS-672** The game's page and the Permissions page agree: a game whose maps are held (its
  own hold or its plugin's) shows every folder blocked on the game's page too, so it says its maps
  are switched off and offers no Build, as the Permissions page shows the folders off.
- **SETTINGS-673** A game's hold is also kept for an older Mabel (SETTINGS-295): it has no hold
  per game, so its plugin's maps switch is put off beside it (wider than the hold, and only ever
  a reduction). Nothing turns it on again there.
- **SETTINGS-674** A game's Permissions page says why its folders can't be listed when the PC
  could not look for them (`foldersError`), instead of showing none and saying nothing.


- **SETTINGS-660** Settings → Spoilers with no game playing shows the same three choices as with one, the level a game
  starts at on this device marked, instead of one sentence and no choices (#928, the maintainer on an iPad, 2026-12-28:
  "settings->spoilers doesnt render anything in the form for radio buttons").
- **SETTINGS-661** With no game playing the page says what the choice applies to: "Where a game starts, until you
  choose for it." Pressing a choice saves it as the level a game starts at on this device (the default of SPOILERS-02),
  the same value the front page's Spoilers row shows.
- **SETTINGS-662** A game that already has its own level keeps it when the starting level is changed with no game
  playing, and so do its reveals; only games not yet chosen for start at the new one.
- **SETTINGS-700** The page an unpaired device is shown (PAIRING-72), with a primary device existing, says in its
  help (PAIRING-134) that a Home Screen icon deleted and added again counts as a new device. The page never names
  Factory reset there: the PC's own page adds a device with no primary device in hand (PAIRING-10), and **Make primary**
  beside the new device in the PC's own Settings (PAIRING-79) replaces a lost primary one (#928, the maintainer on an
  iPad, 2026-12-28; the lead's review of #970). The page named Make primary too until the maintainer cut its help to
  pairing (2026-12-29). Items 2 and 3 of #928 hold already: an
  unpaired device is shown no Settings (PAIRING-72), and the Spoilers page is SETTINGS-660 to 662.
- **SETTINGS-620** The offer of a folder the PC found for a game ("Use this folder", GAMEDIR-07) lists
  only the files that game's maps are built from, under the found folder: no other game's folders,
  and none of the plugin's other folders (the maintainer, 2026-12-27, #741). It is one line: the PC
  says it from all the game's patterns under the found folder, each once, and the page shows it as
  sent, never joining lines of its own.
- **SETTINGS-621** The Build line of the first-time read question names the build by its version
  when the plugin gives one ("9.3.3"), and by its name only when it gives none, so a Windows program
  isn't named by its file ("soh.exe"). The daemon sends the version beside the name.
- **SETTINGS-622** A Windows program found running (a build whose file is a `.exe`) carries no
  "This program was already running; Mabel didn't start it." warning, which is always so there;
  the Started line still says "found running". Any other build found running keeps the warning.
  The run decides (a Windows program the daemon found and checked, WINGAME-10), not the build's name.
- **SETTINGS-623** "This file is outside your game folders." is plain text, not drawn as a warning:
  most programs are, and it asks nothing of the player. The hidden-folder and unseen-path
  sentences stay warnings.
- **SETTINGS-624** Where the daemon can't resolve the program's folder (the folder check itself
  throws), the question says so as a warning, in the attention colour: "Mabel couldn't check
  whether this file is in your game folders." It is never the plain "outside your game folders"
  sentence of SETTINGS-623, since nothing was found to be outside, and the hidden-folder test
  can't run (SETTINGS-104, SETTINGS-368: what can't be decided is never taken to be fine).

- **SETTINGS-663** The list an update's question gives ("now wants to read:") names each build as
  the first-time question does (SETTINGS-621): by its version when the plugin gives one, by its
  name only when it gives none, so a Windows program isn't listed as "build soh.exe" (#920). The
  daemon sends each listed build's version beside its name.
- **SETTINGS-664** "Reading now" names the matched build by its version when the plugin gives one,
  and by its name only when it gives none; the program's own file name is already in the line
  (#920).
- **SETTINGS-682** Back to the Games list through a game's Permissions page keeps what Back
  from the game alone keeps (SETTINGS-486): what was typed in "Find a game", how far the page was
  scrolled and the row that was opened, which takes the focus again. Opening Permissions unmounts
  the Games page, so the place is held by Settings, which stays; it is let go once the player is
  on a page that is neither Games nor Permissions, and when the Games list is reached straight
  from a Permissions page (its crumb or a link) rather than by Back through the game's own page:
  that is a new visit, with an empty search (#889). The Games page also re-renders on the
  Permissions address before Settings swaps it out; that render is no return to the list, so it
  neither applies nor spends the kept place.

- **SETTINGS-679** What the PC kept of a game's folders is never older than 2 seconds in any part,
  counted from when the look at the disk began to when the page asked, so the list may be up to 2
  seconds behind the disk and never nearly 4. A build's start always looks again (#927).
- **SETTINGS-680** A refusal the PC gave to a switch (Block reading, Allow, a game's Remove) is
  kept for the page, not for the screen showing it: leaving Permissions before the answer comes
  and returning shows the reason, and only a success of that same control clears it, never another
  control's (#927).
- **SETTINGS-681** Opening Permissions again after a change never shows the list from before it:
  a read that began before the last change is not the answer given to a page that opens, even
  when the page that made the change was left while that read was going (#927).

- **SETTINGS-676** A game whose maps are built and whose last build ended with failures (this
  game's job failed, or finished with parts failed, or the build record says the last run failed)
  does not say "Every map is built" on its page: the Maps headline says "The last build ended with
  failures" and the button stays Rebuild (#942). A cancelled build is not a failure.
- **SETTINGS-677** A build's failed parts are told by reason, each reason once: one line per
  distinct reason with how many parts it stopped ("… (stopped 177 parts)"); a reason that stopped
  one part keeps that part's name. The reason in "The last build failed: …" is not listed again
  below it (#942). A reason with nothing in it is told as "could not be built", never an empty
  bracket, and a build error with nothing in it gives way to the failed parts, then the count.
  Parts the PC did not list are one separate phrase ("and 157 more parts it did not list"), tied
  to no reason, and only the parts the PC listed are counted under a reason (#942).
- **SETTINGS-678** "The last build failed: …" ends in exactly one full stop, whatever stops its
  reason already ends with: a reason that ends in `?`, `!` or `…` is left as it is and gets no
  stop, any other gets one (#942).

## Settings → Share with another device: the paired devices' list (#983 items 4 to 6)

The list on the PC's own page and the primary device's. Item 5's other half (an iPad that calls
itself a Mac reading "iPad") needs the device to tell the PC it has a touch screen, a change to
what the pairing request carries; it is not built here and waits for a decision.

- **SETTINGS-740** Each paired device is a settings row, like the Plugins and Games rows: its name,
  the "Primary device" pill at the row's end when it is the primary device, and when it was last seen
  on a line below the name, never run on after it. Remove and Make primary are Settings buttons,
  44 px or more to touch, under the row once it is opened (SETTINGS-844; until 2026-12-29 they
  stood on it, #983 item 4).
- **SETTINGS-743** On a narrow screen a device's buttons never squeeze its text: they are under it,
  and wrap where a word of theirs would be cut; beside the text are only the pill and the chevron,
  which keep their own width, and a long name breaks rather than push them off the row. (Until
  2026-12-29 the buttons stood beside the text: a 390 px phone showed "Mac · Safari 2" over two
  lines and the last seen line over four, #983 item 4.) Proved by: a web test that reads the
  stylesheet's rules for the row; the layout itself is checked in a browser.
- **SETTINGS-741** Two devices the PC has given the same name are told apart by number, in the
  order of the devices' ids, which doesn't change, while the list stays drawn by last seen: a
  device keeps its number when the list reorders, and a question or the offer after Make primary that
  is open names its device by id from the list as it is now, so it never gives the words of another
  device ("Mac · Safari", "Mac · Safari 2"). A name nobody else has is left as it is. The
  number is in the list and in the Remove and Make primary questions (#983 item 5); two devices given
  one typed name are numbered alike. Proved by: a test that swaps the list's order while each popup is open and finds
  the name still that of the same id.
- **SETTINGS-742** Remove asks first, in the app's own popup, naming the device ("Remove iPad ·
  Safari?"), with Cancel on the left and Remove on the right. Nothing is removed until Remove is
  pressed: Cancel, Escape and a tap outside remove nothing (#983 item 6). The primary device has no
  Remove, as before (PAIRING-60).

### Report a problem is its own page, and About is short (#895 items 9 and 10)

- **SETTINGS-820** Help lists **Report a problem** after Storage and before About, as a row like
  the others (no state word, 44 px tall). Its address is `#settings/report` and its breadcrumbs
  are Settings, then Report a problem.
- **SETTINGS-821** The page holds what About held for reporting, unchanged: the "Report a
  problem" button and its sheet (REPORTS-01 to 05) and the list of recorded problems
  (REPORTS-06, 26). The words, the fields and where a report goes are not altered by the move.
  The PC's problem list is asked for when the page opens, and a plugin's own words only on the
  PC's own page (REPORTS-26).
- **SETTINGS-822** A stopped line's Details (REPORTS-25) opens Report a problem, not About, again
  on a second tap, and the row it names is marked there as before.
- **SETTINGS-823** About holds neither the Report a problem button nor the list of problems, and
  asks the PC for neither.
- **SETTINGS-861** On the Report a problem page the **Report a problem** button is a 44 px touch box, as
  every control of Settings is (measured at 34 px on a phone's page, #895).
- **SETTINGS-824** About keeps Mabel's own text, its version and its own credits (the
  licence, the plugin exception, the fonts, the app's packages). It lists no plugin's author,
  credits or notices: it lists each plugin by name, a row a finger can hit, that opens the
  plugin's page (`#settings/plugins/<id>`), where its Credits row holds them (SETTINGS-315).
  A plugin with nothing to credit is listed too. About says so when no plugin is installed
  rather than showing an empty heading.
- **SETTINGS-825** A **Not now** the player gives stays given when a launch wrapper takes the game
  over from the daemon's own reader (NETCMD-15): the wrapper's reading of the same game is not
  asked about again, but only for the same build and only by that wrapper: it goes when the game stops,
  when the game's answers are forgotten wholly (SETTINGS-272), when the last wrapper leaves without
  having opened the game, and a new run of the game or another build asks again (SETTINGS-108). _(#1039)_
- **SETTINGS-826** A game that is blocked but still has an earlier Allow is told by one banner, its
  own (SETTINGS-117): the daemon's "Not read: <game> is blocked in Settings." for the same game is
  not shown beside it, as the paused banner takes the place of the "Launch it through Mabel"
  line (SETTINGS-115). A blocked game with no Allow still shows the daemon's line. _(#1039)_

## Settings: delete a game's built maps (#894, from #546)

A player can see what each game's maps take (Settings → Storage, SETTINGS-410 to 414) and can now
delete them, from the game's page and, for maps a removed plugin left, from Storage. _(For the lead
session's review, line by line: a route that removes files. Security design: the fields that go out
are one number, `freedBytes`, made by the core; the receiver is the page that asked.)_

- **SETTINGS-690** `POST /api/maps/delete` takes `{ "gameId": "<id>" }` and answers `{ "freedBytes": n }`.
  Its level is `paired` (a paired device or the PC, as for starting a build: PAIRING-70, listed in
  `tests/route-levels`), and a request from another site's page is refused (`fromOwnPage`) before any
  folder is read. Its refusals are fixed words with no path in them.
- **SETTINGS-691** It takes a game's id and never a path. The id must be a plain game id
  (`STORAGE_GAME_ID`) and is matched, as a whole name, against the folders under the maps folder;
  the text it was sent is never joined into a path. An id like `../x` or `a/b` is refused (400), and
  an id with no folder of maps is answered 404 "no maps are built for that game": nothing is removed.
  A loaded game's folder and the folder a removed plugin left are both known this way.
- **SETTINGS-692** It removes only what is under that game's own maps folder, and follows no link out
  of it: each entry is read without following links, a link inside the folder is removed as a link
  and what it points at is left whole, and a maps folder that is itself a link (or a file) is
  refused (409) and left as it is.
- **SETTINGS-693** It refuses (409, "the maps for that game are being built") while that game's
  build is running here, or while another program's build of it is (`extract-assets` in a terminal:
  MAP-106), and removes nothing. Another game's build doesn't stop it.
- **SETTINGS-694** `freedBytes` is measured as Storage measures (`folderBytes`, each hard-linked file
  once, links never followed): the game's folder before, minus after. Storage's kept answer
  (SETTINGS-413) is forgotten by the delete, so the next `GET /api/storage` has its total lower by
  exactly `freedBytes`, and the game is gone from "Built maps by game" (or left with only the small
  record of SETTINGS-695).
- **SETTINGS-695** After a delete the game doesn't go straight back to building as it is played: the
  PC keeps the player's no, the way a cancelled build is kept (MAP-81): a cancelled run of the
  installed asset code in the game's `.last-build.json`, so the build on launch (MAP-80) leaves it,
  until the plugin's asset code changes. The maps are then "not built", and Build still builds them.
  A game whose plugin isn't installed keeps nothing: the folder goes whole. The page agrees: a
  game whose last run was cancelled reads "Maps are not built", never "Maps are built as you play"
  (SETTINGS-716). _(Not the per-game hold of the open #954: that hold means the game's files are
  switched off, so the page would say the maps are paused and offer no Build. The cancelled record
  stays this delete's own, and a game held by it still offers Delete and keeps its hold.)_
- **SETTINGS-696** A game's page shows **Delete** in its Maps block, beside Build or Rebuild, when
  any of its maps are on the PC: built, or left by a build that was stopped (`someBuilt`,
  SETTINGS-716), or the PC can't tell (`unknown`, whose maps may be there), also when the game's
  files are off and there is no Build. It is a red outline and a red word (`SettingsButton` `danger`),
  only for a device that may change settings, and not while that game's build runs (Stop is there).
- **SETTINGS-697** Delete opens a popup, the only confirmation (SETTINGS-160 to 162): "Delete the maps
  for <game>?" Goes: its built maps and "freeing <size>", the size being the game's row in Storage;
  Stays: the game's files and saves, and the notes and pins. Under it, either that Build makes the
  maps again and they aren't built by themselves as the game is played until its plugin is updated
  (SETTINGS-695), or, where
  they can't be built again (the game's files are off, no game files were found, or the plugin isn't
  installed), that and why in the page's own words. Its buttons are **Delete** (red) and **Cancel**,
  which has the focus. When the PC can't say the size, the popup says "the space they take" and no number.
- **SETTINGS-698** **Storage** offers the same Delete on each row whose game no installed plugin lists
  ("Its plugin isn't installed or is hidden"), with the same popup (it says the maps can't be built
  again because the plugin isn't installed), only for a device that may change settings. A row for a
  game a plugin lists has none: its page is where Delete is. After a delete Storage reads the PC
  again, and shows the lower total; a read that fails is said beside the old sizes, which are marked
  as from before.
- **SETTINGS-699** A delete the PC refused or couldn't do leaves the popup open with its reason in it
  ("The PC didn't delete: …"), so the player never believes the space is free when it isn't; Cancel
  closes it and the reason is gone when it is opened again. A delete that worked closes the popup and
  the page reads the PC again. While the PC is answering ("Deleting…"), Cancel, Escape and a tap
  outside do nothing, so the answer, a failure included, is never lost.
- **SETTINGS-714** A build never starts in a game while its maps are being deleted. The PC marks the
  game "deleting" in the same tick as it asks whether its build runs, before anything is read, and
  clears it when the delete ends, however it ends. While it is marked, the cog's Build and the build
  on launch (MAP-80) are refused ("the maps for that game are being deleted"), and a second delete of
  it is refused (409, "already being deleted"). Another game's build or delete is not held.
- **SETTINGS-715** A delete that stops half way never leaves maps under a record that says they are
  built. The game's folder is renamed whole, in one step, to a name no game id can match
  (`.deleting-<id>`; a locked rename is retried briefly as `config/replace-file.ts` does). If the
  rename is refused nothing has changed, the answer is 500 "couldn't delete" and nothing is said gone.
  Then the player's no (SETTINGS-695) is written in the fresh folder, and last the renamed folder is
  removed. A removal that stops leaves the maps gone from the game's page, the no kept, and a leftover
  that the game's next delete clears first; the screens are told, and Storage forgets its answer,
  whenever anything went. _(Storage's total counts a leftover while it is there; it is not named as a game.)_
- **SETTINGS-716** The PC says whether a stopped build left maps (`someBuilt` on `none`: a manifest is
  there while no run was whole) and whether the last run was cancelled (`cancelled`). A page offers
  Delete for the first (SETTINGS-696) and, for the second, says "Maps are not built" in place of "Maps
  are built as you play" (SETTINGS-695), so the page and the popup agree.
- **SETTINGS-720** A game whose last run was cancelled (the player's no, or a delete) says nothing on its
  page about maps being built as you play: its headline is "Maps are not built" and the line
  "Your PC builds them slowly while you play, starting with where you are." is not there (it says
  "Your PC won't build them by itself."), since nothing is built by itself until Build is pressed (SETTINGS-695). A game that isn't cancelled keeps it.
- **SETTINGS-721** Mabel clears what an interrupted delete left (SETTINGS-715) when it starts: in its
  own maps folder, every entry that is a real folder (as the folder itself lists it, so a link is never
  followed) named exactly `.deleting-` and a game id is removed with all under it. A link, a file, or a
  folder of any other name there is left as it is, and nothing outside the maps folder is read or
  removed. A removal that fails (a file held open) is logged and the folder is kept for the next start:
  Mabel starts all the same.
- **SETTINGS-722** A delete whose maps went but whose renamed folder couldn't be removed all the way
  (SETTINGS-715) is not a failure: the PC answers 200 with `freedBytes` and `leftover: true`, the screens
  are told, and the popup says "The maps are gone, but some files couldn't be removed yet. Mabel
  removes them when it next starts." with Close, in place of "The PC didn't delete".

## Settings: a game image build may list several sha1s (#1059, from SETTINGS-48, 49)

Two dumps of one disc can differ in bytes the game never reads, so a plugin may pin each dump
someone has checked. It is still a list of exact images: nothing is read on a header alone.
_(Security design: the sha1s are plugin text, so only 40 hex digits are accepted at the boundary and
only hex, from the plugin's list or from the player's own file, is ever shown.)_

- **SETTINGS-827** An image build lists its sha1 either as `sha1` (one) or as `sha1s` (1 to 20), never
  both and never neither; each is 40 lower-case hex digits and none is listed twice. A build that is
  not an image lists neither. A manifest with `sha1s` needs `minSdk` of the sdk that reads it: an older
  core's strict schema refuses the key, so the plugin would not load at all. A build with `sha1` is
  unchanged.
- **SETTINGS-828** A game image is read when its sha1 is any one of those its build lists. An image
  whose sha1 is none of them is refused as before, never read on its header: the reason names the
  sha1 of the player's file and the plugin's, which with several is its first and how many more
  ("the plugin pins 34278d31… and 2 more"), on one short line however many are listed.
- **SETTINGS-829** The permission for an image build with several sha1s names each one, cut as one
  is now, up to three, then how many more: "Read <game> running in an emulator (<name>, <id>, sha1
  1a2b3c4d…, 5e6f7a8b…, 9c0d1e2f… and 2 more)"; so an update that swaps one listed sha1 for another
  does not read as it did before. A build with one reads exactly as SETTINGS-48 words it.
- **SETTINGS-830** An update that only adds a sha1 to an image build, or drops one, makes another
  permission in "May read", as one that pins another image does (SETTINGS-48): the new list is its
  own entry, since more files may be read than the player agreed to. Since 2027-01-01 an update waits
  for nothing by it (SETTINGS-905); the game's own "now wants to read" question goes by build id and does
  not come back. _(the lead, 2026-12-29; an update no longer waits for it, the maintainer, 2027-01-01)_
- **SETTINGS-833** A PC game's page in Settings → Games says in plain words where the game works,
  "Works with: …", made by the PC from the manifest's program builds (`programSystem`: a name ending
  `.exe` is a Windows program, any other a Linux one) and the core's own Windows list
  (`windows-programs.json`, WINGAME-03), never typed by a plugin: **the Linux version** for a Linux
  program, **the Windows version on Linux, through Proton** for a Windows program the core's list
  does not name for that plugin and game, and **the Windows version on Windows** for one it does
  name (on real Windows the core reads only listed programs, and those were tested there only, so a
  listed build never says Proton); a game with several kinds of build says each, in that order,
  joined with "; " and ending in a full stop. A game with no program build (read in an emulator,
  from a disc) has no line. The words are in one place (`packages/web/src/settings/game-where.ts`);
  the PC's fact is `where` on the game in the plugin listing. The support table's line and the
  site's are not built (#1050 item 1). _(the lead, #1050, 2026-12-29: the ticket's words; #1086
  review, 2026-12-29: Proton only for an unlisted program, the words)_
- **SETTINGS-831** A sha1 the daemon keeps for an image, in its cache of hashes, is the file's own
  and is never keyed by what a plugin lists, so a second plugin's list, or a later update's, finds
  the same saved hash.
- **SETTINGS-832** A plugin built for contract 4, whose builds say no kind, is refused when it is
  installed and every time plugins load, with the reason "built for plugin contract 4, this core
  speaks 5" (SETTINGS-50). Every build a manifest lists says its kind, so no permission's key is
  made from a name alone: a contract-5 build named `SH` with sha1 A and a contract-4 build named
  `SH@image:A` can't share a key, and the second is no update to the first. _(the lead,
  2026-12-29, #1067: the second would read a game by its header alone, under an allowance for one
  exact image)_
- **SETTINGS-834** The QR code of Add a device keeps a size that can be scanned at every window: a
  square at least 180 px a side (STEAMENTRY-15), on a phone on its side (932 x 430, 844 x 390,
  667 x 375) as on a phone upright or a Steam Deck; where the window is too short the page scrolls
  and the code does not shrink. _(the lead, 2026-12-29, #1096, on the pop-up it was in then: on a
  phone on its side the code was 0 px high, so there was nothing to scan)_
- **SETTINGS-887** The PC says on which systems each game can be read, Windows and Linux, made from
  three things and never typed: the plugin's manifest (a program build named `*.exe` is a Windows
  program, any other a Linux one, SETTINGS-833; an image build is a console's, told by the form of its
  build id, which each console in `PLATFORMS` names), the consoles that are read on Windows (a
  console says which emulator programs Windows opens for it, and only a name `EMULATOR_EXECUTABLES`
  opens counts), and the core's Windows list (`windows-programs.json`). A listed program reads on
  Windows, an unlisted `*.exe` only on Linux, through Proton; every console is read on Linux, and on
  Windows only one with an emulator Windows opens (today the PlayStation). A game's systems are
  those of all its builds. The function is `gameSystems` (`packages/daemon/src/plugins/game-systems.ts`);
  `readsOnWindows` (FIRSTRUN-32) is true for a plugin when any of its games reads on Windows, so an
  N64 or GameCube plugin no longer says so. _(#1313)_
- **SETTINGS-888** A game that says a system it cannot be read on fails a test: over every pinned
  plugin, each image build's id has the form of exactly one console, no game is read on no system, a
  game the Windows list names reads on Windows, and one reads on Windows only through a listed program or
  a console with a Windows emulator; a console that names a Windows emulator Windows does not open
  is refused. _(#1313)_
- _SETTINGS-889 (not built: a picture of the list goes to the maintainer first, design-calls.md) On
  Windows, Settings → Games lists the games that read on Windows first and the rest under "On Linux"
  (the two groups, each game with its system line, the count of each beside the total); on Linux the
  list is as it is. It reads `gameSystems`, which the plugin listing does not carry yet. (#1313)_

## Setting up Chat AI in steps

On 2026-12-29 the maintainer's browser asked them to type a model's name, with no list: "we need to
rethink this workflow". They approved a picture of four steps. SETTINGS-12, 13, 15, 16, 34, 36 and
37 are corrected to match; what a limit is and where it is enforced did not change.

What goes out: the key, to its own provider only (SETTINGS-25), in requests that cost nothing
(SETTINGS-36's list); nothing new goes to the PC (SETTINGS-26).

- **SETTINGS-835** Step 3 suggests two models for a type with a price table, each only while the
  provider's own list has it, and "Show all models" lists every one as rows, with a field that
  narrows them. The suggestions are one table (`ai-models.ts`), each with a price row. A line under a
  name is one the maintainer approved ("Quick. Can get puzzles wrong", "Better answers, slower") or
  what 100 questions cost; never our own claim of quality. A device with no model yet starts on the
  second suggestion; a chosen model that isn't suggested, whatever the type, has a row of its own, which
  says "Not in <provider>'s list now" when the list doesn't have it.
- **SETTINGS-836** Step 4, "Most it may use in a day", offers "About 50 questions", "About 200
  questions" and "Set my own limit", none marked until the player picks (SETTINGS-34). The limit is
  kept in tokens, at 2,900 sent and 200 back a question, as measured in a game of Majora's Mask, and
  for a model that always thinks its thinking too (SETTINGS-850). A saved limit never changes with the
  model: where it is no longer "About 50 questions" of the chosen one, it reads as its tokens.
  Each says "Up to about $X" at the chosen model's price, or with Fast AI responses on at the dearer
  of the two models'; a model with no known price shows no dollars. A monthly limit is kept when a row is picked and set under "Set my own limit", which
  starts from the limits there were, never from a row an arrow key passed.
- **SETTINGS-837** A finished step is one line, what was chosen, with Change. The AI and the key stay
  open together until the key is taken, and only then come the model and the limit, together until
  both are chosen. A step opened with Change, or one where an arrow key or typing may have more to
  come, stays open until a tap on a row, Enter or Done. A device set up before opens with every step
  finished.
- **SETTINGS-838** When the control in focus goes because its step closed, the focus moves to the
  next open step, or to Start chatting, so a keyboard or a controller never starts again from the
  top of the page; the same when the busy model's card comes or goes (in Chat it goes to the
  conversation), and "Check again" and the test question keep it while they ask. The Enter that
  closed a step presses nothing else, and neither does a second press by a key or a controller,
  within 300 ms, on what the setup has just focused.
- **SETTINGS-839** Chat and the test question give up when nothing at all arrives for 120 seconds
  before the first words (300 for a server of the player's own, which may be loading the model).
  Anything that arrives, a thinking model's event, a ping or a keep-alive comment, starts that wait
  again, up to ten minutes in all. A request that costs nothing gives up after 20 seconds. _(a
  request hung for more than 45 seconds, 2026-12-29; 45 seconds cut good slow answers, review the
  same day)_
- **SETTINGS-840** A model that can't answer now is shown on a card, in Chat under the question and in
  Settings. Turned away (503, 504, 529, or an overload in the stream), it says "<model> is busy" and
  "<provider> is turning requests away for now. Your key is fine."; given up on (SETTINGS-839),
  "<model> didn't answer in time" and "<provider> sent nothing back. It may still charge for the
  question.", or, when a ping or a thinking model's event had come, "<provider> was still at work, but
  no words of an answer came. It may still charge for the question.". Each has "Try again" and, when the provider's list has the other suggestion, "Use <it>
  for now", which changes the model and asks again. When the model is Fast AI responses' own, the
  card offers the chosen model instead, for that question alone. A 429 may be the player's own quota:
  it keeps the provider's words.
- **SETTINGS-841** "Start chatting" comes with the model and the limit, once the key step has its
  answer: dim until both are chosen, then it opens Chat. Once every step is finished and while no game
  runs, a line under it says that Chat opens once one is.
- **SETTINGS-842** Step 2 takes the key, with a link to the provider's own key page and "It stays on
  this device." Once the key has sat unchanged for a moment it is checked by itself, with requests
  that cost nothing: the model list, and for OpenRouter, whose list answers anyone, the key's own
  usage too. Only an answer that the key works closes the step by itself, and the line then says "Key
  works" ("Connected" for a server that may need no key). A key the provider refuses keeps the step
  open with the provider's own words: a 401, or a 400 from a provider at its own address, Google's
  only when its words are about the key. A check that couldn't be made (no network, a server that is
  down, a key that may not list models) keeps the step open too, with why, "Check again" and Done;
  Done, or Enter in the key's or the address's field, goes on, and the line says "Saved, not
  checked", with why and "Check again". Done stays while a changed address is checked, so the tap
  that leaves the address field counts: the step closes once the server answers, and stays open with
  why when it doesn't. Enter also closes the step when Change opened it. _(review,
  2026-12-29: the step closed under a key half typed, and the rest of it went into the model's
  field)_
- **SETTINGS-850** An Anthropic model that thinks before it answers is asked in the way its
  documentation takes, so no question is refused for it and no reply is cut short by thinking. Haiku
  5.5, Opus 5, Sonnet 5 and Sonnet 5.5 are told not to think first; Opus 5.6 and 5.5, Sonnet 5.6, Fable
  and Mythos always do, so they are asked for low effort. Their reply's cap has room for the thinking,
  as has that of a model Mabel doesn't know. Anthropic charges thinking as output, so costs and
  limits count 1,024 tokens of it a question, the room Anthropic says to add for a chat; it is not
  measured. The models suggested are Haiku 5.5 and Sonnet 5.6, which a device with no model starts on;
  one saved before stays as it was chosen. _(the lead, 2026-12-29: Opus 5.5 was sent a word for it that
  the documentation says it refuses)_

## Share, Help and the Danger zone (the maintainer, 2026-12-29)

From an approved picture: "I dont want the help dumped here, do we have a help page where you can
place your accordian & maybe we add an i button next to 'Turn this off on public WiFi'".

- **SETTINGS-843** Share with another device holds, in this order
  and no more: the switch, one line under it with an i (NETWORK-44), **Add a device**, and **Your
  devices**. No QR code, link, certificate, explanation or Factory reset is on it; what is wrong
  (the PC's own words, the disc's) is still said there. A device that can't add others (paired, not
  the primary) has "To add a device, use the primary device or the PC." in place of the button, and
  **This device**, its own row.
- **SETTINGS-844** A device is a row that opens on a press and closes on the next: its name, the
  guessed kind under a typed name, "Connected now" or when it was last seen ("Last seen yesterday,
  18:18"), the **Primary device** pill, a chevron. Open, it has **Rename**, and for a device that
  isn't the primary **Remove** and, on the PC, **Make primary** between them; each still asks as
  before (SETTINGS-742, PAIRING-79). When the PC's own browser is the primary the list starts with
  a row **This PC** that has the pill and does not open.
- **SETTINGS-845** Rename puts a field, **Name**, in place of the buttons, holding the typed
  name or nothing, with the guess as its hint, and the focus in it. Save or Enter sends it; the
  field stays with what was typed and the PC's words under it when the PC refuses; Cancel or Escape
  puts it away. The focus then goes back to **Rename**. An answer to a Save that comes after Cancel
  touches no field opened since; a refusal is then said on the device's row until the next Rename. The field and the buttons are 44 px or
  more, and the field's text 16 px or more, so iOS doesn't zoom.
- **SETTINGS-846** **Help** is a page of Settings, first in the Help group, `#settings/help`: questions
  under three titles, all closed, one answered at a time on the whole page. "Your games": "How do I set
  up Mabel with my game?", "My game doesn’t show up", "Where are my maps?". "Sharing with other
  devices": "It won’t connect", "The browser says it isn’t safe" (PAIRING-146),
  "Android won’t open the certificate" (PAIRING-147), "Is it safe on public Wi-Fi?",
  "What is the primary device?". "Anything
  else": "What does Mabel read and send?", "Still stuck?". The i of Share opens it
  a step under Share, `#settings/share/help`, with the public Wi-Fi question open and in view; the step
  before returns to Share. Mabel's certificate to compare is in the browser's answer on the PC's own
  page only, while other devices may connect (PAIRING-20). The answers hold on every device that can
  read them: a new code is made "on the PC or the primary device". Everything pressed is 44 px or more
  each way and lies over nothing else pressed; underlined text opens the browser, a button changes the
  page. _(the maintainer, 2026-12-31: "review what can go under help & expand it to match what should be
  there"; the drawing: "mock up looks good")_
- **SETTINGS-847** The i is a link of 44 x 44 px or more, named "Is it safe on public Wi-Fi?", that no
  part of the switch's own row covers: a press on it never turns sharing off, by touch, key or
  controller.
- **SETTINGS-848** Factory reset is in the Danger zone and nowhere else in the app. Where the device may
  not reset, its row keeps its place, icon and chevron, greyed, and a press says under it "Only the
  primary device or the PC can do this." and opens nothing; that line is there, empty, before the
  press, so a screen reader reads the words out. Replaces SETTINGS-422's sentence.
- **SETTINGS-901** "How do I set up Mabel with my game?" and "Still stuck?" in Help are the no-game
  page's own answers (SHELL-58, 59, 71, 76, 78), drawn from the same place, never a second copy. The
  first has an address, `#settings/help/set-up`, which opens Help with it open and in view, after a
  reload too; "How to set up a game", on the card at the top of Settings (SETTINGS-896), goes there.
  "My game doesn’t show up" has one too, `#settings/help/no-show`, where "What to try" goes (SETTINGS-897).
  _(the maintainer, 2026-12-31: "it goes to the readme & is pretty useless, we wrote out some text for a
  page, why can we just not have that under Settings->Help and then the link stays in app to the
  settings->help redirect")_
- **SETTINGS-902** "My game doesn’t show up" says to look on the games list, whose page for the game
  names the version that works; that compressed discs can't be read; that after a Not now it asks again
  when the game is started again; how a Never is undone (Remove permissions, SETTINGS-119), with a button
  that opens Permissions; and, on a PC that says it isn't
  Windows, to start the game again if it was running when it was set up.
- **SETTINGS-903** "Where are my maps?" says they are built once from the player's own copy, that each
  shows as it is built, where to build after a Not now, and that a game's page says where Mabel looked
  for its files, with a button that opens Supported games.
- **SETTINGS-904** "What does Mabel read and send?" says in four lines what `PRINCIPLES.md` promises: it
  reads the game and never changes it or its saves; no account, no tracking, and what Chat sends to the
  AI the player chose; a problem report only when sent; and what it goes online for.
- **SETTINGS-882** The models we have tried are one small table (`ai/tried-models.ts`): the type, the
  model, the date, what was asked, one line on why, and whether it did well. The table holds only
  what a test showed (Gemini 3.8 Flash worked out a Majora's Mask switch room; the smaller 3.5
  Flash-Lite, given the same facts, still missed the block in the doorway), parses, and has a date
  on every row, so an old name is easy to see and replace. No model is named that we have not tried.
  _(the maintainer, 2026-12-30, #1173; logic only, no screen yet)_
- **SETTINGS-883** In a type's model list the tried models that the provider still lists come first,
  in the table's order, each with its line on why; every other model follows unchanged and is still
  free to pick. A tried name the provider no longer lists is never shown.
- **SETTINGS-884** A device with no model yet starts on a tried model that did well, when the provider
  lists one; a model the player chose is never replaced.
- **SETTINGS-885** A type we have not tried says so plainly: "We haven't tried these. Pick a bigger
  one for puzzles." A type with a tried model has no such line.
- **SETTINGS-886** The price beside a model is the price table's, as before; the tried table adds no
  price and no claim about one.

## Settings: which tabs show on this device (#316)

**Decided (the maintainer, 2026-12-23):** choosing which tabs show comes back, one setting per
device for every game, with Chat hidden until the player adds an AI key. **Decided (the maintainer,
2026-12-31):** the page's look is approved ("tabs looks fine", and their yes to the six new reference
pictures), as drawn in the real app.

- **SETTINGS-862** Under This device, after Chat AI, Settings lists **Tabs**. Its address is
  `#settings/tabs`, its page is titled "Tabs on this device" and its breadcrumbs are Settings,
  then Tabs. The page is one column, one row for each tab the playing game offers (Map, Inventory,
  Missions, Reference, Chat), each a switch with its state as a mark and a word ("Shown" or
  "Hidden"). A tab the game doesn't offer has no row and stays out of the bar whatever was chosen.
- **SETTINGS-863** A switch hides or shows its tab in the bar at once, on this device, for every
  game, and the choice is still there after a reload. It is saved on the device beside the other
  settings (not on the PC); what is read back is checked once, and a value that is missing,
  unreadable or names no tab means the player hid nothing.
- **SETTINGS-864** At least one tab stays on: the last tab shown has its switch off-limits and
  the sentence "At least one tab stays on." under it. Settings is not a tab and is always
  reachable from the cog. Where the saved choice would leave a game no tab at all (a game that
  offers only tabs this device hid), the game's first tab shows.
- **SETTINGS-865** Hiding the tab in front moves to the first tab left in the bar. Showing a tab
  again puts it back in its usual place.
- **SETTINGS-866** Chat is hidden until an AI is set up on this device (the same "set up" Chat
  itself asks, CHAT-13), then shows by itself. A player who switched Chat off keeps it off after an
  AI is set up. A device with an AI already set up, and nothing hidden, sees no change.
- **SETTINGS-867** While no AI is set up, Chat's row reads "Hidden until you set up an AI." with a
  link "Set up an AI" to the Chat AI page, and no switch; Chat is still there in Settings, and once
  an AI is set up it is a row like the others.
- **SETTINGS-868** While Chat is hidden, a button whose only job is to ask Chat (CHAT-13's asking
  buttons, Ask Guide) is not drawn, and Chat AI's "Start chatting" is not drawn once the player has
  hidden Chat; links that go to the Map, a page or a pin go where they went before. With no AI
  this is CHAT-13's rule already. _(the lead's call for the first draft, 2026-12-31; not yet the maintainer's)_
- **SETTINGS-869** Guide tabs the player added are their own: this list neither shows nor hides
  them.
- **SETTINGS-870** The Chat row of the Tabs page, while it waits for an AI, reads like the rows above
  it: the name, then its state as a mark and a word ("○ Hidden until you set up an AI."), and its
  **Set up an AI** link is a touch box 44 px high, in the app's own link colour. _(Found in an iPad's engine,
  2027-01-01: it was the browser's dark blue on the dark card, 1.8:1.)_
