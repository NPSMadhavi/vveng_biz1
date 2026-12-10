import fs from "node:fs";
import OpenAI, { toFile } from "openai";
import { Buffer } from "node:buffer";

function resolveApiKey() {
  return (
    process.env.AI_API_KEY ||
    process.env.VEDA_API_KEY ||
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ""
  ).trim();
}

function resolveBaseUrl() {
  const raw = (
    process.env.AI_API_URL ||
    process.env.VEDA_GATEWAY_URL ||
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL ||
    process.env.OPENAI_BASE_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");
  if (!raw) return "";
  return /\/v1$/i.test(raw) ? raw : `${raw}/v1`;
}

function resolveImageModel(): string {
  const model = (process.env.AI_IMAGE_MODEL || "").trim();
  if (!model) {
    throw new Error("AI_IMAGE_MODEL is not configured.");
  }
  return model;
}

function getClient() {
  const apiKey = resolveApiKey();
  const baseURL = resolveBaseUrl();
  if (!baseURL) {
    throw new Error("AI_API_URL (or OPENAI_BASE_URL) is not configured for image client.");
  }
  if (!apiKey) {
    throw new Error("AI_API_KEY (or OPENAI_API_KEY) is not configured for image client.");
  }
  return new OpenAI({ apiKey, baseURL });
}

export async function generateImageBuffer(
  prompt: string,
  size: "1024x1024" | "512x512" | "256x256" = "1024x1024"
): Promise<Buffer> {
  const response = await getClient().images.generate({
    model: resolveImageModel(),
    prompt,
    size,
  });
  const base64 = response.data?.[0]?.b64_json ?? "";
  return Buffer.from(base64, "base64");
}

export async function editImages(
  imageFiles: string[],
  prompt: string,
  outputPath?: string
): Promise<Buffer> {
  const openai = getClient();
  const images = await Promise.all(
    imageFiles.map((file) =>
      toFile(fs.createReadStream(file), file, {
        type: "image/png",
      })
    )
  );

  const response = await openai.images.edit({
    model: resolveImageModel(),
    image: images,
    prompt,
  });

  const imageBase64 = response.data?.[0]?.b64_json ?? "";
  const imageBytes = Buffer.from(imageBase64, "base64");

  if (outputPath) {
    fs.writeFileSync(outputPath, imageBytes);
  }

  return imageBytes;
}
