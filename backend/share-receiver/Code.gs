/**
 * Fanorona study: receiver for games that players chose to share anonymously.
 *
 * Paste into a new Apps Script project (https://script.new), run setup() once (it creates
 * the private Sheet "Fanorona study: shared games" in your Drive), then deploy as a web app
 * ("Execute as: Me", "Who has access: Anyone"). Also works bound to an existing Sheet. The app POSTs one game at a time:
 *   {"v":1,"app":"0.4.0","options":{...changed rule options...},"record":"[Variant \"dimy\"]\n..."}
 * Each accepted game becomes one row of the "games" sheet. Nobody can read the sheet
 * through the web app: it only appends. Apps Script does not see the sender's IP address.
 *
 * Checks: size, allowed tags only, move tokens only, a global rate limit, and duplicates.
 * Every game is replayed with the rules package again when it enters the study database.
 */

var SHEET = 'games';
var MAX_BYTES = 8000;
var MAX_PER_MINUTE = 120;
var TAGS = ['Variant', 'Vela', 'Setup', 'FEN', 'Result', 'White', 'Black', 'Month', 'Termination'];
var HEADER = ['received', 'app', 'variant', 'result', 'termination', 'white', 'black', 'month', 'plies', 'options', 'record'];

function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body || body.length > MAX_BYTES) return reply('too-large');
    var cache = CacheService.getScriptCache();
    var minute = 'n' + Math.floor(Date.now() / 60000);
    var count = Number(cache.get(minute) || 0);
    if (count >= MAX_PER_MINUTE) return reply('busy');
    cache.put(minute, String(count + 1), 120);

    var data = JSON.parse(body);
    if (data.v !== 1 || typeof data.record !== 'string') return reply('bad');
    var game = parseRecord(data.record);
    if (!game) return reply('bad');

    var digest = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, data.record));
    if (cache.get(digest)) return reply('duplicate');
    cache.put(digest, '1', 21600);

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      sheet().appendRow([
        Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'),
        String(data.app || '').slice(0, 20),
        game.tags.Variant || '',
        game.tags.Result || '',
        game.tags.Termination || '',
        game.tags.White || '',
        game.tags.Black || '',
        game.tags.Month || '',
        game.plies,
        JSON.stringify(cleanOptions(data.options)),
        data.record,
      ]);
    } finally {
      lock.releaseLock();
    }
    return reply('ok');
  } catch (err) {
    return reply('error');
  }
}

/** A friendly page for anyone who opens the URL in a browser. */
function doGet() {
  return ContentService.createTextOutput('Fanorona study: this address only receives games shared from the Fanorona app.');
}

function reply(status) {
  return ContentService.createTextOutput(JSON.stringify({ status: status })).setMimeType(ContentService.MimeType.JSON);
}

/**
 * The spreadsheet: the one the script is bound to, or (standalone script) one it creates
 * in the owner's Drive on first use and remembers.
 */
function spreadsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (ss) return ss;
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  ss = SpreadsheetApp.create('Fanorona study: shared games');
  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

/** Run once from the editor (Run → setup): creates the sheet and asks for access. */
function setup() {
  var ss = spreadsheet();
  sheet();
  Logger.log('Games will be saved in: ' + ss.getUrl());
}

function sheet() {
  var ss = spreadsheet();
  var sh = ss.getSheetByName(SHEET);
  if (!sh) {
    sh = ss.insertSheet(SHEET);
    sh.appendRow(HEADER);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Tags and move count, or null when the text is not a plain anonymous game record. */
function parseRecord(text) {
  var tags = {};
  var bad = false;
  var body = text.replace(/\[\s*([A-Za-z0-9_]+)\s+"([^"\\]{0,120})"\s*\]/g, function (_, k, v) {
    if (TAGS.indexOf(k) < 0) bad = true;
    tags[k] = v;
    return '';
  });
  if (bad || !/^(telo|dimy|sivy)$/.test(tags.Variant || '')) return null;
  if (!/^(1-0|0-1|1\/2-1\/2)$/.test(tags.Result || '')) return null;
  if (tags.White && !/^(Human|Computer level \d{1,2})$/.test(tags.White)) return null;
  if (tags.Black && !/^(Human|Computer level \d{1,2})$/.test(tags.Black)) return null;
  var tokens = body.trim().split(/\s+/);
  var plies = 0;
  for (var i = 0; i < tokens.length; i++) {
    var t = tokens[i];
    if (!t || /^\d+\.(\.\.)?$/.test(t) || /^(1-0|0-1|1\/2-1\/2)$/.test(t)) continue;
    if (/^@[a-c][1-3]$/.test(t) || /^[a-i][1-5]$/.test(t)) {
      plies++;
      continue;
    }
    if (/^([1-46-9][AW]?)+$/.test(t)) continue; // direction part of "f2 7A"
    return null;
  }
  return plies > 0 && plies <= 2000 ? { tags: tags, plies: plies } : null;
}

function cleanOptions(o) {
  var out = {};
  if (!o || typeof o !== 'object') return out;
  Object.keys(o).slice(0, 40).forEach(function (k) {
    var v = o[k];
    if (/^[A-Za-z]{1,40}$/.test(k) && (typeof v === 'boolean' || typeof v === 'number' || (typeof v === 'string' && v.length <= 20))) out[k] = v;
  });
  return out;
}
