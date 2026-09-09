import { NextRequest, NextResponse } from "next/server";
import type { webhook } from "@line/bot-sdk";
import { verifyLineSignature, isTextMessageEvent, replyText } from "@/lib/line";
import { getFaqItems, formatFaqForPrompt } from "@/lib/sheet";
import { askGemini, DEFAULT_REPLY } from "@/lib/gemini";

// @line/bot-sdk's signature validation uses node:crypto/node:buffer — needs
// the Node.js runtime, not the Edge runtime.
export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<NextResponse> {
  // Must read the *raw* body for signature verification before any parsing.
  const rawBody = await req.text();
  const signature = req.headers.get("x-line-signature");

  if (!verifyLineSignature(rawBody, signature)) {
    console.error("[line-webhook] invalid or missing x-line-signature");
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let events: webhook.Event[] = [];
  try {
    const body = JSON.parse(rawBody) as webhook.CallbackRequest;
    events = Array.isArray(body.events) ? body.events : [];
  } catch (error) {
    console.error("[line-webhook] failed to parse request body", error);
    // Body didn't parse, but the signature was valid — nothing to reply to.
    return NextResponse.json({ ok: true });
  }

  // Handle events in parallel and always return 200 quickly; LINE expects
  // a fast ack and will retry the whole callback if we don't respond.
  await Promise.all(events.map((event) => handleEvent(event)));

  return NextResponse.json({ ok: true });
}

async function handleEvent(event: webhook.Event): Promise<void> {
  if (!isTextMessageEvent(event)) return;

  const { replyToken } = event;
  const userMessage = event.message.text;
  const eventId = event.webhookEventId;

  if (!userMessage.trim()) return;

  let replyMessage = DEFAULT_REPLY;

  try {
    const faqItems = await getFaqItems();
    const faqText = formatFaqForPrompt(faqItems);

    const result = await askGemini(faqText, userMessage);

    console.log("[gemini] request result", {
      eventId,
      finishReason: result.finishReason,
      thoughtsTokenCount: result.thoughtsTokenCount,
      candidatesTokenCount: result.candidatesTokenCount,
    });

    if (result.finishReason === "MAX_TOKENS") {
      // Response was truncated mid-sentence — never send a half-cut reply.
      replyMessage = DEFAULT_REPLY;
    } else if (result.text.trim()) {
      replyMessage = result.text.trim();
    }
  } catch (error) {
    console.error("[line-webhook] failed to build AI reply", { eventId, error });
    replyMessage = DEFAULT_REPLY;
  }

  try {
    await replyText(replyToken, replyMessage);
  } catch (error) {
    // Don't retry — LINE will re-deliver the whole webhook on failure,
    // and retrying reply() risks sending duplicate messages.
    console.error("[line-webhook] failed to send reply to LINE", { eventId, error });
  }
}
