/**
 * พี่อั้ม - งาน Delivery กลุ่มคลังสินค้า (รุ่นแรก 14 ธ.ค. 2026)
 * ทำงานร่วมกับ Code.gs v1.1 (ใช้ตัวช่วย PROP, text_, push_, parseCall_, withLock_, now_ จากไฟล์นั้น)
 *
 * ขอบเขตรุ่นแรก: ออเดอร์ตัวแทนที่ส่งด้วย Lalamove (ส่งตรง และส่งต่อขนส่งเอกชน)
 *   1. อ่านรูป label ทุกกล่องในกลุ่มคลัง (ไม่ต้องแท็ก) แล้วบันทึกลงชีต
 *   2. รับภาพการบุ๊ก Lalamove และรูป waybill เพื่อปิดงาน
 *   3. เตือนงานที่ยังไม่บุ๊กรถ รอบเดียว 13.00 เฉพาะวันที่มีงานค้าง
 *   4. เขียนสรุปรายวันให้ทีม AI ที่ 02_กล่องถึงAI/DELIVERY_สรุปรายวัน.md
 *
 * Script Property:
 *   GEMINI_API_KEY     พี่โจใส่เอง
 *   GEMINI_MODEL       ไม่ใส่ก็ได้ ค่าเริ่มต้น gemini-3.8-flash
 *   DELIVERY_SHEET_ID  setupDelivery() ตั้งให้
 *   DELIVERY_GROUP_ID  ตั้งด้วยคำสั่ง "พี่อั้ม ตั้งเป็นกลุ่มคลัง" (พี่โจพิมพ์ในกลุ่มคลัง)
 *   DELIVERY_REMIND    "Y" = เปิดเตือน 13.00 (ค่าเริ่มต้นปิด ใช้ช่วงทดลองบันทึกอย่างเดียว)
 *   JST_FOLDER_ID      setupDelivery() สร้างโฟลเดอร์ 05_ไฟล์JSTจากJASPER ให้
 */

var DV = {
  REMIND_AT: '13:00',        // เวลาเตือนบุ๊กรถ
  SUMMARY_AT: '17:30',       // เวลาเขียนสรุปรายวัน
  SHEET_NAME: 'พี่อั้ม Delivery 2027',
  JST_FOLDER: '05_ไฟล์JSTจากJASPER',
  ST: { PACKING: 'รอแพ็คครบ', WAIT_BOOK: 'รอบุ๊กรถ', BOOKED: 'บุ๊กรถแล้ว', SENT: 'ส่งแล้ว', CANCEL: 'ยกเลิก' },
  JST_PACKED: 'รอขนส่งสแกนรับ',
  JST_SENT: 'จัดส่งแล้ว'
};

var DV_HEADERS = {
  'Orders': ['เลขออเดอร์', 'วันที่', 'ชื่อลูกค้า', 'เบอร์ผู้รับ', 'วิธีจัดส่ง', 'ชื่อขนส่ง', 'จำนวนกล่อง', 'กล่องที่ถ่ายแล้ว', 'สถานะ JST', 'สถานะงาน', 'คนหยิบ', 'คนบุ๊กรถ', 'เวลาแพ็คเสร็จ', 'เวลาบุ๊ก', 'เวลาส่ง', 'ลิงก์ waybill', 'เลข JST ออนไลน์', 'หมายเหตุ'],
  'Photos': ['เวลา', 'คนส่ง', 'ประเภท', 'เลขออเดอร์', 'เลขกล่อง', 'ลิงก์รูป', 'ความมั่นใจ', 'ข้อความที่อ่านได้'],
  'Carriers': ['ชื่อขนส่ง', 'สาย', 'เบอร์โทร', 'หมายเหตุ'],
  'JST_Import': ['เลขออเดอร์', 'สถานะ JST', 'ชื่อลูกค้า', 'ขนส่ง', 'เวลาโหลด', 'วันที่สแกนออก'],
  'Mask': ['ชื่อจริง', 'รหัส'],
  'Log': ['เวลา', 'คนถาม', 'คำถาม', 'คำตอบ', 'ตอบได้']
};

var DV_HELP_ = [
  'คำสั่งงานจัดส่ง (ขึ้นต้นด้วย พี่อั้ม)',
  '- ค้างส่ง: ดูการ์ดออเดอร์ที่ยังไม่ปิดงาน (มีปุ่ม แก้ไข จัดส่งแล้ว ยกเลิก)',
  '- ขนส่ง 1256839 ชื่อขนส่ง: แก้ขนส่งของออเดอร์',
  '- บุ๊กแล้ว ทั้งหมด หรือ บุ๊กแล้ว 1256839 1256840: บันทึกว่าบุ๊กรถแล้ว',
  '- ส่งแล้ว 1256839: ปิดงานเอง (ใช้เมื่อพี่อั้มจับคู่ waybill ไม่ได้)',
  '- ยกเลิกส่ง 1256839: ย้อนสถานะกลับเป็นรอบุ๊กรถ',
  '- กล่อง 1256839 5: แก้จำนวนกล่องของออเดอร์',
  '- แพ็คกี่ลัง: ยอดที่แพ็ควันนี้',
  '- สถานะ 1256839 หรือ สถานะ ชื่อร้าน',
  '- เบอร์ขนส่ง ชื่อขนส่ง',
  'ส่งรูป label ทุกกล่อง (เขียนเลขกล่อง เช่น 1/5) รูปการบุ๊ก Lalamove และรูป waybill เข้ากลุ่มได้เลย ไม่ต้องแท็ก'
].join('\n');

// ====================== ติดตั้ง ======================
/** รันครั้งเดียวจากหน้า Apps Script หลังรัน setup() ของ Code.gs แล้ว */
function setupDelivery() {
  var root = DriveApp.getFolderById(PROP.getProperty('ROOT_ID'));
  var ss;
  if (PROP.getProperty('DELIVERY_SHEET_ID')) ss = SpreadsheetApp.openById(PROP.getProperty('DELIVERY_SHEET_ID'));
  else {
    ss = SpreadsheetApp.create(DV.SHEET_NAME);
    PROP.setProperty('DELIVERY_SHEET_ID', ss.getId());
    try { DriveApp.getFileById(ss.getId()).moveTo(root); } catch (e) {}
  }
  Object.keys(DV_HEADERS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(DV_HEADERS[name]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, DV_HEADERS[name].length).setFontWeight('bold');
    }
  });
  // เลขออเดอร์และเบอร์โทรเก็บเป็นข้อความ กันเลข 0 นำหน้าหาย
  ss.getSheetByName('Orders').getRange('A:A').setNumberFormat('@');
  ss.getSheetByName('Orders').getRange('D:D').setNumberFormat('@');
  ss.getSheetByName('Orders').getRange('H:H').setNumberFormat('@');
  var first = ss.getSheetByName('Sheet1') || ss.getSheetByName('ชีต1');
  if (first && ss.getSheets().length > 6) ss.deleteSheet(first);

  var jst = childFolder_(root, DV.JST_FOLDER);
  PROP.setProperty('JST_FOLDER_ID', jst.getId());
  Logger.log('ชีต Delivery: ' + ss.getUrl());
  Logger.log('โฟลเดอร์ให้ JASPER วางไฟล์ JST: ' + jst.getUrl());
  Logger.log('ต่อไป: ใส่ GEMINI_API_KEY ใน Script Properties แล้วรัน testGemini');
}

/** รันเพื่อเช็คว่า Gemini key และชื่อรุ่นใช้ได้ */
function testGemini() {
  var out = dvGemini_([{ text: 'ตอบคำเดียวว่า พร้อม' }], false);
  Logger.log(out ? ('Gemini ใช้ได้ รุ่น ' + dvModel_() + ' ตอบว่า: ' + out) : 'Gemini ใช้ไม่ได้ ตรวจ GEMINI_API_KEY หรือ GEMINI_MODEL');
}

// ====================== ตัวช่วยที่ไม่แตะชีต (ทดสอบได้) ======================
function dvDigits_(s) { return String(s === null || s === undefined ? '' : s).replace(/\D/g, ''); }

/** เบอร์เดียวกันถ้า 9 หลักท้ายตรงกัน (ตัด 0 หรือ 66 นำหน้า) */
function dvSamePhone_(a, b) {
  var x = dvDigits_(a), y = dvDigits_(b);
  if (x.length < 8 || y.length < 8) return false;
  return x.slice(-8) === y.slice(-8) && (x.length < 9 || y.length < 9 || x.slice(-9) === y.slice(-9));
}

function dvNormName_(s) {
  return String(s || '').toLowerCase().replace(/(บริษัท|หจก\.?|ห้างหุ้นส่วนจำกัด|จำกัด|ร้าน|คุณ)/g, '').replace(/[\s\.\-_,()\/]/g, '');
}

function dvSameName_(a, b) {
  var x = dvNormName_(a), y = dvNormName_(b);
  if (x.length < 3 || y.length < 3) return false;
  return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
}

function dvBoxList_(s) {
  return String(s || '').split(',').map(function (v) { return Number(String(v).trim()); }).filter(function (n) { return n > 0; });
}

/** เพิ่มเลขกล่องเข้ารายการ คืน { list, duplicate } */
function dvAddBox_(listStr, idx) {
  var list = dvBoxList_(listStr);
  if (!idx) { list.push(list.length ? Math.max.apply(null, list) + 1 : 1); return { list: list, duplicate: false }; }
  if (list.indexOf(idx) >= 0) return { list: list, duplicate: true };
  list.push(idx);
  list.sort(function (a, b) { return a - b; });
  return { list: list, duplicate: false };
}

function dvMissingBoxes_(listStr, total) {
  var list = dvBoxList_(listStr), miss = [];
  for (var i = 1; i <= Number(total || 0); i++) if (list.indexOf(i) < 0) miss.push(i);
  return miss;
}

/** หาออเดอร์ที่ตรงกับ waybill: เบอร์ผู้รับก่อน แล้วค่อยชื่อ. orders = [{index, obj}] ที่ยังไม่ส่ง */
function dvMatchWaybill_(orders, w) {
  var byPhone = orders.filter(function (r) { return w.phone && dvSamePhone_(r.obj['เบอร์ผู้รับ'], w.phone); });
  if (byPhone.length) return { rows: byPhone, by: 'เบอร์ผู้รับ' };
  var byName = orders.filter(function (r) { return w.customer && dvSameName_(r.obj['ชื่อลูกค้า'], w.customer); });
  if (byName.length) return { rows: byName, by: 'ชื่อผู้รับ' };
  return { rows: [], by: '' };
}

/** แทนชื่อ supplier ด้วยรหัสย่อ. map = [{real, code}] */
function dvMaskText_(text, map) {
  var out = String(text || '');
  (map || []).forEach(function (m) {
    if (!m.real || !m.code) return;
    var re = new RegExp(String(m.real).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*'), 'gi');
    out = out.replace(re, m.code);
  });
  return out;
}

/** แปลงวันที่จากไฟล์ JST เป็น yyyy-MM-dd รองรับ 2026-12-14 15:23:13, 14/12/2026 15:23 และ 12/14/2026 (เดือนมาก่อนเมื่อเลขแรกไม่เกิน 12 และเลขสองเกิน 12) */
function dvDateOnly_(v) {
  var s = String(v === null || v === undefined ? '' : v).trim(), m;
  var p = function (n) { return ('0' + n).slice(-2); };
  if ((m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/))) return m[1] + '-' + p(m[2]) + '-' + p(m[3]);
  if ((m = s.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/))) {
    var d = Number(m[1]), mo = Number(m[2]);
    if (mo > 12 && d <= 12) { var t = d; d = mo; mo = t; }
    return m[3] + '-' + p(mo) + '-' + p(d);
  }
  return '';
}

/** ขนส่งที่ไม่อยู่ในขอบเขตงานตัวแทน/Lalamove (ติดตามใน JST เองได้) */
function dvIsParcelCarrier_(name) {
  return /flash|kerry|j&t|jt express|spx|shopee|lazada|lex|tiktok|ไปรษณีย์|thailand post|ems|best express|ninja|dhl/i.test(String(name || ''));
}

/**
 * ออเดอร์ที่ JST สแกนออกวันนี้แล้ว แต่ไม่มีรูป label ในระบบ
 * jstRows = [{obj}] จากแท็บ JST_Import, knownNos = {เลขออเดอร์: true}
 */
function dvJstNoPhoto_(jstRows, knownNos, today, packedStatus) {
  return jstRows.filter(function (r) {
    var o = r.obj;
    return o['สถานะ JST'] === packedStatus && o['วันที่สแกนออก'] === today && !dvIsParcelCarrier_(o['ขนส่ง']) && !knownNos[dvDigits_(o['เลขออเดอร์'])];
  });
}

function dvOrderNos_(s) { return (String(s || '').match(/\d{5,}/g) || []); }

function dvHHMM_(d) { return Utilities.formatDate(d, CONFIG.TZ, 'HH:mm'); }
function dvToday_() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }

// ====================== ตัวช่วยชีต ======================
function dvReady_() { return !!PROP.getProperty('DELIVERY_SHEET_ID'); }
function dvSheet_(name) { return SpreadsheetApp.openById(PROP.getProperty('DELIVERY_SHEET_ID')).getSheetByName(name); }

function dvRows_(name) {
  var sh = dvSheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  var head = DV_HEADERS[name];
  return sh.getRange(2, 1, last - 1, head.length).getDisplayValues().map(function (v, i) {
    var o = {}; head.forEach(function (h, j) { o[h] = v[j]; }); return { index: i + 2, obj: o };
  });
}

function dvAppend_(name, obj) { dvSheet_(name).appendRow(DV_HEADERS[name].map(function (h) { return obj[h] === undefined ? '' : obj[h]; })); }

function dvUpdate_(name, index, obj) {
  var sh = dvSheet_(name), head = DV_HEADERS[name];
  Object.keys(obj).forEach(function (k) { var c = head.indexOf(k); if (c >= 0) sh.getRange(index, c + 1).setValue(obj[k]); });
}

/** แถวล่าสุดของออเดอร์นี้. ปกติข้ามรายการที่ยกเลิกแล้ว (เพื่อให้ถ่ายรูปใหม่แล้วสร้างรายการใหม่ได้) */
function dvFindOrder_(no, includeCancelled) {
  var rows = dvRows_('Orders'), key = dvDigits_(no);
  if (!key) return null;
  for (var i = rows.length - 1; i >= 0; i--) {
    if (dvDigits_(rows[i].obj['เลขออเดอร์']) !== key) continue;
    if (rows[i].obj['สถานะงาน'] === DV.ST.CANCEL && !includeCancelled) return null;
    return rows[i];
  }
  return null;
}

function dvOpenOrders_() {
  return dvRows_('Orders').filter(function (r) { return r.obj['สถานะงาน'] && r.obj['สถานะงาน'] !== DV.ST.SENT && r.obj['สถานะงาน'] !== DV.ST.CANCEL; });
}

function dvMask_(text) {
  var map = [];
  try { map = dvRows_('Mask').map(function (r) { return { real: r.obj['ชื่อจริง'], code: r.obj['รหัส'] }; }); } catch (e) {}
  return dvMaskText_(text, map);
}

function dvSay_(t) { return text_(dvMask_(t)); }

function dvLine_(o) {
  var boxes = o['จำนวนกล่อง'] ? (dvBoxList_(o['กล่องที่ถ่ายแล้ว']).length + '/' + o['จำนวนกล่อง'] + ' กล่อง') : (dvBoxList_(o['กล่องที่ถ่ายแล้ว']).length + ' กล่อง');
  return o['เลขออเดอร์'] + ' ' + o['ชื่อลูกค้า'] + ' ' + boxes + (o['ชื่อขนส่ง'] ? ' ขนส่ง ' + o['ชื่อขนส่ง'] : '');
}

// ====================== Gemini ======================
function dvModel_() { return PROP.getProperty('GEMINI_MODEL') || 'gemini-3.8-flash'; }

/** parts = รายการ part ของ Gemini. json=true ให้ตอบเป็น JSON. คืนข้อความ หรือ null */
function dvGemini_(parts, json, temp) {
  var key = PROP.getProperty('GEMINI_API_KEY');
  if (!key) return null;
  var body = { contents: [{ role: 'user', parts: parts }], generationConfig: { temperature: temp || 0 } };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  var res = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + dvModel_() + ':generateContent', {
    method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
    payload: JSON.stringify(body)
  });
  if (res.getResponseCode() !== 200) { console.error('gemini ' + res.getResponseCode() + ' ' + short_(res.getContentText(), 300)); return null; }
  try {
    var data = JSON.parse(res.getContentText());
    var ps = data.candidates[0].content.parts;
    return ps.map(function (p) { return p.text || ''; }).join('').trim();
  } catch (e) { console.error('gemini parse ' + e); return null; }
}

var DV_OCR_PROMPT_ = [
  'คุณอ่านรูปจากกลุ่มไลน์คลังสินค้าของบริษัทขายเครื่องดนตรี ตอบเป็น JSON อย่างเดียว ตามโครงนี้',
  '{"type":"label|waybill|lalamove|other","order_no":"","jst_online_no":"","customer":"","phone":"","carrier":"","picker":"","box_index":null,"box_total":null,"qty":null,"doc_no":"","doc_date":"","lalamove_id":"","confidence":0.0,"note":""}',
  'วิธีแยกประเภท',
  '- label: ใบปะหน้ากล่องจากระบบ JST มีบาร์โค้ด คำว่า Order# ผู้ส่ง FT ผู้รับ และบรรทัดล่างมีชื่อคนหยิบ (PICKER) กับเลขยาว',
  '  order_no = เลขหลัง Order# (ตัวเลขสั้น), jst_online_no = เลขยาวบรรทัดล่าง, customer = ชื่อผู้รับ, phone = เบอร์ผู้รับ (Tel. ในกรอบผู้รับ ไม่ใช่เบอร์ผู้ส่ง),',
  '  carrier = ข้อความหัวใบใต้บาร์โค้ด (ชื่อขนส่งและเบอร์โทร), picker = ชื่อคนหยิบ,',
  '  box_index และ box_total = เลขที่เขียนด้วยปากกาแบบ 2/5 (กล่องที่ 2 จาก 5) ถ้าไม่มีลายมือให้เป็น null ห้ามใช้เลข 1/1 ที่พิมพ์มุมบนขวาซึ่งเป็นเลขหน้า',
  '- waybill: ใบรับส่งสินค้าหรือใบเสร็จของบริษัทขนส่งเอกชน ที่ผู้ส่งคือ FT',
  '  carrier = ชื่อบริษัทขนส่ง, customer = ชื่อผู้รับ, phone = เบอร์ผู้รับ, qty = จำนวนกล่อง, doc_no = เลขที่เอกสาร, doc_date = วันที่ตามที่เขียน',
  '- lalamove: ภาพหน้าจอแอปหรือเว็บ Lalamove ที่แสดงการสั่งรถหรือรายการงาน lalamove_id = เลขงานถ้าเห็น',
  '- other: รูปอื่นๆ',
  'กติกา: อ่านตามที่เห็นจริงเท่านั้น ช่องที่ไม่เห็นหรือไม่แน่ใจให้เว้นว่าง ห้ามเดา เบอร์โทรใส่เฉพาะตัวเลข confidence คือความมั่นใจรวม 0 ถึง 1'
].join('\n');

function dvReadImage_(messageId) {
  var res = UrlFetchApp.fetch('https://api-data.line.me/v2/bot/message/' + messageId + '/content', { headers: auth_(), muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) return null;
  var blob = res.getBlob();
  var out = dvGemini_([
    { text: DV_OCR_PROMPT_ },
    { inline_data: { mime_type: blob.getContentType() || 'image/jpeg', data: Utilities.base64Encode(blob.getBytes()) } }
  ], true);
  if (!out) return null;
  try { return JSON.parse(out.replace(/^```(json)?/i, '').replace(/```$/, '').trim()); } catch (e) { console.error('ocr json ' + e + ' ' + short_(out, 200)); return null; }
}

// ====================== จุดเชื่อมจาก Code.gs ======================
/** เรียกทุกข้อความในกลุ่ม คืน { replies: [...], handled: bool } หรือ null */
function deliveryHandle_(ev, grp, name, link) {
  var msg = ev.message, src = ev.source || {};
  var isJoe = src.userId && src.userId === PROP.getProperty('JOE_USER_ID');

  // คำสั่งตั้งค่า ใช้ได้ทุกกลุ่ม เฉพาะพี่โจ
  if (msg.type === 'text') {
    var c0 = parseCall_(msg);
    if (c0 !== null && /^(ตั้งเป็นกลุ่มคลัง|เปิดเตือนส่งของ|ปิดเตือนส่งของ)$/.test(c0.trim())) {
      if (!isJoe) return { handled: true, replies: [text_('คำสั่งนี้สำหรับพี่โจครับ')] };
      if (!dvReady_()) return { handled: true, replies: [text_('ยังไม่ได้รัน setupDelivery ครับ')] };
      var c1 = c0.trim();
      if (c1 === 'ตั้งเป็นกลุ่มคลัง') { PROP.setProperty('DELIVERY_GROUP_ID', grp.id); return { handled: true, replies: [text_('ตั้งกลุ่มนี้เป็นกลุ่มคลังแล้ว พี่อั้มจะอ่านรูป label การบุ๊กรถ และ waybill ในกลุ่มนี้\nตอนนี้อยู่ในช่วงบันทึกอย่างเดียว ยังไม่เตือน 13.00 จนกว่าพี่โจพิมพ์ "พี่อั้ม เปิดเตือนส่งของ"')] }; }
      if (c1 === 'เปิดเตือนส่งของ') { PROP.setProperty('DELIVERY_REMIND', 'Y'); return { handled: true, replies: [text_('เปิดเตือนงานที่ยังไม่บุ๊กรถ เวลา ' + DV.REMIND_AT + ' แล้ว (เตือนเฉพาะวันที่มีงานค้าง)')] }; }
      PROP.setProperty('DELIVERY_REMIND', 'N');
      return { handled: true, replies: [text_('ปิดเตือนงานส่งของแล้ว พี่อั้มยังบันทึกตามปกติ')] };
    }
  }

  if (!dvReady_() || grp.id !== PROP.getProperty('DELIVERY_GROUP_ID')) return null;

  if (msg.type === 'image') return dvHandleImage_(ev, name, link);
  if (msg.type === 'text') {
    var cmd = parseCall_(msg);
    if (cmd === null) return null;
    var r = dvCommand_(cmd.trim(), name, src.userId || '');
    if (!r) return null;
    return { handled: true, replies: Array.isArray(r) ? r : [dvSay_(r)] };
  }
  return null;
}

// ====================== รูป ======================
function dvHandleImage_(ev, name, link) {
  var d = dvReadImage_(ev.message.id);
  if (!d) {
    dvAppend_('Photos', { 'เวลา': now_(), 'คนส่ง': name, 'ประเภท': 'อ่านไม่ได้', 'ลิงก์รูป': link });
    return null; // เงียบไว้ ไม่รบกวนกลุ่ม รูปยังอยู่ในล็อก
  }
  dvAppend_('Photos', { 'เวลา': now_(), 'คนส่ง': name, 'ประเภท': d.type || '', 'เลขออเดอร์': d.order_no || '', 'เลขกล่อง': d.box_index ? (d.box_index + '/' + (d.box_total || '?')) : '', 'ลิงก์รูป': link, 'ความมั่นใจ': d.confidence === undefined ? '' : d.confidence, 'ข้อความที่อ่านได้': dvMask_(JSON.stringify(d)) });

  var text = null;
  if (d.type === 'label') {
    var res = dvOnLabel_(d, name);
    if (res && res.card) {
      var card = null;
      try { card = dvCardMessage_(res.card, res.note || '', true); } catch (e) { console.error('card: ' + e); }
      return { replies: [card || dvSay_('Order ' + res.card + ' ' + (res.note || 'บันทึกแล้ว'))] };
    }
    text = res;
  }
  else if (d.type === 'waybill') text = dvOnWaybill_(d, name, link, ev.source.userId || '');
  else if (d.type === 'lalamove') text = dvOnLalamove_();
  return text ? { replies: [dvSay_(text)] } : null;
}

function dvOnLabel_(d, name) {
  var no = dvDigits_(d.order_no);
  if (!no) return 'อ่านเลข Order# บน label ไม่ได้ครับ รบกวนถ่ายใหม่ให้เห็นเลขใต้บาร์โค้ดชัดๆ';
  var out = null;
  withLock_(function () {
    var row = dvFindOrder_(no);
    var idx = Number(d.box_index) || 0, total = Number(d.box_total) || 0;
    if (!row) {
      var prev = dvLastCarrierOf_(d.customer);
      var first = dvAddBox_('', idx);
      var done = total > 0 && first.list.length >= total;
      dvAppend_('Orders', {
        'เลขออเดอร์': no, 'วันที่': dvToday_(), 'ชื่อลูกค้า': d.customer || '', 'เบอร์ผู้รับ': dvDigits_(d.phone), 'วิธีจัดส่ง': 'Lalamove',
        'ชื่อขนส่ง': d.carrier || '', 'จำนวนกล่อง': total || '', 'กล่องที่ถ่ายแล้ว': first.list.join(','), 'สถานะงาน': (total > 0 && !done) ? DV.ST.PACKING : DV.ST.WAIT_BOOK,
        'คนหยิบ': d.picker || '', 'เวลาแพ็คเสร็จ': (total > 0 && !done) ? '' : now_(), 'เลข JST ออนไลน์': d.jst_online_no || '', 'หมายเหตุ': total ? '' : 'ไม่ทราบจำนวนกล่อง'
      });
      var warn = (prev && d.carrier && !dvSameName_(prev, d.carrier)) ? '\nสังเกต: ครั้งก่อนร้านนี้ส่ง ' + prev + ' แต่ใบนี้ระบุ ' + d.carrier + ' รบกวนเช็กอีกครั้ง' : '';
      if (!total) out = { card: no, note: ('ไม่เห็นเลขกล่องที่เขียนด้วยปากกา (เช่น 1/5) ถ้ามีหลายลัง กดแก้ไขเพื่อใส่จำนวนลัง' + warn).trim() };
      else if (done) out = { card: no, note: warn.trim() };
      else out = warn ? ('รับ Order ' + no + ' กล่อง ' + first.list.join(',') + '/' + total + warn) : null;
      return;
    }
    var o = row.obj;
    if (!total) total = Number(o['จำนวนกล่อง']) || 0;
    var add = dvAddBox_(o['กล่องที่ถ่ายแล้ว'], idx);
    if (add.duplicate) { out = 'Order ' + no + ' กล่อง ' + idx + '/' + (total || '?') + ' ถ่ายซ้ำครับ'; return; }
    var upd = { 'กล่องที่ถ่ายแล้ว': add.list.join(',') };
    if (total && !o['จำนวนกล่อง']) upd['จำนวนกล่อง'] = total;
    if (total && Number(o['จำนวนกล่อง']) && Number(o['จำนวนกล่อง']) !== total && Number(d.box_total)) {
      out = { card: no, note: 'เลขจำนวนกล่องไม่ตรงกัน (เดิม ' + o['จำนวนกล่อง'] + ' ใบนี้เขียน ' + d.box_total + ') กดแก้ไขเพื่อใส่จำนวนที่ถูก' };
      dvUpdate_('Orders', row.index, upd);
      return;
    }
    var miss = dvMissingBoxes_(add.list.join(','), total);
    if (total && !miss.length && o['สถานะงาน'] === DV.ST.PACKING) {
      upd['สถานะงาน'] = DV.ST.WAIT_BOOK; upd['เวลาแพ็คเสร็จ'] = now_();
      out = { card: no, note: '' };
    }
    dvUpdate_('Orders', row.index, upd);
  });
  return out;
}

/** ขนส่งที่ร้านนี้ใช้ครั้งล่าสุด (จากชีตของบอทเอง) */
function dvLastCarrierOf_(customer) {
  if (!customer) return '';
  var rows = dvRows_('Orders');
  for (var i = rows.length - 1; i >= 0; i--) if (dvSameName_(rows[i].obj['ชื่อลูกค้า'], customer) && rows[i].obj['ชื่อขนส่ง']) return rows[i].obj['ชื่อขนส่ง'];
  return '';
}

function dvOnWaybill_(d, name, link, userId) {
  var out = null;
  withLock_(function () {
    var m = dvMatchWaybill_(dvOpenOrders_(), { phone: d.phone, customer: d.customer });
    if (!m.rows.length) {
      if (userId) CacheService.getScriptCache().put('dvw_' + userId, link || '-', 1800);
      out = 'ได้รับ waybill' + (d.carrier ? ' ของ ' + d.carrier : '') + (d.customer ? ' ผู้รับ ' + d.customer : '') + ' แต่จับคู่กับออเดอร์ที่ค้างอยู่ไม่ได้ครับ\nพิมพ์ "พี่อั้ม ส่งแล้ว เลขออเดอร์" เพื่อปิดงาน พี่อั้มจะแนบรูปนี้ให้';
      return;
    }
    m.rows.forEach(function (r) {
      dvUpdate_('Orders', r.index, { 'สถานะงาน': DV.ST.SENT, 'เวลาส่ง': now_(), 'ลิงก์ waybill': link || '', 'คนบุ๊กรถ': r.obj['คนบุ๊กรถ'] || name, 'หมายเหตุ': ('waybill ' + (d.carrier || '') + ' ' + (d.doc_no || '')).trim() });
    });
    out = 'ปิดงานจาก waybill (จับคู่ด้วย' + m.by + ')\n' + m.rows.map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n') + '\nถ้าไม่ถูก พิมพ์ "พี่อั้ม ยกเลิกส่ง เลขออเดอร์"';
  });
  return out;
}

function dvOnLalamove_() {
  var wait = dvOpenOrders_().filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.WAIT_BOOK; });
  if (!wait.length) return 'ได้รับภาพการบุ๊ก Lalamove แล้วครับ ตอนนี้ไม่มีออเดอร์ที่รอบุ๊กรถในระบบ';
  return 'ได้รับภาพการบุ๊ก Lalamove รอบนี้รวมออเดอร์ไหนบ้างครับ\n' + wait.slice(0, 25).map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n') +
    '\nพิมพ์ "พี่อั้ม บุ๊กแล้ว ทั้งหมด" หรือ "พี่อั้ม บุ๊กแล้ว เลขออเดอร์ เลขออเดอร์"';
}

// ====================== คำสั่งข้อความ ======================
/** คืนข้อความตอบ หรือ null ถ้าไม่ใช่คำสั่งงานจัดส่ง */
function dvCommand_(c, name, userId) {
  var m;
  if (/^(ช่วยส่งของ|คำสั่งส่งของ)$/.test(c)) return DV_HELP_;
  if (/^(งาน)?ค้างส่ง$/.test(c)) { try { return dvOpenMessages_(); } catch (e) { console.error('open cards: ' + e); return dvOpenText_(); } }
  if (/^(งาน)?ค้างส่ง\s*ข้อความ$/.test(c)) return dvOpenText_();
  if ((m = c.match(/^ขนส่ง\s*(\d{5,})\s+(.+)$/))) {
    var msgC = 'ไม่พบออเดอร์ ' + m[1];
    withLock_(function () {
      var rc = dvFindOrder_(m[1]);
      if (!rc) return;
      dvUpdate_('Orders', rc.index, { 'ชื่อขนส่ง': m[2].trim(), 'หมายเหตุ': 'แก้ขนส่งโดย ' + name });
      msgC = [dvCardMessage_(m[1], '', false)];
    });
    return msgC;
  }
  if (/^(วันนี้)?แพ็ค(งาน)?(.*)กี่(ลัง|กล่อง)/.test(c) || /^แพ็คกี่ลัง$/.test(c)) return dvTodayText_();

  if ((m = c.match(/^(บุ๊ก|บุ๊ค|บุค|บุก)(รถ)?แล้ว\s*(.*)$/))) {
    var out1;
    withLock_(function () {
      var wait = dvOpenOrders_().filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.WAIT_BOOK || r.obj['สถานะงาน'] === DV.ST.PACKING; });
      var nos = dvOrderNos_(m[3]);
      var pick = nos.length ? wait.filter(function (r) { return nos.indexOf(dvDigits_(r.obj['เลขออเดอร์'])) >= 0; })
        : wait.filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.WAIT_BOOK; });
      if (!pick.length) { out1 = nos.length ? 'ไม่พบออเดอร์ ' + nos.join(', ') + ' ในรายการที่รอบุ๊กรถครับ' : 'ไม่มีออเดอร์ที่รอบุ๊กรถครับ'; return; }
      pick.forEach(function (r) { dvUpdate_('Orders', r.index, { 'สถานะงาน': DV.ST.BOOKED, 'คนบุ๊กรถ': name, 'เวลาบุ๊ก': now_() }); });
      out1 = 'บันทึกบุ๊กรถแล้ว ' + pick.length + ' ออเดอร์ โดย ' + name + '\n' + pick.map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n') + '\nส่งของแล้วรบกวนส่งรูป waybill เข้ากลุ่มเพื่อปิดงานครับ';
    });
    return out1;
  }

  if ((m = c.match(/^ส่งแล้ว\s*(.+)$/))) {
    var nos2 = dvOrderNos_(m[1]);
    if (!nos2.length) return 'รบกวนระบุเลขออเดอร์ เช่น "พี่อั้ม ส่งแล้ว 1256839"';
    var cache = CacheService.getScriptCache(), pending = userId ? cache.get('dvw_' + userId) : null;
    var done = [], miss = [];
    withLock_(function () {
      nos2.forEach(function (no) {
        var r = dvFindOrder_(no);
        if (!r) { miss.push(no); return; }
        var upd = { 'สถานะงาน': DV.ST.SENT, 'เวลาส่ง': now_(), 'คนบุ๊กรถ': r.obj['คนบุ๊กรถ'] || name };
        if (pending && pending !== '-') upd['ลิงก์ waybill'] = pending;
        dvUpdate_('Orders', r.index, upd);
        done.push(no);
      });
    });
    if (pending && done.length && userId) cache.remove('dvw_' + userId);
    return (done.length ? 'ปิดงานแล้ว: ' + done.join(', ') + (pending && pending !== '-' ? ' (แนบรูป waybill ล่าสุดให้แล้ว)' : '') : '') + (miss.length ? (done.length ? '\n' : '') + 'ไม่พบออเดอร์: ' + miss.join(', ') : '');
  }

  if ((m = c.match(/^ยกเลิกส่ง\s*(.+)$/))) {
    var nos3 = dvOrderNos_(m[1]), back = [];
    withLock_(function () {
      nos3.forEach(function (no) { var r = dvFindOrder_(no); if (r) { dvUpdate_('Orders', r.index, { 'สถานะงาน': DV.ST.WAIT_BOOK, 'เวลาส่ง': '', 'ลิงก์ waybill': '' }); back.push(no); } });
    });
    return back.length ? 'ย้อนสถานะเป็นรอบุ๊กรถแล้ว: ' + back.join(', ') : 'ไม่พบออเดอร์ที่ระบุครับ';
  }

  if ((m = c.match(/^กล่อง\s*(\d{5,})\s+(\d{1,3})$/))) {
    var msg4 = 'ไม่พบออเดอร์ ' + m[1];
    withLock_(function () {
      var r = dvFindOrder_(m[1]);
      if (!r) return;
      var total = Number(m[2]), miss4 = dvMissingBoxes_(r.obj['กล่องที่ถ่ายแล้ว'], total);
      var upd = { 'จำนวนกล่อง': total, 'หมายเหตุ': 'แก้จำนวนกล่องโดย ' + name };
      if (r.obj['สถานะงาน'] === DV.ST.PACKING && !miss4.length) { upd['สถานะงาน'] = DV.ST.WAIT_BOOK; upd['เวลาแพ็คเสร็จ'] = now_(); }
      dvUpdate_('Orders', r.index, upd);
      msg4 = 'ตั้งจำนวนกล่อง Order ' + m[1] + ' เป็น ' + total + ' แล้ว' + (miss4.length && dvBoxList_(r.obj['กล่องที่ถ่ายแล้ว']).length ? ' ยังไม่เห็นรูปกล่องที่ ' + miss4.join(', ') : '');
    });
    return msg4;
  }

  if ((m = c.match(/^สถานะ\s+(.+)$/))) return dvStatusText_(m[1].trim());
  if ((m = c.match(/^เบอร์(โทร)?ขนส่ง\s*(.*)$/))) return dvCarrierText_(m[2].trim());
  return null;
}

function dvOpenText_() {
  var open = dvOpenOrders_();
  if (!open.length) return 'ไม่มีงานจัดส่งค้างครับ';
  var groups = [[DV.ST.PACKING, 'ถ่ายรูปยังไม่ครบกล่อง'], [DV.ST.WAIT_BOOK, 'แพ็คเสร็จ รอบุ๊กรถ'], [DV.ST.BOOKED, 'บุ๊กรถแล้ว รอ waybill']];
  var parts = [];
  groups.forEach(function (g) {
    var rows = open.filter(function (r) { return r.obj['สถานะงาน'] === g[0]; });
    if (rows.length) parts.push(g[1] + ' ' + rows.length + ' ออเดอร์\n' + rows.slice(0, 20).map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n'));
  });
  return parts.join('\n\n');
}

function dvTodayText_() {
  var today = dvToday_();
  var rows = dvRows_('Orders').filter(function (r) { return r.obj['วันที่'] === today && r.obj['สถานะงาน'] !== DV.ST.CANCEL; });
  if (!rows.length) return 'วันนี้ยังไม่มีออเดอร์ในระบบพี่อั้มครับ (นับจากรูป label ที่ส่งเข้ากลุ่ม)';
  var boxes = 0, unknown = 0;
  rows.forEach(function (r) { var n = Number(r.obj['จำนวนกล่อง']) || dvBoxList_(r.obj['กล่องที่ถ่ายแล้ว']).length; boxes += n; if (!Number(r.obj['จำนวนกล่อง'])) unknown++; });
  var sent = rows.filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.SENT; }).length;
  return 'วันนี้แพ็ค ' + rows.length + ' ออเดอร์ รวม ' + boxes + ' กล่อง ส่งแล้ว ' + sent + ' ออเดอร์' + (unknown ? '\n(' + unknown + ' ออเดอร์ไม่ทราบจำนวนกล่อง นับตามจำนวนรูป)' : '');
}

function dvStatusText_(q) {
  var rows = dvRows_('Orders'), key = dvDigits_(q), hits;
  if (key.length >= 5) hits = rows.filter(function (r) { return dvDigits_(r.obj['เลขออเดอร์']) === key; });
  else hits = rows.filter(function (r) { return dvSameName_(r.obj['ชื่อลูกค้า'], q); });
  if (!hits.length) return 'ไม่พบ "' + q + '" ในงานจัดส่งที่พี่อั้มบันทึกไว้ครับ ถ้าเป็นออเดอร์ที่ยังไม่ได้ถ่ายรูป label ให้ถามแอดมินฝ่ายขาย';
  return hits.slice(-5).map(function (r) {
    var o = r.obj;
    return dvLine_(o) + '\n  สถานะ: ' + o['สถานะงาน'] + (o['สถานะ JST'] ? ' (JST: ' + o['สถานะ JST'] + ')' : '') + (o['คนบุ๊กรถ'] ? ' คนบุ๊ก ' + o['คนบุ๊กรถ'] : '') + (o['เวลาส่ง'] ? ' ส่ง ' + o['เวลาส่ง'] : '');
  }).join('\n');
}

function dvCarrierText_(q) {
  var rows = dvRows_('Carriers');
  if (!rows.length) return 'ยังไม่มีรายชื่อขนส่งในแท็บ Carriers ครับ';
  if (!q) return 'รบกวนระบุชื่อขนส่ง เช่น "พี่อั้ม เบอร์ขนส่ง นิ่มซีเส็ง"';
  var hits = rows.filter(function (r) { return dvSameName_(r.obj['ชื่อขนส่ง'], q) || String(r.obj['ชื่อขนส่ง']).indexOf(q) >= 0; });
  if (!hits.length) return 'ไม่พบขนส่ง "' + q + '" ในรายชื่อครับ รบกวนถามแอดมินฝ่ายขาย';
  return hits.slice(0, 8).map(function (r) { return r.obj['ชื่อขนส่ง'] + (r.obj['สาย'] ? ' (' + r.obj['สาย'] + ')' : '') + ' โทร ' + (r.obj['เบอร์โทร'] || 'ไม่มีข้อมูล'); }).join('\n');
}

// ====================== การ์ด Flex และปุ่มกด (v1.2) ======================
var DV_COLOR = { 'รอแพ็คครบ': '#B26A00', 'รอบุ๊กรถ': '#C62828', 'บุ๊กรถแล้ว': '#1565C0', 'ส่งแล้ว': '#2E7D32', 'ยกเลิก': '#616161' };

function dvPb_(act, no, arg) { return 'dv|' + act + '|' + (no || '') + '|' + (arg === undefined ? '' : arg); }
function dvParsePb_(data) {
  var d = String(data || '').split('|');
  return d[0] === 'dv' ? { act: d[1] || '', no: d[2] || '', arg: d[3] || '' } : null;
}
function dvTxt_(s, opt) {
  var t = { type: 'text', text: String(s === null || s === undefined || s === '' ? '-' : s), size: 'sm', wrap: true };
  Object.keys(opt || {}).forEach(function (k) { t[k] = opt[k]; });
  return t;
}
function dvBtn_(label, data, style, displayText) {
  var b = { type: 'button', height: 'sm', style: style || 'secondary',
    action: { type: 'postback', label: String(label).substring(0, 20), data: String(data).substring(0, 300), displayText: String(displayText || label).substring(0, 300) } };
  return b;
}
function dvRow_(label, value) {
  return { type: 'box', layout: 'baseline', spacing: 'sm', contents: [dvTxt_(label, { color: '#888888', flex: 2, wrap: false }), dvTxt_(value, { flex: 5 })] };
}
function dvBoxLabel_(o) {
  var n = dvBoxList_(o['กล่องที่ถ่ายแล้ว']).length;
  return o['จำนวนกล่อง'] ? ('ถ่ายแล้ว ' + n + ' จาก ' + o['จำนวนกล่อง'] + ' กล่อง') : ('ถ่ายแล้ว ' + n + ' กล่อง (ยังไม่ทราบจำนวนรวม)');
}

/**
 * การ์ดของออเดอร์เดียว. o = แถวจากแท็บ Orders, note = ข้อความเตือน (ไม่มีก็ได้)
 * backlog = [{obj}] งานค้างอื่นที่จะแสดงท้ายการ์ด (ไม่มีก็ได้)
 */
function dvOrderBubble_(o, note, backlog) {
  var no = o['เลขออเดอร์'], st = o['สถานะงาน'] || '-';
  var body = [
    dvRow_('ลูกค้า', o['ชื่อลูกค้า']),
    dvRow_('กล่อง', dvBoxLabel_(o)),
    dvRow_('ขนส่ง', o['ชื่อขนส่ง'])
  ];
  if (o['คนบุ๊กรถ']) body.push(dvRow_('คนบุ๊ก', o['คนบุ๊กรถ']));
  if (o['สถานะ JST']) body.push(dvRow_('JST', o['สถานะ JST']));
  if (note) body.push(dvTxt_(note, { color: '#C62828', margin: 'md' }));
  if (backlog && backlog.length) {
    body.push({ type: 'separator', margin: 'md' });
    body.push(dvTxt_('งานค้างก่อนหน้า ' + backlog.length + ' ออเดอร์', { weight: 'bold', margin: 'md' }));
    backlog.slice(0, 5).forEach(function (r) {
      body.push(dvTxt_(r.obj['เลขออเดอร์'] + ' ' + r.obj['ชื่อลูกค้า'] + ' (' + r.obj['สถานะงาน'] + ')', { size: 'xs', color: '#555555' }));
    });
    if (backlog.length > 5) body.push(dvTxt_('และอีก ' + (backlog.length - 5) + ' ออเดอร์', { size: 'xs', color: '#888888' }));
  }
  var footer = [];
  if (st !== DV.ST.SENT && st !== DV.ST.CANCEL) {
    footer.push({ type: 'box', layout: 'horizontal', spacing: 'sm', contents: [
      dvBtn_('แก้ไข', dvPb_('edit', no), 'secondary', 'แก้ไข Order ' + no),
      dvBtn_('จัดส่งแล้ว', dvPb_('sent', no), 'primary', 'จัดส่งแล้ว Order ' + no)
    ] });
    footer.push(dvBtn_('ยกเลิกเพื่อสร้างใหม่', dvPb_('cancel', no), 'link', 'ยกเลิก Order ' + no));
  }
  if (backlog && backlog.length) footer.push(dvBtn_('ดูงานค้างทั้งหมด', dvPb_('list', ''), 'link', 'ดูงานค้างทั้งหมด'));
  var bubble = {
    type: 'bubble',
    header: { type: 'box', layout: 'vertical', paddingAll: '12px', backgroundColor: DV_COLOR[st] || '#616161', contents: [
      dvTxt_('Order ' + no, { color: '#FFFFFF', weight: 'bold', size: 'lg' }),
      dvTxt_(st, { color: '#FFFFFF' })
    ] },
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: body }
  };
  if (footer.length) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'sm', contents: footer };
  return bubble;
}

/** ห่อ bubble หรือ carousel เป็นข้อความ Flex และปิดชื่อ supplier ทุกจุด */
function dvFlex_(alt, contents) {
  var msg = { type: 'flex', altText: String(alt || 'งานจัดส่ง').substring(0, 380), contents: contents };
  try { return JSON.parse(dvMask_(JSON.stringify(msg))); } catch (e) { return msg; }
}

/** การ์ดของออเดอร์ no พร้อมงานค้างอื่น (ถ้า withBacklog) คืนข้อความ Flex หรือ null */
function dvCardMessage_(no, note, withBacklog) {
  var row = dvFindOrder_(no, true);
  if (!row) return null;
  var backlog = withBacklog ? dvOpenOrders_().filter(function (r) { return dvDigits_(r.obj['เลขออเดอร์']) !== dvDigits_(no); }) : null;
  return dvFlex_('Order ' + row.obj['เลขออเดอร์'] + ' ' + row.obj['ชื่อลูกค้า'] + ' ' + row.obj['สถานะงาน'] + (note ? ' ' + note : ''), dvOrderBubble_(row.obj, note, backlog));
}

/** การ์ดรวมงานค้าง (เลื่อนซ้ายขวา สูงสุด 10 ใบ) คืนรายการข้อความ */
function dvOpenMessages_(title) {
  var open = dvOpenOrders_();
  if (!open.length) return [text_('ไม่มีงานจัดส่งค้างครับ')];
  var order = [DV.ST.WAIT_BOOK, DV.ST.PACKING, DV.ST.BOOKED];
  open.sort(function (a, b) { return order.indexOf(a.obj['สถานะงาน']) - order.indexOf(b.obj['สถานะงาน']); });
  var head = (title || 'งานค้าง') + ' ' + open.length + ' ออเดอร์' + (open.length > 10 ? ' (แสดง 10 ใบแรก พิมพ์ "พี่อั้ม ค้างส่ง ข้อความ" เพื่อดูทั้งหมด)' : '');
  return [text_(head), dvFlex_(head, { type: 'carousel', contents: open.slice(0, 10).map(function (r) { return dvOrderBubble_(r.obj, '', null); }) })];
}

function dvEditBubble_(o) {
  var no = o['เลขออเดอร์'];
  return { type: 'bubble',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      dvTxt_('แก้ไข Order ' + no, { weight: 'bold', size: 'md' }),
      dvTxt_(o['ชื่อลูกค้า']),
      dvTxt_('ตอนนี้: ' + (o['จำนวนกล่อง'] || '?') + ' กล่อง ขนส่ง ' + (o['ชื่อขนส่ง'] || '-'), { color: '#555555' })
    ] },
    footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      dvBtn_('แก้จำนวนลัง', dvPb_('box', no), 'secondary', 'แก้จำนวนลัง Order ' + no),
      dvBtn_('แก้ขนส่ง', dvPb_('car', no), 'secondary', 'แก้ขนส่ง Order ' + no)
    ] } };
}

function dvBoxPickBubble_(o) {
  var no = o['เลขออเดอร์'], rows = [];
  for (var r = 0; r < 2; r++) {
    var btns = [];
    for (var i = 1; i <= 5; i++) { var n = r * 5 + i; btns.push(dvBtn_(String(n), dvPb_('boxn', no, n), 'secondary', 'Order ' + no + ' จำนวน ' + n + ' ลัง')); }
    rows.push({ type: 'box', layout: 'horizontal', spacing: 'xs', contents: btns });
  }
  return { type: 'bubble',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      dvTxt_('Order ' + no + ' มีกี่ลัง', { weight: 'bold', size: 'md' }),
      dvTxt_('เกิน 10 ลัง พิมพ์ "พี่อั้ม กล่อง ' + no + ' จำนวน"', { size: 'xs', color: '#888888' })
    ] },
    footer: { type: 'box', layout: 'vertical', spacing: 'xs', contents: rows } };
}

/** รายชื่อขนส่งให้เลือก: จากแท็บ Carriers ก่อน ถ้าว่างใช้ขนส่งที่เคยใช้ในแท็บ Orders */
function dvCarrierChoices_() {
  var seen = {}, out = [];
  var add = function (n) { n = String(n || '').trim(); var k = dvNormName_(n); if (n && k && !seen[k] && !dvIsParcelCarrier_(n)) { seen[k] = true; out.push(n); } };
  var orders = dvRows_('Orders');
  for (var i = orders.length - 1; i >= 0 && out.length < 8; i--) add(orders[i].obj['ชื่อขนส่ง']);
  dvRows_('Carriers').forEach(function (r) { if (out.length < 8) add(r.obj['ชื่อขนส่ง']); });
  return out;
}

function dvCarrierPickBubble_(o) {
  var no = o['เลขออเดอร์'], list = dvCarrierChoices_();
  var token = Utilities.getUuid().substring(0, 8);
  CacheService.getScriptCache().put('dvc_' + token, JSON.stringify(list), 3600);
  var btns = list.map(function (n, i) { return dvBtn_(n, dvPb_('carn', no, token + ':' + i), 'secondary', 'Order ' + no + ' ขนส่ง ' + n); });
  var body = [
    dvTxt_('Order ' + no + ' ส่งขนส่งไหน', { weight: 'bold', size: 'md' }),
    dvTxt_('ไม่มีในรายการ พิมพ์ "พี่อั้ม ขนส่ง ' + no + ' ชื่อขนส่ง"', { size: 'xs', color: '#888888' })
  ];
  var bubble = { type: 'bubble', body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: body } };
  if (btns.length) bubble.footer = { type: 'box', layout: 'vertical', spacing: 'xs', contents: btns };
  return bubble;
}

/** ผลของการกดปุ่ม แยกออกมาให้ทดสอบได้: คืน { update, text, card, extra } */
/** การ์ดยืนยันยกเลิกออเดอร์ */
function dvCancelConfirmBubble_(o) {
  return { type: 'bubble',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [
      dvTxt_('ยืนยันยกเลิก Order ' + o['เลขออเดอร์'], { weight: 'bold', size: 'md' }),
      dvTxt_(o['ชื่อลูกค้า']),
      dvTxt_('รายการนี้จะถูกปิด รูปที่ถ่ายไว้ไม่ถูกนับ ต้องถ่ายรูป label ใหม่เพื่อสร้างรายการใหม่', { color: '#555555' })
    ] },
    footer: { type: 'box', layout: 'vertical', contents: [dvBtn_('ยืนยันยกเลิก', dvPb_('cancelok', o['เลขออเดอร์']), 'primary', 'ยืนยันยกเลิก Order ' + o['เลขออเดอร์'])] } };
}

/** การ์ดยืนยันงานหลายออเดอร์ (v1.3) act: sentm = ปิดงานส่งแล้ว, bookm = บุ๊กรถแล้ว */
function dvMultiConfirmBubble_(act, nos) {
  var sent = act === 'sentm', title = sent ? 'ยืนยันปิดงานว่าส่งแล้ว' : 'ยืนยันว่าบุ๊กรถแล้ว';
  var lines = nos.map(function (no) { var r = dvFindOrder_(no); return dvTxt_(r ? dvLine_(r.obj) : no); });
  return { type: 'bubble',
    body: { type: 'box', layout: 'vertical', spacing: 'sm', contents: [dvTxt_(title + ' ' + nos.length + ' ออเดอร์', { weight: 'bold', size: 'md' })].concat(lines) },
    footer: { type: 'box', layout: 'vertical', contents: [dvBtn_(sent ? 'ยืนยันส่งแล้ว' : 'ยืนยันบุ๊กรถแล้ว', dvPb_(act, '', nos.join(',')), 'primary', title + ' ' + nos.join(', '))] } };
}

function dvPostbackPlan_(act, o, arg, name, nowStr) {
  var st = o['สถานะงาน'], no = o['เลขออเดอร์'];
  if (st === DV.ST.CANCEL) return { text: 'Order ' + no + ' ถูกยกเลิกไปแล้วครับ ถ่ายรูป label ใหม่เพื่อสร้างรายการใหม่' };
  if (st === DV.ST.SENT) return { text: 'Order ' + no + ' ปิดงานไปแล้วเมื่อ ' + (o['เวลาส่ง'] || '-') + ' ถ้าไม่ถูก พิมพ์ "พี่อั้ม ยกเลิกส่ง ' + no + '"' };
  if (act === 'sent') return { update: { 'สถานะงาน': DV.ST.SENT, 'เวลาส่ง': nowStr, 'คนบุ๊กรถ': o['คนบุ๊กรถ'] || name, 'หมายเหตุ': 'กดจัดส่งแล้วโดย ' + name }, text: 'ปิดงาน Order ' + no + ' ' + o['ชื่อลูกค้า'] + ' โดย ' + name + '\nมี waybill ส่งรูปเข้ากลุ่มได้ครับ พี่อั้มจะแนบให้' };
  if (act === 'boxn') {
    var n = Number(arg);
    if (!(n > 0)) return { text: 'จำนวนลังไม่ถูกต้องครับ' };
    var upd = { 'จำนวนกล่อง': n, 'หมายเหตุ': 'แก้จำนวนลังโดย ' + name };
    var miss = dvMissingBoxes_(o['กล่องที่ถ่ายแล้ว'], n);
    if (st === DV.ST.PACKING && !miss.length) { upd['สถานะงาน'] = DV.ST.WAIT_BOOK; upd['เวลาแพ็คเสร็จ'] = nowStr; }
    if (st === DV.ST.WAIT_BOOK && miss.length && dvBoxList_(o['กล่องที่ถ่ายแล้ว']).length) upd['สถานะงาน'] = DV.ST.PACKING;
    return { update: upd, card: true, note: miss.length && dvBoxList_(o['กล่องที่ถ่ายแล้ว']).length ? 'ยังไม่เห็นรูปกล่องที่ ' + miss.join(', ') : '' };
  }
  if (act === 'cancelok') return { update: { 'สถานะงาน': DV.ST.CANCEL, 'หมายเหตุ': 'ยกเลิกโดย ' + name + ' ' + nowStr }, text: 'ยกเลิกรายการ Order ' + no + ' แล้ว โดย ' + name + '\nถ่ายรูป label ทุกกล่องส่งเข้ากลุ่มอีกครั้งเพื่อสร้างรายการใหม่' };
  return null;
}

/** จุดเชื่อมจาก Code.gs เมื่อมีคนกดปุ่มบนการ์ด คืนรายการข้อความตอบ หรือ null ถ้าไม่ใช่ปุ่มของงานจัดส่ง */
function deliveryPostback_(ev, grp, name) {
  var p = dvParsePb_(ev.postback && ev.postback.data);
  if (!p) return null;
  if (!dvReady_() || grp.id !== PROP.getProperty('DELIVERY_GROUP_ID')) return [text_('ปุ่มนี้ใช้ได้ในกลุ่มคลังเท่านั้นครับ')];
  if (p.act === 'list') return dvOpenMessages_();
  if (p.act === 'sentm' || p.act === 'bookm') {
    var openNos = dvOpenOrders_().map(function (r) { return dvDigits_(r.obj['เลขออเดอร์']); });
    var nosM = dvOrderNos_(p.arg).filter(function (n) { return openNos.indexOf(n) >= 0; });
    if (!nosM.length) return [text_('รายการนี้ถูกปิดไปแล้วครับ')];
    var rm = dvCommand_((p.act === 'sentm' ? 'ส่งแล้ว ' : 'บุ๊กแล้ว ') + nosM.join(' '), name, (ev.source && ev.source.userId) || '');
    return [dvSay_(rm || 'บันทึกไม่สำเร็จครับ')];
  }

  var out = null;
  withLock_(function () {
    var row = dvFindOrder_(p.no, true);
    if (!row) { out = [text_('ไม่พบ Order ' + p.no + ' ครับ')]; return; }
    var o = row.obj, st = o['สถานะงาน'];
    var closed = st === DV.ST.SENT || st === DV.ST.CANCEL;
    if (!closed && p.act === 'edit') { out = [dvFlex_('แก้ไข Order ' + o['เลขออเดอร์'], dvEditBubble_(o))]; return; }
    if (!closed && p.act === 'box') { out = [dvFlex_('เลือกจำนวนลัง Order ' + o['เลขออเดอร์'], dvBoxPickBubble_(o))]; return; }
    if (!closed && p.act === 'car') { out = [dvFlex_('เลือกขนส่ง Order ' + o['เลขออเดอร์'], dvCarrierPickBubble_(o))]; return; }
    if (!closed && p.act === 'cancel') {
      out = [dvFlex_('ยืนยันยกเลิก Order ' + o['เลขออเดอร์'], dvCancelConfirmBubble_(o))];
      return;
    }
    if (!closed && p.act === 'carn') {
      var parts = String(p.arg).split(':'), raw = CacheService.getScriptCache().get('dvc_' + parts[0]);
      var list = raw ? JSON.parse(raw) : null, pick = list ? list[Number(parts[1])] : null;
      if (!pick) { out = [text_('รายการขนส่งหมดอายุแล้วครับ กดปุ่มแก้ไขบนการ์ดอีกครั้ง')]; return; }
      dvUpdate_('Orders', row.index, { 'ชื่อขนส่ง': pick, 'หมายเหตุ': 'แก้ขนส่งโดย ' + name });
      out = [dvCardMessage_(o['เลขออเดอร์'], '', false)];
      return;
    }
    var plan = dvPostbackPlan_(p.act, o, p.arg, name, now_());
    if (!plan) { out = [text_('พี่อั้มไม่รู้จักปุ่มนี้ครับ')]; return; }
    if (plan.update) dvUpdate_('Orders', row.index, plan.update);
    out = [];
    if (plan.text) out.push(dvSay_(plan.text));
    if (plan.card) out.push(dvCardMessage_(o['เลขออเดอร์'], plan.note || '', false));
    if (p.act === 'sent' && plan.update) {
      var left = dvOpenOrders_().length;
      out.push(text_(left ? 'งานค้างเหลือ ' + left + ' ออเดอร์ พิมพ์ "พี่อั้ม ค้างส่ง" เพื่อดูการ์ด' : 'ไม่มีงานค้างแล้วครับ'));
    }
  });
  return (out || []).filter(function (m) { return !!m; });
}

// ====================== AI ตอบคำถามจากชีต ======================
/** เรียกจาก runCommand_ ของ Code.gs เมื่อไม่มีคำสั่งไหนตรง */
function deliveryFallback_(c, grp, name) {
  if (!dvReady_() || grp.id !== PROP.getProperty('DELIVERY_GROUP_ID') || !PROP.getProperty('GEMINI_API_KEY')) return null;
  var open = dvOpenOrders_().slice(-40).map(function (r) { var o = r.obj; return [o['เลขออเดอร์'], o['วันที่'], o['ชื่อลูกค้า'], o['ชื่อขนส่ง'], o['จำนวนกล่อง'], o['สถานะงาน'], o['สถานะ JST'], o['คนบุ๊กรถ']].join(' | '); });
  var today = dvToday_();
  var doneToday = dvRows_('Orders').filter(function (r) { return r.obj['วันที่'] === today && r.obj['สถานะงาน'] === DV.ST.SENT; }).map(function (r) { var o = r.obj; return [o['เลขออเดอร์'], o['ชื่อลูกค้า'], o['ชื่อขนส่ง'], o['จำนวนกล่อง'], o['เวลาส่ง']].join(' | '); });
  var carriers = dvRows_('Carriers').slice(0, 80).map(function (r) { return [r.obj['ชื่อขนส่ง'], r.obj['สาย'], r.obj['เบอร์โทร']].join(' | '); });
  var prompt = [
    'คุณคือพี่อั้ม ผู้ช่วยในกลุ่มไลน์คลังสินค้าของบริษัท ตอบภาษาไทย สั้น กระชับ ไม่ใช้ emoji',
    'ตอบจากข้อมูลด้านล่างเท่านั้น ห้ามเดา ห้ามพูดเรื่องราคาทุน ยอดขาย หรือชื่อผู้ผลิต',
    'ถ้าข้อมูลไม่พอ ให้ขึ้นต้นคำตอบด้วยคำว่า [ไม่มีข้อมูล] แล้วบอกว่าควรถามใคร (งานขายถามแอดมินฝ่ายขาย เรื่องอื่นถามพี่โจ)',
    'วันนี้: ' + today + ' เวลา ' + dvHHMM_(new Date()),
    'ออเดอร์ที่ยังไม่ปิด (เลข | วันที่ | ลูกค้า | ขนส่ง | กล่อง | สถานะงาน | สถานะ JST | คนบุ๊ก):',
    open.join('\n') || '(ไม่มี)',
    'ออเดอร์ที่ส่งแล้ววันนี้ (เลข | ลูกค้า | ขนส่ง | กล่อง | เวลาส่ง):',
    doneToday.join('\n') || '(ไม่มี)',
    'รายชื่อขนส่ง (ชื่อ | สาย | เบอร์โทร):',
    carriers.join('\n') || '(ไม่มี)',
    'คำถามจาก ' + name + ': ' + c
  ].join('\n');
  var ans = dvGemini_([{ text: prompt }], false);
  if (!ans) return null;
  var known = ans.indexOf('[ไม่มีข้อมูล]') < 0;
  ans = dvMask_(ans.replace('[ไม่มีข้อมูล]', '').trim());
  try { dvAppend_('Log', { 'เวลา': now_(), 'คนถาม': name, 'คำถาม': c, 'คำตอบ': ans, 'ตอบได้': known ? 'Y' : 'N' }); } catch (e) {}
  return { text: ans };
}

// ====================== งานตั้งเวลา (เรียกจาก every5min) ======================
function deliveryTick_() {
  if (!dvReady_()) return;
  var now = new Date(), hhmm = dvHHMM_(now), today = dvToday_();
  var dow = Number(Utilities.formatDate(now, CONFIG.TZ, 'u')); // 7 = อาทิตย์

  try { dvImportJst_(); } catch (e) { console.error('jst import: ' + e); }

  if (dow !== 7 && hhmm >= DV.REMIND_AT && hhmm < '13:30' && PROP.getProperty('DV_REMINDED') !== today) {
    PROP.setProperty('DV_REMINDED', today);
    dvRemind_();
  }
  if (dow !== 7 && hhmm >= DV.SUMMARY_AT && hhmm < '18:30' && PROP.getProperty('DV_SUMMARIZED') !== today) {
    PROP.setProperty('DV_SUMMARIZED', today);
    dvDailySummary_();
  }
}

/** ออเดอร์ที่ JST สแกนออกวันนี้แต่ไม่มีรูป ใช้ได้เฉพาะเมื่อไฟล์ JST เป็นของวันนี้ คืน { rows, asOf } */
function dvJstGap_() {
  var asOf = PROP.getProperty('DV_JST_AS_OF') || '', today = dvToday_();
  if (asOf.substring(0, 10) !== today) return { rows: [], asOf: '' };
  var known = {};
  dvRows_('Orders').forEach(function (r) { if (r.obj['สถานะงาน'] !== DV.ST.CANCEL) known[dvDigits_(r.obj['เลขออเดอร์'])] = true; });
  return { rows: dvJstNoPhoto_(dvRows_('JST_Import'), known, today, DV.JST_PACKED), asOf: asOf.substring(11) };
}

/** เตือนรอบเดียว เฉพาะเมื่อเปิดเตือนและมีงานค้าง (ใช้โควตา push 1 ข้อความต่อสมาชิก) */
function dvRemind_() {
  var gid = PROP.getProperty('DELIVERY_GROUP_ID');
  if (!gid || PROP.getProperty('DELIVERY_REMIND') !== 'Y') return;
  var open = dvOpenOrders_().filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.WAIT_BOOK || r.obj['สถานะงาน'] === DV.ST.PACKING; });
  var gap = { rows: [], asOf: '' };
  try { gap = dvJstGap_(); } catch (e) { console.error('jst gap: ' + e); }
  if (!open.length && !gap.rows.length) return;
  var wait = open.filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.WAIT_BOOK; });
  var pack = open.filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.PACKING; });
  var t = 'เตือน ' + DV.REMIND_AT + (open.length ? ' งานที่ยังไม่บุ๊กรถ ' + open.length + ' ออเดอร์' : ' งานจัดส่งที่ต้องตรวจ');
  if (wait.length) t += '\nแพ็คเสร็จ รอบุ๊กรถ\n' + wait.slice(0, 25).map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n');
  if (pack.length) t += '\nถ่ายรูปยังไม่ครบกล่อง\n' + pack.slice(0, 15).map(function (r) { return '- ' + dvLine_(r.obj); }).join('\n');
  if (gap.rows.length) t += '\nJST สแกนออกแล้ว แต่ยังไม่เห็นรูป label ในกลุ่ม (ข้อมูล JST ณ ' + gap.asOf + ' น.)\n' + gap.rows.slice(0, 15).map(function (r) { return '- ' + r.obj['เลขออเดอร์'] + ' ' + r.obj['ชื่อลูกค้า'] + ' ขนส่ง ' + r.obj['ขนส่ง']; }).join('\n') + '\nรบกวนถ่ายรูป label ทุกกล่องส่งเข้ากลุ่ม';
  if (open.length) t += '\nบุ๊กแล้วพิมพ์ "พี่อั้ม บุ๊กแล้ว ทั้งหมด"';
  var msgs = [dvSay_(t)];
  try {
    if (open.length) msgs.push(dvFlex_('งานที่ยังไม่บุ๊กรถ ' + open.length + ' ออเดอร์', { type: 'carousel', contents: open.slice(0, 10).map(function (r) { return dvOrderBubble_(r.obj, '', null); }) }));
  } catch (e) { console.error('remind cards: ' + e); }
  push_(gid, msgs);
}

/** สรุปรายวันให้ทีม AI (เขียนไฟล์ ไม่ใช้โควตา LINE) */
function dvDailySummary_() {
  var today = dvToday_(), all = dvRows_('Orders');
  var todays = all.filter(function (r) { return r.obj['วันที่'] === today && r.obj['สถานะงาน'] !== DV.ST.CANCEL; });
  var open = all.filter(function (r) { return r.obj['สถานะงาน'] && r.obj['สถานะงาน'] !== DV.ST.SENT && r.obj['สถานะงาน'] !== DV.ST.CANCEL; });
  var needJst = all.filter(function (r) { return r.obj['สถานะงาน'] === DV.ST.SENT && r.obj['สถานะ JST'] === DV.JST_PACKED; });
  var gap = { rows: [], asOf: '' };
  try { gap = dvJstGap_(); } catch (e) { console.error('jst gap: ' + e); }
  var boxes = 0;
  todays.forEach(function (r) { boxes += Number(r.obj['จำนวนกล่อง']) || dvBoxList_(r.obj['กล่องที่ถ่ายแล้ว']).length; });
  var row = function (r) { var o = r.obj; return '| ' + [o['เลขออเดอร์'], o['วันที่'], o['ชื่อลูกค้า'], o['ชื่อขนส่ง'], o['จำนวนกล่อง'], o['สถานะงาน'], o['สถานะ JST'], o['คนบุ๊กรถ']].join(' | ') + ' |'; };
  var head = '| เลขออเดอร์ | วันที่ | ลูกค้า | ขนส่ง | กล่อง | สถานะงาน | สถานะ JST | คนบุ๊ก |\n|---|---|---|---|---|---|---|---|\n';
  var txt = '# สรุปงานจัดส่งกลุ่มคลัง (พี่อั้มเขียนทับทุกวัน ' + DV.SUMMARY_AT + ') อัปเดต ' + now_() + '\n\n' +
    '- วันนี้แพ็ค ' + todays.length + ' ออเดอร์ รวม ' + boxes + ' กล่อง\n' +
    '- งานค้าง (ยังไม่ปิด) ' + open.length + ' ออเดอร์\n' +
    '- ส่งแล้วแต่ JST ยังไม่เป็น "' + DV.JST_SENT + '" ' + needJst.length + ' ออเดอร์ (ต้องมีคนกดใน JST)\n' +
    '- ข้อมูล JST ล่าสุดจากไฟล์: ' + (PROP.getProperty('DV_JST_FILE_NAME') || 'ยังไม่มีไฟล์') + '\n\n' +
    '## JST สแกนออกวันนี้แต่ไม่มีรูป label (ข้อมูล JST ณ ' + (gap.asOf || 'ไม่มีไฟล์ของวันนี้') + ')\n\n' + (gap.rows.length ? gap.rows.map(function (r) { return '- ' + r.obj['เลขออเดอร์'] + ' ' + r.obj['ชื่อลูกค้า'] + ' ขนส่ง ' + r.obj['ขนส่ง']; }).join('\n') : 'ไม่มี') + '\n\n' +
    '## งานค้าง\n\n' + (open.length ? head + open.map(row).join('\n') : 'ไม่มี') + '\n\n' +
    '## ต้องกด "' + DV.JST_SENT + '" ใน JST\n\n' + (needJst.length ? head + needJst.slice(-100).map(row).join('\n') : 'ไม่มี') + '\n';
  var inbox = DriveApp.getFolderById(PROP.getProperty('INBOX_ID'));
  getOrCreateText_(inbox, 'DELIVERY_สรุปรายวัน.md', '').setContent(dvMask_(txt));
}

// ====================== อ่านไฟล์ JST จาก JASPER ======================
/**
 * อ่านไฟล์ล่าสุดในโฟลเดอร์ 05_ไฟล์JSTจากJASPER (xlsx, csv หรือ Google Sheet)
 * รุ่นแรกใช้ข้อมูลนี้เพื่อเติมคอลัมน์ "สถานะ JST" ของออเดอร์ที่บอทรู้จัก และเก็บทั้งไฟล์ไว้ในแท็บ JST_Import
 * ยังไม่ใช้สร้างออเดอร์ใหม่ เพราะไฟล์รวมออเดอร์ Marketplace ด้วย
 * หมายเหตุ: ชื่อคอลัมน์ในไฟล์ export ยังไม่ได้ตรวจกับไฟล์จริง ต้องยืนยันด้วยไฟล์ตัวอย่างจาก JASPER
 */
function dvImportJst_() {
  var fid = PROP.getProperty('JST_FOLDER_ID');
  if (!fid) return;
  var it = DriveApp.getFolderById(fid).getFiles(), latest = null;
  while (it.hasNext()) {
    var f = it.next();
    if (f.getName().charAt(0) === '_') continue;
    if (!latest || f.getLastUpdated().getTime() > latest.getLastUpdated().getTime()) latest = f;
  }
  if (!latest) return;
  var stamp = latest.getId() + '|' + latest.getLastUpdated().getTime();
  if (PROP.getProperty('DV_JST_FILE') === stamp) return;

  var table = dvReadTable_(latest);
  PROP.setProperty('DV_JST_FILE', stamp);
  if (!table || table.length < 2) { console.error('jst file empty or unreadable: ' + latest.getName()); return; }
  var cols = dvJstColumns_(table[0]);
  if (cols.order < 0 || cols.status < 0) { console.error('jst columns not found in ' + latest.getName() + ' header=' + table[0].join(',')); PROP.setProperty('DV_JST_FILE_NAME', latest.getName() + ' (อ่านคอลัมน์ไม่ได้)'); return; }

  var loaded = now_(), byOrder = {}, out = [];
  for (var i = 1; i < table.length; i++) {
    var no = dvDigits_(table[i][cols.order]);
    if (!no) continue;
    var st = String(table[i][cols.status] || '').trim();
    if (byOrder[no] !== undefined) continue; // ไฟล์เป็นระดับรายการสินค้า หนึ่งออเดอร์มีหลายแถว
    byOrder[no] = st;
    out.push([no, st, cols.customer >= 0 ? table[i][cols.customer] : '', cols.carrier >= 0 ? table[i][cols.carrier] : '', loaded, cols.shipped >= 0 ? dvDateOnly_(table[i][cols.shipped]) : '']);
  }
  var sh = dvSheet_('JST_Import');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, DV_HEADERS['JST_Import'].length).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, 6).setNumberFormat('@').setValues(out);

  dvRows_('Orders').forEach(function (r) {
    var st2 = byOrder[dvDigits_(r.obj['เลขออเดอร์'])];
    if (st2 && st2 !== r.obj['สถานะ JST']) dvUpdate_('Orders', r.index, { 'สถานะ JST': st2 });
  });
  PROP.setProperty('DV_JST_FILE_NAME', latest.getName() + ' (' + out.length + ' ออเดอร์ โหลด ' + loaded + ')');
  PROP.setProperty('DV_JST_AS_OF', Utilities.formatDate(latest.getLastUpdated(), CONFIG.TZ, 'yyyy-MM-dd HH:mm'));
}

/** หาคอลัมน์จากคำในหัวตาราง */
function dvJstColumns_(header) {
  var find = function (words) {
    for (var w = 0; w < words.length; w++) for (var i = 0; i < header.length; i++) if (String(header[i]).replace(/\s/g, '').indexOf(words[w]) >= 0) return i;
    return -1;
  };
  return {
    order: find(['หมายเลขออเดอร์ภายใน', 'ออเดอร์ภายใน', 'เลขที่ออเดอร์ภายใน', 'InternalOrder', 'Order#']),
    // ไฟล์ AllLiteDetailOrder มี 2 คอลัมน์: สถานะคำสั่งซื้อ และ สถานะขนส่ง (ตัวหลังคือที่ค้าง "รอขนส่งสแกนรับ")
    status: find(['สถานะขนส่ง', 'สถานะออเดอร์', 'สถานะคำสั่งซื้อ', 'สถานะ', 'Status']),
    customer: find(['ชื่อผู้ซื้อ', 'ชื่อผู้รับ', 'ผู้รับ', 'ชื่อลูกค้า']),
    carrier: find(['บริษัทขนส่ง', 'ขนส่ง']),
    shipped: find(['วันที่จัดส่ง'])
  };
}

/** อ่านไฟล์เป็นตาราง 2 มิติ รองรับ Google Sheet, CSV และ Excel */
function dvReadTable_(file) {
  var mime = file.getMimeType(), name = file.getName();
  if (mime === MimeType.GOOGLE_SHEETS) return SpreadsheetApp.openById(file.getId()).getSheets()[0].getDataRange().getDisplayValues();
  if (/\.csv$/i.test(name) || mime === 'text/csv') return Utilities.parseCsv(file.getBlob().getDataAsString('UTF-8').replace(/^﻿/, ''));
  if (/\.xlsx?$/i.test(name)) {
    // แปลง Excel เป็น Google Sheet ชั่วคราวผ่าน Drive API แล้วลบทิ้ง
    var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + file.getId() + '/copy', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: JSON.stringify({ name: '_tmp_jst_' + name, mimeType: 'application/vnd.google-apps.spreadsheet' })
    });
    if (res.getResponseCode() !== 200) { console.error('xlsx convert ' + res.getResponseCode() + ' ' + short_(res.getContentText(), 200)); return null; }
    var id = JSON.parse(res.getContentText()).id;
    try { return SpreadsheetApp.openById(id).getSheets()[0].getDataRange().getDisplayValues(); }
    finally { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) {} }
  }
  return null;
}

/** รันมือเพื่อดึงรายชื่อขนส่งจากชีต Fortis BC เดิมมาใส่แท็บ Carriers (ใส่ id ชีตใน Script Property CARRIER_SOURCE_ID ก่อน) */
function importCarriersFromOldSheet() {
  var id = PROP.getProperty('CARRIER_SOURCE_ID');
  if (!id) throw new Error('ใส่ Script Property CARRIER_SOURCE_ID = id ของชีต Fortis BC ก่อน');
  var vals = SpreadsheetApp.openById(id).getSheets()[0].getDataRange().getDisplayValues();
  var col = -1;
  vals[0].forEach(function (h, i) { if (String(h).indexOf('ชื่อขนส่ง') >= 0) col = i; });
  if (col < 0) throw new Error('ไม่พบคอลัมน์ ชื่อขนส่ง');
  var have = {}, add = [];
  dvRows_('Carriers').forEach(function (r) { have[dvNormName_(r.obj['ชื่อขนส่ง'])] = true; });
  for (var i = 1; i < vals.length; i++) {
    var raw = String(vals[i][col] || '').trim();
    if (!raw || /^(ขนส่ง Express|Lalamove|ส่งหน้าร้าน|รับเองที่คลัง|ยกเลิก)$/i.test(raw)) continue;
    var m = raw.match(/^(สาย\s*\d+)?\s*(.*?)\s*(?:โทร\.?\s*)?([0-9][0-9\-\s]{7,})?$/);
    var nm = (m && m[2] ? m[2] : raw).trim(), key = dvNormName_(nm);
    if (!key || have[key]) continue;
    have[key] = true;
    add.push([nm, m && m[1] ? m[1].replace(/\s+/g, ' ') : '', m && m[3] ? m[3].trim() : '', raw]);
  }
  if (add.length) { var sh = dvSheet_('Carriers'); sh.getRange(sh.getLastRow() + 1, 1, add.length, 4).setValues(add); }
  Logger.log('เพิ่มขนส่ง ' + add.length + ' รายการ');
}
