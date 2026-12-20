// audio.js — every sound is synthesised with WebAudio: prop drone, wind rush, ring chime,
// parcel splash, stall beeper, touchdown thump. One job: sound. No audio files, no network.

export function createAudio() {
  let ctx = null;
  let master = null;
  let propOsc = null, propGain = null, propFilter = null;
  let windSource = null, windGain = null, windFilter = null;
  let muted = false;
  let stallTimer = 0;

  // Browsers only allow audio after a gesture; main.js calls unlock() on first input.
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);

    // Propeller: a low sawtooth through a muffling filter, pitch follows the throttle.
    propOsc = ctx.createOscillator();
    propOsc.type = 'sawtooth';
    propOsc.frequency.value = 42;
    propFilter = ctx.createBiquadFilter();
    propFilter.type = 'lowpass';
    propFilter.frequency.value = 420;
    propGain = ctx.createGain();
    propGain.gain.value = 0;
    propOsc.connect(propFilter).connect(propGain).connect(master);
    propOsc.start();

    // Wind: looping filtered noise, louder and brighter with airspeed.
    const noiseLength = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) data[i] = Math.random() * 2 - 1;
    windSource = ctx.createBufferSource();
    windSource.buffer = buffer;
    windSource.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 600;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSource.connect(windFilter).connect(windGain).connect(master);
    windSource.start();
  }

  // Continuous engine/wind bed, called every frame with the plane state.
  function update(plane, dt, running) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const engineOn = running && plane.fuel > 0;
    const propLevel = engineOn ? 0.05 + plane.throttle * 0.13 : 0;
    propGain.gain.setTargetAtTime(propLevel, t, 0.12);
    propOsc.frequency.setTargetAtTime(38 + plane.throttle * 74 + plane.speed * 0.14, t, 0.1);
    propFilter.frequency.setTargetAtTime(340 + plane.throttle * 900, t, 0.15);
    const windLevel = running ? Math.min(0.16, plane.speed * 0.0016) : 0;
    windGain.gain.setTargetAtTime(windLevel, t, 0.2);
    windFilter.frequency.setTargetAtTime(420 + plane.speed * 9, t, 0.2);

    // Stall warning beeper while the wing is letting go.
    if (running && plane.stalled) {
      stallTimer -= dt;
      if (stallTimer <= 0) { beep(880, 0.11, 0.16); stallTimer = 0.42; }
    } else {
      stallTimer = 0;
    }
  }

  function tone(freq, seconds, level, type = 'sine', slideTo = null, delay = 0) {
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(master);
    osc.start(start);
    osc.stop(start + seconds + 0.05);
  }

  function noiseBurst(seconds, level, filterFreq, type = 'lowpass') {
    if (!ctx) return;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.value = level;
    source.connect(filter).connect(gain).connect(master);
    source.start();
  }

  const beep = (freq, seconds, level) => tone(freq, seconds, level, 'square');

  return {
    unlock,
    update,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.55;
      return muted;
    },
    ringChime(centred) {
      tone(centred ? 1046 : 880, 0.5, 0.2);
      tone(centred ? 1568 : 1318, 0.65, 0.16, 'sine', null, 0.07);
      if (centred) tone(2093, 0.8, 0.12, 'sine', null, 0.14);
    },
    parcelRelease() { tone(520, 0.35, 0.12, 'triangle', 240); },
    parcelSplash(onRaft) {
      noiseBurst(0.55, 0.32, 900);
      if (onRaft) { tone(784, 0.4, 0.18); tone(1175, 0.55, 0.15, 'sine', null, 0.09); }
    },
    touchdown(firm) {
      noiseBurst(0.3, firm ? 0.4 : 0.22, 300);
      tone(72, 0.32, 0.3, 'sine', 46);
    },
    crash() {
      noiseBurst(0.9, 0.5, 520);
      tone(58, 0.9, 0.4, 'sawtooth', 30);
    },
    gearClunk() { noiseBurst(0.16, 0.2, 700); tone(140, 0.18, 0.14, 'triangle', 90); },
    uiClick() { tone(660, 0.09, 0.1, 'triangle'); },
    fanfare() {
      [523, 659, 784, 1046].forEach((freq, i) => tone(freq, 0.55, 0.16, 'triangle', null, i * 0.13));
    },
  };
}
