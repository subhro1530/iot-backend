import { GoogleGenerativeAI } from "@google/generative-ai";

const apiKey = process.env.GEMINI_API_KEY;
const modelName = "gemini-2.5-flash";

let genAI, model;
if (apiKey) {
  genAI = new GoogleGenerativeAI(apiKey);
  model = genAI.getGenerativeModel({ model: modelName });
}

export async function summarizeDashboard(snapshot) {
  if (!model) return "Summary unavailable.";
  const prompt = `
You are an IoT food spoilage assistant. Summarize the latest sensor state.
Return 2-3 sentences, concise, friendly, with an actionable tip if needed.
Data JSON:
${JSON.stringify(snapshot)}
`;
  const res = await model.generateContent(prompt);
  return res.response.text().trim();
}

export async function analyzeImageUrl(imageUrl) {
  if (!model) return { isSpoilt: null, summary: "AI unavailable." };
  const prompt = `
Given a food item image at this URL: ${imageUrl}
Classify "spoilt" true/false, and provide a brief reason (max 2 lines).
Return JSON like {"isSpoilt": true/false, "summary": "text"}.
`;
  const res = await model.generateContent(prompt);
  const text = res.response.text();
  try {
    const parsed = JSON.parse(text.replace(/```json|```/g, "").trim());
    return {
      isSpoilt: !!parsed.isSpoilt,
      summary: String(parsed.summary || "").slice(0, 500),
    };
  } catch {
    return { isSpoilt: null, summary: text.slice(0, 500) };
  }
}

export async function summarizeVisionItems(payload) {
  if (!model) return "Detected items recorded.";
  const prompt = `Summarize items added to a smart kitchen shelf in one sentence.
Items JSON: ${JSON.stringify(payload.items).slice(0, 4000)}`;
  const res = await model.generateContent(prompt);
  return res.response.text().trim();
}

export async function agentAnswer({ snapshot, items, question, actions }) {
  if (!model) {
    return {
      answer: "AI unavailable. You have " + items.length + " items.",
      facts: { items_count: items.length },
      actions_taken: [],
    };
  }
  const sys = `
You are a helpful kitchen shelf agent. Use provided JSON facts only. If expiry passed, advise buzzer.
Be concise (<=120 words). If actions include "check_expiry", flag expiring/expired items. If "suggest_recipe", suggest 1 dish.
Return a short natural answer.`;
  const data = { snapshot, items: items.slice(0, 100) };
  const user = `Question: ${question}\nActions: ${JSON.stringify(
    actions || []
  )}\nData: ${JSON.stringify(data).slice(0, 6000)}`;
  const res = await model.generateContent([{ text: sys }, { text: user }]);
  return {
    answer: res.response.text().trim() || "No answer",
    actions_taken: actions || [],
  };
}
