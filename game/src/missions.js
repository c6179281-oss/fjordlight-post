// missions.js — the morning's mail run: eight glowing post rings and two parcel drops,
// interleaved up the fjord and back, then home to the runway. One job: the objective list,
// pass/drop detection, and scoring. Rendering the rings lives in render-terrain.js.

import { RAFTS, RUNWAY, channelCentreX, clamp, distance2d } from './world.js';

// A ring is a circle in 3D: centre, radius, and the direction of travel through it.
function ringAt(z, altitude, xOffset, travelHeading, label) {
  return {
    kind: 'ring', label,
    x: channelCentreX(z) + xOffset, y: altitude, z,
    radius: 46, heading: travelHeading,
  };
}
function dropAt(raft, label) {
  return { kind: 'drop', label, x: raft.x, y: 6, z: raft.z, radius: raft.radius, raft };
}

// The route: take off north, climb the fjord threading rings, drop on the North Raft,
// push on to the far end, drop again, then ride the west wall home and land southbound.
export function buildRoute() {
  const north = 0, south = Math.PI;
  return [
    { kind: 'takeoff', label: 'Take off — full throttle, rotate at 130 km/h', x: RUNWAY.centreX, y: 90, z: RUNWAY.centreZ - 520, radius: 90 },
    ringAt(980, 185, -60, north, 'Post ring 1 — over the home reach'),
    ringAt(330, 225, 40, north, 'Post ring 2 — past the waterfall'),
    dropAt(RAFTS[0], 'Drop parcel 1 on the North Raft (Space)'),
    ringAt(-780, 255, -30, north, 'Post ring 3 — lighthouse reach'),
    ringAt(-1330, 285, 50, north, 'Post ring 4 — into the high fjord'),
    dropAt(RAFTS[1], 'Drop parcel 2 on the Far Raft (Space)'),
    ringAt(-1080, 300, -430, south, 'Post ring 5 — turn for home, west wall'),
    ringAt(-460, 270, -460, south, 'Post ring 6 — cabins below'),
    ringAt(240, 235, -430, south, 'Post ring 7 — waterfall on your left'),
    ringAt(920, 195, -520, south, 'Post ring 8 — last ring, line up the strip'),
    { kind: 'land', label: 'Land on the runway, heading south', x: RUNWAY.centreX, y: RUNWAY.elevation + 10, z: RUNWAY.centreZ - 240, radius: 120 },
  ];
}

export function createMissionState() {
  return {
    route: buildRoute(),
    index: 0,
    score: 0,
    ringsHit: 0, ringsCentred: 0,
    drops: [],               // { score, distance, label } per parcel
    parcelsLeft: 2,
    startedAt: null, finishedAt: null,
    landingGrade: null,
    log: [],                 // short strings for the results screen
  };
}

export const currentObjective = (mission) => mission.route[mission.index] ?? null;
export const routeComplete = (mission) => mission.index >= mission.route.length;

// Did the plane just cross the ring's plane inside the hoop? prev/next are positions.
// Returns centre distance in metres when the crossing happens, otherwise null.
export function ringCrossing(ring, prev, next) {
  // Ring plane normal = direction of travel.
  const nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
  const sidePrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const sideNext = (next.x - ring.x) * nx + (next.z - ring.z) * nz;
  if (sidePrev === 0 || Math.sign(sidePrev) === Math.sign(sideNext)) return null;
  const t = Math.abs(sidePrev) / (Math.abs(sidePrev) + Math.abs(sideNext));
  const cx = prev.x + (next.x - prev.x) * t;
  const cy = prev.y + (next.y - prev.y) * t;
  const cz = prev.z + (next.z - prev.z) * t;
  return Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
}

// Score a threaded ring: base points, a centre bonus, and a small fuel top-up so a
// clean run never starves. Returns the points earned.
export function scoreRing(mission, plane, centreDistance) {
  const centred = centreDistance < 15;
  const points = 400 + Math.round(clamp(1 - centreDistance / 46, 0, 1) * 350) + (centred ? 150 : 0);
  mission.score += points;
  mission.ringsHit += 1;
  if (centred) mission.ringsCentred += 1;
  plane.fuel = clamp(plane.fuel + 7, 0, 100);
  mission.log.push(`${centred ? 'Centred' : 'Threaded'} ring (+${points}, +fuel)`);
  return points;
}

// Score a parcel splashdown by distance from the raft bullseye.
export function scoreDrop(mission, objective, splashX, splashZ) {
  const distance = distance2d(splashX, splashZ, objective.x, objective.z);
  let points = 0, verdict = 'lost in the fjord';
  if (distance <= 14) { points = 900; verdict = 'bullseye on the raft'; }
  else if (distance <= objective.radius) { points = 650; verdict = 'on the raft'; }
  else if (distance <= objective.radius * 2.1) { points = 300; verdict = 'close — boat crew fished it out'; }
  else if (distance <= objective.radius * 3.6) { points = 120; verdict = 'wide, but recovered'; }
  mission.score += points;
  mission.drops.push({ score: points, distance: Math.round(distance), verdict });
  mission.log.push(`Parcel: ${verdict}, ${Math.round(distance)} m out (+${points})`);
  return { points, distance, verdict };
}

// Landing points by touchdown quality, plus hull and fuel left in the tank.
export function scoreLanding(mission, plane, touchdownEvent) {
  const table = {
    'landing-greased': [1000, 'Greased it — barely a chirp'],
    'landing-good': [750, 'Good landing'],
    'landing-firm': [450, 'Firm arrival, teeth intact'],
  };
  const [base, label] = table[touchdownEvent] ?? [0, 'Arrival'];
  const hullBonus = Math.round(plane.hull * 4);
  const fuelBonus = Math.round(plane.fuel * 2);
  const points = base + hullBonus + fuelBonus;
  mission.score += points;
  mission.landingGrade = label;
  mission.log.push(`${label} (+${base}, hull +${hullBonus}, fuel +${fuelBonus})`);
  return points;
}

// Time bonus for a brisk run; the mail should not dawdle.
export function scoreTime(mission, elapsedSeconds) {
  const points = Math.max(0, Math.round((420 - elapsedSeconds) * 2));
  mission.score += points;
  if (points > 0) mission.log.push(`Brisk delivery (+${points})`);
  return points;
}

export function finalGrade(score) {
  if (score >= 8200) return { letter: 'S', title: 'Postmaster of the Fjord' };
  if (score >= 6800) return { letter: 'A', title: 'Dawn Patrol Regular' };
  if (score >= 5200) return { letter: 'B', title: 'Reliable Mail Pilot' };
  if (score >= 3400) return { letter: 'C', title: 'The Mail Mostly Arrived' };
  return { letter: 'D', title: 'The Fjord Keeps Its Secrets' };
}

export function advanceObjective(mission) {
  mission.index += 1;
  return currentObjective(mission);
}
