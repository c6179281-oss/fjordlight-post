// main.js — Fjordlight Post game loop and wiring: input (keyboard + mouse), state machine
// (title → flying → results/crash), parcel physics, particles, collisions, and the
// deterministic ?shot= scenes used for screenshots. One job: glue the modules together.

import { BALLOONS, LIGHTHOUSE, WORLD, channelCentreX, clamp, terrainHeight } from './world.js';
import { applyImpactDamage, createPlaneState, forwardVector, stepFlight } from './flight-model.js';
import { advanceObjective, createMissionState, currentObjective, ringCrossing, scoreDrop, scoreLanding, scoreRing, scoreTime } from './missions.js';
import { drawWorld, makeCamera, makeLookCamera } from './render-terrain.js';
import { drawChasePlane, drawCockpit } from './render-plane.js';
import { drawCrash, drawHud, drawPause, drawResults, drawTitle } from './hud.js';
import { createAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = createAudio();
const BEST_KEY = 'fjordlight-post-best-score';

const game = {
  state: 'title',            // title | flying | paused | results | crashed
  view: 'chase',             // chase | cockpit
  plane: createPlaneState(),
  mission: createMissionState(),
  parcels: [],
  particles: [],
  time: 0,
  elapsed: null,
  message: '',
  messageAge: 99,
  crashHeadline: '',
  crashDetail: '',
  isNewBest: false,
  shot: null,
  edgeWarnedAt: -99,
  balloonsHit: new Set(),
};

let bestScore = 0;
try { bestScore = Number(localStorage.getItem(BEST_KEY)) || 0; } catch { bestScore = 0; }

// ---- Canvas sizing -------------------------------------------------------------
function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ---- Input ----------------------------------------------------------------------
const keys = new Set();
const mouseSteer = { active: false, roll: 0, pitch: 0, lastX: 0, lastY: 0 };

window.addEventListener('keydown', (event) => {
  const code = event.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) event.preventDefault();
  audio.unlock();
  if (event.repeat) { keys.add(code); return; }
  keys.add(code);
  handleKeyPress(code);
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (event) => {
  audio.unlock();
  if (game.state === 'title') { startRun(); return; }
  if (game.state === 'results' || game.state === 'crashed') { resetToTitle(); return; }
  mouseSteer.active = true;
  mouseSteer.lastX = event.clientX;
  mouseSteer.lastY = event.clientY;
  mouseSteer.roll = 0;
  mouseSteer.pitch = 0;
});
window.addEventListener('pointermove', (event) => {
  if (!mouseSteer.active) return;
  mouseSteer.roll = clamp(mouseSteer.roll + (event.clientX - mouseSteer.lastX) * 0.006, -1, 1);
  mouseSteer.pitch = clamp(mouseSteer.pitch - (event.clientY - mouseSteer.lastY) * 0.005, -1, 1);
  mouseSteer.lastX = event.clientX;
  mouseSteer.lastY = event.clientY;
});
window.addEventListener('pointerup', () => {
  mouseSteer.active = false;
  mouseSteer.roll = 0;
  mouseSteer.pitch = 0;
});
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  audio.unlock();
  game.plane.throttle = clamp(game.plane.throttle - Math.sign(event.deltaY) * 0.07, 0, 1);
}, { passive: false });

function handleKeyPress(code) {
  if (code === 'KeyM') {
    const muted = audio.toggleMute();
    showMessage(muted ? 'Sound off' : 'Sound on');
    return;
  }
  if (game.state === 'title') {
    if (code === 'Enter' || code === 'Space') startRun();
    return;
  }
  if (game.state === 'results' || game.state === 'crashed') {
    if (code === 'Enter' || code === 'KeyR') resetToTitle();
    return;
  }
  if (code === 'KeyP' || code === 'Escape') {
    game.state = game.state === 'paused' ? 'flying' : 'paused';
    audio.uiClick();
    return;
  }
  if (game.state !== 'flying') return;
  if (code === 'KeyR') { resetToTitle(); return; }
  if (code === 'KeyC') {
    game.view = game.view === 'chase' ? 'cockpit' : 'chase';
    showMessage(game.view === 'cockpit' ? 'Cockpit view' : 'Chase view');
    audio.uiClick();
  }
  if (code === 'KeyG') {
    if (!game.plane.airborne) { showMessage('Gear stays down on the ground'); return; }
    game.plane.gearDown = !game.plane.gearDown;
    showMessage(game.plane.gearDown ? 'Gear down ▼' : 'Gear up ▲ — remember G before landing');
    audio.gearClunk();
  }
  if (code === 'KeyF') {
    game.plane.flaps = !game.plane.flaps;
    showMessage(game.plane.flaps ? 'Flaps down — slower stall, more drag' : 'Flaps up');
    audio.uiClick();
  }
  if (code === 'Space') dropParcel();
}

function readInput() {
  const held = (...codes) => codes.some((code) => keys.has(code));
  return {
    pitch: (held('ArrowUp', 'KeyW') ? 1 : 0) - (held('ArrowDown', 'KeyS') ? 1 : 0) + mouseSteer.pitch,
    roll: (held('ArrowRight', 'KeyD') ? 1 : 0) - (held('ArrowLeft', 'KeyA') ? 1 : 0) + mouseSteer.roll,
    rudder: (held('KeyE') ? 1 : 0) - (held('KeyQ') ? 1 : 0),
    throttleDelta: (held('ShiftLeft', 'ShiftRight') ? 1 : 0) - (held('ControlLeft', 'ControlRight') ? 1 : 0),
  };
}

// ---- Run lifecycle ----------------------------------------------------------------
function showMessage(message) {
  game.message = message;
  game.messageAge = 0;
}

function startRun() {
  game.plane = createPlaneState();
  game.mission = createMissionState();
  game.parcels = [];
  game.particles = [];
  game.elapsed = 0;
  game.isNewBest = false;
  game.balloonsHit = new Set();
  game.state = 'flying';
  game.view = 'chase';
  showMessage('Full throttle (Shift) — rotate at 130 km/h');
  audio.uiClick();
  announceObjective();
}

function resetToTitle() {
  game.plane = createPlaneState();
  game.mission = createMissionState();
  game.parcels = [];
  game.particles = [];
  game.elapsed = null;
  game.state = 'title';
  audio.uiClick();
}

function announceObjective() {
  const objective = currentObjective(game.mission);
  if (statusEl && objective) statusEl.textContent = objective.label;
}

function finishRun(touchdownEvent) {
  scoreLanding(game.mission, game.plane, touchdownEvent);
  scoreTime(game.mission, game.elapsed ?? 0);
  game.mission.finishedAt = game.elapsed;
  game.state = 'results';
  game.isNewBest = game.mission.score > bestScore;
  if (game.isNewBest) {
    bestScore = game.mission.score;
    try { localStorage.setItem(BEST_KEY, String(bestScore)); } catch { /* private mode */ }
  }
  audio.fanfare();
}

function crashRun(headline, detail) {
  game.crashHeadline = headline;
  game.crashDetail = detail;
  game.state = 'crashed';
  audio.crash();
  burst(game.plane.x, game.plane.y + 2, game.plane.z, 42, '#e8e0c8', 16);
}

// ---- Parcels and particles ----------------------------------------------------------
function dropParcel() {
  const objective = currentObjective(game.mission);
  if (!game.plane.airborne) { showMessage('You are still on the ground'); return; }
  if (!objective || objective.kind !== 'drop') {
    showMessage('Save the parcel — wait for a raft objective');
    return;
  }
  if (game.mission.parcelsLeft <= 0) { showMessage('No parcels left'); return; }
  game.mission.parcelsLeft -= 1;
  const f = forwardVector(game.plane);
  game.parcels.push({
    x: game.plane.x, y: game.plane.y - 4, z: game.plane.z,
    vx: f.x * game.plane.speed * 0.82, vy: Math.min(0, f.y * game.plane.speed) - 2, vz: f.z * game.plane.speed * 0.82,
    spin: 0,
  });
  showMessage('Parcel away! ✉');
  audio.parcelRelease();
}

function burst(x, y, z, count, colour, spread) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.3 + Math.random() * 0.7) * spread;
    game.particles.push({
      x, y, z,
      vx: Math.cos(angle) * speed, vy: Math.random() * spread * 0.9, vz: Math.sin(angle) * speed,
      life: 0.7 + Math.random() * 0.7, size: 1.6 + Math.random() * 2.6, colour,
    });
  }
}

function stepParcels(dt) {
  for (const parcel of game.parcels) {
    // Parachute drag: horizontal speed bleeds off, fall settles to a gentle descent.
    parcel.vx *= Math.pow(0.32, dt);
    parcel.vz *= Math.pow(0.32, dt);
    parcel.vy = Math.max(parcel.vy - 22 * dt, -15);
    parcel.x += parcel.vx * dt;
    parcel.y += parcel.vy * dt;
    parcel.z += parcel.vz * dt;
    parcel.spin += dt * 0.7;
    const surfaceY = Math.max(terrainHeight(parcel.x, parcel.z), 0);
    if (parcel.y <= surfaceY + 3) {
      parcel.landed = true;
      const objective = currentObjective(game.mission);
      burst(parcel.x, surfaceY + 4, parcel.z, 30, '#dff2f2', 11);
      if (objective?.kind === 'drop') {
        const result = scoreDrop(game.mission, objective, parcel.x, parcel.z);
        showMessage(`Parcel ${result.verdict} — ${result.distance} m (+${result.points})`);
        audio.parcelSplash(result.distance <= objective.radius);
        advanceObjective(game.mission);
        announceObjective();
      }
    }
  }
  game.parcels = game.parcels.filter((parcel) => !parcel.landed);
}

function stepParticles(dt) {
  for (const particle of game.particles) {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.z += particle.vz * dt;
    particle.vy -= 13 * dt;
    particle.life -= dt * 0.8;
  }
  game.particles = game.particles.filter((particle) => particle.life > 0);
}

// ---- Flight events -------------------------------------------------------------------
function handleFlightEvents(events) {
  for (const event of events) {
    if (event === 'takeoff') {
      if (currentObjective(game.mission)?.kind === 'takeoff') {
        advanceObjective(game.mission);
        announceObjective();
      }
      showMessage('Airborne! Climb toward the first post ring');
      burst(game.plane.x, game.plane.y - 3, game.plane.z, 16, '#e8dcc0', 7);
    } else if (event === 'stall-start') {
      showMessage('STALL — nose down, add power');
    } else if (event === 'world-edge') {
      if (game.time - game.edgeWarnedAt > 6) {
        game.edgeWarnedAt = game.time;
        showMessage('Edge of the fjord chart — turn back');
      }
    } else if (event.startsWith('landing-')) {
      audio.touchdown(event === 'landing-firm');
      burst(game.plane.x, game.plane.y - 2, game.plane.z, 22, '#e8dcc0', 8);
      if (event === 'landing-firm') applyImpactDamage(game.plane, 12);
      if (currentObjective(game.mission)?.kind === 'land') {
        advanceObjective(game.mission);
        finishRun(event);
      } else {
        showMessage('Touchdown — but the mail run is not finished. Take off again!');
      }
    } else if (event === 'off-field-landing') {
      crashRun('Off-field landing', 'You put her down in a meadow. The plane is fine; the schedule is not.');
    } else if (event === 'crash-water' || event === 'crash-water-hard') {
      crashRun('Into the fjord', 'A very cold, very Norwegian arrival. Mind the altitude over water.');
    } else if (event === 'crash-terrain') {
      crashRun('Into the mountainside', 'The fjord walls are unforgiving. Climb earlier, bank gentler.');
    } else if (event === 'crash-no-gear') {
      crashRun('Belly landing', 'Gear up on touchdown — the propeller has opinions about that. Press G next time.');
    } else if (event === 'crash-sideways') {
      crashRun('Sideways arrival', 'Line up with the strip heading before you flare.');
    } else if (event === 'crash-hard-landing') {
      crashRun('Hard landing', 'That sink rate broke more than the coffee. Flare earlier, add a touch of power.');
    }
  }
}

function checkRingObjective(prevPos) {
  const objective = currentObjective(game.mission);
  if (!objective || objective.kind !== 'ring' || !game.plane.airborne) return;
  const centreDistance = ringCrossing(objective, prevPos, game.plane);
  if (centreDistance === null) return;
  if (centreDistance <= objective.radius) {
    const centred = centreDistance < 15;
    const points = scoreRing(game.mission, game.plane, centreDistance);
    showMessage(centred ? `Centred the ring! +${points} and +fuel` : `Ring threaded +${points} and +fuel`);
    audio.ringChime(centred);
    burst(objective.x, objective.y, objective.z, 26, '#ffd166', 13);
    advanceObjective(game.mission);
    announceObjective();
  } else if (centreDistance <= objective.radius * 2.4) {
    showMessage('Missed the hoop — loop back and thread it');
  }
}

function checkSceneryCollisions() {
  if (!game.plane.airborne) return;
  BALLOONS.forEach((balloon, index) => {
    if (game.balloonsHit.has(index)) return;
    const driftX = Math.sin(game.time * 0.05 + balloon.phase) * 60;
    const distance = Math.hypot(game.plane.x - (balloon.x + driftX), game.plane.y - balloon.y, game.plane.z - balloon.z);
    if (distance < balloon.r + 10) {
      game.balloonsHit.add(index);
      const done = applyImpactDamage(game.plane, 34);
      game.plane.heading += 0.5;
      game.plane.speed *= 0.72;
      burst(game.plane.x, game.plane.y, game.plane.z, 30, '#f2c14e', 12);
      if (done) crashRun('Balloon strike', 'The balloon crew sends their regards and an invoice.');
      else showMessage('Clipped a balloon! Hull damaged');
      audio.crash();
    }
  });
  const lighthouseBase = terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z);
  if (Math.hypot(game.plane.x - LIGHTHOUSE.x, game.plane.z - LIGHTHOUSE.z) < 22
    && game.plane.y < lighthouseBase + LIGHTHOUSE.height + 10) {
    crashRun('Lighthouse strike', 'The light was warning you, not inviting you.');
  }
}

// ---- Deterministic screenshot scenes (?shot=cover|title|cockpit|landing) --------------
function applyShotScene(name) {
  game.shot = name;
  game.time = 12.3;
  game.state = 'flying';
  const plane = game.plane;
  const mission = game.mission;
  const place = (patch) => Object.assign(plane, patch);

  if (name === 'title') {
    game.state = 'title';
    place({ throttle: 0.12, propAngle: 0.7 });
  } else if (name === 'cockpit') {
    // Cockpit on the lighthouse reach, ring 3 ahead, gauges alive.
    const ring = mission.route[4];
    mission.index = 4; mission.score = 2380; mission.ringsHit = 2; mission.parcelsLeft = 1;
    mission.drops.push({ score: 650, distance: 21, verdict: 'on the raft' });
    game.view = 'cockpit';
    game.elapsed = 148;
    place({
      x: ring.x + 26, y: ring.y - 6, z: ring.z + 330,
      heading: -0.05, pitch: 0.03, roll: -0.14,
      speed: 60, throttle: 0.74, airborne: true, tookOff: true,
      fuel: 71, hull: 100, verticalSpeed: 1.8, propAngle: 1.1, gearDown: false,
    });
    showMessage('Ring 3 ahead — lighthouse reach');
  } else if (name === 'landing') {
    // Final approach heading south, strip ahead, gear and flaps down.
    mission.index = mission.route.length - 1;
    mission.score = 6410; mission.ringsHit = 8; mission.ringsCentred = 3; mission.parcelsLeft = 0;
    game.elapsed = 352;
    place({
      x: -1062, y: 128, z: 952,
      heading: Math.PI - 0.03, pitch: -0.055, roll: 0.1,
      speed: 44, throttle: 0.34, airborne: true, tookOff: true,
      fuel: 38, hull: 92, verticalSpeed: -2.6, propAngle: 2.2, gearDown: true, flaps: true,
    });
    showMessage('Final approach — gear down, flare over the numbers');
  } else {
    // Cover: banking toward ring 2 over the fjord, waterfall and cabins in frame.
    const ring = mission.route[2];
    mission.index = 2; mission.score = 1450; mission.ringsHit = 1;
    game.elapsed = 96;
    place({
      x: ring.x - 118, y: ring.y - 14, z: ring.z + 315,
      heading: 0.34, pitch: 0.05, roll: 0.4,
      speed: 57, throttle: 0.72, airborne: true, tookOff: true,
      fuel: 79, hull: 100, verticalSpeed: 2.4, propAngle: 0.9, gearDown: false,
    });
    showMessage('Banking for post ring 2 over the fjord');
  }
  game.messageAge = 0.4;
}

const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam) applyShotScene(shotParam);

// ---- Frame loop -----------------------------------------------------------------------
let lastTimestamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
  lastTimestamp = now;
  const w = canvas.width, h = canvas.height;

  if (!game.shot) {
    game.time += dt;
    game.messageAge += dt;
    if (game.state === 'flying') {
      game.elapsed = (game.elapsed ?? 0) + dt;
      const prevPos = { x: game.plane.x, y: game.plane.y, z: game.plane.z };
      const events = stepFlight(game.plane, readInput(), dt);
      handleFlightEvents(events);
      if (game.state === 'flying') {
        checkRingObjective(prevPos);
        checkSceneryCollisions();
      }
      stepParcels(dt);
      stepParticles(dt);
      if (game.plane.hull <= 0 && game.state === 'flying') {
        crashRun('Airframe gave up', 'Too many hard knocks for one mail plane.');
      }
    } else {
      stepParticles(dt);
      game.plane.propAngle += dt * (game.state === 'title' ? 1.2 : 0.4);
    }
  }

  audio.update(game.plane, dt, game.state === 'flying');

  // Draw: world, then aircraft (or cockpit), then HUD and screens.
  // The title screen watches the parked plane from the south-west, fjord behind it.
  const camera = game.state === 'title'
    ? makeLookCamera(
      { x: game.plane.x - 150, y: game.plane.y + 52, z: game.plane.z + 190 },
      { x: game.plane.x + 320, y: game.plane.y + 6, z: game.plane.z - 420 },
    )
    : makeCamera(game.plane, game.view);
  const projector = drawWorld(ctx, w, h, camera, game);
  if (game.view === 'cockpit' && game.state !== 'title') {
    drawCockpit(ctx, w, h, game.plane, game.time);
  } else {
    drawChasePlane(ctx, projector, game.plane, game.time);
  }

  if (game.state === 'title') {
    drawTitle(ctx, w, h, bestScore);
  } else {
    drawHud(ctx, w, h, { ...game, muted: audio.muted });
    if (game.state === 'paused') drawPause(ctx, w, h);
    if (game.state === 'results') drawResults(ctx, w, h, game.mission, game.elapsed ?? 0, bestScore, game.isNewBest);
    if (game.state === 'crashed') drawCrash(ctx, w, h, game.crashHeadline, game.crashDetail, game.mission);
  }
  void WORLD;
}
requestAnimationFrame(frame);
