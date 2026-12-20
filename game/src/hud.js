// hud.js — instruments and screens over the 3D view: compass tape, speed/altitude tapes,
// throttle/fuel/hull bars, minimap, objective arrow, title, pause, results and crash cards.
// One job: everything the pilot reads. World drawing is render-terrain.js.

import { RAFTS, RUNWAY, WORLD, channelCentreX, clamp, terrainHeight } from './world.js';
import { currentObjective, finalGrade } from './missions.js';

const PANEL = 'rgba(18,30,42,0.72)';
const PANEL_EDGE = 'rgba(244,196,141,0.45)';
const INK = '#f4ead2';
const DIM = '#b8c8d4';
const GOLD = '#ffd166';
const TEAL = '#5ed1c4';
const RED = '#ff7a5c';

function panel(ctx, x, y, w, h, radius = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = PANEL;
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
function text(ctx, value, x, y, size, colour = INK, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillStyle = colour;
  ctx.fillText(value, x, y);
}
const headingDegrees = (plane) => ((plane.heading * 180 / Math.PI) % 360 + 360) % 360;
const compassName = (deg) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];

// Top-centre heading tape with cardinal letters and the objective bearing bug.
function drawCompassTape(ctx, w, plane, objective) {
  const tapeW = Math.min(460, w * 0.42), tapeH = 40;
  const x = (w - tapeW) / 2, y = 14;
  panel(ctx, x, y, tapeW, tapeH);
  const heading = headingDegrees(plane);
  const pxPerDeg = tapeW / 110;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, y + 2, tapeW - 8, tapeH - 4);
  ctx.clip();
  for (let offset = -70; offset <= 70; offset += 5) {
    const deg = ((Math.round((heading + offset) / 5) * 5) % 360 + 360) % 360;
    const delta = ((deg - heading + 540) % 360) - 180;
    const sx = w / 2 + delta * pxPerDeg;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? INK : DIM;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(sx, y + tapeH - 8);
    ctx.lineTo(sx, y + tapeH - (major ? 18 : 13));
    ctx.stroke();
    if (deg % 45 === 0) text(ctx, compassName(deg), sx, y + 19, 15, deg === 0 ? GOLD : INK, 'center', 700);
    else if (major) text(ctx, String(deg / 10), sx, y + 18, 11, DIM, 'center');
  }
  if (objective) {
    const bearing = ((Math.atan2(objective.x - plane.x, -(objective.z - plane.z)) * 180 / Math.PI) % 360 + 360) % 360;
    const delta = ((bearing - heading + 540) % 360) - 180;
    if (Math.abs(delta) < 58) {
      const sx = w / 2 + delta * pxPerDeg;
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(sx, y + tapeH - 3);
      ctx.lineTo(sx - 6, y + tapeH - 13);
      ctx.lineTo(sx + 6, y + tapeH - 13);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
  // Centre lubber line and numeric heading.
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(w / 2, y + 2);
  ctx.lineTo(w / 2 - 6, y - 6 + 14);
  ctx.lineTo(w / 2 + 6, y - 6 + 14);
  ctx.closePath();
  ctx.fill();
  text(ctx, `${String(Math.round(heading)).padStart(3, '0')}° ${compassName(heading)}`, w / 2, y + tapeH + 19, 14, INK, 'center', 700);
}

// Vertical tape (airspeed left, altitude right) with a boxed current value.
function drawTape(ctx, x, y, h, value, unit, step, format, dangerBelow = null) {
  const tapeW = 74;
  panel(ctx, x, y, tapeW, h);
  const pxPerUnit = h / (step * 8);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 2, y + 4, tapeW - 4, h - 8);
  ctx.clip();
  const first = Math.floor((value - step * 4.5) / step) * step;
  for (let v = first; v <= value + step * 4.5; v += step) {
    if (v < 0) continue;
    const sy = y + h / 2 - (v - value) * pxPerUnit;
    const danger = dangerBelow !== null && v < dangerBelow;
    ctx.strokeStyle = danger ? RED : DIM;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + tapeW - 16, sy);
    ctx.lineTo(x + tapeW - 5, sy);
    ctx.stroke();
    text(ctx, format(v), x + tapeW - 20, sy + 4, 12, danger ? RED : DIM, 'right');
  }
  ctx.restore();
  // Current value box at the centre.
  ctx.beginPath();
  ctx.roundRect(x + 4, y + h / 2 - 17, tapeW - 8, 34, 7);
  ctx.fillStyle = 'rgba(31,122,125,0.92)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, format(Math.round(value)), x + tapeW / 2, y + h / 2 + 2, 19, '#ffffff', 'center', 800);
  text(ctx, unit, x + tapeW / 2, y + h / 2 + 14, 9, '#d8f0ee', 'center', 700);
}

function drawBar(ctx, x, y, w, label, fraction, colour, valueText) {
  text(ctx, label, x, y + 11, 11, DIM, 'left', 700);
  ctx.beginPath();
  ctx.roundRect(x + 44, y, w - 44, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x + 44, y, Math.max(6, (w - 44) * clamp(fraction, 0, 1)), 13, 6);
  ctx.fillStyle = colour;
  ctx.fill();
  text(ctx, valueText, x + w, y + 11, 11, INK, 'right', 700);
}

// Bottom-right minimap: fjord channel, runway, rafts, route dots, plane arrow.
function drawMinimap(ctx, w, h, plane, mission) {
  const size = Math.min(196, h * 0.27);
  const x = w - size - 16, y = h - size - 16;
  panel(ctx, x, y, size, size, 12);
  const scale = size / (WORLD.halfExtent * 2.15);
  const mapX = (wx) => x + size / 2 + wx * scale;
  const mapY = (wz) => y + size / 2 + wz * scale;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, size - 6, size - 6, 10);
  ctx.clip();
  ctx.fillStyle = '#33513c';
  ctx.fillRect(x, y, size, size);
  // The fjord channel as a teal ribbon.
  ctx.strokeStyle = '#2a8a94';
  ctx.lineWidth = 660 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let z = -2800; z <= 2800; z += 140) {
    const sx = mapX(channelCentreX(z)), sy = mapY(z);
    if (z === -2800) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  }
  ctx.stroke();
  // Runway strip.
  ctx.strokeStyle = '#e8e4d8';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(mapX(RUNWAY.centreX), mapY(RUNWAY.centreZ - RUNWAY.length / 2));
  ctx.lineTo(mapX(RUNWAY.centreX), mapY(RUNWAY.centreZ + RUNWAY.length / 2));
  ctx.stroke();
  // Rafts and remaining objectives.
  for (const raft of RAFTS) {
    ctx.beginPath();
    ctx.arc(mapX(raft.x), mapY(raft.z), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = RED;
    ctx.fill();
  }
  mission.route.forEach((objective, i) => {
    if (i < mission.index || objective.kind === 'takeoff') return;
    ctx.beginPath();
    ctx.arc(mapX(objective.x), mapY(objective.z), i === mission.index ? 6 : 3.6, 0, Math.PI * 2);
    ctx.fillStyle = i === mission.index ? GOLD : TEAL;
    ctx.fill();
    if (i === mission.index) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  });
  // Plane arrow.
  const px = mapX(plane.x), py = mapY(plane.z);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6, 7);
  ctx.lineTo(0, 3.4);
  ctx.lineTo(-6, 7);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#1f7a7d';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N ↑', x + size - 10, y + 18, 12, INK, 'right', 700);
}

// Centre objective pointer: an arrow that swings toward the next gate, with range.
function drawObjectivePointer(ctx, w, h, plane, objective) {
  if (!objective) return;
  const bearing = Math.atan2(objective.x - plane.x, -(objective.z - plane.z));
  let delta = bearing - plane.heading;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta));
  const distance = Math.round(Math.hypot(objective.x - plane.x, objective.y - plane.y, objective.z - plane.z));
  const cx = w / 2, cy = h * 0.3;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(delta);
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(11, 8);
  ctx.lineTo(0, 1);
  ctx.lineTo(-11, 8);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,209,102,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,20,0.8)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
  const label = distance >= 1000 ? `${(distance / 1000).toFixed(1)} km` : `${distance} m`;
  text(ctx, label, cx, cy + 34, 15, GOLD, 'center', 800);
}

// Main in-flight HUD. game: { plane, mission, view, elapsed, message, messageAge, muted }
export function drawHud(ctx, w, h, game) {
  const { plane, mission } = game;
  const objective = currentObjective(mission);
  drawCompassTape(ctx, w, plane, objective);

  // Score and objective card, top-left.
  panel(ctx, 16, 14, 330, 92);
  text(ctx, 'FJORDLIGHT POST', 30, 40, 15, GOLD, 'left', 800);
  text(ctx, `Score ${mission.score.toLocaleString('en-US')}`, 30, 64, 20, INK, 'left', 800);
  const timer = game.elapsed === null ? '0:00' : `${Math.floor(game.elapsed / 60)}:${String(Math.floor(game.elapsed % 60)).padStart(2, '0')}`;
  text(ctx, `⏱ ${timer}   ✉ parcels ${mission.parcelsLeft}`, 196, 64, 14, DIM, 'left', 700);
  text(ctx, objective ? `▸ ${objective.label}` : '▸ Route complete', 30, 90, 13.5, TEAL, 'left', 700);
  // Route progress pips.
  mission.route.forEach((step, i) => {
    const px = 30 + i * 20, py = 100;
    ctx.beginPath();
    ctx.arc(px, py, i === mission.index ? 6 : 4.4, 0, Math.PI * 2);
    ctx.fillStyle = i < mission.index ? '#5ad08a' : i === mission.index ? GOLD : 'rgba(255,255,255,0.3)';
    ctx.fill();
    if (step.kind === 'drop') {
      ctx.strokeStyle = RED;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  });

  // Airspeed and altitude tapes flank the view (cockpit keeps them too, slimmer).
  const tapeH = Math.min(330, h * 0.46);
  const tapeY = (h - tapeH) / 2;
  drawTape(ctx, 16, tapeY, tapeH, plane.speed * 3.6, 'km/h', 20, (v) => String(v), 95);
  const agl = Math.max(0, plane.y - Math.max(terrainHeight(plane.x, plane.z), 0));
  drawTape(ctx, w - 90, tapeY, tapeH, plane.y, 'ALT m', 50, (v) => String(v));
  text(ctx, `AGL ${Math.round(agl)} m`, w - 53, tapeY + tapeH + 20, 12, DIM, 'center', 700);
  const vs = plane.verticalSpeed;
  text(ctx, `V/S ${vs >= 0 ? '+' : ''}${vs.toFixed(1)} m/s`, w - 53, tapeY - 12, 12, vs < -6 ? RED : DIM, 'center', 700);

  // Throttle / fuel / hull cluster, bottom-left (the cockpit has real gauges instead).
  if (game.view !== 'cockpit') {
    const clusterW = 252;
    panel(ctx, 16, h - 128, clusterW, 112);
    drawBar(ctx, 30, h - 110, clusterW - 28, 'THR', plane.throttle, GOLD, `${Math.round(plane.throttle * 100)}%`);
    drawBar(ctx, 30, h - 82, clusterW - 28, 'FUEL', plane.fuel / 100, plane.fuel < 22 ? RED : TEAL, `${Math.round(plane.fuel)}%`);
    drawBar(ctx, 30, h - 54, clusterW - 28, 'HULL', plane.hull / 100, plane.hull < 35 ? RED : '#5ad08a', `${Math.round(plane.hull)}%`);
    text(ctx, `GEAR ${plane.gearDown ? '▼ down' : '▲ up'}   FLAP ${plane.flaps ? 'on' : 'off'}   CHASE${game.muted ? '   MUTED' : ''}`,
      30, h - 24, 12, DIM, 'left', 700);
    drawMinimap(ctx, w, h, plane, mission);
  }
  if (plane.airborne || mission.index > 0) drawObjectivePointer(ctx, w, h, plane, objective);

  // Warnings stack under the compass.
  const warnings = [];
  if (plane.stalled) warnings.push(['STALL — nose down, add power', RED]);
  else if (plane.airborne && plane.speed * 3.6 < 105) warnings.push(['Slow — watch the stall', GOLD]);
  if (plane.fuel <= 0) warnings.push(['OUT OF FUEL — glide home', RED]);
  else if (plane.fuel < 18) warnings.push(['Fuel low — thread rings for top-ups', GOLD]);
  if (objective?.kind === 'land' && !plane.gearDown) warnings.push(['GEAR UP — press G before landing', RED]);
  if (plane.airborne && agl < 55 && plane.verticalSpeed < -4) warnings.push(['SINK RATE', RED]);
  warnings.slice(0, 2).forEach(([label, colour], i) => {
    const wy = 92 + i * 34;
    panel(ctx, w / 2 - 190, wy, 380, 30, 8);
    text(ctx, `⚠ ${label}`, w / 2, wy + 20, 15, colour, 'center', 800);
  });

  // Transient centre message (ring threaded, parcel away...).
  if (game.message && game.messageAge < 3.2) {
    const alpha = game.messageAge < 2.4 ? 1 : 1 - (game.messageAge - 2.4) / 0.8;
    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = '800 20px system-ui, sans-serif';
    const messageW = Math.min(w - 48, ctx.measureText(game.message).width + 56);
    panel(ctx, w / 2 - messageW / 2, h * 0.62, messageW, 46, 12);
    text(ctx, game.message, w / 2, h * 0.62 + 30, 20, GOLD, 'center', 800);
    ctx.restore();
  }

  // Controls reminder strip along the very bottom during the first objective.
  if (mission.index === 0 && !plane.airborne) {
    panel(ctx, w / 2 - 340, h - 52, 680, 38, 10);
    text(ctx, 'Shift = throttle up · ↑/↓ pitch · ←/→ bank · Space drop · C camera · G gear · F flaps',
      w / 2, h - 28, 14.5, INK, 'center', 700);
  }
}

// ---- Screens -----------------------------------------------------------------------
function centredCard(ctx, w, h, cardW, cardH) {
  ctx.fillStyle = 'rgba(10,20,30,0.38)';
  ctx.fillRect(0, 0, w, h);
  const x = (w - cardW) / 2, y = (h - cardH) / 2;
  panel(ctx, x, y, cardW, cardH, 18);
  return { x, y };
}

export function drawTitle(ctx, w, h, bestScore) {
  const { x, y } = centredCard(ctx, w, h, Math.min(720, w * 0.92), Math.min(560, h * 0.92));
  const cx = w / 2;
  text(ctx, '✉  FJORDLIGHT POST', cx, y + 66, 42, GOLD, 'center', 900);
  text(ctx, 'The sunrise mail run over a Norwegian fjord', cx, y + 98, 17, INK, 'center', 600);
  text(ctx, 'Thread 8 glowing post rings, drop 2 parcels onto target rafts,', cx, y + 132, 15.5, DIM, 'center');
  text(ctx, 'then land back on the strip before the coffee goes cold.', cx, y + 154, 15.5, DIM, 'center');

  const controls = [
    ['Shift / Ctrl', 'throttle up / down'],
    ['↑ ↓  or  W S', 'pitch nose up / down'],
    ['← →  or  A D', 'bank left / right (mouse drag also steers)'],
    ['Space', 'drop parcel over a raft'],
    ['C', 'chase ⇄ cockpit camera'],
    ['G / F', 'landing gear / flaps'],
    ['P · M · R', 'pause · mute · restart'],
  ];
  controls.forEach(([key, action], i) => {
    const rowY = y + 196 + i * 30;
    text(ctx, key, cx - 40, rowY, 15, GOLD, 'right', 800);
    text(ctx, action, cx - 16, rowY, 15, INK, 'left');
  });

  const buttonY = y + 196 + controls.length * 30 + 18;
  ctx.beginPath();
  ctx.roundRect(cx - 170, buttonY, 340, 52, 14);
  ctx.fillStyle = '#1f7a7d';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, '▶  Press ENTER or click to fly', cx, buttonY + 34, 19, '#ffffff', 'center', 800);
  if (bestScore > 0) {
    text(ctx, `Best delivery so far: ${bestScore.toLocaleString('en-US')} points`, cx, buttonY + 82, 14, DIM, 'center', 700);
  }
  void x;
}

export function drawPause(ctx, w, h) {
  const { y } = centredCard(ctx, w, h, 460, 240);
  text(ctx, '⏸  Paused', w / 2, y + 74, 34, GOLD, 'center', 900);
  text(ctx, 'The fjord waits. Press P to keep flying,', w / 2, y + 122, 16, INK, 'center');
  text(ctx, 'R to restart the mail run, M to mute.', w / 2, y + 148, 16, INK, 'center');
}

export function drawResults(ctx, w, h, mission, elapsed, bestScore, isNewBest) {
  const { y } = centredCard(ctx, w, h, Math.min(640, w * 0.92), Math.min(580, h * 0.94));
  const cx = w / 2;
  const grade = finalGrade(mission.score);
  text(ctx, '✉  MAIL DELIVERED', cx, y + 58, 34, GOLD, 'center', 900);
  // Big grade letter in a postmark circle.
  ctx.beginPath();
  ctx.arc(cx - 150, y + 138, 52, 0, Math.PI * 2);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - 150, y + 138, 44, 0, Math.PI * 2);
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(ctx, grade.letter, cx - 150, y + 158, 56, GOLD, 'center', 900);
  text(ctx, grade.title, cx - 76, y + 122, 21, INK, 'left', 800);
  text(ctx, `${mission.score.toLocaleString('en-US')} points`, cx - 76, y + 154, 26, TEAL, 'left', 900);
  const timer = `${Math.floor(elapsed / 60)}:${String(Math.floor(elapsed % 60)).padStart(2, '0')}`;
  text(ctx, `Time ${timer} · Rings ${mission.ringsHit}/8 (${mission.ringsCentred} centred)`, cx - 76, y + 182, 14.5, DIM, 'left', 700);

  const lines = mission.log.slice(-7);
  lines.forEach((line, i) => {
    text(ctx, `· ${line}`, cx - 250, y + 228 + i * 27, 15, INK, 'left');
  });
  const footY = y + 228 + lines.length * 27 + 26;
  if (isNewBest) text(ctx, '★ New best delivery!', cx, footY, 17, GOLD, 'center', 800);
  else if (bestScore > 0) text(ctx, `Best: ${bestScore.toLocaleString('en-US')} points`, cx, footY, 15, DIM, 'center', 700);
  text(ctx, 'Press ENTER or R to fly the run again', cx, footY + 36, 16, INK, 'center', 800);
}

export function drawCrash(ctx, w, h, headline, detail, mission) {
  const { y } = centredCard(ctx, w, h, Math.min(620, w * 0.92), 340);
  const cx = w / 2;
  text(ctx, headline, cx, y + 76, 34, RED, 'center', 900);
  text(ctx, detail, cx, y + 122, 16.5, INK, 'center');
  text(ctx, `Score ${mission.score.toLocaleString('en-US')} · Rings ${mission.ringsHit}/8 · Parcels delivered ${mission.drops.length}/2`,
    cx, y + 168, 15, DIM, 'center', 700);
  text(ctx, 'The boat crew will fish out the mail. The coffee, sadly, is lost.', cx, y + 202, 14.5, DIM, 'center');
  ctx.beginPath();
  ctx.roundRect(cx - 170, y + 238, 340, 50, 14);
  ctx.fillStyle = '#1f7a7d';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, '↻  Press ENTER or R to try again', cx, y + 270, 17, '#ffffff', 'center', 800);
}
