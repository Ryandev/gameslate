- **NEXT** (REPORTS-57): a plugin's `describe`, called once as it loads, is held to the load's time budget (3 s) and
  no longer to a live poll's (250 ms), so a plugin with many games isn't refused on a busy PC. A poll keeps 250 ms.
