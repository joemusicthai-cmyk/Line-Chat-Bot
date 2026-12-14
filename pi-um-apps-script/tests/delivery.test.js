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
console.log('ผ่านทั้งหมด');
