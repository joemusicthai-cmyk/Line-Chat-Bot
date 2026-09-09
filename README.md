# Line-Chat-Bot
for Chatbot Fortis Office

LINE Bot ที่ตอบคำถามลูกค้าในนาม **"แอดมินร้าน Fortis Musical"** โดยดึงคำตอบจาก FAQ
ใน Google Sheet และประกอบคำตอบด้วย Gemini (`@google/genai`)

## Stack

- Next.js 14 (App Router) + TypeScript, deploy บน Vercel
- Webhook: `POST /api/line-webhook`
- `@line/bot-sdk` — verify signature + reply message
- `@google/genai` — เรียก `gemini-3.5-flash`
- FAQ ดึงจาก Google Sheet (public CSV), cache ใน memory 60 วินาที

## โครงไฟล์

```
app/
  api/line-webhook/route.ts   # รับ webhook, verify signature, orchestrate, reply
lib/
  sheet.ts                    # ดึง + parse CSV FAQ, cache 60s
  gemini.ts                   # เรียก Gemini, system prompt, จัดการ finishReason
  line.ts                     # wrapper รอบ @line/bot-sdk
  types.ts                    # FaqItem, GeminiResult
```

## ติดตั้งและรันเครื่อง

```bash
npm install
cp .env.example .env.local   # แล้วกรอกค่าจริง
npm run dev
```

## Environment Variables

| ตัวแปร | คำอธิบาย |
| --- | --- |
| `LINE_CHANNEL_ACCESS_TOKEN` | จาก LINE Developers Console → Messaging API channel |
| `LINE_CHANNEL_SECRET` | จาก LINE Developers Console → Basic settings |
| `GEMINI_API_KEY` | จาก Google AI Studio |
| `SHEET_CSV_URL` | ลิงก์ CSV จาก Google Sheet → File → Share → Publish to web |

### Sheet Schema (FAQ)

| คอลัมน์ | บังคับ | คำอธิบาย |
| --- | --- | --- |
| `question` | ใช่ | คำถาม/หัวข้อ |
| `answer` | ใช่ | คำตอบที่ถูกต้อง |
| `category` | ไม่ | หมวดหมู่ (สำรองไว้ใช้ในอนาคต) |

## Deploy บน Vercel

1. Push ขึ้น GitHub แล้ว import repo เข้า Vercel
2. ตั้งค่า Environment Variables ทั้ง 4 ตัวด้านบนใน Vercel Project Settings
3. Deploy — `vercel.json` ระบุ `"framework": "nextjs"` ไว้ตายตัว
   เพื่อกัน Vercel ตรวจ framework ผิดพลาด (โฟลเดอร์โปรเจกต์นี้ตั้งชื่อแบบมีเว้นวรรค/ตัวพิมพ์ใหญ่)
4. เอา URL ที่ได้ (เช่น `https://your-app.vercel.app/api/line-webhook`)
   ไปตั้งเป็น Webhook URL ใน LINE Developers Console → Messaging API →
   Webhook settings แล้วกด Verify
