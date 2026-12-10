import { Router } from "express";
import { openai, resolveConfiguredModel } from "@workspace/integrations-openai-ai-server";
import { masterDb, companiesTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { isVedaGatewayConfigured, publicAiError, vedaChat } from "../../lib/ai-agent-gateway.js";

const router = Router();

function buildSystemPrompt(defaultCurrency?: string) {
  const currencyInstruction = defaultCurrency
    ? `default ${defaultCurrency} if not mentioned in the prompt`
    : `preserve the currency mentioned in the prompt, or omit/leave empty if unknown`;
  return `You are an invoice/quotation data extraction assistant for an ERP system.
The user will describe an invoice or quotation in natural language. Extract structured document data and return ONLY valid JSON with no markdown, no code fences, and no explanations.

Return a JSON object with exactly this structure:
{
  "customerName": "string",
  "customerAddress": "string",
  "customerContact": "string",
  "customerContactEmail": "string",
  "currency": "${defaultCurrency || ""}",
  "paymentTerms": "",
  "notes": "string",
  "discountAmount": 0,
  "items": [
    {
      "description": "string",
      "qty": 1,
      "unitPrice": 0,
      "uom": "",
      "partNumber": ""
    }
  ]
}

Rules:
- currency: 3-letter ISO currency code (${currencyInstruction})
- paymentTerms: preserve stated terms (e.g. "30 Days Net", "14 Days Net", "7 Days Net", "COD", "Advance") or leave "" if not stated
- discountAmount: total document-level discount amount in the invoice currency (0 if no discount mentioned)
- Extract ALL line items with accurate descriptions, quantities and unit prices
- unitPrice is the per-unit price; qty × unitPrice = line total
- notes: any payment instructions, bank details, or general notes mentioned
- Return ONLY valid JSON`;
}

async function generateDocumentFromPrompt(req: any, res: any): Promise<void> {
  if (!req.session?.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { prompt } = req.body as { prompt?: string };
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    res.status(400).json({ error: "prompt is required" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  try {
    let companyCurrency = "";
    const companyId = Number(req.session?.companyId || 0);
    if (companyId) {
      const [co] = await masterDb.select({ country: companiesTable.country }).from(companiesTable).where(eq(companiesTable.id, companyId)).limit(1);
      const c = String(co?.country || "").toLowerCase();
      if (c === "india" || c === "in") companyCurrency = "INR";
      else if (c === "singapore" || c === "sg") companyCurrency = "SGD";
    }
    const systemPrompt = buildSystemPrompt(companyCurrency || undefined);

    if (isVedaGatewayConfigured()) {
      const text = await vedaChat(prompt, { systemPrompt, timeoutMs: 240_000 });
      if (text) res.write(`data: ${JSON.stringify({ content: text })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
      return;
    }

    const model = resolveConfiguredModel();
    if (!model) {
      res.write(`data: ${JSON.stringify({ error: "AI_MODEL is not configured" })}\n\n`);
      res.end();
      return;
    }

    const stream = await openai.chat.completions.create({
      model,
      max_completion_tokens: 4096,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: prompt },
      ],
      stream: true,
    });

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content;
      if (content) {
        res.write(`data: ${JSON.stringify({ content })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    req.log.error({ err }, "AI document generation failed");
    const message = isVedaGatewayConfigured()
      ? publicAiError(err)
      : "AI generation failed. Please try again.";
    res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
    res.end();
  }
}

router.post("/ai/generate-invoice", generateDocumentFromPrompt);
router.post("/ai/generate-quotation", generateDocumentFromPrompt);

export default router;
