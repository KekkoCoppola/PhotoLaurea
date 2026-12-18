// PhotoLaurea Web App. Runs as the owner (Francesco); config lives in Script Properties:
// EVENT_CODE, ROOT_FOLDER_ID, ALLOWED_ORIGIN.

function doPost(e) {
  var req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply_({ ok: false, error: 'BAD_REQUEST' });
  }
  try {
    var handler = ACTIONS_[req && req.action];
    if (!handler) return reply_({ ok: false, error: 'BAD_REQUEST' });
    if (req.action !== 'ping' && !isValidCode(req.code, prop_('EVENT_CODE'))) {
      return reply_({ ok: false, error: 'BAD_CODE' });
    }
    return reply_({ ok: true, data: handler(req) });
  } catch (err) {
    if (err && err.apiCode) return reply_({ ok: false, error: err.apiCode });
    console.error(err && err.stack ? err.stack : err);
    return reply_({ ok: false, error: 'SERVER' });
  }
}

var ACTIONS_ = {
  ping: function () {
    return { pong: true };
  },
  // Returning guest: an existing photo becomes the profile photo, so the selfie is asked only once.
  login: function (req) {
    var folder = resolveUserFolder_(req.name);
    var files = driveList_(
      "'" + folder.id + "' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false",
      'files(id,createdTime,mimeType,appProperties)'
    );
    var meta = driveGet_(folder.id, 'appProperties');
    return { name: folder.name, folderId: folder.id, avatarId: pickAvatar(files), avatarPreset: avatarPresetOf(meta) };
  },
  // Is this guest's folder still there? Never creates it: a deleted folder logs the guest out.
  whoami: function (req) {
    var folder = findGuestFolder(guestFolders_(), req.name);
    if (!folder) forgetFolder_(req.name); // deleted on Drive: uploads must not use the cached id
    return folder ? { exists: true, name: folder.name, avatarPreset: avatarPresetOf(folder) } : { exists: false };
  },
  // The guest picks one of the site's avatars instead of a selfie (stored on their folder).
  setAvatarPreset: function (req) {
    var preset = avatarPresetOf({ appProperties: { avatarPreset: req.preset } });
    if (!preset) throw apiError_('BAD_REQUEST');
    var folder = resolveUserFolder_(req.name);
    driveUpdate_(folder.id, { appProperties: { avatarPreset: preset } });
    forgetGuestCaches_(folder.name);
    return { avatarPreset: preset };
  },
  // Home: every guest's shared items (all of them, so albums open without a request).
  // Cached briefly so a room full of phones polling stays cheap.
  // req.since: the version the phone already has: if nothing changed, a tiny { unchanged } answer.
  // req.fresh: asked right after an upload, so the new file shows up at once (drops req.name's caches).
  // req.expect: ids just uploaded; if Drive does not list them yet, the answer is not cached and
  // says pending, so the phone asks again in a moment instead of everyone seeing a stale home.
  feed: function (req) {
    if (req.fresh) forgetGuestCaches_(req.name);
    var feed = readFeedCache_();
    if (!feed) {
      feed = buildFeed_(req.fresh ? req.expect : null);
      if (!feed.pending) writeFeedCache_(feed);
    }
    // Reactions change far more often than files: read live (cheap) and fold into the version.
    var reactions = reactionsFrom(PropertiesService.getScriptProperties().getProperties());
    var version = feed.version + '.' + feedVersion_(JSON.stringify(reactions)).slice(0, 8);
    if (req.since && req.since === version) {
      return feed.pending ? { unchanged: true, version: version, pending: true } : { unchanged: true, version: version };
    }
    var data = JSON.parse(feed.json);
    data.version = version;
    data.reactions = reactions;
    if (feed.pending) data.pending = true;
    return data;
  },
  // One guest's whole album, newest first, with sizes for the two-column grid.
  // The app uses it for the owner's own album (hidden items too) or when the feed has no items.
  // req.viewer: who is looking. The owner also gets the items hidden as "Solo io e Kekko".
  album: function (req) {
    var key = nameKey(req.name);
    if (!key) throw apiError_('BAD_NAME');
    var own = nameKey(req.viewer) === key;
    var cache = CacheService.getScriptCache();
    var cacheKey = albumCacheKey_(key, own);
    var withReactions = function (d) {
      d.reactions = reactionsFrom(PropertiesService.getScriptProperties().getProperties());
      return d;
    };
    var hit = cache.get(cacheKey);
    if (hit) return withReactions(JSON.parse(hit));
    var folder = findGuestFolder(guestFolders_(), req.name);
    var data = { name: folder ? folder.name : normalizeName(req.name), items: [] };
    if (folder) {
      data.items = albumItems(driveList_(
        "'" + folder.id + "' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false",
        'files(id,createdTime,mimeType,appProperties,description,imageMediaMetadata(width,height,rotation,time),videoMediaMetadata(width,height))'
      ), own);
    }
    try {
      cache.put(cacheKey, JSON.stringify(data), FEED_CACHE_SECONDS_);
    } catch (err) {
      // over the 100 KB cache limit: serve uncached
    }
    return withReactions(data);
  },
  // Brindisi / Impronta on a guest's item. req.tipo: brindisi | -brindisi | impronta | -impronta;
  // impronta also has req.x, req.y (0-1 on the photo). Others' private items are off limits.
  react: function (req) {
    var id = String(req.id || '');
    if (!nameKey(req.name) || !/^[\w-]{10,}$/.test(id)) throw apiError_('BAD_REQUEST');
    var file = driveGet_(id, 'parents,appProperties,trashed');
    if (!file || file.trashed) throw apiError_('NOT_FOUND');
    var folder = guestFolders_().filter(function (f) { return (file.parents || []).indexOf(f.id) >= 0; })[0];
    if (!folder) throw apiError_('FORBIDDEN');
    if (isPrivate(file) && nameKey(folder.name) !== nameKey(req.name)) throw apiError_('FORBIDDEN');
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var props = PropertiesService.getScriptProperties();
      var key = 'r:' + id;
      var current = null;
      try { current = JSON.parse(props.getProperty(key) || 'null'); } catch (e) { current = null; }
      var next;
      try {
        next = applyReaction(current, req.name, req.tipo, req.x, req.y);
      } catch (e) {
        throw apiError_('BAD_REQUEST');
      }
      if (next) props.setProperty(key, JSON.stringify(next));
      else props.deleteProperty(key);
      return { id: id, reactions: next || { b: [], i: [] } };
    } finally {
      lock.releaseLock();
    }
  },
  // Owner only: "all" (default) or "private" (= Solo io e Kekko: hidden from home and others).
  setVisibility: function (req) {
    var target = ownedFile_(req);
    var visibility = req.visibility === 'private' ? 'private' : null; // null removes the property
    driveUpdate_(target.id, { appProperties: { visibility: visibility } });
    forgetGuestCaches_(target.folder.name);
    return { id: target.id, visibility: visibility || 'all' };
  },
  // Owner only: updates a text note (both the .txt content and Drive description).
  editText: function (req) {
    var target = ownedFile_(req);
    if (!isTextFile(target.file)) throw apiError_('BAD_REQUEST');
    var text = normalizeText(req.text);
    if (!text) throw apiError_('BAD_REQUEST');
    driveUpdateText_(target.id, text);
    driveUpdate_(target.id, { description: text });
    forgetGuestCaches_(target.folder.name);
    return { id: target.id, text: text, ratio: textRatio(text) };
  },
  // Owner only: moves the file to the Drive trash (Kekko can still restore it for 30 days).
  deleteItem: function (req) {
    var target = ownedFile_(req);
    driveUpdate_(target.id, { trashed: true });
    forgetGuestCaches_(target.folder.name);
    return { id: target.id };
  },
  // Voice note bytes, base64. Drive blocks playing its files inside other sites, so the
  // app plays them from here. Only voice notes in guest folders (see isServableVoice).
  media: function (req) {
    var id = String(req.id || '');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw apiError_('BAD_REQUEST');
    var file = driveGet_(id, 'parents,mimeType,size,appProperties');
    var parent = file && file.parents && file.parents[0] ? driveGet_(file.parents[0], 'parents') : null;
    if (!isServableVoice(file, parent, prop_('ROOT_FOLDER_ID'), MEDIA_MAX_BYTES_)) throw apiError_('BAD_REQUEST');
    var bytes = DriveApp.getFileById(id).getBlob().getBytes();
    return { mimeType: file.mimeType, data: Utilities.base64Encode(bytes) };
  },
  startUpload: function (req) {
    var size = Number(req.size);
    if (!req.fileName || !(size >= 0)) throw apiError_('BAD_REQUEST');
    var folder = resolveUserFolder_(req.name);
    // A new selfie replaces a previously chosen site avatar.
    if (req.kind === 'avatar') {
      driveUpdate_(folder.id, { appProperties: { avatarPreset: null } });
      forgetGuestCaches_(folder.name);
    }
    var res = openResumable_(req, folder.id, size);
    // The cached folder may have been deleted meanwhile: look it up again, once.
    if (res.getResponseCode() === 404 && folder.cached) {
      forgetFolder_(req.name);
      res = openResumable_(req, resolveUserFolder_(req.name).id, size);
    }
    var headers = res.getAllHeaders();
    var location = headers.Location || headers.location;
    if (res.getResponseCode() !== 200 || !location) {
      console.error('startUpload failed: ' + res.getResponseCode() + ' ' + res.getContentText());
      throw apiError_('UPSTREAM');
    }
    return { uploadUrl: location };
  },
};

// Drive v3: opens a resumable upload session in the folder; the browser then sends the bytes.
function openResumable_(req, folderId, size) {
  return UrlFetchApp.fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',
    {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Upload-Content-Type': req.mimeType || 'application/octet-stream',
        'X-Upload-Content-Length': String(size),
        Origin: prop_('ALLOWED_ORIGIN'),
      },
      payload: JSON.stringify(Object.assign(
        { parents: [folderId] },
        uploadMeta(req.kind, String(req.fileName), new Date(), { text: req.text, durationMs: req.durationMs, visibility: req.visibility, takenDay: req.takenDay })
      )),
    }
  );
}

var FEED_RECENT_ = 4; // 3 visible cards + 1 blurred "+N" card
var FEED_PART_CHARS_ = 30000; // one cache value: at most 3 bytes a char, under the 100 KB limit
var FEED_CACHE_SECONDS_ = 20;
var FEED_FOLDERS_PER_QUERY_ = 40; // keeps the Drive q string well under its length limit

var MEDIA_MAX_BYTES_ = 15 * 1024 * 1024;

// Every guest folder and file, summarized: { json, version, pending }.
function buildFeed_(expect) {
  var folders = guestFolders_();
  var files = [];
  for (var i = 0; i < folders.length; i += FEED_FOLDERS_PER_QUERY_) {
    var parentsQ = folders.slice(i, i + FEED_FOLDERS_PER_QUERY_)
      .map(function (f) { return "'" + f.id + "' in parents"; })
      .join(' or ');
    files = files.concat(driveList_(
      '(' + parentsQ + ") and mimeType != 'application/vnd.google-apps.folder' and trashed = false",
      'files(id,parents,createdTime,mimeType,appProperties,description,imageMediaMetadata(width,height,rotation,time),videoMediaMetadata(width,height))'
    ));
  }
  var json = JSON.stringify({ users: summarizeUsers(folders, files, FEED_RECENT_, true) });
  return { json: json, version: feedVersion_(json), pending: missingIds(files, expect).length > 0 };
}

// Short fingerprint of the feed: same content, same version.
function feedVersion_(json) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, json, Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(digest).slice(0, 16);
}

// The feed is kept in pieces (it can outgrow one 100 KB cache value): 'feed:v' says how many.
function readFeedCache_() {
  var cache = CacheService.getScriptCache();
  var head = cache.get('feed:v');
  if (!head) return null;
  var meta = JSON.parse(head);
  var keys = [];
  for (var i = 0; i < meta.parts; i++) keys.push('feed:p' + i);
  var got = cache.getAll(keys);
  var json = '';
  for (var j = 0; j < keys.length; j++) {
    if (got[keys[j]] == null) return null; // a piece expired first: rebuild
    json += got[keys[j]];
  }
  return { json: json, version: meta.version, pending: false };
}

function writeFeedCache_(feed) {
  var parts = splitString(feed.json, FEED_PART_CHARS_);
  var values = { 'feed:v': JSON.stringify({ version: feed.version, parts: parts.length }) };
  parts.forEach(function (p, i) { values['feed:p' + i] = p; });
  try {
    CacheService.getScriptCache().putAll(values, FEED_CACHE_SECONDS_);
  } catch (err) {
    // cache unavailable or too big: serve uncached
  }
}

function albumCacheKey_(key, own) {
  return 'album:' + key + (own ? ':own' : '');
}

// The file named in req.id, checked to sit in the requester's own folder (req.name).
function ownedFile_(req) {
  var id = String(req.id || '');
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw apiError_('BAD_REQUEST');
  var file = driveGet_(id, 'id,parents,trashed,appProperties');
  if (!file || file.trashed || !file.parents || !file.parents[0]) throw apiError_('FORBIDDEN');
  var folder = driveGet_(file.parents[0], 'name,parents');
  if (!canManage(folder, prop_('ROOT_FOLDER_ID'), req.name)) throw apiError_('FORBIDDEN');
  return { id: id, file: file, folder: folder };
}

// Drive v3 files.update (metadata only).
function driveUpdate_(id, body) {
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=id', {
    method: 'patch',
    contentType: 'application/json',
    payload: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    console.error('files.update failed: ' + res.getResponseCode() + ' ' + res.getContentText());
    throw apiError_('UPSTREAM');
  }
}

// Drive v3 files.update (plain text content, so the .txt on Drive matches the description).
function driveUpdateText_(id, text) {
  var res = UrlFetchApp.fetch(
    'https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(id) + '?uploadType=media&fields=id',
    {
      method: 'patch',
      contentType: 'text/plain;charset=utf-8',
      payload: text,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    }
  );
  if (res.getResponseCode() !== 200) {
    console.error('files.update media failed: ' + res.getResponseCode() + ' ' + res.getContentText());
    throw apiError_('UPSTREAM');
  }
}

// After a change, the home and both views of that guest's album must not serve stale data.
function forgetGuestCaches_(guestName) {
  var key = nameKey(guestName);
  CacheService.getScriptCache().removeAll(['feed:v', albumCacheKey_(key, false), albumCacheKey_(key, true)]);
}

// Drive v3 files.get metadata, or null if the file does not exist / is not visible.
function driveGet_(id, fields) {
  var res = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=' + encodeURIComponent(fields),
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }
  );
  if (res.getResponseCode() === 404) return null;
  if (res.getResponseCode() !== 200) {
    console.error('files.get failed: ' + res.getResponseCode() + ' ' + res.getContentText());
    throw apiError_('UPSTREAM');
  }
  return JSON.parse(res.getContentText());
}

// Laurea/<guest> folders, read-only (never creates one).
function guestFolders_() {
  return driveList_(
    "'" + prop_('ROOT_FOLDER_ID') + "' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    'files(id,name,appProperties)'
  );
}

// Drive v3 files.list with paging, as the script owner.
function driveList_(q, fields) {
  var out = [];
  var pageToken = '';
  do {
    var url = 'https://www.googleapis.com/drive/v3/files?pageSize=1000' +
      '&q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent('nextPageToken,' + fields) +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    var res = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) {
      console.error('files.list failed: ' + res.getResponseCode() + ' ' + res.getContentText());
      throw apiError_('UPSTREAM');
    }
    var body = JSON.parse(res.getContentText());
    out = out.concat(body.files || []);
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return out;
}

// Laurea/<name> ignoring case, as { id, name, cached }, created if missing.
// Fast path for every upload: the folder id is cached, and a plain files.list finds it without
// the script lock (one global lock queued every guest at the party's busiest moments).
// The lock is taken only to create a folder, and the list is read again under it, so two
// phones logging in with the same new name still get a single folder.
// Folders in the Drive trash do not count (files.list leaves them out): a guest whose folder was
// deleted gets a fresh one instead of uploading into the trash.
var FOLDER_CACHE_SECONDS_ = 30 * 60;

function folderCacheKey_(name) {
  return 'folder:' + nameKey(name);
}

function forgetFolder_(rawName) {
  if (nameKey(rawName)) CacheService.getScriptCache().remove(folderCacheKey_(rawName));
}

function resolveUserFolder_(rawName) {
  var name = normalizeName(rawName);
  if (!name) throw apiError_('BAD_NAME');
  var cache = CacheService.getScriptCache();
  var key = folderCacheKey_(name);
  var hit = cache.get(key);
  if (hit) {
    var known = JSON.parse(hit);
    return { id: known.id, name: known.name, cached: true };
  }
  var folder = findGuestFolder(guestFolders_(), name);
  if (!folder) {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      folder = findGuestFolder(guestFolders_(), name);
      if (!folder) {
        var created = DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')).createFolder(name);
        folder = { id: created.getId(), name: created.getName() };
      }
    } finally {
      lock.releaseLock();
    }
  }
  cache.put(key, JSON.stringify({ id: folder.id, name: folder.name }), FOLDER_CACHE_SECONDS_);
  return { id: folder.id, name: folder.name, cached: false };
}

function prop_(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || '';
}

function apiError_(code) {
  var err = new Error(code);
  err.apiCode = code;
  return err;
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor (Esegui → autorizza) to grant Drive + UrlFetch permissions to the web app.
function autorizza() {
  DriveApp.getRootFolder();
  UrlFetchApp.fetch('https://www.googleapis.com/discovery/v1/apis/drive/v3/rest', { muteHttpExceptions: true });
  console.log('Permessi OK. ROOT_FOLDER_ID impostato: ' + Boolean(prop_('ROOT_FOLDER_ID')));
}
