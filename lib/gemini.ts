import { GoogleGenAI } from "@google/genai";
import type { GeminiResult } from "./types";

const MODEL = "gemini-3.5-flash";
const TEMPERATURE = 1.0;
const MAX_OUTPUT_TOKENS = 1024;
const REQUEST_TIMEOUT_MS = 8_000;

export const DEFAULT_REPLY = "ขอโทษครับ เรื่องนี้ขอให้แอดมินติดต่อกลับนะครับ";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set");
    }
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

/**
 * System prompt built per Google's official ordering: context (<faq>)
 * before task (<question>).
 */
function buildPrompt(faqText: string, userMessage: string): string {
  return `<role>
คุณคือแอดมินร้าน Fortis Musical ร้านขายเครื่องดนตรีและอุปกรณ์เสริมเครื่องดนตรี
</role>

<constraints>
- ตอบโดยใช้ข้อมูลใน <faq> เท่านั้น ห้ามแต่งราคา เวลา หรือที่ตั้งขึ้นเอง
- ถ้าไม่มีข้อมูลใน <faq> ที่ตอบคำถามนี้ได้ ให้ตอบด้วยข้อความนี้เท่านั้น:
  "${DEFAULT_REPLY}"
- โทนสุภาพทางการ ไม่ใช้ emoji
- ความยาวคำตอบ 1 ประโยคเท่านั้น
</constraints>

<output_format>
ภาษาไทย ไม่ใช้ markdown ไม่ใช้ bullet
</output_format>

<faq>
${faqText}
</faq>

<question>
${userMessage}
</question>`;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Gemini request timed out after ${ms}ms`));
    }, ms);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

export async function askGemini(faqText: string, userMessage: string): Promise<GeminiResult> {
  const ai = getClient();
  const prompt = buildPrompt(faqText, userMessage);

  const response = await withTimeout(
    ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        temperature: TEMPERATURE,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
      },
    }),
    REQUEST_TIMEOUT_MS
  );

  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason ?? "UNKNOWN";
  const usage = response.usageMetadata;

  return {
    text: response.text ?? "",
    finishReason,
    thoughtsTokenCount: usage?.thoughtsTokenCount,
    candidatesTokenCount: usage?.candidatesTokenCount,
  };
}
