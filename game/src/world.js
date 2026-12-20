// world.js — the fjord itself: terrain height field, runway, and every placed landmark.
// One job: describe WHERE things are. Rendering lives in render-terrain.js, rules in missions.js.
//
// Coordinate system (metres): x = east, z = south, y = up. Heading 0 faces north (-z),
// heading 90 faces east (+x). The fjord channel snakes north-south through the middle,
// pine slopes climb away from the water, and snow peaks close the horizon on both sides.

export const WORLD = {
  halfExtent: 2800,          // playable square is 2*halfExtent across
  waterLevel: 0,             // fjord surface height
  ceiling: 900,              // soft altitude ceiling; the model eases the nose down above it
  sunAzimuth: -0.9,          // sunrise sits low over the eastern peaks (radians, for shading)
  sunElevation: 0.16,
};

// The runway: a flat strip on a grassy bench west of the fjord, aligned north-south.
// Take off heading north, land heading south on the way home.
export const RUNWAY = {
  centreX: -1080,
  centreZ: 1620,
  length: 760,
  width: 86,
  elevation: 22,
  heading: 0,                // the take-off direction (north)
};

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
export const distance2d = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Deterministic value-noise so the fjord looks the same on every load and in every screenshot.
function hashNoise(ix, iz) {
  let h = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
function valueNoise(x, z, scale) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hashNoise(ix, iz), b = hashNoise(ix + 1, iz);
  const c = hashNoise(ix, iz + 1), d = hashNoise(ix + 1, iz + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}
export function ridgeNoise(x, z) {
  // Two octaves, sharpened so slopes read as ridges rather than dunes.
  const broad = valueNoise(x, z, 640);
  const detail = valueNoise(x + 900, z - 400, 210);
  return Math.pow(broad * 0.72 + detail * 0.28, 1.35);
}

// The fjord channel centreline: a lazy S-curve so the route keeps turning gently.
export function channelCentreX(z) {
  return 380 * Math.sin(z * 0.00055) + 170 * Math.sin(z * 0.00135 + 1.2);
}

// Height of the ground (or fjord bed) at a point. Water is anything at or below waterLevel.
export function terrainHeight(x, z) {
  const fromChannel = Math.abs(x - channelCentreX(z));
  const shore = smoothstep(330, 1150, fromChannel);       // 0 in the water, 1 high on the slopes
  let height = -14 + shore * shore * 560;
  height += shore * ridgeNoise(x, z) * 430;               // craggy relief on the mountain walls
  height += smoothstep(2100, 2800, Math.abs(z)) * 260;    // the fjord closes at both ends
  height += smoothstep(2200, 2800, Math.abs(x)) * 200;
  // A grassy bench for the airfield and village: flatten toward runway elevation nearby.
  const bench = 1 - smoothstep(340, 780, distance2d(x, z, RUNWAY.centreX, RUNWAY.centreZ + 60));
  height = lerp(height, RUNWAY.elevation, bench * 0.96);
  // An approach valley along the runway axis, so take-off north and the southbound
  // final approach fly over meadow instead of through the western mountain wall.
  const corridorAcross = 1 - smoothstep(200, 560, Math.abs(x - RUNWAY.centreX));
  const corridorAlong = smoothstep(280, 720, z) * (1 - smoothstep(2350, 2750, z));
  height = lerp(height, RUNWAY.elevation + 6, corridorAcross * corridorAlong * 0.94);
  // A small flat apron for the lighthouse point on the east shore.
  const point = 1 - smoothstep(90, 320, distance2d(x, z, LIGHTHOUSE.x, LIGHTHOUSE.z));
  height = lerp(height, 16, point * 0.9);
  return height;
}

export function isOverWater(x, z) {
  return terrainHeight(x, z) <= WORLD.waterLevel + 1;
}

// Is a point on the runway strip itself (used for take-off roll and landing checks)?
export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.centreX) <= RUNWAY.width / 2 + margin
    && Math.abs(z - RUNWAY.centreZ) <= RUNWAY.length / 2 + margin;
}

// ---- Landmarks -------------------------------------------------------------

export const LIGHTHOUSE = { x: 760, z: -420, height: 92 };
export const WATERFALL = { x: 980, z: 620, topY: 330, drop: 320 };

// Red cabins with turf roofs cluster on both shores; a few sit by the airfield.
function buildCabins() {
  const cabins = [];
  const clusters = [
    { x: -760, z: 1180, n: 7 }, { x: -700, z: 420, n: 5 }, { x: 720, z: 980, n: 6 },
    { x: 820, z: -60, n: 5 }, { x: -820, z: -780, n: 6 }, { x: 700, z: -1250, n: 5 },
    { x: -880, z: 2050, n: 4 },
  ];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (const cluster of clusters) {
    for (let i = 0; i < cluster.n; i++) {
      const x = cluster.x + (rand() - 0.5) * 260;
      const z = cluster.z + (rand() - 0.5) * 300;
      const y = terrainHeight(x, z);
      if (y < 3 || y > 190) continue;                    // keep cabins on the shore shelf
      cabins.push({ x, z, y, w: 16 + rand() * 10, d: 13 + rand() * 8, h: 9 + rand() * 4, rot: rand() * Math.PI });
    }
  }
  return cabins;
}

// Fishing boats ride the channel; each gets a slow drift phase for bobbing.
function buildBoats() {
  const boats = [];
  const spots = [1500, 1050, 480, -80, -620, -1080, -1560, 1900];
  spots.forEach((z, i) => {
    const x = channelCentreX(z) + (i % 2 === 0 ? -150 : 170);
    boats.push({ x, z, heading: (i * 0.9) % Math.PI, phase: i * 1.7, hull: i % 3 });
  });
  return boats;
}

// Hot-air balloons drift over the slopes — pretty, and a gentle thing not to hit.
function buildBalloons() {
  return [
    { x: -520, y: 430, z: 300, r: 34, hue: 0, phase: 0.4 },
    { x: 620, y: 500, z: -900, r: 40, hue: 1, phase: 2.1 },
    { x: -350, y: 560, z: -1650, r: 30, hue: 2, phase: 4.0 },
    { x: 480, y: 380, z: 1450, r: 28, hue: 3, phase: 5.3 },
  ];
}

// Pine trees: thousands of points on the green band of the slopes, drawn as cones.
// Generated once with a seeded walk so screenshots are reproducible.
function buildPines() {
  const pines = [];
  let seed = 1234567;
  const rand = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 5200 && pines.length < 2400; i++) {
    const x = (rand() - 0.5) * 5200;
    const z = (rand() - 0.5) * 5200;
    const y = terrainHeight(x, z);
    if (y < 6 || y > 330) continue;                      // pines stop below the snowline
    if (onRunway(x, z, 90)) continue;
    pines.push({ x, z, y, h: 22 + rand() * 26, tone: rand() });
  }
  return pines;
}

export const CABINS = buildCabins();
export const BOATS = buildBoats();
export const BALLOONS = buildBalloons();
export const PINES = buildPines();

// Target rafts for the two parcel drops, moored in the channel with a painted bullseye.
export const RAFTS = [
  { x: channelCentreX(-260) - 40, z: -260, radius: 58, name: 'North Raft' },
  { x: channelCentreX(-1720) + 60, z: -1720, radius: 58, name: 'Far Raft' },
];
