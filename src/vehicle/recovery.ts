// Match the half-open tile domain. Only record poses with room for a full chassis.
export function recoveryZone(bounds: readonly number[], x: number, z: number) {
  const [west, north, east, south] = bounds;
  if (!(x >= west && x < east && z >= north && z < south)) return 'outside';
  return Math.min(x - west, east - x, z - north, south - z) >= 3 ? 'safe' : 'edge';
}
