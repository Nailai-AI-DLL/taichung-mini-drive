// Match the half-open tile domain. Only record poses with room for a full chassis.
export function recoveryZone(bounds: readonly number[], x: number, z: number) {
  const [west, north, east, south] = bounds;
  if (!(x >= west && x < east && z >= north && z < south)) return 'outside';
  return Math.min(x - west, east - x, z - north, south - z) >= 3 ? 'safe' : 'edge';
}

// Compare terrain-relative support so a hillside is not mistaken for a bridge.
export function roadLayer(relativeY: number, tolerance: number) {
  return Math.abs(relativeY) <= tolerance ? 0 : Math.sign(relativeY);
}

export function compatibleDeck(from: number, to: number, tolerance: number) {
  return roadLayer(from, tolerance) === roadLayer(to, tolerance) &&
    Math.abs(from - to) <= tolerance;
}
