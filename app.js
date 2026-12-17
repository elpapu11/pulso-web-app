/* PULSO — Mobile-first, offline-first setlists and metronome. No external dependencies. */
const STORAGE_KEY = 'pulso-state-v1';
// The shipped setlist exists so a brand new device has something to play before it ever
// reaches the network. It is seeded once and then left alone: setlists are shared through
// the server now, and re-seeding would delete work that other people published.
const SEED_ID = 'tocada-2026-12';
const SHARE_KEY_STORAGE = 'pulso-band-key';
const MIN_BPM = 30;
const MAX_BPM = 300;
const MAX_SONGS = 200;
const BPM_STEPS = [-5, -1, 1, 5];
// The slider runs past 100 %: up to 100 % the output stays clean and 100 % lands just
// under full scale (see CEILING in softLimitCurve), and the last stretch drives the
// soft limiter, trading a little saturation for the extra loudness in-ear monitors need.
const VOLUME_MAX = 1.5;
// Past full scale the limiter pins the peak at 1 whatever we feed it, so this number
// does not buy peak level: it decides how hard the click's tail is driven into
// saturation, which is what actually raises loudness (and adds the harmonics that cut
// through a drum kit). 4.2 lands the tail near the ceiling without turning the attack
// into a crackle.
const BOOST_GAIN = 4.2;
const ACCENT_LEVEL = 1;
// Unaccented beats are most of what a drummer hears, so they sit just under the accent
// instead of a full 3 dB below it; the accent still reads as an accent.
const BEAT_LEVEL = .95;
// Presence shelf on the master bus, before the limiter. Ears are most sensitive around
// 3 kHz and a kit leaves a gap there, so a few dB here buys far more audible loudness
// than raw gain would, and costs almost no headroom. Broad Q so every voice gets it,
// not just the ones that happen to sit on the centre frequency.
const PRESENCE_HZ = 3000;
const PRESENCE_DB = 4;
const PRESENCE_Q = .9;
// Built in one place because the trim table below is measured through this exact filter.
function createPresenceFilter(context) {
  const filter = context.createBiquadFilter();
  filter.type = 'peaking';
  filter.frequency.setValueAtTime(PRESENCE_HZ, context.currentTime);
  filter.Q.setValueAtTime(PRESENCE_Q, context.currentTime);
  filter.gain.setValueAtTime(PRESENCE_DB, context.currentTime);
  return filter;
}
// Click voices, all synthesised: the app ships no audio files so it stays offline-first.
const CLICK_SOUNDS = [
  {id:'beep',    name:'Clásico',  hint:'Seno limpio'},
  {id:'digital', name:'Digital',  hint:'Cuadrada cortante'},
  {id:'wood',    name:'Madera',   hint:'Bloque de madera'},
  {id:'stick',   name:'Baqueta',  hint:'Seco y corto'},
  {id:'cowbell', name:'Cencerro', hint:'El más penetrante'}
];
// Per-voice peak trim, measured by rendering each voice in an OfflineAudioContext, so
// that level 1 peaks just under full scale on every sound and the volume slider means
// the same thing whichever click is selected. Measured through the presence shelf and
// at both 44.1 and 48 kHz, worst case of the two, which is why the numbers sit well
// below 1: the shelf adds gain, most of all to the voices with harmonics near 3 kHz.
// Re-measure if a voice is retuned or the shelf is changed.
const CLICK_TRIM = {beep: .798, digital: .590, wood: .719, stick: .810, cowbell: .782};
function volumeToGain(volume) {
  const value = Math.max(0, Math.min(VOLUME_MAX, Number(volume) || 0));
  if (value <= 1) return Math.pow(value, 1.5); // Perceptual taper over the clean range.
  return 1 + (value - 1) * (BOOST_GAIN - 1) / (VOLUME_MAX - 1);
}

const PATHS = {
  waveform: '<path d="M2 12h2m3-4v8m4-12v16m4-12v8m4-5v2m3-5v8"/>',
  music: '<path d="M9 18V5l12-2v13"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="18" cy="16" rx="3" ry="2"/>',
  play: '<path d="m8 5 12 7-12 7z" fill="currentColor" stroke-linejoin="round"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none"/>',
  back: '<path d="M19 20 9 12l10-8v16ZM5 5v14"/>',
  next: '<path d="m5 4 10 8-10 8V4Zm14 1v14"/>',
  volume: '<path d="M11 5 6 9H2v6h4l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="19" r="1"/>',
  edit: '<path d="m16 5 3 3M4 20l4-.8L20 7a2.1 2.1 0 0 0-3-3L5 16l-1 4Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 17v3h16v-3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sliders: '<path d="M4 7h16M4 17h16M8 4v6M16 14v6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 7v5m0 4h.01"/>',
  headphones: '<path d="M3 14v-3a9 9 0 0 1 18 0v3M3 14h4v7H5a2 2 0 0 1-2-2v-5Zm14 0h4v5a2 2 0 0 1-2 2h-2v-7Z"/>',
  more: '<circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none"/>'
};
function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] || PATHS.music}</svg>`;
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function id() { return globalThis.crypto?.randomUUID?.() ?? `song-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
// A new device starts EMPTY and fills itself from the server. Shipping a repertoire in
// the code made every fresh browser open on a setlist that looked official but was
// whatever happened to be hard-coded at build time, and the band then had to go into
// Compartidos by hand to find the real one. With nothing published and no connection the
// app shows an empty state instead of inventing a repertoire.
function defaultState() {
  return {
    version: 1, mode: 'show', volume: .8, beatsPerBar: 4, wakeEnabled: true, clickSound: 'beep',
    currentSetlistId: null, activeSongId: null,
    setlists: []
  };
}
// One-time repair. The previous release shipped the setlist with a freshly generated id,
// so every phone ended up with a different one for the same list, and publishing would
// have created one duplicate entry per device. That release also left every device
// holding exactly one setlist and stamped it `seedVersion: 2`, which identifies the
// affected devices and their shipped copy without having to guess by name.
function adoptSeedId(data) {
  if (data.seedVersion !== 2) return;
  if (data.setlists.length === 1 && !data.setlists.some(item => item.id === SEED_ID)) {
    const only = data.setlists[0];
    if (data.currentSetlistId === only.id) data.currentSetlistId = SEED_ID;
    only.id = SEED_ID;
  }
  delete data.seedVersion;
}
// Data saved before signatures existed only has timestamps. Adopting the current content
// as "already synced" is safe only where the old timestamp check also said so; anything
// else keeps showing pending until it is published again. That errs towards asking for a
// publish that was not needed, never towards hiding an edit the band has not received.
function adoptSyncSignature(list) {
  if (!list || !list.remoteUpdatedAt || typeof list.syncedSignature === 'string') return;
  // Guarded because this runs inside loadState's try, whose catch falls back to a fresh
  // default state: an exception here would quietly wipe every setlist on the device.
  // Failing to compute a signature only costs an extra publish, which is the right price.
  try {
    list.syncedSignature = list.syncedAt === list.updatedAt ? shareSignature(list) : null;
  } catch {
    list.syncedSignature = null;
  }
}
function loadState() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!data || data.version !== 1 || !Array.isArray(data.setlists)) return defaultState();
    if (!data.setlists.every(list => list && Array.isArray(list.songs) && Array.isArray(list.extras))) return defaultState();
    adoptSeedId(data);
    data.setlists.forEach(adoptSyncSignature);
    return {
      ...data,
      mode: data.mode === 'rehearsal' ? 'rehearsal' : 'show',
      volume: Math.max(0, Math.min(VOLUME_MAX, Number(data.volume) || 0)),
      beatsPerBar: [3,4,6].includes(data.beatsPerBar) ? data.beatsPerBar : 4,
      wakeEnabled: data.wakeEnabled !== false,
      clickSound: CLICK_SOUNDS.some(sound => sound.id === data.clickSound) ? data.clickSound : 'beep'
    };
  } catch { return defaultState(); }
}
let state = loadState();
const app = document.getElementById('app');
const toastEl = document.getElementById('toast');
let toastTimer = null;
let wakeLock = null;
let wakeFailures = 0;
const WAKE_MAX_SILENT_TRIES = 3;
let drag = null;
// Returns null when the device holds no setlists at all, which is the normal state of a
// browser that has just opened PULSO for the first time and has not synced yet.
function currentSetlist() {
  return state.setlists.find(item => item.id === state.currentSetlistId) || state.setlists[0] || null;
}
function hasSetlists() { return state.setlists.length > 0; }
function allSongs() { const list = currentSetlist(); return list ? [...list.songs, ...list.extras] : []; }
function activeSong() {
  const songs = allSongs();
  const active = songs.find(item => item.id === state.activeSongId);
  return active || songs[0] || null;
}
function activeLocation() {
  const list = currentSetlist();
  if (!list) return {section:'songs', index:0, count:0};
  const mainIdx = list.songs.findIndex(song => song.id === state.activeSongId);
  if (mainIdx !== -1) return {section:'songs', index: mainIdx, count: list.songs.length};
  const extraIdx = list.extras.findIndex(song => song.id === state.activeSongId);
  if (extraIdx !== -1) return {section:'extras', index:extraIdx, count:list.extras.length};
  return {section:'songs', index:0, count:list.songs.length};
}
function persistQuiet() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { notify('No se pudo guardar. Exporta tu setlist como respaldo.', true); }
}
// persistQuiet writes the state as it is. persist also stamps the current setlist as
// modified, so it belongs ONLY to edits of the repertoire itself — songs, their order,
// their fields, the setlist's name. Preferences and navigation use persistQuiet: they
// are saved just the same, they simply are not changes to what the band would receive.
function persist() {
  const list = currentSetlist();
  if (list) list.updatedAt = new Date().toISOString();
  persistQuiet();
}
function notify(text, error = false) {
  window.clearTimeout(toastTimer);
  toastEl.textContent = text;
  toastEl.className = error ? 'visible error' : 'visible';
  toastTimer = window.setTimeout(() => { toastEl.className = ''; }, 3600);
}
// ---- Shared setlists ----------------------------------------------------------------
// The server is where the band meets; the copy on this device is what actually plays.
// Nothing here is ever awaited before a click sounds, and every failure is survivable:
// losing the network costs you publishing, never playing.
const api = {
  async call(method, path = '', {body, key} = {}) {
    const response = await fetch(`/api/setlists${path}`, {
      method,
      headers: {...(key ? {'x-pulso-key': key} : {}), ...(body ? {'content-type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})
    });
    let data = {};
    try { data = await response.json(); } catch {}
    if (!response.ok) {
      const error = new Error(data.error || `Error ${response.status}`);
      error.status = response.status;
      error.conflict = data.conflict === true;
      error.setlist = data.setlist;
      throw error;
    }
    return data;
  },
  index() { return this.call('GET'); },
  fetchOne(listId) { return this.call('GET', `/${encodeURIComponent(listId)}`); },
  save(listId, payload, key) { return this.call('PUT', `/${encodeURIComponent(listId)}`, {body: payload, key}); },
  remove(listId, key) { return this.call('DELETE', `/${encodeURIComponent(listId)}`, {key}); }
};
// Kept out of `state` on purpose: the key is this device's, and state is what gets
// exported to a file and handed around.
function bandKey() { try { return localStorage.getItem(SHARE_KEY_STORAGE) || ''; } catch { return ''; } }
function rememberBandKey(value) { try { localStorage.setItem(SHARE_KEY_STORAGE, value); } catch {} }
function forgetBandKey() { try { localStorage.removeItem(SHARE_KEY_STORAGE); } catch {} }

// `remoteUpdatedAt` is the server's own stamp, which is what the server compares against
// to refuse clobbering somebody else's work. `syncedSignature` is what the repertoire
// looked like the last time it reached the server; `syncedAt` is kept alongside it for
// older data and for anything that wants a timestamp.
function isPublished(list) { return !!list.remoteUpdatedAt; }
// Pending changes are decided from the publishable content alone, never from a
// timestamp. A stamp moves every time anything is written to disk — picking a song,
// nudging the volume, switching to Show — and none of that changes what the band would
// receive. Comparing the content itself means the indicator cannot drift.
function shareSignature(list) { return JSON.stringify(shareable(list)); }
function hasPendingChanges(list) {
  return isPublished(list) && list.syncedSignature !== shareSignature(list);
}
function markSynced(list, remote, sentSignature) {
  list.remoteUpdatedAt = remote.updatedAt;
  list.syncedAt = list.updatedAt;
  // Deliberately the signature of what was SENT, not of the setlist as it stands now:
  // an edit made while the request was in flight never reached the server, so a slow
  // response must not mark it as published.
  list.syncedSignature = sentSignature;
  persistQuiet();
}
// Shared setlists only carry the fields the server keeps, so local bookkeeping such as
// song ids never travels.
function shareable(list) {
  const strip = ({title, artist, bpm, notes}) => ({title, artist, bpm, notes});
  return {name: list.name, songs: list.songs.map(strip), extras: list.extras.map(strip)};
}
let remoteIndex = null; // Last listing seen, so the dialog opens without waiting.
// Every sync run takes a number. A response that arrives after a newer run has started is
// dropped: with eventual consistency a slow request can easily carry older data than one
// that overtook it, and letting it land would undo the newer answer.
let syncGeneration = 0;
let syncRunning = false;
let syncDeferred = false;   // Something was held back because the metronome was playing.
let lastSyncAt = 0;
const SYNC_MIN_GAP = 30000; // Re-opening the app repeatedly must not turn into polling.

// KV is eventually consistent: reading an older copy right after a publish is expected,
// not a failure. The rule is simply that nothing older than what this device already took
// from the server may replace it.
function remoteIsNewer(entry, local) {
  const stamp = String(entry?.updatedAt || '');
  if (!stamp) return false;
  if (!local) return true;
  // A local setlist under the same id that was never published is somebody's own work.
  // It is never overwritten automatically; Compartidos can still pull it deliberately.
  if (!local.remoteUpdatedAt) return false;
  return stamp > local.remoteUpdatedAt;
}
// Writes a fetched setlist into local storage. Returns false when it declined, so the
// caller never reports an update that did not happen.
function applyRemoteSetlist(remote, {force = false} = {}) {
  if (!remote || !remote.id || !Array.isArray(remote.songs)) return false;
  const local = state.setlists.find(item => item.id === remote.id);
  if (local && !force) {
    // Re-checked AFTER the await, not before it: by the time a slow response lands this
    // device may already hold the same version or a newer one, pulled by a request that
    // overtook this one or published from here.
    if (local.remoteUpdatedAt && !(String(remote.updatedAt) > local.remoteUpdatedAt)) return false;
    if (hasPendingChanges(local)) return false;
  }
  const target = local || {id: remote.id};
  const stamp = new Date().toISOString();
  Object.assign(target, {
    name: remote.name,
    songs: remote.songs.map(song => ({...song, id: id()})),
    extras: (remote.extras || []).map(song => ({...song, id: id()})),
    updatedAt: stamp, syncedAt: stamp, remoteUpdatedAt: remote.updatedAt
  });
  target.syncedSignature = shareSignature(target);
  if (!local) state.setlists.push(target);
  return true;
}
// Songs come back with fresh local ids, so the selection has to be re-found by name or
// the player would jump to track one every time the band publishes a change.
function keepActiveSong(previousTitle) {
  if (!previousTitle) return;
  const match = allSongs().find(song => song.title === previousTitle);
  if (match) state.activeSongId = match.id;
}
// Runs on start-up, when the connection returns and when the app is brought back to the
// front. Never writes to the server, never asks anything: the quiet half of the sync.
async function syncFromServer({explicit = false} = {}) {
  if (syncRunning || !navigator.onLine) return false;
  if (!explicit && Date.now() - lastSyncAt < SYNC_MIN_GAP) return false;
  syncRunning = true;
  const generation = ++syncGeneration;
  try {
    const {setlists} = await api.index();
    if (generation !== syncGeneration) return false; // A newer run is already in charge.
    remoteIndex = setlists;
    lastSyncAt = Date.now();
    const startedEmpty = !hasSetlists();
    const blocked = [];
    const wanted = [];
    syncDeferred = false;
    for (const entry of setlists) {
      const local = state.setlists.find(item => item.id === entry.id);
      if (!remoteIsNewer(entry, local)) continue;
      if (local && hasPendingChanges(local)) { blocked.push(local.name); continue; }
      // Nothing about the setlist being played is changed underneath the drummer.
      if (metronome.playing && local && local.id === state.currentSetlistId) {
        syncDeferred = true;
        continue;
      }
      wanted.push(entry);
    }
    let applied = 0;
    if (wanted.length) {
      const activeTitle = activeSong()?.title;
      const results = await Promise.allSettled(wanted.map(entry => api.fetchOne(entry.id)));
      if (generation !== syncGeneration) return false;
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        if (applyRemoteSetlist(result.value.setlist)) applied++;
      }
      if (applied) {
        if (startedEmpty) {
          // Most recently published first, so a fresh phone opens on what the band is
          // actually rehearsing rather than on whatever sorted first.
          const newest = [...state.setlists].sort((a, b) =>
            String(b.remoteUpdatedAt || '').localeCompare(String(a.remoteUpdatedAt || '')))[0];
          state.currentSetlistId = newest?.id ?? null;
          state.activeSongId = null;
        } else {
          keepActiveSong(activeTitle);
        }
        persistQuiet();
        render();
        notify(startedEmpty ? 'Repertorio de la banda cargado' : 'Repertorio actualizado desde el servidor');
      }
    }
    if (blocked.length) {
      notify(`Hay una versión nueva de «${blocked[0]}» en el servidor. Ábrela desde Compartidos cuando quieras.`);
    }
    return applied > 0;
  } catch {
    return false; // Offline, server down, or a bad answer: the local copy stands.
  } finally {
    if (generation === syncGeneration) syncRunning = false;
  }
}
// The deferred pull happens once the metronome is quiet, never during a song.
function runDeferredSync() {
  if (!syncDeferred || metronome.playing) return;
  // The flag is cleared by syncFromServer itself, once it is actually looking at the
  // index. Clearing it here would lose the deferred pull whenever that call returns
  // early — a sync already running, or the network gone — and nothing would retry it.
  void syncFromServer({explicit: true});
}

function normalizeCurrentSong() {
  if (!allSongs().some(song => song.id === state.activeSongId)) state.activeSongId = allSongs()[0]?.id || null;
}

const IS_IOS = /iP(hone|od|ad)/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Safari 16.4+ exposes navigator.audioSession. Declaring the 'playback' type is what
// makes Web Audio sound through the iPhone ring/silent switch: by default a page gets
// an "ambient" session, which the hardware switch mutes.
const HAS_AUDIO_SESSION = !!navigator.audioSession;
// Older iOS has no such API. There, Web Audio is muted by the switch while <audio>
// element playback is not, so the graph has to be piped through a media element.
const NEEDS_MEDIA_ROUTE = IS_IOS && !HAS_AUDIO_SESSION;
function claimPlaybackSession() {
  if (!HAS_AUDIO_SESSION) return;
  // Re-asserted before every start: an interruption can reset the session type.
  try { navigator.audioSession.type = 'playback'; } catch {}
}
claimPlaybackSession(); // Declare intent before the first AudioContext is created.

// ---- Click synthesis -----------------------------------------------------
const noiseCache = new WeakMap();
function noiseBuffer(context) {
  let buffer = noiseCache.get(context);
  if (buffer) return buffer;
  const length = Math.ceil(context.sampleRate * .25);
  buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic noise (xorshift): every device and every run gets the exact same
  // burst, so the measured peak levels the gain staging relies on stay valid.
  let seed = 0x6d2b79f5;
  for (let i = 0; i < length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    data[i] = (seed >>> 0) / 2147483648 - 1;
  }
  noiseCache.set(context, buffer);
  return buffer;
}
// Percussive shape: near-instant attack, exponential tail. An exponential ramp can
// never reach zero, hence the tiny floor values.
function percEnvelope(param, when, peak, decay) {
  param.setValueAtTime(.0001, when);
  param.exponentialRampToValueAtTime(Math.max(.0002, peak), when + .0015);
  param.exponentialRampToValueAtTime(.0001, when + decay);
}
function autoRelease(source, nodes) {
  source.onended = () => { for (const node of nodes) { try { node.disconnect(); } catch {} } };
}
function toneLayer(context, out, when, {type, from, to = 0, glide = .01, peak, decay, cutoff = 0}) {
  const osc = context.createOscillator();
  const env = context.createGain();
  const nodes = [osc, env];
  osc.type = type;
  osc.frequency.setValueAtTime(from, when);
  if (to && to !== from) osc.frequency.exponentialRampToValueAtTime(to, when + glide);
  percEnvelope(env.gain, when, peak, decay);
  if (cutoff) {
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, when);
    osc.connect(filter); filter.connect(env);
    nodes.push(filter);
  } else {
    osc.connect(env);
  }
  env.connect(out);
  osc.start(when);
  osc.stop(when + decay + .02);
  autoRelease(osc, nodes);
}
function noiseLayer(context, out, when, {frequency, q, peak, decay, type = 'bandpass'}) {
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context);
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(frequency, when);
  filter.Q.setValueAtTime(q, when);
  const env = context.createGain();
  percEnvelope(env.gain, when, peak, decay);
  source.connect(filter); filter.connect(env); env.connect(out);
  source.start(when);
  source.stop(when + decay + .02);
  autoRelease(source, [source, filter, env]);
}
const CLICK_VOICES = {
  beep(context, out, when, accent, level) {
    toneLayer(context, out, when, {
      type: 'sine', from: accent ? 1760 : 1120, peak: level, decay: accent ? .085 : .072
    });
  },
  digital(context, out, when, accent, level) {
    // Lowpassed so the square reads as "cutting" rather than brittle.
    toneLayer(context, out, when, {
      type: 'square', from: accent ? 1560 : 1040, peak: level,
      decay: accent ? .070 : .058, cutoff: accent ? 7600 : 5600
    });
  },
  wood(context, out, when, accent, level) {
    const base = accent ? 1300 : 900;
    toneLayer(context, out, when, {
      type: 'triangle', from: base * 2.1, to: base, glide: .013,
      peak: level, decay: accent ? .096 : .082
    });
    noiseLayer(context, out, when, {frequency: base * 2.6, q: 1.8, peak: level * .34, decay: .022});
  },
  stick(context, out, when, accent, level) {
    noiseLayer(context, out, when, {
      frequency: accent ? 3500 : 2500, q: .9, peak: level, decay: accent ? .050 : .040
    });
    // A touch of tone gives the noise burst a definite pitch, like real claves.
    toneLayer(context, out, when, {
      type: 'triangle', from: accent ? 2600 : 1900, peak: level * .6, decay: .030
    });
  },
  cowbell(context, out, when, accent, level) {
    // The classic 808 recipe: two detuned squares through a narrow band-pass.
    const root = accent ? 920 : 800;
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(root * 1.9, when);
    band.Q.setValueAtTime(2.4, when);
    const env = context.createGain();
    percEnvelope(env.gain, when, level, accent ? .17 : .125);
    band.connect(env); env.connect(out);
    const nodes = [band, env];
    let last = null;
    for (const ratio of [1, 1.4815]) {
      const osc = context.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(root * ratio, when);
      osc.connect(band);
      osc.start(when);
      osc.stop(when + .24);
      nodes.push(osc);
      last = osc;
    }
    autoRelease(last, nodes);
  }
};
// Soft limiter: linear below the knee, tanh-shaped above it, so pushing the volume
// past full scale saturates gracefully instead of clipping hard at the output.
// Scaled to CEILING rather than to 1: with 4x oversampling the reconstruction filter
// rings on an attack this sharp and overshoots the curve's own maximum by a few tenths
// of a dB, which the device mixer would clip. Measured worst case was +0.3 dB.
function softLimitCurve() {
  const samples = 4096;
  const curve = new Float32Array(samples);
  const knee = .7;
  const CEILING = .95;
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    const magnitude = Math.abs(x);
    const shaped = magnitude <= knee
      ? magnitude
      : knee + (1 - knee) * Math.tanh((magnitude - knee) / (1 - knee));
    curve[i] = Math.sign(x) * shaped * CEILING;
  }
  return curve;
}

class AudioMetronome {
  constructor() {
    this.context = null; this.master = null; this.playing = false;
    this.interval = null; this.visualTimers = []; this.token = 0;
    this.beat = 0; this.nextTime = 0; this.bpm = 120; this.beats = 4;
    // iOS/Safari tears down the audio unit when the tab goes to the background:
    // the context can report "running" again yet stay silent with a frozen clock.
    this.needsRebuild = false; this.lastClock = -1; this.stalledTicks = 0;
    this.mediaSink = null;
  }
  // Synchronous on purpose: it must run before the first await of a click handler
  // so that resume() still counts as happening inside the user gesture.
  buildContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Audio no disponible');
    const old = this.context;
    this.context = null; this.master = null;
    if (old) { try { old.close(); } catch {} } // Fire and forget: awaiting would break the gesture.
    const context = new AudioContextClass();
    const master = context.createGain();
    master.gain.setValueAtTime(0, context.currentTime);
    const presence = createPresenceFilter(context);
    const limiter = context.createWaveShaper();
    limiter.curve = softLimitCurve();
    limiter.oversample = '4x'; // Keeps saturation from aliasing into audible grit.
    // The limiter stays last so it remains the single guarantee that nothing leaves
    // the graph above full scale.
    master.connect(presence);
    presence.connect(limiter);
    this.routeOutput(context, limiter);
    context.addEventListener('statechange', () => {
      if (this.context !== context) return; // Stale context being disposed of.
      if (context.state === 'running') return;
      // Interrupted by a call, another app or the browser: never keep showing Pause.
      this.needsRebuild = true;
      if (this.playing) {
        this.stop();
        notify('El audio se interrumpió. Pulsa Play de nuevo.', true);
        render();
      }
    });
    this.context = context; this.master = master;
    this.needsRebuild = false;
    return context;
  }
  // Legacy-iOS silent-switch workaround: send the output to a MediaStream played by
  // an <audio> element, which iOS treats as media playback rather than ambient sound.
  routeOutput(context, tail) {
    if (!NEEDS_MEDIA_ROUTE || typeof context.createMediaStreamDestination !== 'function') {
      tail.connect(context.destination);
      return;
    }
    try {
      const sink = context.createMediaStreamDestination();
      tail.connect(sink);
      const element = this.mediaSink || (this.mediaSink = new Audio());
      element.setAttribute('playsinline', '');
      element.srcObject = sink.stream;
      Promise.resolve(element.play()).catch(() => {
        // Better audible-but-mutable than no sound at all: go straight to the speakers.
        try { tail.disconnect(sink); } catch {}
        tail.connect(context.destination);
      });
    } catch {
      tail.connect(context.destination);
    }
  }
  async resumeContext() {
    if (!this.context) return false;
    try { await this.context.resume(); } catch {}
    return !!this.context && this.context.state === 'running';
  }
  markInterrupted() { this.needsRebuild = true; }
  // Single click on demand, so picking a sound or a level can be judged by ear.
  async preview() {
    if (this.playing) return; // Already audible.
    try {
      claimPlaybackSession();
      if (this.needsRebuild || !this.context || this.context.state === 'closed') this.buildContext();
      let running = await this.resumeContext();
      if (!running) { this.buildContext(); running = await this.resumeContext(); }
      if (!running || this.playing) return;
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(volumeToGain(state.volume), now);
      renderClick(this.context, this.master, now + .03, true, state.clickSound);
      this.master.gain.setValueAtTime(0, now + .5); // Mute the bus again afterwards.
    } catch (error) {
      console.error('Audio:', error);
    }
  }
  async start(bpm) {
    if (bpm === null || !Number.isFinite(bpm)) return;
    this.stop();
    const token = this.token;
    try {
      claimPlaybackSession(); // Permitir reproducción con el iPhone en modo silencio.
      if (this.needsRebuild || !this.context || this.context.state === 'closed') this.buildContext();
      let running = await this.resumeContext();
      if (token !== this.token) return;
      if (!running) {
        // An interrupted context stays unresumable on iOS; a fresh one is the only way back.
        this.buildContext();
        running = await this.resumeContext();
        if (token !== this.token) return;
      }
      if (!running) throw new Error('El audio quedó suspendido');
      this.master.gain.cancelScheduledValues(this.context.currentTime);
      this.master.gain.setValueAtTime(volumeToGain(state.volume), this.context.currentTime);
      this.bpm = bpm;
      this.beats = state.beatsPerBar;
      this.playing = true;
      this.beat = 0;
      this.lastClock = -1;
      this.stalledTicks = 0;
      this.nextTime = this.context.currentTime + .055;
      this.schedule();
      this.interval = window.setInterval(() => this.schedule(), 25);
      render();
      void ensureWakeLock();
    } catch (error) {
      console.error('Audio:', error);
      this.needsRebuild = true;
      this.stop();
      notify('No se pudo iniciar el audio. Pulsa Play nuevamente.', true);
      render();
    }
  }
  schedule() {
    if (!this.playing || !this.context) return;
    const now = this.context.currentTime;
    // Watchdog: a context whose clock stops advancing produces no sound, so bail
    // out instead of leaving the transport frozen on Pause.
    if (now <= this.lastClock) {
      this.stalledTicks += 1;
      if (this.stalledTicks > 16) { // ~400 ms without progress.
        this.needsRebuild = true;
        this.stop();
        notify('El audio se interrumpió. Pulsa Play de nuevo.', true);
        render();
        return;
      }
    } else {
      this.stalledTicks = 0;
      this.lastClock = now;
    }
    const horizon = now + .14;
    while (this.nextTime < horizon) {
      const time = this.nextTime;
      this.scheduleClick(this.beat, time);
      this.nextTime += 60 / this.bpm;
      this.beat = (this.beat + 1) % this.beats;
    }
  }
  scheduleClick(beat, when) {
    const accent = beat === 0;
    renderClick(this.context, this.master, when, accent, state.clickSound);
    const token = this.token;
    const delay = Math.max(0, (when - this.context.currentTime) * 1000);
    const timer = window.setTimeout(() => {
      if (this.playing && this.token === token) updateBeatDot(beat);
    }, delay);
    this.visualTimers.push(timer);
    if (this.visualTimers.length > 32) this.visualTimers.splice(0, this.visualTimers.length - 16);
  }
  setVolume(value) {
    if (!this.master || !this.context || !this.playing) return;
    this.master.gain.setTargetAtTime(volumeToGain(value), this.context.currentTime, .012);
  }
  stop() {
    this.token += 1;
    this.playing = false;
    this.lastClock = -1;
    this.stalledTicks = 0;
    if (this.interval) window.clearInterval(this.interval);
    this.interval = null;
    for (const timer of this.visualTimers) window.clearTimeout(timer);
    this.visualTimers = [];
    if (this.master && this.context && this.context.state !== 'closed') {
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0, now);
    }
    updateBeatDot(-1);
  }
}
function renderClick(context, out, when, accent, soundId) {
  const voice = CLICK_VOICES[soundId] || CLICK_VOICES.beep;
  const trim = CLICK_TRIM[soundId] ?? 1;
  voice(context, out, when, accent, (accent ? ACCENT_LEVEL : BEAT_LEVEL) * trim);
}
const metronome = new AudioMetronome();
function updateBeatDot(activeBeat) {
  document.querySelectorAll('[data-beat]').forEach(el => {
    el.classList.toggle('pulse', Number(el.dataset.beat) === activeBeat);
  });
}
// `fromUser` marks the explicit "Pantalla activa" toggle: only then is a failure
// worth a toast. Every other call is opportunistic — at load time no gesture has
// happened yet, and most browsers only grant the lock while handling one, so a
// rejection there is expected and must stay silent.
async function ensureWakeLock(fromUser = false) {
  if (fromUser) wakeFailures = 0;
  if (!state.wakeEnabled || state.mode !== 'show' || document.visibilityState !== 'visible') return;
  if (wakeLock) return;
  if (!('wakeLock' in navigator) || typeof navigator.wakeLock?.request !== 'function') {
    if (fromUser) {
      notify(window.isSecureContext
        ? 'Este navegador no puede mantener la pantalla encendida.'
        : 'Mantener la pantalla encendida requiere abrir PULSO por HTTPS.', true);
    }
    return;
  }
  if (!fromUser && wakeFailures >= WAKE_MAX_SILENT_TRIES) return;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    wakeFailures = 0;
    wakeLock = sentinel;
    // The browser releases the lock by itself whenever the page stops being visible.
    sentinel.addEventListener('release', () => { if (wakeLock === sentinel) wakeLock = null; });
  } catch {
    wakeLock = null;
    wakeFailures += 1;
    if (fromUser) notify('El navegador no permitió mantener la pantalla encendida.', true);
  }
}
async function releaseWakeLock() {
  const old = wakeLock; wakeLock = null;
  if (old) { try { await old.release(); } catch {} }
}

function volumePercent() { return Math.round(Math.min(VOLUME_MAX, state.volume) * 100); }
function renderPlayer() {
  const song = activeSong();
  if (!song) {
    return `<div class="player-card"><p class="overline">METRÓNOMO</p><h2 class="track-title">Sin canciones</h2><p class="empty-message">Agrega una canción en modo Ensayo para comenzar.</p><button class="button primary" data-action="mode" data-mode="rehearsal">Ir a Ensayo</button></div>`;
  }
  const loc = activeLocation();
  const free = song.bpm === null;
  const ordinal = loc.section === 'extras' ? 'ADICIONAL' : 'EN ESCENA';
  const place = loc.section === 'extras' ? `Extra ${loc.index+1} de ${loc.count}` : `${String(loc.index+1).padStart(2,'0')} / ${String(loc.count).padStart(2,'0')}`;
  const playing = metronome.playing;
  const beats = Array.from({length:state.beatsPerBar}, (_,i)=>`<span class="beat-dot ${i===0?'downbeat':''}" data-beat="${i}"></span>`).join('');
  return `
    <div class="player-card">
      <div class="now-head"><span class="now-label">${ordinal}</span><span class="now-count">${place}</span></div>
      <h2 class="track-title">${escapeHtml(song.title)}</h2>
      <p class="track-artist">${escapeHtml(song.artist || 'Artista sin especificar')}</p>
      ${song.notes ? `<p class="track-notes">${escapeHtml(song.notes)}</p>` : ''}
      <div class="tempo-wrap"><div class="tempo-row">
        <span class="tempo-number ${free?'free':''}">${free?'LIBRE':song.bpm}</span>
        ${free?'':`<span class="tempo-unit">BPM</span>`}
      </div>
      <div class="beat-dots" aria-hidden="true">${free ? '' : beats}</div></div>
      <div class="playback-controls">
        <button class="transport-button skip" data-action="prev" aria-label="Canción anterior" title="Anterior">${icon('back',23)}</button>
        <button class="transport-button play" data-action="toggle-play" aria-label="${playing?'Detener metrónomo':'Reproducir metrónomo'}" title="${free?'Tempo libre: sin metrónomo':(playing?'Detener':'Reproducir')}" ${free?'disabled':''}>${icon(playing?'pause':'play',32)}</button>
        <button class="transport-button skip" data-action="next" aria-label="Siguiente canción" title="Siguiente">${icon('next',23)}</button>
      </div>
      <div class="tempo-editor">
        <span class="tempo-editor-label">AJUSTAR BPM</span>
        ${BPM_STEPS.map(step=>`<button class="tempo-button" data-action="adjust-bpm" data-step="${step}" ${free?'disabled':''} aria-label="${step > 0 ? 'Sumar' : 'Restar'} ${Math.abs(step)} BPM">${step>0?'+':''}${step}</button>`).join('')}
      </div>
      <div class="player-divider"></div>
      <div class="player-settings">
        <label class="volume-group" aria-label="Volumen del metrónomo">${icon('volume',18)}<input id="volume-slider" aria-label="Volumen" data-input="volume" type="range" min="0" max="${VOLUME_MAX*100}" value="${volumePercent()}"><span class="bars-label ${volumePercent()>100?'is-boost':''}" id="volume-number">${volumePercent()}%</span></label>
        <div class="bars-group"><span class="bars-label">Compás</span><button class="bars-button" data-action="cycle-bars" aria-label="Cambiar compás">${state.beatsPerBar===6?'6/8':`${state.beatsPerBar}/4`}</button></div>
        <label class="bars-group sound-group"><span class="bars-label">Click</span><span class="sound-select">${icon('headphones',13)}<select id="click-sound" data-input="click-sound" aria-label="Sonido del click" title="${escapeHtml(CLICK_SOUNDS.find(sound=>sound.id===state.clickSound)?.hint||'')}">${CLICK_SOUNDS.map(sound=>`<option value="${sound.id}" title="${escapeHtml(sound.hint)}" ${state.clickSound===sound.id?'selected':''}>${escapeHtml(sound.name)}</option>`).join('')}</select></span></label>
      </div>
      <div class="wake-row">
        <span class="player-tip">${free?'Sin tempo fijo · reproduce a tu ritmo':'Clic continuo · primer tiempo acentuado'}</span>
        <button class="wake-button ${state.wakeEnabled?'is-on':''}" data-action="toggle-wake" aria-pressed="${state.wakeEnabled}" title="Mantener pantalla encendida cuando sea posible">${icon('sun',14)} Pantalla ${state.wakeEnabled?'activa':'normal'}</button>
      </div>
    </div>`;
}
function showQueueSong(song, index, extra = false) {
  const selected = activeSong()?.id === song.id;
  return `<button class="queue-row ${selected?'active':''}" data-action="select-song" data-id="${escapeHtml(song.id)}" aria-current="${selected?'true':'false'}">
    <span class="queue-index">${extra?'↳':String(index+1).padStart(2,'0')}</span>
    <span class="queue-info"><span class="queue-name">${escapeHtml(song.title)}</span><span class="queue-artist">${escapeHtml(song.artist)}</span></span>
    <span class="queue-bpm">${song.bpm === null?'LIBRE':song.bpm}<small>${song.bpm === null?'TEMPO':'BPM'}</small></span>
  </button>`;
}
function renderShowQueue() {
  const list = currentSetlist();
  return `<div class="songs-card">
    <div class="songs-card-head"><h2 class="section-title">Orden de salida</h2><span class="section-count">${list.songs.length} canciones</span></div>
    <div class="queue-scroll">
      <div class="queue-section-label first">SET PRINCIPAL</div>
      <div class="queue-list">${list.songs.length ? list.songs.map((song,i)=>showQueueSong(song,i)).join('') : '<p class="empty-message">El setlist principal está vacío.</p>'}</div>
      ${list.extras.length ? `<div class="queue-section-label">ADICIONALES · ${list.extras.length}</div><div class="queue-list">${list.extras.map((song,i)=>showQueueSong(song,i,true)).join('')}</div>` : ''}
    </div>
  </div>`;
}
function renderEditSong(song, index, section, size) {
  const selected = activeSong()?.id === song.id;
  return `<div class="edit-row ${selected?'active':''}" data-edit-row="${escapeHtml(song.id)}" data-section="${section}">
    <button class="drag-handle" data-drag-handle="true" aria-label="Arrastrar ${escapeHtml(song.title)}" title="Mantén y arrastra para reordenar">${icon('grip',17)}</button>
    <div class="edit-info"><span class="edit-name">${escapeHtml(song.title)}</span><span class="edit-artist">${escapeHtml(song.artist)}${song.notes?' · tiene notas':''}</span></div>
    <span class="edit-bpm ${song.bpm===null?'free':''}">${song.bpm===null?'LIBRE':song.bpm}</span>
    <div class="edit-row-buttons">
      <button class="row-button" data-action="move" data-id="${escapeHtml(song.id)}" data-direction="-1" data-section="${section}" aria-label="Subir ${escapeHtml(song.title)}" ${index===0?'disabled':''}>${icon('up',15)}</button>
      <button class="row-button" data-action="move" data-id="${escapeHtml(song.id)}" data-direction="1" data-section="${section}" aria-label="Bajar ${escapeHtml(song.title)}" ${index===size-1?'disabled':''}>${icon('down',15)}</button>
    </div>
    <button class="edit-button" data-action="edit-song" data-id="${escapeHtml(song.id)}" aria-label="Editar ${escapeHtml(song.title)}">${icon('edit',16)}</button>
  </div>`;
}
function renderEditSection(section, title) {
  const songs = currentSetlist()[section];
  return `<section class="edit-section">
    <div class="edit-section-head"><div class="edit-section-title">${title} <span>(${songs.length})</span></div><button class="button small quiet" data-action="new-song" data-section="${section}">${icon('plus',12)} Agregar</button></div>
    <div class="edit-list" data-list-section="${section}">
      ${songs.length?songs.map((song,i)=>renderEditSong(song,i,section,songs.length)).join(''):'<p class="empty-message">Aquí todavía no hay canciones.</p>'}
    </div>
  </section>`;
}
// Three states, and only the publishable content can move between them. The wording
// deliberately avoids promising anything about other devices: publishing puts the setlist
// on the server, and the band picks it up when they open Compartidos.
function shareStatus(list) {
  if (!isPublished(list)) {
    return {label: 'Solo local', tone: '',
      hint: 'Este setlist solo existe en este dispositivo. Publícalo para que la banda pueda recuperarlo.'};
  }
  if (hasPendingChanges(list)) {
    return {label: 'Cambios pendientes', tone: 'is-pending',
      hint: 'Has editado el repertorio desde la última publicación. Pulsa Publicar para enviarlo.'};
  }
  return {label: 'Publicado', tone: 'is-live',
    hint: 'La versión del servidor coincide con la de este dispositivo. La banda la verá al abrir Compartidos.'};
}
function renderRehearsalQueue() {
  return `<div class="library-toolbar">
    <button class="button quiet" data-action="new-list">${icon('plus',15)} Nuevo</button>
    <button class="button quiet" data-action="publish" title="Enviar este setlist al servidor de la banda">${icon('upload',15)} Publicar</button>
    <button class="button quiet" data-action="share-list" title="Ver y recuperar los setlists de la banda">${icon('list',15)} Compartidos</button>
    <button class="button quiet" id="more-button" data-action="more" aria-haspopup="menu" aria-expanded="false" aria-controls="more-menu" title="Más acciones">${icon('more',15)} Más</button>
  </div>
  <div class="songs-card">
    <div class="songs-card-head"><h2 class="section-title">Editar repertorio</h2><span class="section-count">Guardado automático</span></div>
    ${renderEditSection('songs','Set principal')}
    ${renderEditSection('extras','Canciones adicionales')}
    <p class="edit-help">Arrastra el ícono de puntos para cambiar el orden; también puedes usar las flechas. Edita una canción para pasarla entre secciones, cambiar su BPM, marcarla «Libre» o agregar notas.</p>
  </div>`;
}
// Shown when the device holds no setlists: a browser that has just met PULSO and has not
// synced yet, or one that is offline before its first sync. It offers the three ways out
// rather than conjuring a repertoire that nobody published.
function renderEmptyWorkspace() {
  const online = navigator.onLine;
  return `<main class="main-layout mode-empty">
    <section class="songs-card empty-workspace" aria-label="Sin repertorio">
      <h2 class="section-title">Todavía no hay nada que tocar</h2>
      <p class="empty-message">${online
        ? 'Busca los setlists que la banda haya publicado, crea uno nuevo o recupera un respaldo.'
        : 'Sin conexión no se pueden buscar los setlists de la banda. Puedes crear uno o importar un respaldo, y lo publicado aparecerá en cuanto vuelvas a tener red.'}</p>
      <div class="library-toolbar">
        <button class="button primary" data-action="share-list" ${online?'':'disabled'}>${icon('list',15)} Buscar los de la banda</button>
        <button class="button quiet" data-action="new-list">${icon('plus',15)} Nuevo setlist</button>
        <button class="button quiet" data-action="import">${icon('upload',15)} Importar respaldo</button>
      </div>
    </section>
  </main>`;
}
function render() {
  // The trigger lives inside #app and is about to be replaced, so an open menu would be
  // left anchored to an element that no longer exists.
  closeMoreMenu();
  normalizeCurrentSong();
  const list = currentSetlist();
  const queueScrollTop = document.querySelector('.queue-scroll')?.scrollTop ?? 0;
  const editScrollTop = document.querySelector('.songs-panel')?.scrollTop ?? 0;
  app.innerHTML = `
    <header class="topbar">
      <div class="brand"><div class="brand-icon">${icon('waveform',25)}</div><div><div class="brand-name">PULSO<span style="color:var(--lime)">.</span></div><div class="brand-subtitle">SETLIST + METRÓNOMO</div></div></div>
      <div class="top-status" title="Los datos se guardan en este dispositivo"><span class="status-dot ${navigator.onLine?'':'offline'}"></span>${navigator.onLine?'Guardado local':'Modo sin conexión'}</div>
    </header>
    <div class="workspace-head">
      <div class="setlist-title-block"><p class="overline">TU REPERTORIO</p>
        ${list?`<label class="setlist-selector"><select id="setlist-picker" aria-label="Seleccionar setlist">
          ${state.setlists.map(item=>`<option value="${escapeHtml(item.id)}" ${item.id===list.id?'selected':''}>${escapeHtml(item.name)}</option>`).join('')}
        </select></label>
        <p class="setlist-subtitle">${list.songs.length} canciones · ${list.extras.length} adicionales · ${state.mode==='show'?'Modo presentación':'Modo edición'}</p>
        <p class="share-status ${shareStatus(list).tone}" title="${escapeHtml(shareStatus(list).hint)}">${shareStatus(list).label}</p>`
        :`<p class="setlist-name-empty">Sin repertorio</p>
        <p class="setlist-subtitle">Este dispositivo todavía no tiene ningún setlist</p>`}
      </div>
      <div class="mode-switch" role="group" aria-label="Modo de uso" ${list?'':'hidden'}>
        <button class="mode-button ${state.mode==='show'?'active':''}" data-action="mode" data-mode="show" aria-pressed="${state.mode==='show'}">${icon('headphones',15)} Show</button>
        <button class="mode-button ${state.mode==='rehearsal'?'active':''}" data-action="mode" data-mode="rehearsal" aria-pressed="${state.mode==='rehearsal'}">${icon('sliders',15)} Ensayo</button>
      </div>
    </div>
    ${list?`<main class="main-layout mode-${state.mode}">
      <section class="player-panel" aria-label="Metrónomo">${renderPlayer()}</section>
      <section class="songs-panel" aria-label="Lista de canciones">${state.mode==='show'?renderShowQueue():renderRehearsalQueue()}</section>
    </main>`:renderEmptyWorkspace()}
    <footer class="app-footer"><span>${state.mode==='show'?'Selecciona la siguiente canción manualmente. El clic se detiene al cambiar de tema.':'Los cambios se guardan automáticamente en este dispositivo.'}</span><span class="footer-right">${icon('check',11)} Sin cuenta · Funciona offline</span></footer>
  `;
  const scroll = document.querySelector('.queue-scroll');
  if (scroll) scroll.scrollTop = queueScrollTop;
  if (state.mode === 'rehearsal') document.querySelector('.songs-panel').scrollTop = editScrollTop;
}

function changeSong(songId) {
  if (!allSongs().some(item => item.id === songId)) return;
  if (state.activeSongId === songId) return;
  metronome.stop();
  state.activeSongId = songId;
  persistQuiet(); render();
}
function moveActive(direction) {
  const songs = allSongs();
  const currentIndex = songs.findIndex(song => song.id === activeSong()?.id);
  const newIndex = Math.max(0, Math.min(songs.length - 1, currentIndex + direction));
  if (currentIndex === newIndex) return;
  changeSong(songs[newIndex].id);
}
function adjustBpm(step) {
  const song = activeSong();
  if (!song || song.bpm === null) return;
  const next = Math.max(MIN_BPM, Math.min(MAX_BPM, song.bpm + step));
  if (next === song.bpm) return;
  song.bpm = next;
  persist();
  if (metronome.playing) { void metronome.start(next); }
  else render();
}
function applyVolume(raw) {
  const percent = Math.max(0, Math.min(VOLUME_MAX * 100, Number(raw) || 0));
  const volume = percent / 100;
  metronome.setVolume(volume);
  const number = document.getElementById('volume-number');
  if (number) {
    number.textContent = `${Math.round(percent)}%`;
    number.classList.toggle('is-boost', percent > 100); // Past full scale: saturating.
  }
  return volume;
}
function changeClickSound(soundId) {
  if (!CLICK_SOUNDS.some(sound => sound.id === soundId) || soundId === state.clickSound) return;
  state.clickSound = soundId;
  persistQuiet();
  if (metronome.playing) return; // The change is audible on the next beat.
  void metronome.preview();
}
function cycleBars() {
  state.beatsPerBar = ({3:4,4:6,6:3})[state.beatsPerBar];
  persistQuiet();
  if (metronome.playing) void metronome.start(activeSong().bpm);
  else render();
}
function toggleWake() {
  state.wakeEnabled = !state.wakeEnabled;
  persistQuiet(); render();
  if (state.wakeEnabled) void ensureWakeLock(true); else void releaseWakeLock();
}
function changeMode(mode) {
  if (!['show','rehearsal'].includes(mode) || state.mode === mode) return;
  state.mode = mode;
  persistQuiet(); render();
  if (mode === 'show') void ensureWakeLock(); else void releaseWakeLock();
}
function switchSetlist(listId) {
  if (!state.setlists.some(s => s.id === listId)) return;
  metronome.stop();
  state.currentSetlistId = listId;
  state.activeSongId = allSongs()[0]?.id || null;
  persistQuiet(); render();
}
function moveSong(id, section, direction) {
  if (!['songs','extras'].includes(section)) return;
  const songs = currentSetlist()[section];
  const from = songs.findIndex(s => s.id === id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= songs.length) return;
  const [song] = songs.splice(from,1);
  songs.splice(to,0,song);
  persist(); render();
}
function openSongDialog(songId = null, section = 'songs') {
  const form = document.getElementById('song-form');
  form.reset();
  const song = allSongs().find(s => s.id === songId);
  form.elements.id.value = song?.id || '';
  form.elements.title.value = song?.title || '';
  form.elements.artist.value = song?.artist || '';
  form.elements.bpm.value = song?.bpm ?? 120;
  form.elements.notes.value = song?.notes || '';
  form.elements.section.value = song ? (currentSetlist()?.songs.some(s=>s.id===song.id)?'songs':'extras') : section;
  document.getElementById('song-free').checked = song?.bpm === null;
  updateBpmField();
  document.getElementById('song-dialog-title').textContent = song?'Editar canción':'Nueva canción';
  document.getElementById('delete-song').hidden = !song;
  document.getElementById('song-dialog').showModal();
  form.elements.title.focus();
}
function updateBpmField() {
  const free = document.getElementById('song-free').checked;
  const input = document.getElementById('song-bpm');
  input.disabled = free;
  input.required = !free;
  if (!free && !input.value) input.value = '120';
}
function songFormSubmit(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const title = form.elements.title.value.trim();
  const artist = form.elements.artist.value.trim();
  const free = document.getElementById('song-free').checked;
  const bpm = free ? null : Number(form.elements.bpm.value);
  const notes = form.elements.notes.value.trim();
  const section = form.elements.section.value;
  if (!title || !['songs','extras'].includes(section) || (!free && (!Number.isInteger(bpm) || bpm < MIN_BPM || bpm > MAX_BPM))) {
    notify('Revisa el título y el BPM (30–300).', true); return;
  }
  const list = currentSetlist();
  const existingId = form.elements.id.value;
  const existing = allSongs().find(song=>song.id===existingId);
  if (!existing && list[section].length >= MAX_SONGS) { notify('Límite de 200 canciones por sección.', true); return; }
  let song;
  if (existing) {
    song = existing;
    const oldSection = list.songs.includes(existing) ? 'songs' : 'extras';
    if (oldSection !== section) {
      if (list[section].length >= MAX_SONGS) { notify('La sección de destino está llena.', true); return; }
      list[oldSection].splice(list[oldSection].indexOf(song),1);
      list[section].push(song);
    }
    Object.assign(song,{title,artist,bpm,notes});
  } else {
    song = {id:id(),title,artist,bpm,notes};
    list[section].push(song);
    if (!state.activeSongId) state.activeSongId = song.id;
  }
  document.getElementById('song-dialog').close();
  persist();
  if (metronome.playing && state.activeSongId === song.id) {
    if (song.bpm === null) metronome.stop();
    else { void metronome.start(song.bpm); }
  }
  render(); notify(existing?'Canción actualizada':'Canción agregada');
}
function deleteSong() {
  const songId = document.getElementById('song-id').value;
  const song = allSongs().find(s=>s.id===songId);
  if (!song || !window.confirm(`¿Eliminar «${song.title}» del setlist?`)) return;
  const list = currentSetlist();
  for (const section of ['songs','extras']) list[section] = list[section].filter(s=>s.id!==songId);
  if (state.activeSongId === songId) { metronome.stop(); normalizeCurrentSong(); }
  document.getElementById('song-dialog').close();
  persist(); render(); notify('Canción eliminada');
}
// Asked for once per device and remembered, because being prompted before every save was
// the thing that would stop anyone using this. Returns '' if the player backs out.
async function requireBandKey() {
  const saved = bandKey();
  if (saved) return saved;
  const typed = window.prompt('Clave de la banda para publicar cambios:');
  const trimmed = (typed ?? '').trim();
  if (!trimmed) return '';
  rememberBandKey(trimmed);
  return trimmed;
}
// A rejected key is worth forgetting: otherwise a typo would be stored and every later
// publish would fail with no way back short of clearing the site data.
function handleShareError(error) {
  if (error.status === 401) {
    forgetBandKey();
    notify('Clave incorrecta. Se te volverá a pedir.', true);
  } else {
    notify(error.message || 'No se pudo conectar.', true);
  }
}
async function publishSetlist() {
  const list = currentSetlist();
  if (!list) { notify('No hay ningún setlist que publicar.', true); return; }
  const key = await requireBandKey();
  if (!key) return;
  const payload = {setlist: shareable(list), expectedUpdatedAt: list.remoteUpdatedAt ?? null};
  const sent = JSON.stringify(payload.setlist); // Exactly what the server is being given.
  try {
    const {setlist} = await api.save(list.id, payload, key);
    markSynced(list, setlist, sent);
    remoteIndex = null;
    notify('Setlist publicado para toda la banda');
  } catch (error) {
    if (error.conflict) {
      // Somebody published between this device's last sync and now. Overwriting is a
      // real choice with a real cost, so it is never made silently.
      const when = error.setlist?.updatedAt ? new Date(error.setlist.updatedAt).toLocaleString() : 'hace poco';
      const overwrite = window.confirm(
        `Alguien más publicó cambios (${when}).` +
        '\n\nAceptar: sobrescribir con TU versión, descartando la del servidor.' +
        '\nCancelar: dejarlo como está y abrir la del servidor desde «Compartidos».');
      if (!overwrite) return;
      try {
        const {setlist} = await api.save(list.id, {...payload, force: true}, key);
        markSynced(list, setlist, sent);
        remoteIndex = null;
        notify('Setlist publicado, reemplazando la versión del servidor');
      } catch (retry) { handleShareError(retry); }
      return;
    }
    handleShareError(error);
  }
  render();
}
// Pulls a shared setlist in. An id already here is refreshed in place rather than added
// again: duplicate names with no way to tell them apart is exactly what this replaces.
// The explicit pull, from Compartidos. Same safeguards as the automatic one, plus the
// confirmations that only make sense when a person asked for this.
async function openSharedSetlist(listId) {
  try {
    const {setlist} = await api.fetchOne(listId);
    const existing = state.setlists.find(item => item.id === setlist.id);
    let force = false;
    if (existing && hasPendingChanges(existing)) {
      const discard = window.confirm(
        `«${existing.name}» tiene cambios que todavía no has publicado.` +
        '\n\nAceptar: descartarlos y quedarte con la versión del servidor.' +
        '\nCancelar: dejar tus cambios como están.');
      if (!discard) return;
      force = true;
    } else if (existing && !existing.remoteUpdatedAt) {
      // Never published, so hasPendingChanges() cannot see it: an unpublished setlist has
      // nothing to be pending against. Replacing it would throw away work that only lives
      // on this device, so it is asked about explicitly.
      const discard = window.confirm(
        `«${existing.name}» solo existe en este dispositivo y nunca se publicó.` +
        '\n\nAceptar: reemplazarlo por la versión del servidor y perder lo que tienes aquí.' +
        '\nCancelar: dejarlo como está.');
      if (!discard) return;
      force = true;
    } else if (existing && existing.remoteUpdatedAt
               && !(String(setlist.updatedAt) > existing.remoteUpdatedAt)) {
      // Either nothing changed, or KV handed back an older copy than the one this device
      // already holds. Replacing would be a silent rollback, and saying "updated" when
      // nothing was downloaded is worse than saying nothing.
      document.getElementById('share-dialog')?.close();
      notify('Ya tienes la versión más reciente de este setlist');
      return;
    }
    const previousTitle = existing && existing.id === state.currentSetlistId
      ? activeSong()?.title : null;
    if (!applyRemoteSetlist(setlist, {force})) {
      notify('Ya tienes la versión más reciente de este setlist');
      return;
    }
    metronome.stop();
    state.currentSetlistId = setlist.id;
    state.activeSongId = null;
    keepActiveSong(previousTitle);
    persistQuiet();
    document.getElementById('share-dialog')?.close();
    render();
    notify(existing ? 'Setlist actualizado desde el servidor' : 'Setlist compartido añadido');
  } catch (error) { handleShareError(error); }
}
async function deleteSharedSetlist(listId, name) {
  if (!window.confirm(`¿Quitar «${name}» de los setlists compartidos?\n\nSeguirá en los dispositivos que ya lo tengan.`)) return;
  const key = await requireBandKey();
  if (!key) return;
  try {
    await api.remove(listId, key);
    const local = state.setlists.find(item => item.id === listId);
    if (local) {
      delete local.remoteUpdatedAt; delete local.syncedAt; delete local.syncedSignature;
      persistQuiet();
    }
    remoteIndex = null;
    notify('Setlist quitado de los compartidos');
    void showShareDialog();
  } catch (error) { handleShareError(error); }
}
// Three operations share this dialog: rename, new (optionally copying the current list)
// and duplicate, which is "new" with the copy forced on, reusing the same creation path.
const SETLIST_DIALOG = {
  rename:    {title: 'Renombrar setlist', submit: 'Guardar nombre'},
  new:       {title: 'Nuevo setlist',     submit: 'Crear setlist'},
  duplicate: {title: 'Duplicar setlist',  submit: 'Duplicar'}
};
// ---- Overflow menu -------------------------------------------------------------------
// Plain DOM, no library. It lives on <body> and is placed from the trigger's rectangle,
// so a scrolling ancestor cannot clip it and it stays where it was put in landscape.
const MENU_GAP = 6, MENU_MARGIN = 8;
function moreMenuOpen() {
  const menu = document.getElementById('more-menu');
  return !!menu && !menu.hidden;
}
// Geometry only, so it can be checked without a browser: given where the button is, how
// big the menu is and how big the window is, where does the menu go? Right-aligned to the
// button, below it when it fits and above it when it does not — which is what happens on
// a phone held sideways, where there is very little room underneath — and always clamped
// inside the viewport so it cannot end up half off-screen.
function menuPosition(anchor, menu, viewport) {
  const below = anchor.bottom + MENU_GAP;
  const fitsBelow = below + menu.height <= viewport.height - MENU_MARGIN;
  const above = anchor.top - MENU_GAP - menu.height;
  const maxTop = Math.max(MENU_MARGIN, viewport.height - menu.height - MENU_MARGIN);
  const top = Math.max(MENU_MARGIN, Math.min(fitsBelow ? below : above, maxTop));
  const maxLeft = Math.max(MENU_MARGIN, viewport.width - menu.width - MENU_MARGIN);
  const left = Math.max(MENU_MARGIN, Math.min(anchor.right - menu.width, maxLeft));
  return {top: Math.round(top), left: Math.round(left)};
}
function placeMoreMenu(menu, trigger) {
  const at = trigger.getBoundingClientRect();
  const box = menu.getBoundingClientRect();
  const {top, left} = menuPosition(at, box, {width: window.innerWidth, height: window.innerHeight});
  menu.style.top = `${top}px`;
  menu.style.left = `${left}px`;
}
function menuItems() {
  return [...document.querySelectorAll('#more-menu .menu-item:not([disabled])')];
}
function openMoreMenu() {
  const menu = document.getElementById('more-menu');
  const trigger = document.getElementById('more-button');
  if (!menu || !trigger) return;
  menu.hidden = false;
  menu.style.visibility = 'hidden'; // Measure before showing, so it never flashes misplaced.
  placeMoreMenu(menu, trigger);
  menu.style.visibility = '';
  trigger.setAttribute('aria-expanded', 'true');
  menuItems()[0]?.focus();
}
function closeMoreMenu({restoreFocus = false} = {}) {
  const menu = document.getElementById('more-menu');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  const trigger = document.getElementById('more-button');
  trigger?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) trigger?.focus();
}
function toggleMoreMenu() {
  if (moreMenuOpen()) closeMoreMenu({restoreFocus: true});
  else openMoreMenu();
}
function moveMenuFocus(step) {
  const items = menuItems();
  if (!items.length) return;
  const at = items.indexOf(document.activeElement);
  const next = at < 0 ? 0 : (at + step + items.length) % items.length;
  items[next].focus();
}
function wireMoreMenu() {
  const menu = document.getElementById('more-menu');
  // A reload can land a fresh app.js next to an index.html still coming from the cache,
  // so every element this file reaches for at start-up is optional. Losing the overflow
  // menu for one load is a nuisance; throwing here would be a blank screen on stage.
  if (!menu) return;
  menu.addEventListener('click', event => {
    const item = event.target.closest('.menu-item');
    if (!item) return;
    // Closed first: several of these open a dialog, and a menu left hanging over it
    // would be both ugly and reachable by tab.
    closeMoreMenu();
    onClick(event);
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveMenuFocus(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); moveMenuFocus(-1); }
    else if (event.key === 'Home') { event.preventDefault(); menuItems()[0]?.focus(); }
    else if (event.key === 'End') { event.preventDefault(); menuItems().at(-1)?.focus(); }
    else if (event.key === 'Tab') closeMoreMenu(); // Let focus continue past it.
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && moreMenuOpen()) {
      event.preventDefault();
      closeMoreMenu({restoreFocus: true});
    }
  });
  // A tap anywhere else dismisses it, including on the trigger, which toggles instead.
  document.addEventListener('pointerdown', event => {
    if (!moreMenuOpen()) return;
    if (event.target.closest('#more-menu') || event.target.closest('#more-button')) return;
    closeMoreMenu();
  });
  // The anchor moves out from under a fixed menu when the page scrolls or rotates, so
  // rather than chase it, close.
  window.addEventListener('resize', () => closeMoreMenu());
  window.addEventListener('scroll', () => closeMoreMenu(), true);
}
function openSetlistDialog(operation) {
  const form = document.getElementById('setlist-form');
  form.reset();
  const labels = SETLIST_DIALOG[operation] || SETLIST_DIALOG.new;
  document.getElementById('setlist-operation').value = operation;
  document.getElementById('setlist-dialog-title').textContent = labels.title;
  document.getElementById('setlist-submit').textContent = labels.submit;
  // Duplicating always copies, so the choice would be noise.
  document.getElementById('copy-list-label').hidden = operation !== 'new';
  document.getElementById('copy-current').checked = true;
  const current = currentSetlist();
  form.elements.name.value = operation === 'rename' ? (current?.name ?? '')
    : operation === 'duplicate' ? `Copia de ${current?.name ?? ''}`.slice(0, 70) : '';
  document.getElementById('setlist-dialog').showModal();
  form.elements.name.focus();
}
function setlistFormSubmit(event) {
  event.preventDefault();
  const name = event.currentTarget.elements.name.value.trim();
  if (!name) { notify('Escribe un nombre para el setlist.', true); return; }
  const operation = document.getElementById('setlist-operation').value;
  if (operation === 'rename') {
    const current = currentSetlist();
    if (!current) { notify('No hay ningún setlist que renombrar.', true); return; }
    current.name = name;
    notify('Nombre guardado');
  } else {
    const existing = currentSetlist();
    const copy = (operation === 'duplicate' || document.getElementById('copy-current').checked) && !!existing;
    const newList = {id:id(),name, updatedAt:new Date().toISOString(),
      songs:copy?existing.songs.map(song=>({...song,id:id()})):[],
      extras:copy?existing.extras.map(song=>({...song,id:id()})):[]};
    state.currentSetlistId = newList.id;
    state.setlists.push(newList);
    metronome.stop();
    state.currentSetlistId = newList.id;
    state.activeSongId = newList.songs[0]?.id ?? newList.extras[0]?.id ?? null;
    notify(operation === 'duplicate' ? 'Setlist duplicado · solo local' : 'Setlist creado');
  }
  document.getElementById('setlist-dialog').close();
  persist(); render();
}
function deleteSetlist() {
  const doomed = currentSetlist();
  if (!doomed) return;
  if (!window.confirm(`¿Eliminar el setlist «${doomed.name}»? Esta acción no se puede deshacer.`)) return;
  metronome.stop();
  state.setlists = state.setlists.filter(list=>list.id!==doomed.id);
  state.currentSetlistId = state.setlists[0]?.id ?? null;
  state.activeSongId = allSongs()[0]?.id ?? null;
  persistQuiet(); render(); notify('Setlist eliminado');
}
function toExportObject(list) {
  return {format:'pulso-setlist',version:1,exportedAt:new Date().toISOString(), setlist:{
    name:list.name,
    songs:list.songs.map(({title,artist,bpm,notes})=>({title,artist,bpm,notes})),
    extras:list.extras.map(({title,artist,bpm,notes})=>({title,artist,bpm,notes}))
  }};
}
function exportSetlist() {
  const list = currentSetlist();
  if (!list) { notify('No hay ningún setlist que exportar.', true); return; }
  const json = JSON.stringify(toExportObject(list),null,2);
  const blob = new Blob([json],{type:'application/json;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const filename = `pulso-${list.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)||'setlist'}.json`;
  const link = document.createElement('a');
  link.href=url; link.download=filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1500);
  notify('Setlist exportado como archivo JSON');
}
function cleanImportedSong(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string' || !raw.title.trim()) throw new Error('Canción sin título');
  const bpm = raw.bpm === null ? null : Number(raw.bpm);
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < MIN_BPM || bpm > MAX_BPM)) throw new Error(`BPM inválido en «${raw.title.slice(0,40)}»`);
  return {id:id(),title:raw.title.trim().slice(0,100),artist: String(raw.artist ?? '').slice(0,100),bpm, notes:String(raw.notes ?? '').slice(0,600)};
}
function parseImportedSetlist(json) {
  if (!json || json.format !== 'pulso-setlist' || json.version !== 1 || !json.setlist) throw new Error('Archivo no compatible con PULSO v1');
  const source = json.setlist;
  if (typeof source.name !== 'string' || !source.name.trim() || !Array.isArray(source.songs) || !Array.isArray(source.extras)) throw new Error('Estructura del setlist inválida');
  if (source.songs.length > MAX_SONGS || source.extras.length > MAX_SONGS) throw new Error('Demasiadas canciones');
  return {id:id(),name:source.name.trim().slice(0,70), updatedAt:new Date().toISOString(), songs:source.songs.map(cleanImportedSong), extras:source.extras.map(cleanImportedSong)};
}
async function importSetlist(event) {
  const file = event.target.files?.[0];
  event.target.value='';
  if (!file) return;
  if (file.size > 1024*1024) { notify('Archivo demasiado grande (máximo 1 MB).',true); return; }
  try {
    const list = parseImportedSetlist(JSON.parse(await file.text()));
    metronome.stop();
    state.setlists.push(list); // Always import as a NEW setlist; never overwrite.
    state.currentSetlistId = list.id;
    state.activeSongId = list.songs[0]?.id ?? list.extras[0]?.id ?? null;
    persistQuiet(); render(); notify(`Importado: ${list.name}`);
  } catch(error) { console.error(error); notify(error.message || 'No se pudo importar el archivo.',true); }
}

function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const {action, id:songId, mode, section} = button.dataset;
  switch(action) {
    case 'mode': changeMode(mode); break;
    case 'toggle-play': {
      if (metronome.playing) { metronome.stop(); render(); runDeferredSync(); }
      else { const song=activeSong(); if (song?.bpm !== null && song) void metronome.start(song.bpm); }
      break;
    }
    case 'prev': moveActive(-1); break;
    case 'next': moveActive(1); break;
    case 'select-song': changeSong(songId); document.querySelector('.player-panel')?.scrollIntoView({block:'start',behavior:'smooth'}); break;
    case 'adjust-bpm': adjustBpm(Number(button.dataset.step)); break;
    case 'cycle-bars': cycleBars(); break;
    case 'toggle-wake': toggleWake(); break;
    case 'new-song': openSongDialog(null,section); break;
    case 'edit-song': openSongDialog(songId); break;
    case 'move': moveSong(songId,section,Number(button.dataset.direction)); break;
    case 'new-list': openSetlistDialog('new'); break;
    case 'rename-list': openSetlistDialog('rename'); break;
    case 'duplicate-list': openSetlistDialog('duplicate'); break;
    case 'more': toggleMoreMenu(); break;
    case 'delete-list': deleteSetlist(); break;
    case 'publish': void publishSetlist(); break;
    case 'share-list': void showShareDialog(); break;
    case 'open-shared': void openSharedSetlist(button.dataset.id); break;
    case 'delete-shared': void deleteSharedSetlist(button.dataset.id, button.dataset.name); break;
    case 'export': exportSetlist(); break;
    case 'import': document.getElementById('import-file').click(); break;
    default: break;
  }
}
app.addEventListener('click',onClick);
// The dialogs sit outside #app, so they need the delegate too or their buttons do nothing.
document.getElementById('share-dialog')?.addEventListener('click',onClick);
wireMoreMenu();
document.getElementById('forget-key')?.addEventListener('click',()=>{
  forgetBandKey();
  const button = document.getElementById('forget-key');
  if (button) button.hidden = true;
  notify('Clave olvidada en este dispositivo');
});
app.addEventListener('change', event => {
  if (event.target.id==='setlist-picker') switchSetlist(event.target.value);
  if (event.target.dataset.input==='volume') {
    state.volume=applyVolume(event.target.value); persistQuiet();
    void metronome.preview(); // Let the new level be judged by ear right away.
  }
  if (event.target.dataset.input==='click-sound') changeClickSound(event.target.value);
});
app.addEventListener('input', event => {
  if (event.target.dataset.input==='volume') state.volume=applyVolume(event.target.value);
});
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.close).close()));
document.getElementById('song-form').addEventListener('submit',songFormSubmit);
document.getElementById('setlist-form').addEventListener('submit',setlistFormSubmit);
document.getElementById('delete-song').addEventListener('click',deleteSong);
document.getElementById('song-free').addEventListener('change',updateBpmField);
document.getElementById('import-file').addEventListener('change',importSetlist);

// Pointer-based, touch-friendly drag-and-drop. Arrow buttons remain accessible fallbacks.
app.addEventListener('pointerdown', event => {
  if (state.mode !== 'rehearsal' || event.button !== 0) return;
  const grip = event.target.closest('[data-drag-handle]');
  if (!grip) return;
  const row = grip.closest('[data-edit-row]');
  const listEl = row?.closest('[data-list-section]');
  if (!row || !listEl) return;
  const rows = [...listEl.querySelectorAll('[data-edit-row]')];
  drag = {id:row.dataset.editRow,section:listEl.dataset.listSection,startIndex:rows.indexOf(row),targetIndex:rows.indexOf(row),row,grip,listEl,startY:event.clientY,started:false,pointerId:event.pointerId};
  try {grip.setPointerCapture(event.pointerId);} catch {}
});
app.addEventListener('pointermove',event=>{
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!drag.started && Math.abs(event.clientY-drag.startY)<7) return;
  drag.started=true;
  drag.row.classList.add('is-dragging');
  const shift = Math.max(-85,Math.min(85,event.clientY-drag.startY));
  drag.row.style.transform=`translateY(${shift}px)`;
  const rows=[...drag.listEl.querySelectorAll('[data-edit-row]')];
  rows.forEach(row=>row.classList.remove('drop-target'));
  let target=rows.length-1;
  for(let i=0;i<rows.length;i++){
    const rect=rows[i].getBoundingClientRect();
    if(event.clientY < rect.top+rect.height/2){target=i;break;}
  }
  drag.targetIndex=target;
  if(rows[target] && rows[target]!==drag.row) rows[target].classList.add('drop-target');
  if(event.clientY<65) window.scrollBy(0,-12);
  else if(event.clientY>window.innerHeight-65) window.scrollBy(0,12);
});
function finishDrag(event) {
  if (!drag || (event?.pointerId !== undefined && event.pointerId!==drag.pointerId)) return;
  const d=drag; drag=null;
  d.row.classList.remove('is-dragging'); d.row.style.transform='';
  d.listEl.querySelectorAll('[data-edit-row]').forEach(row=>row.classList.remove('drop-target'));
  try {d.grip.releasePointerCapture(d.pointerId);} catch {}
  if (d.started && d.startIndex !== d.targetIndex) {
    const songs=currentSetlist()[d.section];
    const [song]=songs.splice(d.startIndex,1);
    songs.splice(d.targetIndex,0,song);
    persist(); render(); notify('Orden actualizado');
  }
}
app.addEventListener('pointerup',finishDrag);
app.addEventListener('pointercancel',finishDrag);
window.addEventListener('pointerup',finishDrag);
window.addEventListener('pointercancel',finishDrag);

window.addEventListener('online',render);
window.addEventListener('offline',render);
function suspendForBackground() {
  // A browser tab may suspend audio in the background: stop rather than pretend it is still in sync.
  // iOS also tears down the audio unit, so the context has to be rebuilt on the next Play.
  metronome.markInterrupted();
  if (metronome.playing) { metronome.stop(); render(); }
  void releaseWakeLock();
}
document.addEventListener('visibilitychange',()=>{
  if (document.visibilityState==='hidden') suspendForBackground();
  else if (state.mode==='show') { void ensureWakeLock(); }
});
window.addEventListener('pagehide',suspendForBackground);
window.addEventListener('freeze',suspendForBackground);
// Browsers grant the screen lock while handling a gesture, so retry on the first
// taps instead of reporting a failure the user could not have avoided at load.
document.addEventListener('pointerdown',()=>{ if(!wakeLock) void ensureWakeLock(); },true);
document.addEventListener('keydown',event=>{
  if (document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
  if (event.code==='Space') {
    event.preventDefault();
    if (metronome.playing) {metronome.stop();render();}
    else if(activeSong() && activeSong().bpm!==null) void metronome.start(activeSong().bpm);
  }
});
render();
// Hydrating happens after the first paint, so a device with local setlists shows them
// immediately and a brand new one sees its empty state rather than a blank screen.
void syncFromServer({explicit: true});
window.addEventListener('online', () => { void syncFromServer({explicit: true}); });
// An installed PWA is resumed rather than reloaded, so coming back to the front is this
// app's equivalent of opening it. SYNC_MIN_GAP keeps that from becoming a poll.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void syncFromServer();
});
if (state.mode==='show') void ensureWakeLock();
if ('serviceWorker' in navigator && (location.protocol==='https:' || location.hostname==='localhost' || location.hostname==='127.0.0.1')) {
  window.addEventListener('load',()=>{
    // updateViaCache: 'none' keeps the browser from answering the worker script itself
    // from its HTTP cache, which is how a device can stay pinned to an old worker.
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(registration=>{
      // One check per load, and one more when the connection returns. No polling: the
      // shell is network-first now, so a plain reload already picks up a new build.
      registration.update().catch(()=>{});
      window.addEventListener('online',()=>registration.update().catch(()=>{}));
      // A worker that installed while this page was open takes over for the NEXT load.
      // Nothing is reloaded automatically: a forced refresh mid-set would cut the
      // metronome off, and the user reloading is what applies it anyway.
      registration.addEventListener('updatefound',()=>{
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange',()=>{
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            installing.postMessage?.('skip-waiting');
          }
        });
      });
    }).catch(error=>console.warn('PWA offline no disponible:',error));
  });
}
