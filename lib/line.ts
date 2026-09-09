import { validateSignature, messagingApi, webhook } from "@line/bot-sdk";

const { MessagingApiClient } = messagingApi;

export type TextMessageEvent = webhook.MessageEvent & {
  message: webhook.TextMessageContent;
  replyToken: string;
};

let client: InstanceType<typeof MessagingApiClient> | null = null;

function getClient(): InstanceType<typeof MessagingApiClient> {
  if (!client) {
    const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!channelAccessToken) {
      throw new Error("LINE_CHANNEL_ACCESS_TOKEN is not set");
    }
    client = new MessagingApiClient({ channelAccessToken });
  }
  return client;
}

/**
 * Verifies the `x-line-signature` header against the raw request body.
 * Must be called with the *raw* (unparsed) body string — LINE signs the
 * exact bytes sent, so parsing/re-serializing the JSON first breaks this.
 */
export function verifyLineSignature(rawBody: string, signature: string | null): boolean {
  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  if (!channelSecret || !signature) return false;

  try {
    return validateSignature(rawBody, channelSecret, signature);
  } catch (error) {
    console.error("[line] signature validation threw", error);
    return false;
  }
}

/** Narrows a webhook event to a text message event with a usable replyToken. */
export function isTextMessageEvent(event: webhook.Event): event is TextMessageEvent {
  return (
    event.type === "message" &&
    event.message.type === "text" &&
    typeof event.replyToken === "string" &&
    event.replyToken.length > 0
  );
}

export async function replyText(replyToken: string, text: string): Promise<void> {
  const c = getClient();
  await c.replyMessage({
    replyToken,
    messages: [{ type: "text", text }],
  });
}
