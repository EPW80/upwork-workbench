// Upwork's ask_user text is written for an assistant: an instruction paragraph
// ("Show the paragraphs below…, then ask "Do you understand?"") followed by
// the text the freelancer must read. Show the text and turn the quoted
// question into the checkbox label.
export function askUserParts(text: string): { paragraphs: string[]; question: string } {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const instruction = paragraphs.findIndex((p) => /\bask\s+["“][^"”]+\?["”]/i.test(p));
  if (instruction === -1 || paragraphs.length === 1) {
    return { paragraphs, question: "I understand." };
  }
  const asked = /\bask\s+["“]([^"”]+\?)["”]/i.exec(paragraphs[instruction])?.[1];
  return {
    paragraphs: paragraphs.filter((_, index) => index !== instruction),
    question: asked ? `${asked} Yes, I understand.` : "I understand.",
  };
}
