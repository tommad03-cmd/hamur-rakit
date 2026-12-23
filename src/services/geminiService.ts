import { GoogleGenAI } from "@google/genai";

export interface AgentConfig {
  id: string;
  handle: string;
  name: string;
  role: string;
  category: string;
  color: string;
  systemPrompt: string;
}

export interface ChatAttachment {
  mimeType: string;
  data: string; // base64 tanpa prefix data:image/...
  previewUrl: string;
}

export interface AgentResponseResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  estimatedCostIdr: number;
}

// Kurs & estimasi tarif Gemini 3.5 Flash-Lite (USD ke IDR ~16.200)
const USD_TO_IDR = 16200;
const INPUT_PRICE_PER_M = 0.15;  // $0.15 / 1M token
const OUTPUT_PRICE_PER_M = 0.60; // $0.60 / 1M token

export async function runAgentTurn(params: {
  apiKey: string;
  model?: string;
  agent: AgentConfig;
  userMessage: string;
  conversationContext: string;
  image?: ChatAttachment | null;
}): Promise<AgentResponseResult> {
  const {
    apiKey,
    model = "gemini-3.5-flash-lite",
    agent,
    userMessage,
    conversationContext,
    image,
  } = params;

  if (!apiKey) {
    throw new Error("API Key Gemini belum diatur. Klik ikon gembok 🔒 di sidebar kiri.");
  }

  // Pastikan format ID model selalu huruf kecil dan tanpa spasi
  const cleanModel = model
    .replace(/^models\//, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");

  const ai = new GoogleGenAI({ apiKey });

  const contents: any[] = [];
  if (image) {
    contents.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.data,
      },
    });
  }

  const promptText = [
    conversationContext ? `Konteks diskusi sebelumnya:\n${conversationContext}\n---` : "",
    `Perintah pengguna saat ini:\n${userMessage}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  contents.push({ text: promptText });

  const response = await ai.models.generateContent({
    model: cleanModel || "gemini-3.5-flash-lite",
    contents,
    config: {
      systemInstruction: `Kamu adalah ${agent.name} (@${agent.handle}), spesialis dengan peran: ${agent.role}.\n\nTerapkan framework berikut secara tajam, praktis, dan terstruktur:\n${agent.systemPrompt}\n\nKonteks workspace: HamurRakit (studio kreatif, percetakan Hamur Design, dan pengembangan aplikasi/website). Jawab dalam Bahasa Indonesia yang jelas, ringkas, dan langsung bisa dieksekusi.`,
      temperature: 0.7,
    },
  });

  const usage = response.usageMetadata;
  const inputTokens = usage?.promptTokenCount ?? 0;
  const outputTokens = usage?.candidatesTokenCount ?? 0;
  const cachedTokens = usage?.cachedContentTokenCount ?? 0;

  const costUsd =
    (inputTokens / 1_000_000) * INPUT_PRICE_PER_M +
    (outputTokens / 1_000_000) * OUTPUT_PRICE_PER_M;

  return {
    text: response.text || "(Tidak ada respons dari agen)",
    inputTokens,
    outputTokens,
    cachedTokens,
    estimatedCostIdr: costUsd * USD_TO_IDR,
  };
}