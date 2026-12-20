// render-terrain.js — the sunrise fjord in 3D on a 2D canvas: camera projection, sky,
// low-poly terrain mesh, water, runway, and every landmark (cabins, lighthouse, boats,
// balloons, waterfall, pines, post rings, target rafts). One job: draw the world.
// The aircraft itself is render-plane.js; instruments are hud.js.

import { BALLOONS, BOATS, CABINS, LIGHTHOUSE, PINES, RAFTS, RUNWAY, WATERFALL, WORLD, channelCentreX, clamp, lerp, terrainHeight } from './world.js';
import { forwardVector, rightVector, upVector } from './flight-model.js';

// ---- Camera ----------------------------------------------------------------
// Chase view sits behind and above the plane; cockpit view sits at the pilot's eyes.
export function makeCamera(plane, view) {
  const fwd = forwardVector(plane);
  const right = rightVector(plane);
  const up = upVector(plane);
  if (view === 'cockpit') {
    return {
      pos: { x: plane.x + fwd.x * 4 + up.x * 2.2, y: plane.y + fwd.y * 4 + up.y * 2.2, z: plane.z + fwd.z * 4 + up.z * 2.2 },
      fwd, right, up,
    };
  }
  // Chase: pull back along the heading (not the pitch, so dives stay readable),
  // lift above the tail, and look slightly down the flight path.
  const back = 68, lift = 20;
  const pos = {
    x: plane.x - Math.sin(plane.heading) * back,
    y: plane.y + lift - Math.sin(plane.pitch) * 18,
    z: plane.z + Math.cos(plane.heading) * back,
  };
  const look = { x: plane.x + fwd.x * 90, y: plane.y + fwd.y * 90 - 4, z: plane.z + fwd.z * 90 };
  const f = norm(sub(look, pos));
  // Keep a hint of the plane's bank in the chase camera so turns feel physical.
  const worldUp = { x: Math.sin(plane.roll) * 0.45 * Math.cos(plane.heading), y: 1, z: Math.sin(plane.roll) * 0.45 * Math.sin(plane.heading) };
  const r = norm(cross(f, worldUp));
  const u = cross(r, f);
  return { pos, fwd: f, right: r, up: u };
}

// A free look-at camera, used for the title screen's scenic angle on the parked plane.
export function makeLookCamera(pos, look) {
  const fwd = norm(sub(look, pos));
  const right = norm(cross(fwd, { x: 0, y: 1, z: 0 }));
  const up = cross(right, fwd);
  return { pos, fwd, right, up };
}

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
function norm(v) { const m = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / m, y: v.y / m, z: v.z / m }; }

// ---- Projector -------------------------------------------------------------
// Turns world points into screen points, clipping polygons against the near plane
// so the ground never tears open at the bottom of the frame.
export class Projector {
  constructor(ctx, width, height, camera) {
    this.ctx = ctx; this.w = width; this.h = height; this.cam = camera;
    this.focal = height * 0.92;
  }
  toCamera(p) {
    const rel = sub(p, this.cam.pos);
    return { x: dot(rel, this.cam.right), y: dot(rel, this.cam.up), z: dot(rel, this.cam.fwd) };
  }
  project(p) {
    const c = this.toCamera(p);
    if (c.z < 2) return null;
    return { x: this.w / 2 + (c.x / c.z) * this.focal, y: this.h / 2 - (c.y / c.z) * this.focal, depth: c.z, scale: this.focal / c.z };
  }
  // Filled polygon from world points; returns mean depth or null when fully behind.
  polygon(points, fill, stroke = null, lineWidth = 1) {
    let cam = points.map((p) => this.toCamera(p));
    cam = clipNear(cam, 3);
    if (cam.length < 3) return null;
    const ctx = this.ctx;
    ctx.beginPath();
    let depth = 0;
    cam.forEach((c, i) => {
      const sx = this.w / 2 + (c.x / c.z) * this.focal;
      const sy = this.h / 2 - (c.y / c.z) * this.focal;
      depth += c.z;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
    return depth / cam.length;
  }
  line(a, b, stroke, lineWidth = 1) {
    const pa = this.project(a), pb = this.project(b);
    if (!pa || !pb) return;
    const ctx = this.ctx;
    ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y);
    ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke();
  }
  disc(centre, radius, fill) {
    const p = this.project(centre);
    if (!p) return null;
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1, radius * p.scale), 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill();
    return p;
  }
}

function clipNear(points, near) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const aIn = a.z >= near, bIn = b.z >= near;
    if (aIn) out.push(a);
    if (aIn !== bIn) {
      const t = (near - a.z) / (b.z - a.z);
      out.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: near });
    }
  }
  return out;
}

// ---- Colour helpers ---------------------------------------------------------
function mixColour(a, b, t) {
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}
const FOG = [246, 205, 164];            // warm sunrise haze
function fogged(colour, depth) {
  const t = clamp((depth - 700) / 2600, 0, 0.82);
  return mixColour(colour, FOG, t);
}

// Terrain colour by height band and slope, lit from the low eastern sun.
function terrainColour(height, slope, x, z) {
  if (height <= 1) {
    // Fjord water: deep teal with a sun-glitter lane where the channel catches the light.
    const glitter = Math.max(0, Math.sin(x * 0.11 + z * 0.043) * Math.sin(z * 0.09 - x * 0.02));
    const base = [24, 105, 116];
    const sparkle = [86, 178, 178];
    return mixColour(base, sparkle, glitter * glitter * 0.3);
  }
  let colour;
  if (height < 9) colour = [196, 178, 138];                        // shingle shore
  else if (height < 120) colour = [86, 140, 74];                   // meadow green
  else if (height < 300) colour = [52, 102, 66];                   // pine forest floor
  else if (height < 405) colour = [112, 104, 96];                  // bare rock
  else colour = [240, 238, 242];                                   // snow
  const shade = clamp(1 - slope * 0.55, 0.55, 1.12);
  return `rgb(${Math.round(colour[0] * shade)},${Math.round(colour[1] * shade)},${Math.round(colour[2] * shade)})`;
}
function parseRgb(text) {
  const m = text.match(/\d+/g).map(Number);
  return [m[0], m[1], m[2]];
}

// ---- Sky --------------------------------------------------------------------
function drawSky(ctx, w, h, projector, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#2c4a72');
  grad.addColorStop(0.38, '#7fa6c4');
  grad.addColorStop(0.62, '#f4c48d');
  grad.addColorStop(0.78, '#f9dcae');
  grad.addColorStop(1, '#e8b98a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // The sun itself, low over the eastern ridge, with a warm halo.
  const sunDir = {
    x: Math.sin(WORLD.sunAzimuth + Math.PI / 2) * Math.cos(WORLD.sunElevation),
    y: Math.sin(WORLD.sunElevation),
    z: -Math.cos(WORLD.sunAzimuth + Math.PI / 2) * Math.cos(WORLD.sunElevation),
  };
  const cam = projector.cam;
  const sunCam = { x: dot(sunDir, cam.right), y: dot(sunDir, cam.up), z: dot(sunDir, cam.fwd) };
  if (sunCam.z > 0.05) {
    const sx = w / 2 + (sunCam.x / sunCam.z) * projector.focal;
    const sy = h / 2 - (sunCam.y / sunCam.z) * projector.focal;
    const halo = ctx.createRadialGradient(sx, sy, 4, sx, sy, h * 0.55);
    halo.addColorStop(0, 'rgba(255,236,190,0.95)');
    halo.addColorStop(0.12, 'rgba(255,205,140,0.55)');
    halo.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(sx, sy, h * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3d0';
    ctx.fill();
  }

  // Dawn clouds: flat-bottomed pink billboards parked at fixed bearings.
  const clouds = [
    [-1600, 640, -2200, 520], [900, 720, -2400, 640], [2200, 600, -900, 460],
    [-2300, 680, 400, 560], [400, 800, 2400, 700], [-900, 760, 2300, 520],
  ];
  for (const [cx, cy, cz, size] of clouds) {
    const p = projector.project({ x: cam.pos.x + cx, y: cy, z: cam.pos.z + cz });
    if (!p) continue;
    const rw = size * p.scale, rh = rw * 0.16;
    ctx.fillStyle = 'rgba(255,214,196,0.5)';
    for (const [ox, oy, s] of [[0, 0, 1], [-0.4, 0.12, 0.7], [0.42, 0.1, 0.75], [0.1, -0.22, 0.6]]) {
      ctx.beginPath();
      ctx.ellipse(p.x + ox * rw, p.y + oy * rh, rw * 0.5 * s, rh * s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  void time;
}

// ---- Terrain mesh ------------------------------------------------------------
function drawTerrain(ctx, projector) {
  const cam = projector.cam.pos;
  const step = 112, extent = 2500;
  const originX = Math.round(cam.x / step) * step;
  const originZ = Math.round(cam.z / step) * step;
  const cells = [];
  for (let gx = -extent; gx < extent; gx += step) {
    for (let gz = -extent; gz < extent; gz += step) {
      const x0 = originX + gx, z0 = originZ + gz;
      const corners = [
        { x: x0, z: z0 }, { x: x0 + step, z: z0 },
        { x: x0 + step, z: z0 + step }, { x: x0, z: z0 + step },
      ].map((c) => ({ ...c, y: Math.max(terrainHeight(c.x, c.z), 0) }));
      const centre = {
        x: x0 + step / 2, z: z0 + step / 2,
        y: corners.reduce((s, c) => s + c.y, 0) / 4,
      };
      const depth = projector.toCamera(centre).z;
      if (depth < -step) continue;
      const slope = Math.max(...corners.map((c) => c.y)) - Math.min(...corners.map((c) => c.y));
      cells.push({ corners, centre, depth, slope: slope / step });
    }
  }
  cells.sort((a, b) => b.depth - a.depth);                 // painter's algorithm, far first
  for (const cell of cells) {
    const raw = terrainColour(cell.centre.y, cell.slope, cell.centre.x, cell.centre.z);
    projector.polygon(cell.corners, fogged(parseRgb(raw), cell.depth));
  }
}

// ---- Runway -------------------------------------------------------------------
function drawRunway(ctx, projector, time) {
  const { centreX: cx, centreZ: cz, length, width, elevation: y } = RUNWAY;
  const hw = width / 2, hl = length / 2;
  // Asphalt strip in slices so it clips cleanly when the camera is low over it.
  for (let i = 0; i < 10; i++) {
    const z0 = cz - hl + (length / 10) * i, z1 = z0 + length / 10;
    projector.polygon([
      { x: cx - hw, y: y + 0.7, z: z0 }, { x: cx + hw, y: y + 0.7, z: z0 },
      { x: cx + hw, y: y + 0.7, z: z1 }, { x: cx - hw, y: y + 0.7, z: z1 },
    ], i % 2 ? '#3d434c' : '#434a54');
  }
  // Threshold piano keys at both ends and a dashed centreline.
  for (const endSign of [-1, 1]) {
    for (let k = -2; k <= 2; k++) {
      const x = cx + k * 15;
      const z = cz + endSign * (hl - 26);
      projector.polygon([
        { x: x - 4.5, y: y + 1.1, z: z - 18 }, { x: x + 4.5, y: y + 1.1, z: z - 18 },
        { x: x + 4.5, y: y + 1.1, z: z + 18 }, { x: x - 4.5, y: y + 1.1, z: z + 18 },
      ], '#e8e4d8');
    }
  }
  for (let z = cz - hl + 70; z < cz + hl - 60; z += 64) {
    projector.polygon([
      { x: cx - 2.4, y: y + 1.1, z }, { x: cx + 2.4, y: y + 1.1, z },
      { x: cx + 2.4, y: y + 1.1, z: z + 34 }, { x: cx - 2.4, y: y + 1.1, z: z + 34 },
    ], '#f2ead2');
  }
  // Edge lights, warm against the dawn, plus a windsock by the apron.
  for (let z = cz - hl; z <= cz + hl; z += 76) {
    for (const side of [-1, 1]) {
      projector.disc({ x: cx + side * (hw + 7), y: y + 3, z }, 1.6, '#ffd98a');
    }
  }
  const sockBase = { x: cx + hw + 46, y, z: cz + 120 };
  projector.line(sockBase, { ...sockBase, y: y + 26 }, '#d8d2c4', 2);
  const flutter = Math.sin(time * 3.1) * 3;
  projector.polygon([
    { x: sockBase.x, y: y + 26, z: sockBase.z },
    { x: sockBase.x + 22, y: y + 23 + flutter, z: sockBase.z + 4 },
    { x: sockBase.x, y: y + 20, z: sockBase.z },
  ], '#e4572e');
  // A small hangar and fuel drums so the strip reads as a working airfield.
  drawBox(projector, cx - hw - 95, y, cz + 210, 86, 64, 30, 0.06, ['#7a4a38', '#96604a', '#5d382a']);
  for (let i = 0; i < 4; i++) {
    projector.disc({ x: cx + hw + 30 + i * 9, y: y + 4, z: cz + 60 }, 3.4, i % 2 ? '#b23a2e' : '#2e6f73');
  }
}

// A rotated box (cabins, hangar, raft crates): three visible faces, simple shading.
export function drawBox(projector, cx, baseY, cz, w, d, h, rot, colours) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const corner = (lx, ly, lz) => ({
    x: cx + lx * cos - lz * sin, y: baseY + ly, z: cz + lx * sin + lz * cos,
  });
  const hw = w / 2, hd = d / 2;
  const faces = [
    { pts: [corner(-hw, h, -hd), corner(hw, h, -hd), corner(hw, h, hd), corner(-hw, h, hd)], fill: colours[1] },
    { pts: [corner(-hw, 0, hd), corner(hw, 0, hd), corner(hw, h, hd), corner(-hw, h, hd)], fill: colours[0] },
    { pts: [corner(hw, 0, -hd), corner(hw, 0, hd), corner(hw, h, hd), corner(hw, h, -hd)], fill: colours[2] },
    { pts: [corner(-hw, 0, -hd), corner(-hw, 0, hd), corner(-hw, h, hd), corner(-hw, h, -hd)], fill: colours[2] },
    { pts: [corner(-hw, 0, -hd), corner(hw, 0, -hd), corner(hw, h, -hd), corner(-hw, h, -hd)], fill: colours[0] },
  ];
  faces
    .map((face) => ({ ...face, depth: projector.toCamera(face.pts[0]).z }))
    .sort((a, b) => b.depth - a.depth)
    .forEach((face) => projector.polygon(face.pts, face.fill));
  return corner;
}

// ---- Landmarks ------------------------------------------------------------------
function drawCabins(ctx, projector) {
  const sorted = [...CABINS].sort((a, b) =>
    projector.toCamera(b).z - projector.toCamera(a).z);
  for (const cabin of sorted) {
    if (projector.toCamera(cabin).z < 0) continue;
    const corner = drawBox(projector, cabin.x, cabin.y, cabin.z, cabin.w, cabin.d, cabin.h, cabin.rot,
      ['#a63d2c', '#6d7c4f', '#8c3325']);                  // red walls, turf roof
    // Pitched roof ridge and one lit window per cabin.
    const ridgeY = cabin.y + cabin.h + cabin.w * 0.22;
    projector.polygon([
      { x: cabin.x, y: ridgeY, z: cabin.z - cabin.d * 0.55 },
      { x: cabin.x, y: ridgeY, z: cabin.z + cabin.d * 0.55 },
      corner(cabin.w / 2, cabin.h, cabin.d / 2),
      corner(cabin.w / 2, cabin.h, -cabin.d / 2),
    ], '#7d8c5a');
    projector.disc({ x: cabin.x + cabin.w * 0.2, y: cabin.y + cabin.h * 0.55, z: cabin.z + cabin.d * 0.52 }, 2.2, '#ffd98a');
  }
}

function drawLighthouse(ctx, projector, time) {
  const { x, z, height } = LIGHTHOUSE;
  const baseY = terrainHeight(x, z);
  const segments = 6;
  for (let i = 0; i < segments; i++) {
    const y0 = baseY + (height / segments) * i;
    const y1 = baseY + (height / segments) * (i + 1);
    const r0 = 13 - i * 0.9, r1 = 13 - (i + 1) * 0.9;
    const ring = (y, r) => Array.from({ length: 10 }, (_, k) => {
      const a = (k / 10) * Math.PI * 2;
      return { x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r };
    });
    const lower = ring(y0, r0), upper = ring(y1, r1);
    for (let k = 0; k < 10; k++) {
      const next = (k + 1) % 10;
      projector.polygon([lower[k], lower[next], upper[next], upper[k]],
        i % 2 ? '#b23a2e' : '#f0ead8');
    }
  }
  const lampY = baseY + height + 8;
  projector.disc({ x, y: lampY, z }, 7, '#ffe9a8');
  // Rotating beam, a translucent wedge sweeping the water.
  const beamAngle = time * 0.55;
  const beamEnd = { x: x + Math.sin(beamAngle) * 620, y: lampY - 46, z: z - Math.cos(beamAngle) * 620 };
  const beamSide = { x: Math.cos(beamAngle) * 60, z: Math.sin(beamAngle) * 60 };
  ctx.save();
  ctx.globalAlpha = 0.16;
  projector.polygon([
    { x, y: lampY, z },
    { x: beamEnd.x + beamSide.x, y: beamEnd.y, z: beamEnd.z + beamSide.z },
    { x: beamEnd.x - beamSide.x, y: beamEnd.y, z: beamEnd.z - beamSide.z },
  ], '#ffe9a8');
  ctx.restore();
}

function drawBoats(ctx, projector, time) {
  const hullColours = ['#2e6f73', '#a63d2c', '#33506e'];
  for (const boat of BOATS) {
    const bob = Math.sin(time * 0.9 + boat.phase) * 1.1;
    const y = 2 + bob;
    const cos = Math.cos(boat.heading), sin = Math.sin(boat.heading);
    const pt = (lx, ly, lz) => ({ x: boat.x + lx * cos - lz * sin, y: y + ly, z: boat.z + lx * sin + lz * cos });
    // Hull, cabin, mast and a furled sail; a soft wake ellipse underneath.
    projector.polygon([pt(-9, 0, -26), pt(9, 0, -26), pt(6, 5, 22), pt(0, 7, 32), pt(-6, 5, 22)], hullColours[boat.hull]);
    projector.polygon([pt(-6, 5, -8), pt(6, 5, -8), pt(6, 13, 4), pt(-6, 13, 4)], '#efe6d0');
    projector.line(pt(0, 5, 8), pt(0, 38, 8), '#6b4a33', 2);
    projector.polygon([pt(0, 36, 8), pt(0, 10, 8), pt(0, 10, -14)], 'rgba(244,238,222,0.92)');
    ctx.save();
    ctx.globalAlpha = 0.25;
    projector.disc({ x: boat.x, y: 1, z: boat.z }, 30, '#bfe3e0');
    ctx.restore();
  }
}

function drawBalloons(ctx, projector, time) {
  const palettes = [['#c94f38', '#f2c14e'], ['#2e7d86', '#f4ead2'], ['#7a4a8c', '#e88ca0'], ['#d97b36', '#5a8f4f']];
  for (const balloon of BALLOONS) {
    const driftX = Math.sin(time * 0.05 + balloon.phase) * 60;
    const centre = { x: balloon.x + driftX, y: balloon.y + Math.sin(time * 0.3 + balloon.phase) * 7, z: balloon.z };
    const p = projector.project(centre);
    if (!p) continue;
    const r = balloon.r * p.scale;
    const [main, stripe] = palettes[balloon.hue];
    // Envelope with vertical gores, drawn as clipped stripes.
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 1.12, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = main;
    ctx.fillRect(p.x - r, p.y - r * 1.2, r * 2, r * 2.4);
    ctx.fillStyle = stripe;
    for (const offset of [-0.62, 0, 0.62]) {
      ctx.beginPath();
      ctx.ellipse(p.x + offset * r, p.y, r * 0.2, r * 1.12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(60,44,32,0.7)';
    ctx.lineWidth = 1;
    for (const side of [-0.5, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(p.x + side * r, p.y + r * 0.95);
      ctx.lineTo(p.x + side * r * 0.35, p.y + r * 1.5);
      ctx.stroke();
    }
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(p.x - r * 0.32, p.y + r * 1.5, r * 0.64, r * 0.42);
  }
}

function drawWaterfall(ctx, projector, time) {
  const { x, z, topY, drop } = WATERFALL;
  const groundY = Math.max(terrainHeight(x - 120, z), 2);
  ctx.save();
  // Three shimmering ribbons down the east wall into a mist pool.
  for (let ribbon = 0; ribbon < 3; ribbon++) {
    const offset = (ribbon - 1) * 17;
    const shimmer = 0.32 + 0.14 * Math.sin(time * 2.4 + ribbon * 1.9);
    ctx.globalAlpha = shimmer;
    projector.polygon([
      { x: x + offset - 9, y: topY, z: z + offset * 0.4 },
      { x: x + offset + 9, y: topY, z: z + offset * 0.4 },
      { x: x - 150 + offset + 15, y: groundY, z: z + offset },
      { x: x - 150 + offset - 15, y: groundY, z: z + offset },
    ], '#dff2f2');
  }
  ctx.globalAlpha = 0.3;
  projector.disc({ x: x - 170, y: groundY + 6, z }, 52, '#eaf6f4');
  ctx.restore();
}

function drawPines(ctx, projector) {
  const cam = projector.cam.pos;
  const near = [];
  for (const pine of PINES) {
    const d = Math.hypot(pine.x - cam.x, pine.z - cam.z);
    if (d < 1650) near.push({ pine, d });
  }
  near.sort((a, b) => b.d - a.d);
  for (const { pine, d } of near.slice(0, 900)) {
    const base = projector.project({ x: pine.x, y: pine.y, z: pine.z });
    const tip = projector.project({ x: pine.x, y: pine.y + pine.h, z: pine.z });
    if (!base || !tip) continue;
    const halfWidth = Math.max(1.2, pine.h * 0.24 * base.scale);
    const tone = pine.tone;
    ctx.fillStyle = fogged([34 + tone * 22, 84 + tone * 30, 52 + tone * 18], d);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(base.x - halfWidth, base.y);
    ctx.lineTo(base.x + halfWidth, base.y);
    ctx.closePath();
    ctx.fill();
    // A lighter sunlit shoulder on the east side of each crown.
    ctx.fillStyle = fogged([74, 128, 70], d);
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(base.x, base.y);
    ctx.lineTo(base.x + halfWidth, base.y);
    ctx.closePath();
    ctx.fill();
  }
}

// ---- Rings, rafts, beacons -------------------------------------------------------
function drawRing(ctx, projector, ring, style, time) {
  const segments = 40;
  const right = { x: Math.cos(ring.heading), z: Math.sin(ring.heading) };
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push({
      x: ring.x + right.x * Math.cos(a) * ring.radius,
      y: ring.y + Math.sin(a) * ring.radius,
      z: ring.z + right.z * Math.cos(a) * ring.radius,
    });
  }
  const pulse = style === 'next' ? 1 + Math.sin(time * 4) * 0.25 : 1;
  for (let i = 0; i < segments; i++) {
    const depth = projector.toCamera(points[i]).z;
    if (depth < 4) continue;
    const width = clamp((style === 'next' ? 1500 : 900) / depth, 2, 15) * pulse;
    const colour = style === 'next'
      ? (i % 2 ? '#ffd166' : '#ff9f45')
      : style === 'done' ? 'rgba(120,220,170,0.35)' : 'rgba(94,209,196,0.55)';
    projector.line(points[i], points[i + 1], colour, width);
  }
  if (style === 'next') {
    // Pennant flags at the top of the hoop so the gate reads from far away.
    const top = { x: ring.x, y: ring.y + ring.radius, z: ring.z };
    for (const side of [-1, 1]) {
      projector.polygon([
        top,
        { x: top.x + right.x * side * 14, y: top.y - 4, z: top.z + right.z * side * 14 },
        { x: top.x, y: top.y - 9, z: top.z },
      ], '#c94f38');
    }
    // A soft pillar of light under the active ring.
    ctx.save();
    ctx.globalAlpha = 0.1 + 0.04 * Math.sin(time * 3);
    projector.polygon([
      { x: ring.x - 8, y: ring.y - ring.radius, z: ring.z },
      { x: ring.x + 8, y: ring.y - ring.radius, z: ring.z },
      { x: ring.x + 22, y: 0, z: ring.z },
      { x: ring.x - 22, y: 0, z: ring.z },
    ], '#ffd166');
    ctx.restore();
  }
}

function drawRaft(ctx, projector, raft, isNext, time) {
  // Timber raft with concentric bullseye rings and corner lanterns.
  const discPoints = (radius, y) => Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * Math.PI * 2;
    return { x: raft.x + Math.cos(a) * radius, y, z: raft.z + Math.sin(a) * radius };
  });
  projector.polygon(discPoints(raft.radius + 10, 2.5), '#7a5a3c');
  projector.polygon(discPoints(raft.radius, 3.4), '#c94f38');
  projector.polygon(discPoints(raft.radius * 0.66, 3.8), '#f4ead2');
  projector.polygon(discPoints(raft.radius * 0.36, 4.2), '#c94f38');
  projector.polygon(discPoints(raft.radius * 0.15, 4.6), '#ffd166');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    projector.disc({
      x: raft.x + Math.cos(a) * (raft.radius + 4), y: 9,
      z: raft.z + Math.sin(a) * (raft.radius + 4),
    }, 2.4, '#ffd98a');
  }
  if (isNext) {
    ctx.save();
    ctx.globalAlpha = 0.13 + 0.05 * Math.sin(time * 3.2);
    projector.polygon([
      { x: raft.x - 10, y: 260, z: raft.z }, { x: raft.x + 10, y: 260, z: raft.z },
      { x: raft.x + 30, y: 4, z: raft.z }, { x: raft.x - 30, y: 4, z: raft.z },
    ], '#ffd166');
    ctx.restore();
  }
}

// Falling parcels and splash/impact particles, drawn as simple billboards.
function drawParcelsAndParticles(ctx, projector, parcels, particles) {
  for (const parcel of parcels) {
    const p = projector.project(parcel);
    if (!p) continue;
    const s = clamp(5.5 * p.scale, 3, 26);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(parcel.spin);
    ctx.fillStyle = '#c9a35f';
    ctx.fillRect(-s / 2, -s / 2, s, s);
    ctx.strokeStyle = '#8a6a35';
    ctx.lineWidth = Math.max(1, s * 0.12);
    ctx.beginPath();
    ctx.moveTo(-s / 2, 0); ctx.lineTo(s / 2, 0);
    ctx.moveTo(0, -s / 2); ctx.lineTo(0, s / 2);
    ctx.stroke();
    // Little red parachute canopy above the box.
    ctx.fillStyle = '#c94f38';
    ctx.beginPath();
    ctx.arc(0, -s * 0.95, s * 0.85, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  for (const particle of particles) {
    const p = projector.project(particle);
    if (!p) continue;
    ctx.save();
    ctx.globalAlpha = clamp(particle.life, 0, 1) * 0.85;
    ctx.fillStyle = particle.colour;
    ctx.beginPath();
    ctx.arc(p.x, p.y, clamp(particle.size * p.scale, 1, 15), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---- Whole world ------------------------------------------------------------------
// state: { plane, mission, parcels, particles, time }
export function drawWorld(ctx, width, height, camera, state) {
  const projector = new Projector(ctx, width, height, camera);
  drawSky(ctx, width, height, projector, state.time);
  drawTerrain(ctx, projector);
  drawRunway(ctx, projector, state.time);
  drawWaterfall(ctx, projector, state.time);
  for (const raft of RAFTS) {
    const objective = state.mission.route[state.mission.index];
    drawRaft(ctx, projector, raft, objective?.kind === 'drop' && objective.raft === raft, state.time);
  }
  drawPines(ctx, projector);
  drawCabins(ctx, projector);
  drawBoats(ctx, projector, state.time);
  drawLighthouse(ctx, projector, state.time);
  drawBalloons(ctx, projector, state.time);
  // Rings: finished ones fade green, the active one burns gold, the rest wait teal.
  state.mission.route.forEach((objective, i) => {
    if (objective.kind !== 'ring') return;
    const style = i < state.mission.index ? 'done' : i === state.mission.index ? 'next' : 'later';
    drawRing(ctx, projector, objective, style, state.time);
  });
  drawParcelsAndParticles(ctx, projector, state.parcels, state.particles);
  return projector;
}

export { channelCentreX };
