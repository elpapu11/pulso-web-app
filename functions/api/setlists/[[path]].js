/* PULSO — shared setlists, stored in Workers KV and served from the same deploy as the
   app. Reading is open to anyone: the band wanted the list public. Writing needs the
   band key, which lives only as an encrypted environment variable on this project and
   is never shipped to the browser.

   Bindings expected on the Pages project:
     SETLISTS   KV namespace
     PULSO_KEY  secret (the band's shared key) */

const PREFIX = 'setlist:';
const MAX_BODY = 256 * 1024;
const MIN_BPM = 30, MAX_BPM = 300, MAX_SONGS = 200;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'}
});

// Compared without an early exit so a wrong key cannot be recovered one character at a
// time from the response timing. The length is still observable, which is fine here.
function keyMatches(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string') return false;
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

const text = (value, max) => String(value ?? '').slice(0, max);

// Never trust the client: a setlist is rebuilt field by field, so nothing unexpected
// reaches storage and a malformed payload is rejected rather than stored.
function cleanSong(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Canción inválida');
  const title = text(raw.title, 100).trim();
  if (!title) throw new Error('Hay una canción sin título');
  const bpm = raw.bpm === null ? null : Number(raw.bpm);
  if (bpm !== null && (!Number.isInteger(bpm) || bpm < MIN_BPM || bpm > MAX_BPM)) {
    throw new Error(`BPM inválido en «${title}»`);
  }
  return {title, artist: text(raw.artist, 100), bpm, notes: text(raw.notes, 600)};
}
function cleanSetlist(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('Setlist inválido');
  const name = text(raw.name, 70).trim();
  if (!name) throw new Error('El setlist necesita un nombre');
  const songs = Array.isArray(raw.songs) ? raw.songs : [];
  const extras = Array.isArray(raw.extras) ? raw.extras : [];
  if (songs.length > MAX_SONGS || extras.length > MAX_SONGS) throw new Error('Demasiadas canciones');
  return {name, songs: songs.map(cleanSong), extras: extras.map(cleanSong)};
}

// Kept small on purpose: it rides along with the key listing, so the index costs one
// KV list call instead of one read per setlist.
const summary = (setlist, updatedAt) => ({
  name: setlist.name, updatedAt, songs: setlist.songs.length, extras: setlist.extras.length
});

const idOf = path => Array.isArray(path) ? path.filter(Boolean)[0] : undefined;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id);

export async function onRequest({request, env, params}) {
  const store = env.SETLISTS;
  if (!store) {
    return json({error: 'Falta enlazar el namespace KV «SETLISTS» en el proyecto de Pages.'}, 503);
  }
  const id = idOf(params.path);
  const method = request.method.toUpperCase();

  if (method === 'GET') {
    if (!id) {
      const listing = await store.list({prefix: PREFIX});
      const setlists = listing.keys
        .map(entry => ({id: entry.name.slice(PREFIX.length), ...(entry.metadata || {})}))
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
      return json({setlists});
    }
    if (!validId(id)) return json({error: 'Identificador inválido'}, 400);
    const found = await store.get(PREFIX + id, 'json');
    if (!found) return json({error: 'Ese setlist no existe'}, 404);
    return json({setlist: found});
  }

  if (method !== 'PUT' && method !== 'DELETE') {
    return json({error: 'Método no permitido'}, 405);
  }

  // --- everything below changes data, so it needs the band key ---
  const expectedKey = env.PULSO_KEY;
  if (!expectedKey) {
    // Fail closed: an unconfigured key must never mean "let everyone write".
    return json({error: 'Falta configurar PULSO_KEY en el proyecto de Pages.'}, 503);
  }
  if (!keyMatches(request.headers.get('x-pulso-key') || '', expectedKey)) {
    return json({error: 'Clave incorrecta'}, 401);
  }
  if (!validId(id)) return json({error: 'Identificador inválido'}, 400);

  if (method === 'DELETE') {
    await store.delete(PREFIX + id);
    return json({deleted: id});
  }

  if (Number(request.headers.get('content-length') || 0) > MAX_BODY) {
    return json({error: 'El setlist es demasiado grande'}, 413);
  }
  let body;
  try { body = await request.json(); }
  catch { return json({error: 'Cuerpo de la petición ilegible'}, 400); }

  let incoming;
  try { incoming = cleanSetlist(body.setlist); }
  catch (error) { return json({error: error.message}, 400); }

  const current = await store.get(PREFIX + id, 'json');
  // Last write wins only when both sides agree on what the last write was. Otherwise
  // somebody's edits would disappear without a word.
  if (current && body.force !== true && current.updatedAt !== body.expectedUpdatedAt) {
    return json({error: 'El servidor tiene una versión más nueva', conflict: true, setlist: current}, 409);
  }

  const saved = {...incoming, id, updatedAt: new Date().toISOString()};
  await store.put(PREFIX + id, JSON.stringify(saved), {metadata: summary(saved, saved.updatedAt)});
  return json({setlist: saved});
}
