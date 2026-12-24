import { ValidationError } from "@/lib/errors";

export async function readJson(request: Request): Promise<unknown> {
  let raw: string;
  try {
    raw = await request.text();
  } catch {
    throw new ValidationError("Could not read the request body.");
  }
  if (!raw.trim()) {
    throw new ValidationError("Send a JSON request body.");
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new ValidationError("The request body is not valid JSON.");
  }
}
