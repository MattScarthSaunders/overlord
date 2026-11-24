/**
 * Is the person's reply a yes, a no, or something else? Deliberately strict and
 * deterministic: an action runs on a plain yes from the person, never on the
 * model's reading of a vague reply. "Yes, but only twenty" is "other", so the
 * model can re-ask with the change.
 */
export type Answer = "yes" | "no" | "other";

const YES_WORDS =
  "yes|yeah|yea|yep|yup|ya|aye|sure|ok|okay|alright|all right|go on|go ahead|do it|please do|confirm|confirmed|correct|that'?s right|sounds good|absolutely|definitely|of course|send it|ship it|make it so|go for it|crack on|lovely|perfect";
const YES = new RegExp(`^(${YES_WORDS})$`);
const YES_ANY = new RegExp(`\\b(${YES_WORDS})\\b`, "g");
const NO =
  /^(no|nope|nah|no thanks|cancel|stop|don'?t|do not|leave it|forget it|never mind|nevermind|not now|hold off|scrap that|abort)$/;
/** Words that can pad an answer without changing it. */
const FILLER = /\b(please|then|thanks|thank you|cheers|hexi|mate|love|yes|yeah|go ahead|do it|go on|thats|that's|fine|great|ok|okay)\b/g;

export function classifyAnswer(text: string): Answer {
  const t = text
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return "other";
  if (YES.test(t)) return "yes";
  if (NO.test(t)) return "no";
  // "yes please", "yeah go on then", "sure, thanks": a yes with only padding around it.
  const first = t.split(" ")[0]!;
  const rest = t.replace(YES_ANY, "").replace(FILLER, "").replace(/\s+/g, " ").trim();
  if ((YES.test(first) || YES.test(t.split(" ").slice(0, 2).join(" "))) && rest === "") return "yes";
  if (NO.test(first) || /^(no|nope|nah)\b/.test(t)) {
    const restNo = t.replace(/^(no|nope|nah)\b/, "").replace(/\b(thanks|thank you|cheers|please|leave it|don'?t|not now|hexi)\b/g, "").trim();
    if (restNo === "") return "no";
  }
  return "other";
}
