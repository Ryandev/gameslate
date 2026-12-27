- **NEXT** (MAP-544 to MAP-551, #829): a map layer may carry `camera`, twelve numbers (a 3x4 matrix,
  row by row), the camera its picture was painted from: `[pu, pv, w] = camera * [x, y, z, 1]`,
  `u = pu / w`, `v = pv / w` in the floor's viewBox units. The core places anything on that floor
  by it instead of by `affine`; `affine`, `headingSign` and `headingOffsetDeg` still give the
  facing in the game's units, and state, pins and notes stay in those units. A place behind the
  camera (`w <= 0`) is not drawn, tilt and rotation are off on the floor, and a tap that meets no
  plane in front of the camera drops no note. `worldToMapPoint` may answer `behindCamera`, and
  `findMapPointToWorld` answers nothing where a tap misses. A layer without `camera` is placed as
  before. An older core ignores the field and draws the floor by `affine`, so a plugin using it
  requires the sdk that holds it.
