// ทดสอบส่วนคำนวณของ Delivery.gs ด้วย Node (ไม่แตะ Google/LINE)  รัน: node pi-um-apps-script/tests/delivery.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const dir = path.join(__dirname, '..');
const ctx = { console, CONFIG: { TZ: 'Asia/Bangkok' } };
vm.createContext(ctx);
// ตรวจ syntax ของทั้งสองไฟล์
new vm.Script(fs.readFileSync(path.join(dir, 'Code.gs'), 'utf8'), { filename: 'Code.gs' });
vm.runInContext(fs.readFileSync(path.join(dir, 'Delivery.gs'), 'utf8'), ctx, { filename: 'Delivery.gs' });
const t = (name, fn) => { fn(); console.log('ok  ' + name); };
const j = (v) => JSON.parse(JSON.stringify(v));

t('เบอร์โทร', () => {
  assert.ok(ctx.dvSamePhone_('081-234-5678', '0812345678'));
  assert.ok(ctx.dvSamePhone_('+66812345678', '081 234 5678'));
  assert.ok(!ctx.dvSamePhone_('0812345678', '0812345679'));
  assert.ok(!ctx.dvSamePhone_('', ''));
  assert.ok(!ctx.dvSamePhone_('5678', '5678'));
  assert.ok(ctx.dvSamePhone_('02-0263954', '020263954'));
});
t('ชื่อร้าน', () => {
  assert.ok(ctx.dvSameName_('ร้าน สยามดนตรี', 'สยามดนตรี (คุณเอ)'.replace(' (คุณเอ)', '')));
  assert.ok(ctx.dvSameName_('บริษัท เอบีซี มิวสิค จำกัด', 'เอบีซีมิวสิค'));
  assert.ok(!ctx.dvSameName_('สยามดนตรี', 'โคราชมิวสิค'));
  assert.ok(!ctx.dvSameName_('', 'โคราชมิวสิค'));
});
t('นับกล่อง', () => {
  assert.deepStrictEqual(j(ctx.dvAddBox_('', 2)), { list: [2], duplicate: false });
  assert.deepStrictEqual(j(ctx.dvAddBox_('2', 1)), { list: [1, 2], duplicate: false });
  assert.strictEqual(ctx.dvAddBox_('1,2', 2).duplicate, true);
  assert.deepStrictEqual(j(ctx.dvAddBox_('1,2', 0).list), [1, 2, 3]);
  assert.deepStrictEqual(j(ctx.dvMissingBoxes_('1,3', 5)), [2, 4, 5]);
  assert.deepStrictEqual(j(ctx.dvMissingBoxes_('1,2,3', 3)), []);
});
t('จับคู่ waybill', () => {
  const orders = [
    { index: 2, obj: { 'เลขออเดอร์': '1256839', 'ชื่อลูกค้า': 'ร้านสยามดนตรี', 'เบอร์ผู้รับ': '0812345678' } },
    { index: 3, obj: { 'เลขออเดอร์': '1256840', 'ชื่อลูกค้า': 'โคราชมิวสิค', 'เบอร์ผู้รับ': '0899999999' } },
    { index: 4, obj: { 'เลขออเดอร์': '1256841', 'ชื่อลูกค้า': 'ร้านสยามดนตรี', 'เบอร์ผู้รับ': '0812345678' } }
  ];
  let m = ctx.dvMatchWaybill_(orders, { phone: '081-2345678', customer: 'อะไรก็ได้' });
  assert.strictEqual(m.rows.length, 2); assert.strictEqual(m.by, 'เบอร์ผู้รับ');
  m = ctx.dvMatchWaybill_(orders, { phone: '', customer: 'โคราช มิวสิค' });
  assert.strictEqual(m.rows.length, 1); assert.strictEqual(m.rows[0].obj['เลขออเดอร์'], '1256840');
  m = ctx.dvMatchWaybill_(orders, { phone: '0800000000', customer: 'ไม่มีร้านนี้' });
  assert.strictEqual(m.rows.length, 0);
});
t('ปิดชื่อ supplier', () => {
  const map = [{ real: 'Alpha Factory', code: 'AF' }, { real: 'เบต้า', code: 'BT' }];
  assert.strictEqual(ctx.dvMaskText_('ของจาก alpha  factory และ เบต้า มาแล้ว', map), 'ของจาก AF และ BT มาแล้ว');
  assert.strictEqual(ctx.dvMaskText_('ไม่มีชื่อ', map), 'ไม่มีชื่อ');
});
t('เลขออเดอร์ในข้อความ', () => {
  assert.deepStrictEqual(j(ctx.dvOrderNos_('1256839 กับ 1256840, 12')), ['1256839', '1256840']);
});
t('หัวตาราง JST', () => {
  // หัวตารางจริงจากไฟล์ AllLiteDetailOrder (ตัดมาเฉพาะช่วงต้น)
  const c = ctx.dvJstColumns_(['หมายเลขออเดอร์ภายใน', 'หมายเลขคำสั่งซื้อออนไลน์', 'หมายเลขคำสั่งซื้อภายนอก', 'สินค้า', 'จำนวน', 'สถานะคำสั่งซื้อ', 'บริษัทขนส่ง', 'เลขพัสดุ', 'สถานะขนส่ง', 'สถานะการจัดส่งแพลตฟอร์ม', 'เวลาสั่งซื้อ', 'เวลาชำระเงิน', 'เวลาที่จําหน่ายล่วงหน้า', 'ร้านค้า\u200b', 'บัญชีผู้ซื้อ', 'ชื่อผู้ซื้อ']);
  assert.deepStrictEqual(j(c), { order: 0, status: 8, customer: 15, carrier: 6, shipped: -1 });
});
t('วันที่จากไฟล์ JST', () => {
  assert.strictEqual(ctx.dvDateOnly_('2026-12-14 15:23:13'), '2026-12-14');
  assert.strictEqual(ctx.dvDateOnly_('14/12/2026 15:23:13'), '2026-12-14');
  assert.strictEqual(ctx.dvDateOnly_('12/14/2026 15:23:13'), '2026-12-14');
  assert.strictEqual(ctx.dvDateOnly_(''), '');
});
t('JST สแกนออกแต่ไม่มีรูป', () => {
  const P = 'รอขนส่งสแกนรับ';
  const rows = [
    { obj: { 'เลขออเดอร์': '1278262', 'สถานะ JST': P, 'ขนส่ง': 'นิ่มซีเส็ง สาย 5', 'วันที่สแกนออก': '2026-12-14' } },
    { obj: { 'เลขออเดอร์': '1278263', 'สถานะ JST': P, 'ขนส่ง': 'Flash Express', 'วันที่สแกนออก': '2026-12-14' } },
    { obj: { 'เลขออเดอร์': '1278264', 'สถานะ JST': P, 'ขนส่ง': 'ยูดีเอ็กเพลส สาย 4', 'วันที่สแกนออก': '2026-12-14' } },
    { obj: { 'เลขออเดอร์': '1278000', 'สถานะ JST': P, 'ขนส่ง': 'นิ่มซีเส็ง สาย 5', 'วันที่สแกนออก': '2026-12-10' } },
    { obj: { 'เลขออเดอร์': '1278265', 'สถานะ JST': 'เตรียมพิมพ์', 'ขนส่ง': 'นิ่มซีเส็ง สาย 5', 'วันที่สแกนออก': '' } }
  ];
  const out = ctx.dvJstNoPhoto_(rows, { '1278264': true }, '2026-12-14', P);
  assert.deepStrictEqual(out.map((r) => r.obj['เลขออเดอร์']), ['1278262']);
});
// ตรวจโครงสร้าง Flex ตามข้อกำหนดหลักของ LINE: ข้อความไม่ว่าง กล่องไม่ว่าง ป้ายปุ่มไม่เกิน 20 ตัว data ไม่เกิน 300
function checkFlex(node, path) {
  path = path || 'root';
  if (Array.isArray(node)) return node.forEach((n, i) => checkFlex(n, path + '[' + i + ']'));
  if (!node || typeof node !== 'object') return;
  if (node.type === 'text') assert.ok(typeof node.text === 'string' && node.text.length > 0, 'ข้อความว่างที่ ' + path);
  if (node.type === 'box') assert.ok(Array.isArray(node.contents) && node.contents.length > 0, 'กล่องว่างที่ ' + path);
  if (node.type === 'button') {
    assert.strictEqual(node.action.type, 'postback');
    assert.ok(node.action.label.length > 0 && node.action.label.length <= 20, 'ป้ายปุ่มยาวเกินที่ ' + path);
    assert.ok(node.action.data.length > 0 && node.action.data.length <= 300);
    assert.ok(ctx.dvParsePb_(node.action.data), 'data ของปุ่มอ่านกลับไม่ได้ที่ ' + path);
  }
  if (node.type === 'carousel') assert.ok(node.contents.length >= 1 && node.contents.length <= 12);
  Object.keys(node).forEach((k) => { if (typeof node[k] === 'object') checkFlex(node[k], path + '.' + k); });
}
const order = (over) => Object.assign({ 'เลขออเดอร์': '1225237', 'ชื่อลูกค้า': 'ร้านสุมาลี มิวสิค แอนด์ สปอร์ต', 'ชื่อขนส่ง': 'ช.รุ่งเรืองขนส่ง ชลบุรี สาย 4 081-344-8214', 'จำนวนกล่อง': '2', 'กล่องที่ถ่ายแล้ว': '1,2', 'สถานะงาน': 'รอบุ๊กรถ', 'คนบุ๊กรถ': '', 'สถานะ JST': '', 'เวลาส่ง': '' }, over || {});
t('ข้อมูลปุ่ม', () => {
  assert.deepStrictEqual(j(ctx.dvParsePb_(ctx.dvPb_('boxn', '1225237', 5))), { act: 'boxn', no: '1225237', arg: '5' });
  assert.deepStrictEqual(j(ctx.dvParsePb_(ctx.dvPb_('list', ''))), { act: 'list', no: '', arg: '' });
  assert.strictEqual(ctx.dvParsePb_('อย่างอื่น'), null);
});
t('การ์ดออเดอร์', () => {
  const b = ctx.dvOrderBubble_(order(), '', null);
  checkFlex(b);
  const labels = JSON.stringify(b.footer);
  ['แก้ไข', 'จัดส่งแล้ว', 'ยกเลิกเพื่อสร้างใหม่'].forEach((l) => assert.ok(labels.includes(l), 'ไม่มีปุ่ม ' + l));
  // ออเดอร์ที่ข้อมูลว่างต้องไม่ทำให้การ์ดพัง
  checkFlex(ctx.dvOrderBubble_(order({ 'ชื่อลูกค้า': '', 'ชื่อขนส่ง': '', 'จำนวนกล่อง': '', 'กล่องที่ถ่ายแล้ว': '' }), 'ไม่เห็นเลขกล่อง', null));
  // ส่งแล้วต้องไม่มีปุ่ม
  assert.strictEqual(ctx.dvOrderBubble_(order({ 'สถานะงาน': 'ส่งแล้ว' }), '', null).footer, undefined);
  // งานค้างแสดงท้ายการ์ด และมีปุ่มดูทั้งหมด
  const many = Array.from({ length: 7 }, (_, i) => ({ obj: order({ 'เลขออเดอร์': '13000' + i, 'สถานะงาน': 'รอบุ๊กรถ' }) }));
  const wb = ctx.dvOrderBubble_(order(), '', many);
  checkFlex(wb);
  const txt = JSON.stringify(wb);
  assert.ok(txt.includes('งานค้างก่อนหน้า 7 ออเดอร์') && txt.includes('และอีก 2 ออเดอร์') && txt.includes('ดูงานค้างทั้งหมด'));
});
t('การ์ดแก้ไขและเลือกจำนวนลัง', () => {
  checkFlex(ctx.dvEditBubble_(order()));
  const bp = ctx.dvBoxPickBubble_(order());
  checkFlex(bp);
  assert.strictEqual(JSON.stringify(bp).match(/"postback"/g).length, 10);
});
t('ผลของการกดปุ่ม', () => {
  const now = '2026-12-15 14:30:00';
  let p = ctx.dvPostbackPlan_('sent', order(), '', 'บุญ', now);
  assert.strictEqual(p.update['สถานะงาน'], 'ส่งแล้ว'); assert.strictEqual(p.update['เวลาส่ง'], now); assert.strictEqual(p.update['คนบุ๊กรถ'], 'บุญ');
  // กดซ้ำบนการ์ดเก่า ต้องไม่แก้อะไร
  p = ctx.dvPostbackPlan_('sent', order({ 'สถานะงาน': 'ส่งแล้ว', 'เวลาส่ง': now }), '', 'โดม', now);
  assert.strictEqual(p.update, undefined); assert.ok(p.text.includes('ปิดงานไปแล้ว'));
  p = ctx.dvPostbackPlan_('cancelok', order({ 'สถานะงาน': 'ส่งแล้ว' }), '', 'โดม', now);
  assert.strictEqual(p.update, undefined);
  p = ctx.dvPostbackPlan_('sent', order({ 'สถานะงาน': 'ยกเลิก' }), '', 'โดม', now);
  assert.strictEqual(p.update, undefined);
  // แก้จำนวนลัง: ครบแล้วเลื่อนเป็นรอบุ๊กรถ
  p = ctx.dvPostbackPlan_('boxn', order({ 'สถานะงาน': 'รอแพ็คครบ', 'จำนวนกล่อง': '5', 'กล่องที่ถ่ายแล้ว': '1,2' }), '2', 'บุญ', now);
  assert.strictEqual(p.update['จำนวนกล่อง'], 2); assert.strictEqual(p.update['สถานะงาน'], 'รอบุ๊กรถ'); assert.strictEqual(p.note, '');
  // แก้จำนวนลังเพิ่ม: กลับเป็นรอแพ็คครบ และบอกกล่องที่ขาด
  p = ctx.dvPostbackPlan_('boxn', order(), '4', 'บุญ', now);
  assert.strictEqual(p.update['สถานะงาน'], 'รอแพ็คครบ'); assert.ok(p.note.includes('3, 4'));
  p = ctx.dvPostbackPlan_('cancelok', order(), '', 'บุญ', now);
  assert.strictEqual(p.update['สถานะงาน'], 'ยกเลิก');
  assert.strictEqual(ctx.dvPostbackPlan_('boxn', order(), '0', 'บุญ', now).update, undefined);
});
console.log('ผ่านทั้งหมด');
