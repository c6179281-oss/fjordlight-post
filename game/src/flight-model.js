// flight-model.js — how the mail plane flies: throttle, pitch, banked turns, stall, ground roll.
// One job: advance the aircraft state by dt given pilot input. It knows nothing about
// missions or scoring; main.js reads the events it returns (touchdown, impact, stall...).

import { RUNWAY, WORLD, clamp, lerp, onRunway, terrainHeight } from './world.js';

export const PLANE = {
  stallSpeed: 24,        // m/s — below this the wing lets go
  rotateSpeed: 36,       // m/s — nose-up on the runway starts to lift
  cruiseSpeed: 68,
  maxSpeed: 118,
  maxPitch: 0.62,        // radians, about 36 degrees
  maxRoll: 1.05,         // radians, about 60 degrees of bank
  gearDrag: 0.012,
};

export function createPlaneState() {
  return {
    x: RUNWAY.centreX, y: RUNWAY.elevation + 3.2, z: RUNWAY.centreZ + 300,
    heading: 0, pitch: 0, roll: 0,
    speed: 0, throttle: 0, verticalSpeed: 0,
    airborne: false, gearDown: true, flaps: false,
    fuel: 100, hull: 100,
    propAngle: 0, groundRoll: 0,
    stalled: false, tookOff: false,
  };
}

// Unit vectors for the aircraft attitude. Heading 0 = north (-z), pitch up positive.
export function forwardVector(state) {
  const cp = Math.cos(state.pitch);
  return { x: Math.sin(state.heading) * cp, y: Math.sin(state.pitch), z: -Math.cos(state.heading) * cp };
}
export function rightVector(state) {
  // Right wing direction, rolled around the forward axis.
  const flat = { x: Math.cos(state.heading), y: 0, z: Math.sin(state.heading) };
  const up = upVector(state);
  const cr = Math.cos(state.roll), sr = Math.sin(state.roll);
  return { x: flat.x * cr + up.x * sr, y: flat.y * cr + up.y * sr, z: flat.z * cr + up.z * sr };
}
export function upVector(state) {
  const f = forwardVector(state);
  const flatRight = { x: Math.cos(state.heading), y: 0, z: Math.sin(state.heading) };
  // up = right x forward (before roll), then rolled toward the right wing.
  const base = {
    x: flatRight.y * f.z - flatRight.z * f.y,
    y: flatRight.z * f.x - flatRight.x * f.z,
    z: flatRight.x * f.y - flatRight.y * f.x,
  };
  const cr = Math.cos(state.roll), sr = Math.sin(state.roll);
  return {
    x: base.x * cr - flatRight.x * sr,
    y: base.y * cr - flatRight.y * sr,
    z: base.z * cr - flatRight.z * sr,
  };
}

// Advance the plane. input: { pitch, roll, rudder, throttleDelta } each roughly -1..1.
// Returns a list of event strings main.js turns into sound, messages and mission progress.
export function stepFlight(state, input, dt) {
  const events = [];
  const wasAirborne = state.airborne;
  const wasStalled = state.stalled;

  // Throttle: the lever moves at a human pace, the engine spools behind it.
  state.throttle = clamp(state.throttle + input.throttleDelta * dt * 0.55, 0, 1);
  const enginePower = state.fuel > 0 ? state.throttle : 0;

  // Attitude: control authority grows with airspeed; on the ground the nose stays put
  // until rotate speed, and the wings stay level.
  const authority = clamp(state.speed / 46, 0.18, 1);
  if (state.airborne) {
    state.pitch = clamp(state.pitch + input.pitch * dt * 0.85 * authority, -PLANE.maxPitch, PLANE.maxPitch);
    state.roll = clamp(state.roll + input.roll * dt * 1.9 * authority, -PLANE.maxRoll, PLANE.maxRoll);
    if (Math.abs(input.roll) < 0.05) state.roll = lerp(state.roll, 0, dt * 0.7);   // gentle self-levelling
    if (Math.abs(input.pitch) < 0.05) state.pitch = lerp(state.pitch, 0.02, dt * 0.35);
  } else {
    state.roll = lerp(state.roll, 0, dt * 4);
    const canRotate = state.speed >= PLANE.rotateSpeed - 6;
    state.pitch = canRotate
      ? clamp(state.pitch + input.pitch * dt * 0.7, -0.05, 0.34)
      : lerp(state.pitch, 0, dt * 5);
  }

  // Banked turn: heading rate follows tan(roll); rudder adds a flat skid on top.
  if (state.airborne && state.speed > 8) {
    state.heading += (Math.tan(state.roll) * 9.81 / Math.max(state.speed, 20)) * dt;
  }
  state.heading += input.rudder * dt * (state.airborne ? 0.22 : clamp(state.speed / 30, 0, 1) * 0.5);
  state.heading = Math.atan2(Math.sin(state.heading), Math.cos(state.heading));

  // Speed: thrust against drag, gravity along the flight path, gear and flap drag.
  const drag = 0.0016 * state.speed * state.speed
    + (state.gearDown ? PLANE.gearDrag * state.speed : 0)
    + (state.flaps ? 0.02 * state.speed : 0);
  let accel = enginePower * 15.5 - drag - Math.sin(state.pitch) * 9.81;
  if (!state.airborne) accel -= state.speed > 0.5 ? 2.6 : 0;      // rolling resistance / brakes
  state.speed = clamp(state.speed + accel * dt, 0, PLANE.maxSpeed + 30);

  // Stall: too slow with the nose up and the wing drops; recovery is nose-down and speed.
  const stallThreshold = PLANE.stallSpeed - (state.flaps ? 5 : 0);
  state.stalled = state.airborne && state.speed < stallThreshold;
  if (state.stalled) {
    state.pitch = lerp(state.pitch, -0.38, dt * 1.6);
    state.roll += Math.sin(performance.now() * 0.004) * dt * 0.35;  // wing rock
    if (!wasStalled) events.push('stall-start');
  }

  // Move along the flight path. Lift sag at low speed makes the plane mush downward.
  const f = forwardVector(state);
  const liftSag = state.airborne ? clamp((stallThreshold + 14 - state.speed) * 0.32, 0, 9) : 0;
  const prevY = state.y;
  state.x += f.x * state.speed * dt;
  state.z += f.z * state.speed * dt;
  state.y += (f.y * state.speed - liftSag) * dt;
  state.verticalSpeed = dt > 0 ? (state.y - prevY) / dt : 0;

  // Soft world edge: a gentle headwind wall rather than an invisible crash.
  const edge = WORLD.halfExtent - 120;
  if (Math.abs(state.x) > edge || Math.abs(state.z) > edge) {
    state.x = clamp(state.x, -edge, edge);
    state.z = clamp(state.z, -edge, edge);
    events.push('world-edge');
  }
  if (state.y > WORLD.ceiling) {
    state.y = WORLD.ceiling;
    state.pitch = Math.min(state.pitch, 0);
  }

  // Fuel burns with throttle; an empty tank means a glide and a dead prop.
  state.fuel = clamp(state.fuel - dt * (0.22 + enginePower * 1.05), 0, 100);
  state.propAngle += dt * (4 + enginePower * 46 + state.speed * 0.12);

  // Ground contact. The runway is flat; everywhere else the terrain decides.
  const groundY = onRunway(state.x, state.z, 6) ? RUNWAY.elevation : terrainHeight(state.x, state.z);
  const gearHeight = state.gearDown ? 3.2 : 1.4;
  if (state.y <= groundY + gearHeight) {
    const sink = -state.verticalSpeed;
    state.y = groundY + gearHeight;
    if (wasAirborne) {
      events.push(classifyTouchdown(state, groundY, sink));
    }
    state.airborne = false;
    if (state.pitch < 0) state.pitch = lerp(state.pitch, 0, dt * 6);
    // Rolling off the strip onto rough grass scrubs speed and shakes the hull.
    if (!onRunway(state.x, state.z, 6) && state.speed > 16) {
      state.hull = clamp(state.hull - dt * 6, 0, 100);
      state.speed = Math.max(0, state.speed - dt * 9);
      events.push('rough-ground');
    }
  } else if (state.y > groundY + gearHeight + 1.5 && state.speed >= PLANE.rotateSpeed - 4) {
    if (!state.airborne && state.pitch > 0.04) {
      state.airborne = true;
      if (!state.tookOff) { state.tookOff = true; events.push('takeoff'); }
      else events.push('liftoff-again');
    }
  }
  // Rolling fast with the nose up but still glued: allow a late, flat lift-off.
  if (!state.airborne && state.speed > PLANE.rotateSpeed + 16 && state.pitch > 0.1) {
    state.airborne = true;
    state.y += 2;
    if (!state.tookOff) { state.tookOff = true; events.push('takeoff'); }
  }

  state.groundRoll = state.airborne ? 0 : state.groundRoll + state.speed * dt;
  return events;
}

// What kind of arrival was that? main.js and missions.js grade the answer.
function classifyTouchdown(state, groundY, sinkRate) {
  const overWater = groundY <= WORLD.waterLevel + 1;
  if (overWater) return sinkRate > 7 || state.speed > 62 ? 'crash-water-hard' : 'crash-water';
  if (!onRunway(state.x, state.z, 10)) {
    return sinkRate > 6.5 || state.speed > 58 ? 'crash-terrain' : 'off-field-landing';
  }
  if (!state.gearDown) return 'crash-no-gear';
  const headingError = Math.abs(Math.atan2(Math.sin(state.heading), Math.cos(state.heading)));
  const aligned = headingError < 0.32 || headingError > Math.PI - 0.32;
  if (!aligned) return 'crash-sideways';
  if (sinkRate > 7.5) return 'crash-hard-landing';
  if (sinkRate > 4.2) return 'landing-firm';
  if (sinkRate > 2.0) return 'landing-good';
  return 'landing-greased';
}

// Damage bookkeeping for hard arrivals and scenery strikes; returns true if the plane is done.
export function applyImpactDamage(state, severity) {
  state.hull = clamp(state.hull - severity, 0, 100);
  return state.hull <= 0;
}
