// render-plane.js — the aircraft: a cream-and-teal high-wing mail plane in chase view,
// and the cockpit (cowling, prop arc, lit gauges, yoke) in cockpit view.
// One job: draw the plane. World is render-terrain.js, instruments overlay is hud.js.

import { clamp } from './world.js';
import { forwardVector, rightVector, upVector } from './flight-model.js';

const CREAM = '#f3e9d2';
const CREAM_SHADE = '#dcc9a4';
const TEAL = '#1f7a7d';
const TEAL_DARK = '#155e63';
const RED = '#c94f38';
const GLASS = 'rgba(38,74,96,0.92)';

// Local aircraft axes: lx = right wing, ly = up, lz = toward the nose.
function planePoint(plane, basis, lx, ly, lz) {
  return {
    x: plane.x + basis.right.x * lx + basis.up.x * ly + basis.fwd.x * lz,
    y: plane.y + basis.right.y * lx + basis.up.y * ly + basis.fwd.y * lz,
    z: plane.z + basis.right.z * lx + basis.up.z * ly + basis.fwd.z * lz,
  };
}

// A tapered box section between two fuselage stations, drawn as shaded faces.
function fuselageSection(projector, plane, basis, z0, w0, h0, z1, w1, h1, colours) {
  const ring = (z, w, h) => [
    planePoint(plane, basis, -w, h * 0.55, z), planePoint(plane, basis, w, h * 0.55, z),
    planePoint(plane, basis, w, -h * 0.45, z), planePoint(plane, basis, -w, -h * 0.45, z),
  ];
  const a = ring(z0, w0, h0), b = ring(z1, w1, h1);
  const faces = [
    { pts: [a[0], a[1], b[1], b[0]], fill: colours.top },
    { pts: [a[1], a[2], b[2], b[1]], fill: colours.right },
    { pts: [a[2], a[3], b[3], b[2]], fill: colours.belly },
    { pts: [a[3], a[0], b[0], b[3]], fill: colours.left },
  ];
  faces
    .map((face) => ({ ...face, depth: projector.toCamera(face.pts[0]).z }))
    .sort((x, y) => y.depth - x.depth)
    .forEach((face) => projector.polygon(face.pts, face.fill));
}

// A flat wing panel with a hint of thickness and a coloured tip.
function wingPanel(projector, plane, basis, side, span, chord, y, z, mainColour, tipColour) {
  const root = side * 1.6, tip = side * span;
  const lead = z + chord / 2, trail = z - chord / 2;
  const tipLead = z + chord * 0.32, tipTrail = z - chord * 0.32;
  const top = [
    planePoint(plane, basis, root, y, lead), planePoint(plane, basis, tip, y + span * 0.045, tipLead),
    planePoint(plane, basis, tip, y + span * 0.045, tipTrail), planePoint(plane, basis, root, y, trail),
  ];
  projector.polygon(top, mainColour, 'rgba(90,70,40,0.35)', 1);
  // Teal tip cap on the outer fifth of the wing.
  const capStart = side * span * 0.78;
  projector.polygon([
    planePoint(plane, basis, capStart, y + span * 0.035, z + chord * 0.38),
    planePoint(plane, basis, tip, y + span * 0.045, tipLead),
    planePoint(plane, basis, tip, y + span * 0.045, tipTrail),
    planePoint(plane, basis, capStart, y + span * 0.035, z - chord * 0.38),
  ], tipColour);
  // Aileron hinge line.
  projector.line(
    planePoint(plane, basis, side * span * 0.45, y + span * 0.02, z - chord * 0.3),
    planePoint(plane, basis, side * span * 0.96, y + span * 0.045, z - chord * 0.28),
    'rgba(90,70,40,0.4)', 1,
  );
}

export function drawChasePlane(ctx, projector, plane, time) {
  const basis = { fwd: forwardVector(plane), right: rightVector(plane), up: upVector(plane) };
  const P = (lx, ly, lz) => planePoint(plane, basis, lx, ly, lz);

  // Soft shadow blob on the ground/water below, shrinking with altitude.
  // (Drawn by main before the plane so it sits under everything airborne.)

  // Tail feathers first (furthest from a chase camera), then fuselage, then wing.
  projector.polygon([P(0, 1.2, -13.5), P(0, 6.4, -15.5), P(0, 6.8, -18.5), P(0, 1.0, -18.8)], RED);
  projector.polygon([P(0, 5.2, -16.2), P(0, 6.6, -17.8), P(0, 5.0, -18.4)], CREAM);
  wingPanel(projector, plane, basis, -1, 8.5, 4.6, 1.1, -16.8, CREAM, RED);
  wingPanel(projector, plane, basis, 1, 8.5, 4.6, 1.1, -16.8, CREAM, RED);

  // Fuselage stations from tail to nose: slim tail, cabin bulge, teal cowling.
  fuselageSection(projector, plane, basis, -18.5, 0.7, 1.6, -8, 1.9, 3.4,
    { top: CREAM, right: CREAM_SHADE, belly: '#b7a37e', left: CREAM });
  fuselageSection(projector, plane, basis, -8, 1.9, 3.4, 2, 2.6, 4.4,
    { top: CREAM, right: CREAM_SHADE, belly: '#b7a37e', left: CREAM });
  fuselageSection(projector, plane, basis, 2, 2.6, 4.4, 8.5, 2.4, 4.0,
    { top: CREAM, right: CREAM_SHADE, belly: '#a8946e', left: CREAM });
  fuselageSection(projector, plane, basis, 8.5, 2.4, 4.0, 13, 1.9, 3.4,
    { top: TEAL, right: TEAL_DARK, belly: '#0f4a4e', left: TEAL });

  // Mail cheatline along both flanks.
  for (const side of [-1, 1]) {
    projector.polygon([
      P(side * 2.62, 0.5, -7.5), P(side * 2.45, 0.5, 8.2),
      P(side * 2.45, -0.7, 8.2), P(side * 2.62, -0.7, -7.5),
    ], TEAL);
    // Cabin windows.
    for (const wz of [4.6, 0.6, -3.4]) {
      projector.polygon([
        P(side * 2.64, 2.5, wz - 1.5), P(side * 2.64, 2.5, wz + 1.5),
        P(side * 2.64, 0.95, wz + 1.5), P(side * 2.64, 0.95, wz - 1.5),
      ], GLASS);
    }
  }

  // Windshield and roof.
  projector.polygon([P(-2.1, 2.2, 6.8), P(2.1, 2.2, 6.8), P(1.7, 3.6, 3.4), P(-1.7, 3.6, 3.4)], GLASS);
  projector.polygon([P(-1.9, 3.7, 3.4), P(1.9, 3.7, 3.4), P(1.9, 3.7, -4.5), P(-1.9, 3.7, -4.5)], CREAM);

  // High wing with struts down to the lower fuselage.
  wingPanel(projector, plane, basis, -1, 21, 6.4, 4.1, 0.8, CREAM, TEAL);
  wingPanel(projector, plane, basis, 1, 21, 6.4, 4.1, 0.8, CREAM, TEAL);
  for (const side of [-1, 1]) {
    projector.line(P(side * 2.2, -1.6, 2.6), P(side * 10.5, 3.9, 1.8), TEAL_DARK, 2.4);
    projector.line(P(side * 2.2, -1.6, -1.4), P(side * 10.5, 3.9, -0.6), TEAL_DARK, 2);
  }

  // Fixed gear with cream wheel spats; hidden when retracted.
  if (plane.gearDown) {
    for (const side of [-1, 1]) {
      projector.line(P(side * 1.8, -2, 5.4), P(side * 3.6, -5.6, 5.8), '#4a4238', 3);
      const wheel = projector.project(P(side * 3.7, -6.4, 5.8));
      if (wheel) {
        ctx.beginPath();
        ctx.ellipse(wheel.x, wheel.y, Math.max(2, 1.5 * wheel.scale), Math.max(2.6, 2.1 * wheel.scale), 0, 0, Math.PI * 2);
        ctx.fillStyle = '#2c2c30';
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(wheel.x, wheel.y - 1.2 * wheel.scale, Math.max(1.6, 1.25 * wheel.scale), Math.max(1.8, 1.5 * wheel.scale), 0, Math.PI, 0);
        ctx.fillStyle = CREAM;
        ctx.fill();
      }
    }
    projector.line(P(0, -1.4, -17.6), P(0, -3.4, -18.2), '#4a4238', 2.4);
  }

  // Propeller: translucent blur disc plus two blades at the current angle.
  const hub = projector.project(P(0, 0.4, 13.6));
  if (hub) {
    const radius = 6.4 * hub.scale;
    const spinning = plane.throttle > 0.03 || plane.speed > 12;
    if (spinning) {
      ctx.beginPath();
      ctx.ellipse(hub.x, hub.y, radius * 0.96, radius, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,36,30,0.16)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,36,30,0.28)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    const bladeAngle = plane.propAngle;
    for (const offset of [0, Math.PI]) {
      const a = bladeAngle + offset;
      const tip = projector.project(P(Math.cos(a) * 6.2, 0.4 + Math.sin(a) * 6.2, 13.7));
      if (tip) {
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.strokeStyle = spinning ? 'rgba(52,40,28,0.55)' : '#4a3626';
        ctx.lineWidth = Math.max(2, radius * 0.09);
        ctx.stroke();
      }
    }
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, Math.max(2, 0.95 * hub.scale), 0, Math.PI * 2);
    ctx.fillStyle = RED;
    ctx.fill();
  }

  // Navigation lights: red left, green right, strobing white tail.
  const strobe = (time % 1.4) < 0.08;
  projector.disc(P(-21, 5.1, 0.8), 0.55, '#ff5544');
  projector.disc(P(21, 5.1, 0.8), 0.55, '#44dd77');
  if (strobe) projector.disc(P(0, 1.2, -19), 0.8, '#ffffff');

  // "POST" lettering on the rear fuselage, screen-aligned near the tail.
  const tailMark = projector.project(P(0, 1.4, -11));
  if (tailMark && tailMark.depth < 170) {
    ctx.save();
    ctx.translate(tailMark.x, tailMark.y);
    ctx.rotate(-plane.roll * 0.6);
    ctx.font = `700 ${clamp(1.7 * tailMark.scale, 6, 17)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = TEAL_DARK;
    ctx.fillText('POST', 0, 0);
    ctx.restore();
  }
}

// ---- Cockpit ---------------------------------------------------------------------
function gauge(ctx, cx, cy, r, label, valueText, fraction, dangerFrom = null) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#17222c';
  ctx.fill();
  ctx.strokeStyle = '#c9b98a';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Tick marks around the dial.
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    const inner = i % 5 === 0 ? r * 0.72 : r * 0.82;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.strokeStyle = dangerFrom !== null && i / 10 >= dangerFrom ? '#e4572e' : '#e8e0c8';
    ctx.lineWidth = i % 5 === 0 ? 2 : 1;
    ctx.stroke();
  }
  const needleAngle = Math.PI * 0.75 + clamp(fraction, 0, 1) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleAngle) * r * 0.78, cy + Math.sin(needleAngle) * r * 0.78);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = '#e8e0c8';
  ctx.fill();
  ctx.font = `600 ${Math.max(9, r * 0.26)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#b8c8d4';
  ctx.fillText(label, cx, cy + r * 0.52);
  ctx.font = `700 ${Math.max(10, r * 0.3)}px system-ui, sans-serif`;
  ctx.fillStyle = '#f4ead2';
  ctx.fillText(valueText, cx, cy + r * 0.82);
}

function artificialHorizon(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchOffset = clamp(plane.pitch, -0.6, 0.6) * r * 1.5;
  ctx.fillStyle = '#5b93c4';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchOffset, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7a5a3c';
  ctx.fillRect(-r * 1.6, pitchOffset, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#f4ead2';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 1.6, pitchOffset);
  ctx.lineTo(r * 1.6, pitchOffset);
  ctx.stroke();
  for (const step of [-2, -1, 1, 2]) {
    const y = pitchOffset + step * r * 0.24;
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, y);
    ctx.lineTo(r * 0.3, y);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#c9b98a';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Fixed aircraft symbol.
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.55, cy);
  ctx.lineTo(cx - r * 0.16, cy);
  ctx.lineTo(cx, cy + r * 0.12);
  ctx.lineTo(cx + r * 0.16, cy);
  ctx.lineTo(cx + r * 0.55, cy);
  ctx.stroke();
}

export function drawCockpit(ctx, w, h, plane, time) {
  // Cowling nose and prop arc ahead of the windshield.
  const noseGrad = ctx.createLinearGradient(0, h * 0.62, 0, h);
  noseGrad.addColorStop(0, TEAL);
  noseGrad.addColorStop(1, TEAL_DARK);
  ctx.fillStyle = noseGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.36, h);
  ctx.quadraticCurveTo(w * 0.4, h * 0.7, w * 0.47, h * 0.66);
  ctx.lineTo(w * 0.53, h * 0.66);
  ctx.quadraticCurveTo(w * 0.6, h * 0.7, w * 0.64, h);
  ctx.closePath();
  ctx.fill();
  if (plane.throttle > 0.03 || plane.speed > 12) {
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.beginPath();
    ctx.ellipse(w / 2, h * 0.64, h * 0.19, h * 0.22, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2c2620';
    ctx.fill();
    ctx.restore();
    const a = plane.propAngle;
    ctx.strokeStyle = 'rgba(52,40,28,0.42)';
    ctx.lineWidth = 5;
    for (const offset of [0, Math.PI]) {
      ctx.beginPath();
      ctx.moveTo(w / 2, h * 0.64);
      ctx.lineTo(w / 2 + Math.cos(a + offset) * h * 0.19, h * 0.64 + Math.sin(a + offset) * h * 0.22);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.64, 13, 0, Math.PI * 2);
  ctx.fillStyle = RED;
  ctx.fill();

  // Windshield pillars and roof.
  ctx.fillStyle = '#22303c';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(w * 0.09, 0); ctx.lineTo(w * 0.2, h * 0.78); ctx.lineTo(0, h * 0.86);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w, 0); ctx.lineTo(w * 0.91, 0); ctx.lineTo(w * 0.8, h * 0.78); ctx.lineTo(w, h * 0.86);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, w, h * 0.045);
  // Rear-view mirror with a sliver of fjord behind.
  ctx.fillStyle = '#17222c';
  ctx.fillRect(w * 0.615, h * 0.055, w * 0.11, h * 0.055);
  ctx.fillStyle = '#8fb8cf';
  ctx.fillRect(w * 0.62, h * 0.06, w * 0.1, h * 0.045);
  ctx.fillStyle = '#f4c48d';
  ctx.fillRect(w * 0.62, h * 0.088, w * 0.1, h * 0.017);

  // Instrument panel across the bottom, gauges lit warm.
  const panelY = h * 0.76;
  const panelGrad = ctx.createLinearGradient(0, panelY, 0, h);
  panelGrad.addColorStop(0, '#2e3d4a');
  panelGrad.addColorStop(1, '#1a242e');
  ctx.fillStyle = panelGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.06, h);
  ctx.lineTo(w * 0.14, panelY);
  ctx.quadraticCurveTo(w / 2, panelY - h * 0.045, w * 0.86, panelY);
  ctx.lineTo(w * 0.94, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(201,185,138,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const gaugeR = h * 0.072;
  const rowY = panelY + h * 0.085;
  const kmh = Math.round(plane.speed * 3.6);
  gauge(ctx, w * 0.3, rowY, gaugeR, 'km/h', String(kmh), plane.speed / 130, 0.82);
  artificialHorizon(ctx, w * 0.415, rowY, gaugeR * 1.06, plane);
  gauge(ctx, w * 0.53, rowY, gaugeR, 'ALT m', String(Math.max(0, Math.round(plane.y))), (plane.y % 1000) / 1000);
  gauge(ctx, w * 0.635, rowY, gaugeR, 'V/S m/s', plane.verticalSpeed.toFixed(0), 0.5 + clamp(plane.verticalSpeed, -15, 15) / 30);
  gauge(ctx, w * 0.73, rowY, gaugeR * 0.82, 'FUEL', `${Math.round(plane.fuel)}%`, plane.fuel / 100, null);
  // Heading compass ball on the left of the panel.
  const headingDeg = ((plane.heading * 180 / Math.PI) % 360 + 360) % 360;
  gauge(ctx, w * 0.2, rowY, gaugeR * 0.82, 'HDG', `${Math.round(headingDeg)}°`, headingDeg / 360);

  // Yoke that tilts with roll and pushes with pitch.
  const yokeX = w * 0.415, yokeY = h * 0.965;
  ctx.save();
  ctx.translate(yokeX, yokeY);
  ctx.rotate(plane.roll * 0.8);
  ctx.strokeStyle = '#141a20';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.05);
  ctx.lineTo(0, -h * 0.015 + plane.pitch * h * 0.03);
  ctx.stroke();
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(0, -h * 0.03 + plane.pitch * h * 0.03, w * 0.045, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();
  ctx.restore();

  // Throttle quadrant on the right with a red knob.
  const quadX = w * 0.83, quadTop = panelY + h * 0.03, quadBottom = h * 0.96;
  ctx.fillStyle = '#141a20';
  ctx.fillRect(quadX - 13, quadTop, 26, quadBottom - quadTop);
  const knobY = quadBottom - plane.throttle * (quadBottom - quadTop);
  ctx.beginPath();
  ctx.arc(quadX, knobY, 12, 0, Math.PI * 2);
  ctx.fillStyle = RED;
  ctx.fill();
  ctx.font = `600 ${Math.max(9, h * 0.016)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#b8c8d4';
  ctx.fillText('THR', quadX, quadTop - 6);

  // Gear and flap indicator lamps.
  const lamp = (x, label, on, colour) => {
    ctx.beginPath();
    ctx.arc(x, h * 0.972, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = on ? colour : '#33424f';
    ctx.fill();
    ctx.font = `600 ${Math.max(8, h * 0.014)}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#b8c8d4';
    ctx.fillText(label, x + 11, h * 0.972 + 4);
  };
  lamp(w * 0.52, 'GEAR', plane.gearDown, '#5ad08a');
  lamp(w * 0.585, 'FLAP', plane.flaps, '#ffd166');
  lamp(w * 0.65, 'STALL', plane.stalled && (time % 0.6) < 0.35, '#ff5544');
}
