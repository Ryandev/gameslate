- **NEXT** (PAIRING-120 to 124): the bodies a device posts to pair take one word of its own, whether
  it has a touch screen, so an iPad whose Safari reads as a Mac is named "iPad" in the Devices list.
  `PairingSpendBodySchema` (`POST /api/pairing/pair`) gains an optional `touch` boolean, and the new
  `PairingClaimBodySchema` (`POST /api/pairing/claim`) is `{ touch?: boolean }`; both stay strict,
  so any other key is still refused. The PC only picks between its own fixed names with it and it
  decides no level. No plugin is affected: a plugin never posts to these routes.
