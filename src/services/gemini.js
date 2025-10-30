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
