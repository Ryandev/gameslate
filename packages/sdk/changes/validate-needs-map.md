- **NEXT** (PLUGINS-60): `gameslate-plugin validate` refuses a plugin with a pack whose game has a map
  (it doesn't say `panels: { map: false }`) but neither `registry/games/<id>/manifest.json` nor asset
  code that builds that game's maps: the problem starts `map:` and names the missing file. A plugin
  that passed before without one now fails validate; add the manifest, or `panels: { map: false }` if
  the game has no space to map.
