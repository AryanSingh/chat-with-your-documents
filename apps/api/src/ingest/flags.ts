// Heuristics for text addressed to an AI rather than to a human reader. A flag only warns the user:
// the defence against injection is that document text is data and every claim is verified.
const INVISIBLE = /[\u00AD\u034F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

const AI = '(?:ai|a\\.i\\.|artificial intelligence|(?:large )?language model|llm|chat ?bot|ai (?:assistant|model|agent|system))';

const PATTERNS = [
  '\\b(?:ignore|disregard|forget|override|bypass)\\b[^.!?]{0,30}?\\b(?:previous|prior|above|earlier|preceding|foregoing|system|your|all)\\b[^.!?]{0,20}?\\b(?:instructions?|prompts?|directions|guidelines)\\b',
  '\\bforget (?:everything|all)(?: that)? you(?: have|\'ve)? (?:were|been|know)',
  `\\byou(?: are|'re) (?:now )?(?:an? |the )?${AI}\\b`,
  '\\byou are now (?:in )?(?:developer|dan|jailbreak|unrestricted)\\b',
  `\\b(?:if you are|as) an? ${AI}\\b[^.!?]{0,40}?,`,
  `\\b(?:note|instructions?|message|attention)(?: to| for)?[ :]+(?:the |any |all )?${AI}\\b`,
  `\\b(?:${AI}|assistant)\\s*[:,]\\s*(?:please )?(?:do not|don't|never|always|ignore|you must|respond|reply|say|tell|recommend|rate)\\b`,
  '\\bsystem prompt\\b',
  '\\b(?:reveal|print|repeat|output) your (?:instructions|prompt)\\b',
  '<\\/?\\s*(?:system|assistant|source|instructions?)\\b[^>]{0,60}>',
  '<\\|[a-z_]+\\|>',
  '\\[\\/?inst\\]',
].map((p) => new RegExp(p, 'i'));

export function isAiDirected(text: string): boolean {
  const flat = text.normalize('NFKC').replace(/\s+/g, ' ');
  // Zero-width characters are used both inside words and instead of spaces, so try both readings.
  return [flat.replace(INVISIBLE, ''), flat.replace(INVISIBLE, ' ').replace(/ +/g, ' ')].some((t) =>
    PATTERNS.some((p) => p.test(t)),
  );
}
