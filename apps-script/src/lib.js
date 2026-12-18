// Pure helpers. Apps Script global scope: no import/export.

var NAME_MAX_LENGTH = 40;

function normalizeName(raw) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\/\\:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX_LENGTH)
    .trim();
}

function nameKey(name) {
  return normalizeName(name).toLocaleLowerCase('it');
}

// YYYYMMDD-HHMMSS in Rome time, so files sort by when they were taken at the party.
function romeStamp(date) {
  var parts = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).forEach(function (p) { parts[p.type] = p.value; });
  return parts.year + parts.month + parts.day + '-' + parts.hour + parts.minute + parts.second;
}

// YYYY-MM-DD: the calendar day in Rome.
function romeDay(date) {
  var s = romeStamp(date);
  return s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8);
}

// 'YYYY-MM-DD' if it is a real calendar day, else null.
function validDay(raw) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw == null ? '' : raw));
  if (!m) return null;
  var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? m[0] : null;
}

// Drive's EXIF time ('2026:12:17 11:30:00', camera local time) as a day.
function exifTimeDay(raw) {
  var m = /^(\d{4}):(\d{2}):(\d{2})/.exec(String(raw == null ? '' : raw));
  return m ? validDay(m[1] + '-' + m[2] + '-' + m[3]) : null;
}

// The day an item belongs to (which party): when it was taken, never after the upload day.
// Taken = the day the phone read from the photo before compressing it (appProperties.takenDay),
// else the EXIF time Drive read; else the upload day (Rome).
function itemDay(file) {
  var upload = romeDay(new Date(file.createdTime));
  var taken = validDay((file.appProperties || {}).takenDay) ||
    exifTimeDay((file.imageMediaMetadata || {}).time);
  return taken && taken < upload ? taken : upload;
}

function buildDriveFileName(original, date) {
  return romeStamp(date) + '_' + original;
}

function buildAvatarFileName(date) {
  return 'PROFILO_' + romeStamp(date) + '.jpg';
}

var TEXT_MAX_LENGTH = 1000;

function normalizeText(raw) {
  return String(raw == null ? '' : raw).trim().slice(0, TEXT_MAX_LENGTH).trim();
}

// Drive metadata for a new upload, tagged in appProperties.photolaurea:
// 'avatar' = profile photo (left out of the gallery); 'text' = message, also kept in the
// description so listings carry it; 'voice' = voice note with its duration (Drive has none for audio).
function uploadMeta(kind, original, date, extra) {
  extra = extra || {};
  if (kind === 'avatar') {
    return { name: buildAvatarFileName(date), appProperties: { photolaurea: 'avatar' } };
  }
  var meta;
  if (kind === 'text') {
    meta = {
      name: 'TESTO_' + romeStamp(date) + '.txt',
      description: normalizeText(extra.text),
      appProperties: { photolaurea: 'text' },
    };
  } else if (kind === 'voice') {
    var ext = /\.([a-z0-9]{2,4})$/i.exec(original);
    meta = {
      name: 'VOCALE_' + romeStamp(date) + '.' + (ext ? ext[1].toLowerCase() : 'webm'),
      appProperties: { photolaurea: 'voice', durationMs: String(Math.round(Number(extra.durationMs) || 0)) },
    };
  } else {
    meta = { name: buildDriveFileName(original, date) };
    // capture day read on the phone before compression stripped the EXIF
    var taken = validDay(extra.takenDay);
    if (taken && taken <= romeDay(date)) meta.appProperties = { takenDay: taken };
  }
  // "Solo io e Kekko" chosen before publishing: hidden from the very first moment.
  if (extra.visibility === 'private') {
    meta.appProperties = meta.appProperties || {};
    meta.appProperties.visibility = 'private';
  }
  return meta;
}

function isValidCode(given, expected) {
  var e = String(expected == null ? '' : expected).trim().toUpperCase();
  if (!e) return false;
  return String(given == null ? '' : given).trim().toUpperCase() === e;
}

function tagOf(file) {
  return (file.appProperties && file.appProperties.photolaurea) || '';
}

function isAvatarFile(file) {
  return tagOf(file) === 'avatar';
}

function isTextFile(file) {
  return tagOf(file) === 'text';
}

// "Solo io e Kekko": kept on Drive, left out of the home and of other guests' view of the album.
function isPrivate(file) {
  return Boolean(file.appProperties && file.appProperties.visibility === 'private');
}

// photo | video | text | voice
function itemKind(file) {
  var tag = tagOf(file);
  if (tag === 'text' || tag === 'voice') return tag;
  return /^video\//.test(file.mimeType || '') ? 'video' : 'photo';
}

// Taller tiles for longer messages, so the start of the text shows in the grid.
function textRatio(text) {
  var n = String(text || '').length;
  return n < 80 ? 0.8 : n < 200 ? 1.1 : 1.35;
}

// What the client needs to draw one gallery item (grid tile, stack card, focused view).
// ratio = height / width as displayed (quarter-turn EXIF rotation swaps the sides).
function toItem(f) {
  var kind = itemKind(f);
  var item = { id: f.id, mimeType: f.mimeType, kind: kind, day: itemDay(f) };
  if (isPrivate(f)) item.visibility = 'private';
  if (kind === 'text') {
    item.ratio = textRatio(f.description);
    item.text = f.description || '';
  } else if (kind === 'voice') {
    item.ratio = 1;
    item.durationMs = Number((f.appProperties || {}).durationMs) || 0;
  } else {
    var meta = f.imageMediaMetadata || f.videoMediaMetadata || {};
    var w = Number(meta.width);
    var h = Number(meta.height);
    if (meta.rotation % 2 === 1) { var t = w; w = h; h = t; }
    item.ratio = w > 0 && h > 0 ? Math.round((h / w) * 10000) / 10000 : DEFAULT_RATIO;
  }
  return item;
}

// Profile photo of a guest folder: the newest photo marked as profile; if none, the first photo
// the guest ever uploaded (returning guests and uploads made before profiles existed); else null.
function pickAvatar(files) {
  var marked = null;
  var first = null;
  files.forEach(function (f) {
    if (isAvatarFile(f)) {
      if (!marked || f.createdTime > marked.createdTime) marked = f;
    } else if (/^image\//.test(f.mimeType || '') && !isPrivate(f)) {
      if (!first || f.createdTime < first.createdTime) first = f;
    }
  });
  return marked ? marked.id : first ? first.id : null;
}

// Home feed: one entry per guest folder that has at least one photo/video.
// folders: [{id, name}]; files: Drive v3 [{id, parents, createdTime, mimeType, appProperties}].
// Profile photos never count as gallery items; the newest one becomes avatarId.
// Sorted by most recent upload first. createdTime is RFC 3339 UTC, so string order = time order.
// withItems: also every shared item of each guest, newest first, so an album opens without a request.
function summarizeUsers(folders, files, recentLimit, withItems) {
  var byFolder = {};
  folders.forEach(function (f) {
    byFolder[f.id] = { name: f.name, preset: avatarPresetOf(f), files: [], media: [] };
  });
  files.forEach(function (file) {
    var user = byFolder[(file.parents || [])[0]];
    if (!user) return;
    if (isAvatarFile(file)) {
      user.files.push(file);
    } else if (!isPrivate(file)) {
      user.files.push(file);
      user.media.push(file);
    }
  });
  return Object.keys(byFolder)
    .map(function (id) { return byFolder[id]; })
    .filter(function (u) { return u.media.length > 0; })
    .map(function (u) {
      u.media.sort(function (a, b) { return a.createdTime < b.createdTime ? 1 : a.createdTime > b.createdTime ? -1 : 0; });
      var user = {
        name: u.name,
        avatarId: pickAvatar(u.files),
        avatarPreset: u.preset,
        count: u.media.length,
        lastUpload: u.media[0].createdTime,
        recent: u.media.slice(0, recentLimit).map(toItem),
      };
      if (withItems) user.items = u.media.map(toItem);
      return user;
    })
    .sort(function (a, b) { return a.lastUpload < b.lastUpload ? 1 : a.lastUpload > b.lastUpload ? -1 : 0; });
}

var DEFAULT_RATIO = 1.25; // 4:5 portrait while Drive has not read the file's size yet

// One guest's album: newest first, profile photos left out.
// ratio = height / width as displayed (quarter-turn EXIF rotation swaps the sides),
// so the client can lay out the grid before any thumbnail loads.
// includePrivate: the owner looking at their own album also sees what they hid.
function albumItems(files, includePrivate) {
  return files
    .filter(function (f) { return !isAvatarFile(f) && (includePrivate || !isPrivate(f)); })
    .sort(function (a, b) { return a.createdTime < b.createdTime ? 1 : a.createdTime > b.createdTime ? -1 : 0; })
    .map(toItem);
}

// The app may stream a file through the backend only if it is a voice note sitting in a
// guest folder directly under the event root, and small enough for one response.
// file / parentFolder: Drive v3 metadata ({ parents, appProperties, size }).
function isServableVoice(file, parentFolder, rootId, maxBytes) {
  if (!file || !parentFolder || !rootId) return false;
  if (tagOf(file) !== 'voice') return false;
  if ((parentFolder.parents || []).indexOf(rootId) === -1) return false;
  return Number(file.size) > 0 && Number(file.size) <= maxBytes;
}

// A guest may change or delete only files in their own folder (same name, ignoring case),
// and only inside the event root. folder: Drive v3 metadata ({ name, parents }).
function canManage(folder, rootId, requesterName) {
  if (!folder || !rootId || !nameKey(requesterName)) return false;
  if ((folder.parents || []).indexOf(rootId) === -1) return false;
  return nameKey(folder.name) === nameKey(requesterName);
}

// Ids the client just uploaded that Drive's listing does not show yet (its search index lags a
// few seconds behind an upload). files: Drive v3 [{id}]; ids: anything, only strings are checked.
function missingIds(files, ids) {
  if (!Array.isArray(ids)) return [];
  var seen = {};
  files.forEach(function (f) { seen[f.id] = true; });
  return ids.filter(function (id) { return typeof id === 'string' && id && !seen[id]; });
}

// A long string in pieces that each fit one CacheService value (100 KB; a char is at most 3 bytes).
function splitString(s, size) {
  var parts = [];
  for (var i = 0; i < s.length; i += size) parts.push(s.slice(i, i + size));
  return parts.length ? parts : [''];
}

var AVATAR_PRESETS = ['1', '2', '3', '4', '5', '6'];

// Avatar picked among the site's drawings, stored on the guest folder (appProperties.avatarPreset).
function avatarPresetOf(folder) {
  var v = folder && folder.appProperties && folder.appProperties.avatarPreset;
  return AVATAR_PRESETS.indexOf(String(v)) === -1 ? null : String(v);
}

// The guest's folder among the event folders, by name ignoring case; null if there is none.
function findGuestFolder(folders, name) {
  var key = nameKey(name);
  if (!key) return null;
  return folders.filter(function (f) { return nameKey(f.name) === key; })[0] || null;
}

// Reactions on one item: { b: [names who toasted], i: [{ n, x, y }] marks }.
// One brindisi and one impronta per person (names compared case-insensitively).
// Returns the new value, or null when nothing is left (the property can be deleted).
var REACTION_TYPES_ = ['brindisi', '-brindisi', 'impronta', '-impronta'];

function applyReaction(raw, name, tipo, x, y) {
  var who = normalizeName(name);
  var key = nameKey(name);
  if (!key || REACTION_TYPES_.indexOf(tipo) < 0) throw new Error('BAD_REQUEST');
  var r = { b: ((raw && raw.b) || []).slice(), i: ((raw && raw.i) || []).slice() };
  var notMe = function (n) { return nameKey(n) !== key; };
  if (tipo === 'brindisi' || tipo === '-brindisi') {
    var had = r.b.some(function (n) { return !notMe(n); });
    r.b = r.b.filter(notMe);
    if (tipo === 'brindisi') r.b.push(had ? raw.b.filter(function (n) { return !notMe(n); })[0] : who);
  } else {
    var prev = r.i.filter(function (m) { return !notMe(m.n); })[0];
    r.i = r.i.filter(function (m) { return notMe(m.n); });
    if (tipo === 'impronta') {
      if (prev) who = prev.n;
      if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x <= 1 && y >= 0 && y <= 1)) throw new Error('BAD_REQUEST');
      r.i.push({ n: who, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 });
    }
  }
  return r.b.length || r.i.length ? r : null;
}

// Script Properties → { fileId: reactions } (keys "r:<fileId>"; broken or empty values skipped).
function reactionsFrom(props) {
  var out = {};
  Object.keys(props || {}).forEach(function (k) {
    if (k.indexOf('r:') !== 0) return;
    try {
      var v = JSON.parse(props[k]);
      if (v && ((v.b && v.b.length) || (v.i && v.i.length))) out[k.slice(2)] = v;
    } catch (e) { /* ignore */ }
  });
  return out;
}
