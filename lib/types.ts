export type FaqItem = {
  question: string;
  answer: string;
  category?: string;
};

export type GeminiResult = {
  text: string;
  finishReason: string;
  thoughtsTokenCount?: number;
  candidatesTokenCount?: number;
};
