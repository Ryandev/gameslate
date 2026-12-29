- **NEXT** (PLUGINS-09): `InstalledInfo` (a plugin's `installed` in `GET /api/plugins`) no longer has
  `previous`, the version kept for a rollback: there is no rollback. A version that fails its checks
  or doesn't load is dropped and the working one kept, and `checkError` then reads "<version>
  couldn't be installed: <the reason>, <the working version> is still in use". Nothing else changes
  in the shape.
