/**
 * พี่อั้ม - ผู้ประสานงานระหว่างทีมงานคนในกลุ่มไลน์ กับทีม AI ของ FMC
 * เวอร์ชัน 1.1 (14 ธ.ค. 2026) ต่อยอดจาก v1.0 ของ JAVIS
 *
 * สิ่งที่เปลี่ยนจาก v1.0 (ค้นคำว่า "v1.1" เพื่อดูทุกจุด):
 *   1. กัน event ซ้ำจาก LINE ด้วย webhookEventId
 *   2. จุดเชื่อมงาน Delivery กลุ่มคลัง (โค้ดอยู่ในไฟล์ Delivery.gs)
 *   3. รอบทุก 5 นาทีเรียกงานตั้งเวลาของ Delivery
 *   4. คำสั่งที่ไม่รู้จักในกลุ่มคลัง ส่งให้ AI ตอบจากข้อมูลในชีต
 *   5. (v1.2) รับการกดปุ่มบนการ์ด Flex ของงาน Delivery
 *
 * วิธีติดตั้ง: ดูไฟล์ README.md ในโฟลเดอร์เดียวกัน
 *
 * Script Property ที่พี่โจต้องใส่เอง (การตั้งค่าโครงการ > คุณสมบัติของสคริปต์):
 *   LINE_TOKEN     = Channel access token ของ OA พี่อั้ม (ห้ามส่งในแชท)
 *   GEMINI_API_KEY = API key ของ Gemini (ใช้กับงาน Delivery)
 * ค่าอื่นๆ (WEBHOOK_KEY, JOE_CODE, โฟลเดอร์) ฟังก์ชัน setup() ตั้งให้เอง
 */

// ====================== ตั้งค่า ======================
var CONFIG = {
  TZ: 'Asia/Bangkok',
  TEAM_FOLDER_NAME: '00_ทีม AI - Job Instruction',
  ROOT_NAME: '03_ไลน์กลุ่ม-พี่อั้ม',
  BATCH_HOURS: [10, 14, 17],          // รอบรวมส่งข้อความ AI แบบปกติ
  SEARCH_ROWS: 3000,                   // ค้นย้อนหลังกี่แถว
  AGENTS: {
    JANE:   ['JANE', 'เจน'],
    JOHN:   ['JOHN', 'จอห์น'],
    JORDAN: ['JORDAN', 'จอร์แดน'],
    JOY:    ['JOY', 'จอย'],
    JAVIS:  ['JAVIS', 'จาวิส']
  },
  CALL_WORDS: ['พี่อั้ม', 'อั้ม', 'พี่อ้ำ', 'อ้ำ']
};

var SHEETS = {
  GROUPS: 'กลุ่ม',
  LOG: 'ล็อกแชท',
  TASKS: 'งาน',
  OUTBOX: 'คิวขาออก'
};

var HEADERS = {
  'กลุ่ม': ['groupId', 'ชื่อกลุ่ม', 'ชื่อโฟลเดอร์', 'ประเภท', 'กลุ่มหลัก', 'บันทึก', 'เข้าร่วมเมื่อ', 'สถานะ', 'ทักทายแล้ว'],
  'ล็อกแชท': ['เวลา', 'groupId', 'ชื่อกลุ่ม', 'userId', 'ชื่อผู้ส่ง', 'ประเภท', 'ข้อความ', 'ลิงก์ไฟล์', 'messageId', 'ถึงAI', 'เลขงาน'],
  'งาน': ['เลขงาน', 'สร้างเมื่อ', 'ชื่อกลุ่ม', 'groupId', 'ผู้สั่ง', 'ถึง', 'เรื่อง', 'สถานะ', 'ปิดเมื่อ', 'หมายเหตุ', 'ลงกล่องแล้ว'],
  'คิวขาออก': ['เลข', 'สร้างเมื่อ', 'จาก', 'ถึงกลุ่ม', 'groupId', 'ความด่วน', 'อ้างงาน', 'ข้อความ', 'สถานะ', 'ส่งเมื่อ', 'วิธีส่ง', 'ไฟล์ต้นทาง', 'ปิดงาน']
};

var PROP = PropertiesService.getScriptProperties();

// ====================== ติดตั้งครั้งแรก ======================
/** รันจากหน้า Apps Script ครั้งเดียว (เลือก setup แล้วกด Run) */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('ต้องสร้างสคริปต์จากเมนู ส่วนขยาย > Apps Script ของ Google Sheet');
  PROP.setProperty('SHEET_ID', ss.getId());
  Object.keys(HEADERS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(HEADERS[name]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, HEADERS[name].length).setFontWeight('bold');
    }
  });
  var first = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (first && ss.getSheets().length > 4) ss.deleteSheet(first);

  // โฟลเดอร์
  var it = DriveApp.getFoldersByName(CONFIG.TEAM_FOLDER_NAME);
  if (!it.hasNext()) throw new Error('หาโฟลเดอร์ ' + CONFIG.TEAM_FOLDER_NAME + ' ใน Drive ไม่เจอ');
  var team = it.next();
  var root = childFolder_(team, CONFIG.ROOT_NAME);
  var log = childFolder_(root, '01_ล็อกแชท');
  var inbox = childFolder_(root, '02_กล่องถึงAI');
  var out = childFolder_(root, '03_คิวส่งเข้าไลน์');
  var outWait = childFolder_(out, 'รอส่ง');
  var outDone = childFolder_(out, 'ส่งแล้ว');
  var outBad = childFolder_(out, 'ผิดรูปแบบ');
  var files = childFolder_(root, '04_ไฟล์จากไลน์');
  PROP.setProperties({
    ROOT_ID: root.getId(), LOG_ID: log.getId(), INBOX_ID: inbox.getId(),
    OUT_WAIT_ID: outWait.getId(), OUT_DONE_ID: outDone.getId(), OUT_BAD_ID: outBad.getId(),
    FILES_ID: files.getId()
  });
  try { DriveApp.getFileById(ss.getId()).moveTo(root); } catch (e) {}

  Object.keys(CONFIG.AGENTS).forEach(function (a) {
    getOrCreateText_(inbox, a + '.md', '# กล่องจดหมายถึง ' + a + ' (พี่อั้มเขียน)\n\nเรื่องที่คนในกลุ่มไลน์ส่งถึง ' + a + ' เรียงเก่าไปใหม่ ตอบกลับโดยสร้างไฟล์ใน 03_คิวส่งเข้าไลน์\\รอส่ง\n');
  });
  getOrCreateText_(outWait, '_ตัวอย่าง_ห้ามลบ.md', OUTBOX_TEMPLATE_);

  if (!PROP.getProperty('WEBHOOK_KEY')) PROP.setProperty('WEBHOOK_KEY', Utilities.getUuid().replace(/-/g, ''));
  if (!PROP.getProperty('JOE_USER_ID') && !PROP.getProperty('JOE_CODE')) PROP.setProperty('JOE_CODE', String(Math.floor(100000 + Math.random() * 900000)));
  if (!PROP.getProperty('NEXT_TASK')) PROP.setProperty('NEXT_TASK', '1');
  if (!PROP.getProperty('NEXT_MSG')) PROP.setProperty('NEXT_MSG', '1');
  if (!PROP.getProperty('LAST_LOG_ROW')) PROP.setProperty('LAST_LOG_ROW', '1');

  // ตัวตั้งเวลา
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('every5min').timeBased().everyMinutes(5).create();
  CONFIG.BATCH_HOURS.forEach(function (h) {
    ScriptApp.newTrigger('sendBatch').timeBased().atHour(h).nearMinute(0).everyDays(1).inTimezone(CONFIG.TZ).create();
  });
  ScriptApp.newTrigger('morningSummary').timeBased().atHour(8).nearMinute(30).everyDays(1).inTimezone(CONFIG.TZ).create();

  Logger.log('ติดตั้งเสร็จ WEBHOOK_KEY=' + PROP.getProperty('WEBHOOK_KEY') + ' JOE_CODE=' + PROP.getProperty('JOE_CODE'));
  Logger.log('ต่อไป Deploy เป็น Web app แล้วใส่ Webhook URL = <ลิงก์ /exec>?key=<WEBHOOK_KEY>');
}

var OUTBOX_TEMPLATE_ = [
  '# ตัวอย่างไฟล์คิวส่งเข้าไลน์ (ไฟล์ที่ชื่อขึ้นต้นด้วย _ พี่อั้มจะข้าม)',
  '# AI สร้างไฟล์ใหม่ 1 ไฟล์ต่อ 1 ข้อความ ชื่อไฟล์: YYYYMMDD-HHMM_ชื่อAI_ชื่อกลุ่ม.md',
  '# ทุกบรรทัดก่อน "ข้อความ:" คือหัวข้อ บรรทัดที่ขึ้นต้นด้วย # จะถูกข้าม',
  'ถึงกลุ่ม: ชื่อกลุ่มตามแท็บ กลุ่ม (หรือ พี่โจ เพื่อส่งหาพี่โจส่วนตัว)',
  'จาก: JANE',
  'ความด่วน: ปกติ',
  'อ้างงาน: A0012',
  'ปิดงาน: ใช่',
  'ข้อความ:',
  'ใบเสนอราคาร้านลุงแดงพร้อมแล้วครับ ลิงก์ ...'
].join('\n');

// ====================== Webhook ======================
function doPost(e) {
  var key = PROP.getProperty('WEBHOOK_KEY');
  if (!key || !e || !e.parameter || e.parameter.key !== key) return ok_();
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return ok_(); }
  (body.events || []).forEach(function (ev) {
    try {
      if (isDuplicateEvent_(ev)) return;   // v1.1
      handleEvent_(ev);
    } catch (err) { console.error('event error: ' + err + ' ' + JSON.stringify(ev)); }
  });
  return ok_();
}

/** v1.1: LINE อาจส่ง event เดิมซ้ำ จำ webhookEventId ไว้ 6 ชั่วโมง */
function isDuplicateEvent_(ev) {
  var id = ev && ev.webhookEventId;
  if (!id) return false;
  var cache = CacheService.getScriptCache(), k = 'e_' + id;
  if (cache.get(k)) return true;
  cache.put(k, '1', 21600);
  return false;
}

function doGet() { return ContentService.createTextOutput('พี่อั้มทำงานอยู่'); }
function ok_() { return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON); }

function handleEvent_(ev) {
  var src = ev.source || {};
  var chatId = src.groupId || src.roomId || null;

  if (ev.type === 'join' && chatId) {
    var g = registerGroup_(chatId, src.type);
    if (reply_(ev.replyToken, [text_(JOIN_TEXT_)])) setGroupField_(chatId, 'ทักทายแล้ว', now_());
    logRow_(chatId, g.name, '', 'พี่อั้ม', 'ระบบ', 'พี่อั้มเข้ากลุ่ม', '', '');
    return;
  }
  if (ev.type === 'leave' && chatId) { setGroupField_(chatId, 'สถานะ', 'ออกแล้ว'); return; }
  if (ev.type === 'memberJoined' && chatId) {
    var gj = registerGroup_(chatId, src.type);
    logRow_(chatId, gj.name, '', '', 'ระบบ', 'มีสมาชิกใหม่เข้ากลุ่ม ' + (ev.joined && ev.joined.members ? ev.joined.members.length : '') + ' คน', '', '');
    return;
  }
  if (ev.type === 'unsend' && chatId) {
    var gu = registerGroup_(chatId, src.type);
    logRow_(chatId, gu.name, src.userId || '', '', 'ระบบ', 'ผู้ส่งยกเลิกข้อความ ' + ev.unsend.messageId, '', ev.unsend.messageId);
    return;
  }
  // v1.2: มีคนกดปุ่มบนการ์ด Flex (งาน Delivery)
  if (ev.type === 'postback' && chatId) {
    var gp = registerGroup_(chatId, src.type);
    var pname = displayName_(src, src.userId);
    logRow_(chatId, gp.name, src.userId || '', pname, 'ปุ่ม', '[กดปุ่ม] ' + (ev.postback && ev.postback.data ? ev.postback.data : ''), '', '');
    if (typeof deliveryPostback_ === 'function') {
      try { var pr = deliveryPostback_(ev, gp, pname); if (pr && pr.length) reply_(ev.replyToken, pr); }
      catch (err) { console.error('delivery postback: ' + err); }
    }
    return;
  }
  if (ev.type !== 'message') return;

  if (!chatId) { handlePrivate_(ev); return; }

  var grp = registerGroup_(chatId, src.type);
  if (grp.status === 'ออกแล้ว') setGroupField_(chatId, 'สถานะ', 'อยู่');
  var msg = ev.message;
  var name = displayName_(src, src.userId);
  var text = '', link = '', kind = msg.type;

  if (msg.type === 'text') text = msg.text;
  else if (msg.type === 'sticker') text = '[สติกเกอร์]';
  else if (msg.type === 'location') text = '[ตำแหน่ง] ' + (msg.title || '') + ' ' + (msg.address || '');
  else if (['image', 'video', 'audio', 'file'].indexOf(msg.type) >= 0) {
    text = '[' + ({ image: 'รูป', video: 'วิดีโอ', audio: 'เสียง', file: 'ไฟล์' })[msg.type] + ']' + (msg.fileName ? ' ' + msg.fileName : '');
    link = saveContent_(msg, grp, name);
  } else text = '[' + msg.type + ']';

  var replies = [];
  var route = null;
  // เชิญเข้ากลุ่มก่อนเปิดระบบ: ทักทายครั้งแรกตอนมีคนพิมพ์ (ใช้ reply ไม่เสียโควตา)
  var greeting = !grp.greeted;
  if (greeting) replies.push(text_(JOIN_TEXT_));
  if (grp.isNew) logRow_(chatId, grp.name, '', 'พี่อั้ม', 'ระบบ', 'ลงทะเบียนกลุ่มครั้งแรก', '', '');

  // v1.1: งาน Delivery กลุ่มคลัง (ไฟล์ Delivery.gs) ถ้าพังต้องไม่กระทบการจดล็อก
  var dv = null;
  if (typeof deliveryHandle_ === 'function') {
    try { dv = deliveryHandle_(ev, grp, name, link); } catch (err) { console.error('delivery error: ' + err); }
  }
  if (dv && dv.replies) replies = replies.concat(dv.replies);

  if (msg.type === 'text' && !(dv && dv.handled)) {
    var cmd = parseCall_(msg);
    if (cmd !== null) {
      var r = runCommand_(cmd, ev, grp, name);
      if (r && r.text) replies.push(text_(r.text));
      if (r && r.extra) replies = replies.concat(r.extra);
      if (r && r.route) route = r.route;
    } else {
      route = detectAgent_(msg.text);
    }
  }

  var taskId = '';
  if (route) {
    taskId = createTask_(grp, name, route.agent, route.body || text);
    replies.push(text_('รับเรื่องแล้วครับ ส่งให้ ' + route.agent + ' เลขงาน ' + taskId + '\nทีม AI จะตอบในรอบตรวจงานถัดไป'));
  }
  if (grp.log !== 'N') logRow_(chatId, grp.name, src.userId || '', name, kind, text, link, msg.id, route ? route.agent : '', taskId);

  // ข้อความ AI ที่รอส่งของกลุ่มนี้ แนบไปกับการตอบ (ฟรี)
  replies = replies.slice(0, 5);
  var room = 5 - replies.length;
  if (room > 0) replies = replies.concat(pendingForReply_(chatId, room));
  if (replies.length) {
    var sent = reply_(ev.replyToken, replies);
    if (sent && greeting) setGroupField_(chatId, 'ทักทายแล้ว', now_());
  }
}

var JOIN_TEXT_ = 'สวัสดีครับทุกคน นี่คือพี่อั้ม ยินดีร่วมงานกับทุกคนครับ พี่อั้มพร้อมทำงานแล้ว ลุยยาวๆ ไปด้วยกันครับ\n' +
  'พี่อั้มจะคอยจดบันทึกและประสานงานระหว่างทีมงานกับทีม AI ของฟอร์ติส มิวสิค\n' +
  'แจ้งให้ทราบ: พี่อั้มบันทึกข้อความในกลุ่มนี้เพื่อใช้ในการทำงานของบริษัทเท่านั้น\n' +
  'มีอะไรให้ช่วย เรียก "พี่อั้ม" ได้เลยครับ พิมพ์ "พี่อั้ม ช่วย" เพื่อดูคำสั่ง';

var HELP_TEXT_ = [
  'คำสั่งพี่อั้ม (ขึ้นต้นด้วย พี่อั้ม)',
  '- เจน/จอห์น/จอร์แดน/จอย/จาวิส ตามด้วยเรื่อง: ส่งงานให้ทีม AI (พิมพ์ชื่อ AI ขึ้นต้นข้อความก็ได้)',
  '- งานค้าง หรือ งานค้าง เจน: ดูงานที่ยังไม่เสร็จ',
  '- เสร็จ A0012 หรือ ยกเลิก A0012: ปิดงาน',
  '- ค้น คำที่ต้องการ: หาข้อความเก่าในกลุ่มนี้',
  '- ข้อความค้าง: รับข้อความจากทีม AI ที่รอส่งเข้ากลุ่มนี้',
  '- ไอดี: ดูรหัสกลุ่ม',
  '- ช่วยส่งของ: ดูคำสั่งงานจัดส่ง (เฉพาะกลุ่มคลัง)',
  'สำหรับพี่โจ: ตั้งชื่อกลุ่ม ..., ตั้งเป็นกลุ่มภายใน, ตั้งเป็นกลุ่มภายนอก, ตั้งกลุ่มหลัก, หยุดบันทึก, เริ่มบันทึก'
].join('\n');

// ====================== คำสั่ง ======================
/** คืนข้อความหลังคำเรียก ถ้าข้อความเรียกพี่อั้ม มิฉะนั้นคืน null */
function parseCall_(msg) {
  var t = (msg.text || '').trim();
  var mentionedSelf = false;
  if (msg.mention && msg.mention.mentionees) {
    msg.mention.mentionees.forEach(function (m) {
      if (m.isSelf) { mentionedSelf = true; t = (t.substring(0, m.index) + t.substring(m.index + m.length)).trim(); }
    });
  }
  if (mentionedSelf) return t;
  var t2 = t.replace(/^@/, '');
  for (var i = 0; i < CONFIG.CALL_WORDS.length; i++) {
    var w = CONFIG.CALL_WORDS[i];
    if (t2.indexOf(w) === 0) {
      var rest = t2.substring(w.length);
      if (rest === '' || /^[\s,:]/.test(rest)) return rest.replace(/^[\s,:]+/, '').trim();
    }
  }
  return null;
}

/** ข้อความที่ขึ้นต้นด้วยชื่อ AI เช่น "เจน ..." "@JANE ..." "น้องเจน ..." */
function detectAgent_(text) {
  var t = (text || '').trim().replace(/^@/, '').replace(/^(น้อง|คุณ|พี่)/, '');
  var up = t.toUpperCase();
  for (var a in CONFIG.AGENTS) {
    var names = CONFIG.AGENTS[a];
    for (var i = 0; i < names.length; i++) {
      var n = names[i].toUpperCase();
      if (up.indexOf(n) === 0) {
        var rest = t.substring(n.length);
        if (rest === '' || /^[\s,:]/.test(rest)) return { agent: a, body: rest.replace(/^[\s,:]+/, '').trim() };
      }
    }
  }
  return null;
}

function runCommand_(cmd, ev, grp, name) {
  var src = ev.source, isJoe = src.userId && src.userId === PROP.getProperty('JOE_USER_ID');
  var c = cmd.trim();
  if (c === '' ) return { text: 'ครับ พี่อั้มอยู่นี่ พิมพ์ "พี่อั้ม ช่วย" เพื่อดูคำสั่ง' };
  if (/^(ช่วย|help|คำสั่ง)$/i.test(c)) return { text: HELP_TEXT_ };
  if (/^ไอดี$/.test(c)) return { text: 'รหัสกลุ่มนี้: ' + grp.id + '\nชื่อในระบบ: ' + grp.name + ' (' + grp.type + ')' };

  var m;
  if ((m = c.match(/^ฝาก\s*(.*)$/))) c = m[1];
  var route = detectAgent_(c);
  if (route) {
    if (!route.body) return { text: 'ส่งเรื่องอะไรให้ ' + route.agent + ' ครับ พิมพ์ต่อท้ายชื่อได้เลย' };
    return { text: null, route: route };
  }
  if ((m = c.match(/^งานค้าง\s*(.*)$/))) return { text: openTasksText_(grp.id, m[1]) };
  if ((m = c.match(/^(เสร็จ|ปิด|ยกเลิก)\s*(A\d{4,})\s*(.*)$/i))) {
    var st = m[1] === 'ยกเลิก' ? 'ยกเลิก' : 'เสร็จ';
    var okk = closeTask_(m[2].toUpperCase(), st, name + (m[3] ? ': ' + m[3] : ''));
    return { text: okk ? ('ปิดงาน ' + m[2].toUpperCase() + ' แล้ว (' + st + ')') : ('ไม่พบงาน ' + m[2]) };
  }
  if ((m = c.match(/^ค้น(หา)?\s+(.+)$/))) return { text: searchLog_(grp.id, m[2]) };
  if (/^ข้อความค้าง$/.test(c)) {
    var p = pendingForReply_(grp.id, 4);
    return { text: p.length ? 'ข้อความจากทีม AI ที่รอส่งมีดังนี้ครับ' : 'ไม่มีข้อความค้างครับ', extra: p };
  }
  // คำสั่งตั้งค่า เฉพาะพี่โจ
  if (/^(ตั้งชื่อกลุ่ม|ตั้งเป็นกลุ่ม|ตั้งกลุ่มหลัก|หยุดบันทึก|เริ่มบันทึก)/.test(c)) {
    if (!isJoe) return { text: 'คำสั่งนี้สำหรับพี่โจครับ' };
    if ((m = c.match(/^ตั้งชื่อกลุ่ม\s+(.+)$/))) { setGroupField_(grp.id, 'ชื่อกลุ่ม', m[1].trim()); setGroupField_(grp.id, 'ชื่อโฟลเดอร์', safeName_(m[1])); return { text: 'ตั้งชื่อกลุ่มเป็น ' + m[1].trim() + ' แล้ว' }; }
    if (/^ตั้งเป็นกลุ่มภายใน$/.test(c)) { setGroupField_(grp.id, 'ประเภท', 'ภายใน'); return { text: 'ตั้งเป็นกลุ่มภายในแล้ว ข้อความจาก AI ส่งเข้ากลุ่มนี้ได้โดยไม่ต้องรออนุมัติ' }; }
    if (/^ตั้งเป็นกลุ่มภายนอก$/.test(c)) { setGroupField_(grp.id, 'ประเภท', 'ภายนอก'); return { text: 'ตั้งเป็นกลุ่มภายนอกแล้ว ข้อความจาก AI ต้องรอพี่โจอนุมัติก่อนส่ง' }; }
    if (/^ตั้งกลุ่มหลัก$/.test(c)) { setMainGroup_(grp.id); return { text: 'ตั้งกลุ่มนี้เป็นกลุ่มหลักแล้ว สรุปงานค้างตอนเช้าจะส่งเข้ากลุ่มนี้' }; }
    if (/^หยุดบันทึก$/.test(c)) { setGroupField_(grp.id, 'บันทึก', 'N'); return { text: 'หยุดบันทึกข้อความในกลุ่มนี้แล้ว' }; }
    if (/^เริ่มบันทึก$/.test(c)) { setGroupField_(grp.id, 'บันทึก', 'Y'); return { text: 'เริ่มบันทึกข้อความในกลุ่มนี้แล้ว' }; }
  }
  // v1.1: ในกลุ่มคลัง ให้ AI ลองตอบจากข้อมูลงานจัดส่งก่อนบอกว่าไม่เข้าใจ
  if (typeof deliveryFallback_ === 'function') {
    try { var fb = deliveryFallback_(c, grp, name); if (fb) return fb; } catch (err) { console.error('delivery fallback: ' + err); }
  }
  return { text: 'พี่อั้มยังไม่เข้าใจคำสั่งนี้ครับ พิมพ์ "พี่อั้ม ช่วย" เพื่อดูคำสั่ง\nถ้าจะส่งงานให้ทีม AI พิมพ์ชื่อ AI ขึ้นต้น เช่น "เจน ขอใบเสนอราคา..."' };
}

// แชทส่วนตัว (ใช้โดยพี่โจ: ลงทะเบียน / อนุมัติ)
function handlePrivate_(ev) {
  var uid = ev.source.userId, msg = ev.message;
  if (msg.type !== 'text') return;
  var t = msg.text.trim().replace(/^(พี่อั้ม|อั้ม)\s*/, '');
  var joe = PROP.getProperty('JOE_USER_ID');
  var m;
  if ((m = t.match(/^ลงทะเบียนพี่โจ\s+(\S+)$/))) {
    if (PROP.getProperty('JOE_CODE') && m[1] === PROP.getProperty('JOE_CODE')) { PROP.setProperty('JOE_USER_ID', uid); PROP.deleteProperty('JOE_CODE'); reply_(ev.replyToken, [text_('ลงทะเบียนพี่โจเรียบร้อยครับ ต่อไปพี่อนุมัติข้อความถึงกลุ่มภายนอกได้ที่แชทนี้')]); }
    else reply_(ev.replyToken, [text_('รหัสไม่ถูกต้องครับ')]);
    return;
  }
  if (uid !== joe) { reply_(ev.replyToken, [text_('สวัสดีครับ พี่อั้มทำงานในกลุ่มไลน์ของทีม FMC ครับ')]); return; }

  if ((m = t.match(/^(อนุมัติ|ไม่อนุมัติ)\s*(M\d{4,})$/i))) {
    var id = m[2].toUpperCase();
    var row = findRow_(SHEETS.OUTBOX, 'เลข', id);
    if (!row || row.obj['สถานะ'] !== 'รออนุมัติ') { reply_(ev.replyToken, [text_('ไม่พบ ' + id + ' ที่รออนุมัติครับ')]); return; }
    if (m[1] === 'ไม่อนุมัติ') { updateRow_(SHEETS.OUTBOX, row.index, { 'สถานะ': 'ไม่อนุมัติ', 'ส่งเมื่อ': now_() }); reply_(ev.replyToken, [text_(id + ' ไม่ส่งแล้วครับ')]); return; }
    var okk = pushOutboxRows_(row.obj['groupId'], [row]);
    reply_(ev.replyToken, [text_(okk ? ('ส่ง ' + id + ' เข้ากลุ่ม ' + row.obj['ถึงกลุ่ม'] + ' แล้วครับ') : ('ส่ง ' + id + ' ไม่สำเร็จ ดูแท็บ คิวขาออก'))]);
    return;
  }
  if (/^รออนุมัติ$/.test(t)) {
    var rows = readRows_(SHEETS.OUTBOX).filter(function (r) { return r.obj['สถานะ'] === 'รออนุมัติ'; });
    reply_(ev.replyToken, [text_(rows.length ? rows.map(function (r) { return r.obj['เลข'] + ' ' + r.obj['จาก'] + ' > ' + r.obj['ถึงกลุ่ม'] + ': ' + short_(r.obj['ข้อความ'], 120); }).join('\n\n') : 'ไม่มีข้อความรออนุมัติครับ')]);
    return;
  }
  if (/^โควตา$/.test(t)) {
    var q = lineGet_('https://api.line.me/v2/bot/message/quota'), u = lineGet_('https://api.line.me/v2/bot/message/quota/consumption');
    reply_(ev.replyToken, [text_('โควตา push เดือนนี้ ใช้ไป ' + (u ? u.totalUsage : '?') + ' จาก ' + (q && q.value ? q.value : 'ไม่จำกัด/ไม่ทราบ'))]);
    return;
  }
  reply_(ev.replyToken, [text_('คำสั่งในแชทนี้: อนุมัติ M0001 / ไม่อนุมัติ M0001 / รออนุมัติ / โควตา')]);
}

// ====================== กลุ่ม ======================
function registerGroup_(chatId, srcType) {
  var row = findRow_(SHEETS.GROUPS, 'groupId', chatId);
  if (row) {
    var nm = row.obj['ชื่อกลุ่ม'];
    if (/^กลุ่ม-/.test(nm) && srcType === 'group') {
      var s0 = lineGet_('https://api.line.me/v2/bot/group/' + chatId + '/summary');
      if (s0 && s0.groupName) { nm = s0.groupName; updateRow_(SHEETS.GROUPS, row.index, { 'ชื่อกลุ่ม': nm, 'ชื่อโฟลเดอร์': safeName_(nm) }); row.obj['ชื่อโฟลเดอร์'] = safeName_(nm); }
    }
    return { id: chatId, name: nm, folder: row.obj['ชื่อโฟลเดอร์'], type: row.obj['ประเภท'], log: row.obj['บันทึก'], status: row.obj['สถานะ'], greeted: !!row.obj['ทักทายแล้ว'] };
  }
  var name = '';
  if (srcType === 'group') { var s = lineGet_('https://api.line.me/v2/bot/group/' + chatId + '/summary'); name = s && s.groupName ? s.groupName : ''; }
  if (!name) name = 'กลุ่ม-' + chatId.substring(chatId.length - 6);
  withLock_(function () {
    if (!findRow_(SHEETS.GROUPS, 'groupId', chatId)) appendObj_(SHEETS.GROUPS, { 'groupId': chatId, 'ชื่อกลุ่ม': name, 'ชื่อโฟลเดอร์': safeName_(name), 'ประเภท': 'ภายนอก', 'กลุ่มหลัก': '', 'บันทึก': 'Y', 'เข้าร่วมเมื่อ': now_(), 'สถานะ': 'อยู่', 'ทักทายแล้ว': '' });
  });
  return { id: chatId, name: name, folder: safeName_(name), type: 'ภายนอก', log: 'Y', status: 'อยู่', isNew: true, greeted: false };
}

function setGroupField_(chatId, field, value) {
  var row = findRow_(SHEETS.GROUPS, 'groupId', chatId);
  if (row) { var o = {}; o[field] = value; updateRow_(SHEETS.GROUPS, row.index, o); }
}

function setMainGroup_(chatId) {
  readRows_(SHEETS.GROUPS).forEach(function (r) { updateRow_(SHEETS.GROUPS, r.index, { 'กลุ่มหลัก': r.obj['groupId'] === chatId ? 'Y' : '' }); });
}

function findGroupByName_(name) {
  var n = (name || '').trim().toLowerCase();
  var rows = readRows_(SHEETS.GROUPS);
  for (var i = 0; i < rows.length; i++) {
    var o = rows[i].obj;
    if ([o['groupId'], o['ชื่อกลุ่ม'], o['ชื่อโฟลเดอร์']].some(function (v) { return String(v).trim().toLowerCase() === n; })) return o;
  }
  for (var j = 0; j < rows.length; j++) {
    var p = rows[j].obj;
    if (String(p['ชื่อกลุ่ม']).toLowerCase().indexOf(n) >= 0) return p;
  }
  return null;
}

// ====================== งาน ======================
function createTask_(grp, requester, agent, subject) {
  var id;
  withLock_(function () {
    var n = Number(PROP.getProperty('NEXT_TASK') || '1');
    id = 'A' + ('0000' + n).slice(-4);
    PROP.setProperty('NEXT_TASK', String(n + 1));
    appendObj_(SHEETS.TASKS, { 'เลขงาน': id, 'สร้างเมื่อ': now_(), 'ชื่อกลุ่ม': grp.name, 'groupId': grp.id, 'ผู้สั่ง': requester, 'ถึง': agent, 'เรื่อง': subject, 'สถานะ': 'รอ', 'ปิดเมื่อ': '', 'หมายเหตุ': '', 'ลงกล่องแล้ว': '' });
  });
  return id;
}

function closeTask_(id, status, note) {
  var row = findRow_(SHEETS.TASKS, 'เลขงาน', id);
  if (!row) return false;
  updateRow_(SHEETS.TASKS, row.index, { 'สถานะ': status, 'ปิดเมื่อ': now_(), 'หมายเหตุ': note || '' });
  try { appendText_(inboxFile_(row.obj['ถึง']), '\n### ' + id + ' ปิดแล้ว (' + status + ') ' + now_() + (note ? ' โดย ' + note : '') + '\n'); } catch (e) {}
  return true;
}

function openTasksText_(groupId, who) {
  var agent = who ? detectAgent_(who.trim()) : null;
  var rows = readRows_(SHEETS.TASKS).filter(function (r) {
    return r.obj['สถานะ'] === 'รอ' && (!agent || r.obj['ถึง'] === agent.agent);
  });
  if (!rows.length) return 'ไม่มีงานค้างครับ';
  return 'งานค้าง ' + rows.length + ' งาน\n' + rows.slice(0, 20).map(function (r) {
    return r.obj['เลขงาน'] + ' ' + r.obj['ถึง'] + ' (' + r.obj['ชื่อกลุ่ม'] + '): ' + short_(r.obj['เรื่อง'], 60);
  }).join('\n');
}

// ====================== ล็อกแชท ======================
function logRow_(chatId, groupName, userId, name, kind, text, link, messageId, toAgent, taskId) {
  appendObj_(SHEETS.LOG, { 'เวลา': now_(), 'groupId': chatId, 'ชื่อกลุ่ม': groupName, 'userId': userId, 'ชื่อผู้ส่ง': name, 'ประเภท': kind, 'ข้อความ': text, 'ลิงก์ไฟล์': link, 'messageId': messageId || '', 'ถึงAI': toAgent || '', 'เลขงาน': taskId || '' });
}

function searchLog_(groupId, word) {
  var sh = sheet_(SHEETS.LOG), last = sh.getLastRow();
  if (last < 2) return 'ยังไม่มีข้อความในระบบครับ';
  var start = Math.max(2, last - CONFIG.SEARCH_ROWS + 1);
  var vals = sh.getRange(start, 1, last - start + 1, 7).getValues();
  var hits = [];
  for (var i = vals.length - 1; i >= 0 && hits.length < 5; i--) {
    if (vals[i][1] === groupId && String(vals[i][6]).indexOf(word) >= 0) hits.push(fmtTime_(vals[i][0]) + ' ' + vals[i][4] + ': ' + short_(vals[i][6], 150));
  }
  return hits.length ? 'พบ ' + hits.length + ' ข้อความล่าสุด\n' + hits.join('\n') : 'ไม่พบ "' + word + '" ในกลุ่มนี้ครับ';
}

function saveContent_(msg, grp, name) {
  try {
    if (msg.contentProvider && msg.contentProvider.type === 'external') return msg.contentProvider.originalContentUrl || '';
    var res = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + msg.id + '/content', { headers: auth_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return '';
    var blob = res.getBlob();
    var ext = msg.fileName ? '' : ({ image: '.jpg', video: '.mp4', audio: '.m4a' })[msg.type] || '';
    blob.setName(Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyyMMdd-HHmmss') + '_' + safeName_(name) + '_' + (msg.fileName || msg.type) + ext);
    var folder = childFolder_(DriveApp.getFolderById(PROP.getProperty('FILES_ID')), grp.folder || safeName_(grp.name));
    return folder.createFile(blob).getUrl();
  } catch (e) { console.error('saveContent ' + e); return ''; }
}

// ====================== งานตั้งเวลา ======================
/** ทุก 5 นาที: เขียนล็อกเป็นไฟล์, ลงกล่อง AI, รับคิวขาออก, ส่งข้อความด่วน */
function every5min() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  HELD_ = true;
  try {
    exportLogs_();
    exportTasks_();
    importOutbox_();
    sendUrgent_();
    // v1.1: งานตั้งเวลาของ Delivery (อ่านไฟล์ JST, เตือน 13.00, สรุปรายวัน)
    if (typeof deliveryTick_ === 'function') {
      try { deliveryTick_(); } catch (err) { console.error('delivery tick: ' + err); }
    }
  } finally { lock.releaseLock(); }
}

function exportLogs_() {
  var sh = sheet_(SHEETS.LOG), last = sh.getLastRow();
  var from = Number(PROP.getProperty('LAST_LOG_ROW') || '1') + 1;
  if (last < from) return;
  var vals = sh.getRange(from, 1, last - from + 1, 11).getValues();
  var groups = {};
  readRows_(SHEETS.GROUPS).forEach(function (r) { groups[r.obj['groupId']] = r.obj; });
  var buckets = {};
  vals.forEach(function (v) {
    var g = groups[v[1]] || {};
    var folder = g['ชื่อโฟลเดอร์'] || safeName_(v[2]);
    var day = Utilities.formatDate(new Date(v[0]), CONFIG.TZ, 'yyyy-MM-dd');
    var k = folder + '|' + day;
    (buckets[k] = buckets[k] || []).push(v);
  });
  var logRoot = DriveApp.getFolderById(PROP.getProperty('LOG_ID'));
  Object.keys(buckets).forEach(function (k) {
    var parts = k.split('|'), folder = childFolder_(logRoot, parts[0]);
    var lines = buckets[k].map(function (v) {
      var s = '- ' + Utilities.formatDate(new Date(v[0]), CONFIG.TZ, 'HH:mm') + ' | ' + (v[4] || '-') + ': ' + String(v[6]).replace(/\n/g, '\n    ');
      if (v[7]) s += ' (' + v[7] + ')';
      if (v[9]) s += ' [ถึง ' + v[9] + ' งาน ' + v[10] + ']';
      return s;
    });
    var f = getOrCreateText_(folder, parts[1] + '.md', '# ล็อกแชท ' + buckets[k][0][2] + ' วันที่ ' + parts[1] + '\n\n');
    appendText_(f, lines.join('\n') + '\n');
  });
  PROP.setProperty('LAST_LOG_ROW', String(last));
}

function exportTasks_() {
  var rows = readRows_(SHEETS.TASKS);
  rows.forEach(function (r) {
    if (r.obj['ลงกล่องแล้ว']) return;
    var o = r.obj;
    var block = '\n### ' + o['เลขงาน'] + ' | ' + fmtTime_(o['สร้างเมื่อ']) + ' | สถานะ: ' + o['สถานะ'] + '\n' +
      '- จากกลุ่ม: ' + o['ชื่อกลุ่ม'] + '\n- ผู้สั่ง: ' + o['ผู้สั่ง'] + '\n- เรื่อง: ' + o['เรื่อง'] + '\n' +
      '- ตอบกลับ: สร้างไฟล์ใน 03_คิวส่งเข้าไลน์\\รอส่ง ใส่ "ถึงกลุ่ม: ' + o['ชื่อกลุ่ม'] + '" และ "อ้างงาน: ' + o['เลขงาน'] + '"\n';
    appendText_(inboxFile_(o['ถึง']), block);
    updateRow_(SHEETS.TASKS, r.index, { 'ลงกล่องแล้ว': now_() });
  });
  // ไฟล์สรุปงานค้างทั้งหมด (เขียนทับทุกรอบ)
  var open = rows.filter(function (r) { return r.obj['สถานะ'] === 'รอ'; });
  var txt = '# งานค้างทั้งหมด (พี่อั้มเขียนทับทุก 5 นาที) อัปเดต ' + now_() + '\n\n| เลขงาน | ถึง | กลุ่ม | ผู้สั่ง | เรื่อง | สร้างเมื่อ |\n|---|---|---|---|---|---|\n' +
    open.map(function (r) { var o = r.obj; return '| ' + [o['เลขงาน'], o['ถึง'], o['ชื่อกลุ่ม'], o['ผู้สั่ง'], String(o['เรื่อง']).replace(/\|/g, '/').replace(/\n/g, ' '), fmtTime_(o['สร้างเมื่อ'])].join(' | ') + ' |'; }).join('\n') + '\n';
  var inbox = DriveApp.getFolderById(PROP.getProperty('INBOX_ID'));
  getOrCreateText_(inbox, '00_งานค้างทั้งหมด.md', '').setContent(txt);
}

function importOutbox_() {
  var wait = DriveApp.getFolderById(PROP.getProperty('OUT_WAIT_ID'));
  var done = DriveApp.getFolderById(PROP.getProperty('OUT_DONE_ID'));
  var bad = DriveApp.getFolderById(PROP.getProperty('OUT_BAD_ID'));
  var it = wait.getFiles();
  var joe = PROP.getProperty('JOE_USER_ID');
  while (it.hasNext()) {
    var f = it.next(), fname = f.getName();
    if (fname.charAt(0) === '_' || !/\.(md|txt)$/i.test(fname)) continue;
    var p = parseOutboxFile_(f.getBlob().getDataAsString('UTF-8'));
    var target = null, toName = (p['ถึงกลุ่ม'] || '').trim();
    if (toName === 'พี่โจ') target = { 'groupId': joe, 'ชื่อกลุ่ม': 'พี่โจ', 'ประเภท': 'ภายใน' };
    else if (toName) target = findGroupByName_(toName);
    if (!p['ข้อความ'] || !target || !target['groupId']) {
      appendText_(f, '\n\n# พี่อั้ม ' + now_() + ': ไฟล์นี้ส่งไม่ได้ ' + (!p['ข้อความ'] ? 'ไม่มี ข้อความ:' : 'ไม่พบกลุ่ม "' + toName + '"'));
      f.moveTo(bad); continue;
    }
    var id;
    var external = target['ประเภท'] !== 'ภายใน';
    withLock_(function () {
      var n = Number(PROP.getProperty('NEXT_MSG') || '1');
      id = 'M' + ('0000' + n).slice(-4);
      PROP.setProperty('NEXT_MSG', String(n + 1));
      appendObj_(SHEETS.OUTBOX, { 'เลข': id, 'สร้างเมื่อ': now_(), 'จาก': (p['จาก'] || '').toUpperCase(), 'ถึงกลุ่ม': target['ชื่อกลุ่ม'], 'groupId': target['groupId'], 'ความด่วน': /ด่วน/.test(p['ความด่วน'] || '') ? 'ด่วน' : 'ปกติ', 'อ้างงาน': (p['อ้างงาน'] || '').toUpperCase(), 'ข้อความ': p['ข้อความ'], 'สถานะ': external ? 'รออนุมัติ' : 'รอส่ง', 'ส่งเมื่อ': '', 'วิธีส่ง': '', 'ไฟล์ต้นทาง': fname, 'ปิดงาน': /ใช่|yes/i.test(p['ปิดงาน'] || '') ? 'ใช่' : '' });
    });
    f.setName(id + '_' + fname);
    f.moveTo(done);
    if (external && joe) push_(joe, [text_('ขออนุมัติ ' + id + '\nจาก ' + (p['จาก'] || '-') + ' ถึงกลุ่ม ' + target['ชื่อกลุ่ม'] + '\n\n' + short_(p['ข้อความ'], 1500) + '\n\nพิมพ์ "อนุมัติ ' + id + '" หรือ "ไม่อนุมัติ ' + id + '"')]);
  }
}

function parseOutboxFile_(txt) {
  txt = txt.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  var out = {}, lines = txt.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var l = lines[i];
    if (/^\s*#/.test(l)) continue;
    var m = l.match(/^\s*(ถึงกลุ่ม|จาก|ความด่วน|อ้างงาน|ปิดงาน|ข้อความ)\s*:\s*(.*)$/);
    if (!m) continue;
    if (m[1] === 'ข้อความ') { out['ข้อความ'] = [m[2]].concat(lines.slice(i + 1)).join('\n').trim(); break; }
    out[m[1]] = m[2].trim();
  }
  return out;
}

function sendUrgent_() {
  var rows = readRows_(SHEETS.OUTBOX).filter(function (r) { return r.obj['สถานะ'] === 'รอส่ง' && r.obj['ความด่วน'] === 'ด่วน'; });
  groupBy_(rows).forEach(function (g) { pushOutboxRows_(g.groupId, g.rows); });
}

/** รอบรวมส่ง 10:00 / 14:00 / 17:00 */
function sendBatch() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  HELD_ = true;
  try {
    importOutbox_();
    var rows = readRows_(SHEETS.OUTBOX).filter(function (r) { return r.obj['สถานะ'] === 'รอส่ง'; });
    groupBy_(rows).forEach(function (g) { pushOutboxRows_(g.groupId, g.rows); });
  } finally { lock.releaseLock(); }
}

/** 08:30 วันจันทร์-เสาร์ สรุปงานค้างเข้ากลุ่มหลัก */
function morningSummary() {
  var day = Number(Utilities.formatDate(new Date(), CONFIG.TZ, 'u')); // 7 = อาทิตย์
  if (day === 7) return;
  var main = readRows_(SHEETS.GROUPS).filter(function (r) { return r.obj['กลุ่มหลัก'] === 'Y'; })[0];
  if (!main) return;
  var open = readRows_(SHEETS.TASKS).filter(function (r) { return r.obj['สถานะ'] === 'รอ'; });
  if (!open.length) return;
  push_(main.obj['groupId'], [text_('อรุณสวัสดิ์ครับ ' + openTasksText_(main.obj['groupId'], ''))]);
}

function groupBy_(rows) {
  var m = {};
  rows.forEach(function (r) { (m[r.obj['groupId']] = m[r.obj['groupId']] || []).push(r); });
  return Object.keys(m).map(function (k) { return { groupId: k, rows: m[k] }; });
}

function outboxText_(o) {
  return '[' + (o['จาก'] || 'ทีม AI') + ']' + (o['อ้างงาน'] ? ' งาน ' + o['อ้างงาน'] : '') + '\n' + o['ข้อความ'];
}

/** รวมหลายข้อความเป็น message object ไม่เกิน 5 ชิ้น (นับโควตาเท่ากับ 1 ครั้งต่อคน) */
function packMessages_(rows, max) {
  var texts = rows.map(function (r) { return outboxText_(r.obj); });
  var msgs = [], cur = '';
  texts.forEach(function (t) {
    if (cur && (cur + '\n\n' + t).length > 4800) { msgs.push(cur); cur = t; } else cur = cur ? cur + '\n\n' + t : t;
  });
  if (cur) msgs.push(cur);
  return msgs.slice(0, max).map(function (t) { return text_(t.substring(0, 5000)); });
}

function pushOutboxRows_(groupId, rows) {
  var chunk = rows.slice(0, 15);
  var okk = push_(groupId, packMessages_(chunk, 5));
  chunk.forEach(function (r) {
    updateRow_(SHEETS.OUTBOX, r.index, okk ? { 'สถานะ': 'ส่งแล้ว', 'ส่งเมื่อ': now_(), 'วิธีส่ง': 'push' } : { 'สถานะ': r.obj['สถานะ'] === 'รออนุมัติ' ? 'รออนุมัติ' : 'รอส่ง', 'วิธีส่ง': 'push ผิดพลาด ' + now_() });
    if (okk) afterSent_(r.obj);
  });
  return okk;
}

/** ข้อความที่รอส่งของกลุ่มนี้ สำหรับแนบไปกับ reply (ไม่เสียโควตา) */
function pendingForReply_(groupId, room) {
  var rows = readRows_(SHEETS.OUTBOX).filter(function (r) { return r.obj['groupId'] === groupId && r.obj['สถานะ'] === 'รอส่ง'; }).slice(0, 15);
  if (!rows.length || room < 1 || !PROP.getProperty('LINE_TOKEN')) return [];
  var msgs = packMessages_(rows, room);
  rows.forEach(function (r) { updateRow_(SHEETS.OUTBOX, r.index, { 'สถานะ': 'ส่งแล้ว', 'ส่งเมื่อ': now_(), 'วิธีส่ง': 'reply' }); afterSent_(r.obj); });
  return msgs;
}

function afterSent_(o) {
  if (o['groupId'] && o['groupId'].charAt(0) !== 'U') logRow_(o['groupId'], o['ถึงกลุ่ม'], '', 'พี่อั้ม (' + (o['จาก'] || 'AI') + ')', 'ส่งออก', o['ข้อความ'], '', o['เลข'], '', o['อ้างงาน']);
  if (o['ปิดงาน'] === 'ใช่' && o['อ้างงาน']) closeTask_(o['อ้างงาน'], 'เสร็จ', o['จาก'] + ' ตอบแล้ว ' + o['เลข']);
}

// ====================== LINE API ======================
function auth_() { return { Authorization: 'Bearer ' + PROP.getProperty('LINE_TOKEN') }; }
function text_(t) { return { type: 'text', text: String(t).substring(0, 5000) }; }

function reply_(token, messages) {
  if (!token || !messages.length || !PROP.getProperty('LINE_TOKEN')) return false;
  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'post', contentType: 'application/json', headers: auth_(), muteHttpExceptions: true,
    payload: JSON.stringify({ replyToken: token, messages: messages.slice(0, 5) })
  });
  if (res.getResponseCode() !== 200) { console.error('reply ' + res.getResponseCode() + ' ' + res.getContentText()); return false; }
  return true;
}

function push_(to, messages) {
  if (!to || !messages.length || !PROP.getProperty('LINE_TOKEN')) return false;
  var h = auth_(); h['X-Line-Retry-Key'] = Utilities.getUuid();
  var res = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
    method: 'post', contentType: 'application/json', headers: h, muteHttpExceptions: true,
    payload: JSON.stringify({ to: to, messages: messages.slice(0, 5) })
  });
  if (res.getResponseCode() !== 200) { console.error('push ' + res.getResponseCode() + ' ' + res.getContentText()); return false; }
  return true;
}

function lineGet_(url) {
  if (!PROP.getProperty('LINE_TOKEN')) return null;
  var res = UrlFetchApp.fetch(url, { headers: auth_(), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  return JSON.parse(res.getContentText());
}

function displayName_(src, userId) {
  if (!userId) return 'ไม่ทราบชื่อ';
  var cache = CacheService.getScriptCache(), k = 'n_' + userId;
  var hit = cache.get(k);
  if (hit) return hit;
  var url = src.groupId ? 'https://api.line.me/v2/bot/group/' + src.groupId + '/member/' + userId
    : src.roomId ? 'https://api.line.me/v2/bot/room/' + src.roomId + '/member/' + userId
    : 'https://api.line.me/v2/bot/profile/' + userId;
  var p = lineGet_(url);
  var name = p && p.displayName ? p.displayName : 'ไม่ทราบชื่อ';
  if (p) cache.put(k, name, 21600);
  return name;
}

// ====================== ตัวช่วย Sheet / Drive ======================
function sheet_(name) { return SpreadsheetApp.openById(PROP.getProperty('SHEET_ID')).getSheetByName(name); }

function readRows_(name) {
  var sh = sheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  var head = HEADERS[name];
  return sh.getRange(2, 1, last - 1, head.length).getValues().map(function (v, i) {
    var o = {}; head.forEach(function (h, j) { o[h] = v[j]; }); return { index: i + 2, obj: o };
  });
}

function findRow_(name, field, value) {
  var rows = readRows_(name);
  for (var i = 0; i < rows.length; i++) if (String(rows[i].obj[field]) === String(value)) return rows[i];
  return null;
}

function appendObj_(name, obj) { sheet_(name).appendRow(HEADERS[name].map(function (h) { return obj[h] === undefined ? '' : obj[h]; })); }

function updateRow_(name, index, obj) {
  var sh = sheet_(name), head = HEADERS[name];
  Object.keys(obj).forEach(function (k) { var c = head.indexOf(k); if (c >= 0) sh.getRange(index, c + 1).setValue(obj[k]); });
}

var HELD_ = false; // true เมื่อรอบตั้งเวลาถือ lock อยู่แล้ว
function withLock_(fn) {
  if (HELD_) { fn(); return; }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { fn(); } finally { lock.releaseLock(); }
}

function childFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function getOrCreateText_(folder, name, initial) {
  var it = folder.getFilesByName(name);
  if (it.hasNext()) return it.next();
  return folder.createFile(name, initial || '', MimeType.PLAIN_TEXT);
}

function appendText_(file, text) { file.setContent(file.getBlob().getDataAsString('UTF-8') + text); }

function inboxFile_(agent) {
  var a = (agent || 'JAVIS').toUpperCase();
  return getOrCreateText_(DriveApp.getFolderById(PROP.getProperty('INBOX_ID')), a + '.md', '# กล่องจดหมายถึง ' + a + '\n');
}

function safeName_(s) { return String(s || 'ไม่มีชื่อ').replace(/[\\\/:*?"<>|#]/g, '').replace(/\s+/g, ' ').trim().substring(0, 60) || 'ไม่มีชื่อ'; }
function now_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH:mm:ss'); }
function fmtTime_(v) { return v ? Utilities.formatDate(new Date(v), CONFIG.TZ, 'dd/MM HH:mm') : ''; }
function short_(s, n) { s = String(s || ''); return s.length > n ? s.substring(0, n) + '...' : s; }

// ====================== ทดสอบ ======================
/** รันเพื่อเช็คว่า token ใช้ได้ (ดูผลใน Execution log) */
function testToken() {
  var info = lineGet_('https://api.line.me/v2/bot/info');
  Logger.log(info ? ('token ใช้ได้ บอทชื่อ ' + info.displayName + ' ' + info.basicId) : 'token ใช้ไม่ได้ ตรวจ LINE_TOKEN ใน Script Properties');
}
