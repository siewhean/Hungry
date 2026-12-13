import { CATALOG_SUGGEST_LIMIT, type CatalogSuggestion } from "@/lib/services/catalog";

/**
 * Suggestions that show the moment a letter is typed, before the server answers.
 *
 * Big search apps (TikTok, Google, Algolia's instant search) never leave the list blank while the
 * next answer is on its way: they keep the answers they already have and narrow them on the phone.
 * The server matches a suggestion when its label starts with the text or has a word that does
 * (catalog_suggest: `ilike 'text%' or ilike '% text%'`), and orders labels that start with the
 * text first. So the answer for "chick" is the answer for "ch" with the non-matching labels taken
 * out, as long as "ch" was not cut off at the limit. In that case no request is needed at all.
 */

export interface RememberedAnswer {
  items: CatalogSuggestion[];
  /** Every match is in `items`: the server returned fewer than the limit, all of them real matches. */
  complete: boolean;
  savedAt: number;
}

export interface RecalledSuggestions {
  items: CatalogSuggestion[];
  /**
   * True when `items` is exactly what the server would answer, so no request is needed. Only
   * when some suggestion matches: with none, the server offers "did you mean" spellings instead.
   */
  complete: boolean;
}

/** Answers older than this are not used: a new catalogue release can rename or remove stalls. */
export const SUGGESTION_MEMORY_MAX_AGE_MS = 12 * 60 * 60_000;
/** Enough for a few days of typing; each entry is at most 8 short suggestions. */
export const SUGGESTION_MEMORY_MAX_ENTRIES = 150;

export function suggestionKey(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** The server's match rule: the label, or a word in it, starts with the text. */
export function suggestionMatches(label: string, text: string): boolean {
  const lower = label.toLowerCase();
  const key = suggestionKey(text);
  return key.length > 0 && (lower.startsWith(key) || lower.includes(` ${key}`));
}

/** What the server's answer for `text` says about longer texts. */
export function rememberAnswer(
  text: string,
  items: readonly CatalogSuggestion[],
  now: number,
): RememberedAnswer {
  return {
    items: [...items],
    // A "did you mean" answer (no label matches the text) says nothing about longer texts.
    complete:
      items.length < CATALOG_SUGGEST_LIMIT &&
      items.every((item) => suggestionMatches(item.label, text)),
    savedAt: now,
  };
}

/**
 * The best suggestions on hand for `text`: the server's own answer for it, else the answer for the
 * longest typed prefix of it, narrowed to labels that still match and re-ordered the server's way.
 */
export function recallSuggestions(
  answers: Readonly<Record<string, RememberedAnswer>>,
  text: string,
  now: number,
): RecalledSuggestions | undefined {
  const key = suggestionKey(text);
  if (key.length < 2) return undefined;
  const fresh = (answer: RememberedAnswer | undefined) =>
    answer && now - answer.savedAt <= SUGGESTION_MEMORY_MAX_AGE_MS ? answer : undefined;
  const exact = fresh(answers[key]);
  if (exact) return { items: exact.items, complete: true };
  for (let length = key.length - 1; length >= 2; length -= 1) {
    const shorter = fresh(answers[key.slice(0, length)]);
    if (!shorter) continue;
    const kept = shorter.items.filter((item) => suggestionMatches(item.label, key));
    // Labels that start with the text come first; otherwise the server's order (kind, weight) holds.
    const ordered = [
      ...kept.filter((item) => item.label.toLowerCase().startsWith(key)),
      ...kept.filter((item) => !item.label.toLowerCase().startsWith(key)),
    ];
    if (ordered.length === 0 && !shorter.complete) continue;
    return { items: ordered, complete: shorter.complete && ordered.length > 0 };
  }
  // Nothing typed like this yet: the popular food types (the "" answer) that match, as a start.
  const popular = fresh(answers[""])?.items.filter((item) => suggestionMatches(item.label, key));
  return popular?.length ? { items: popular, complete: false } : undefined;
}

/** Drops old answers and keeps the newest `max`, so the stored list stays small. */
export function pruneAnswers(
  answers: Readonly<Record<string, RememberedAnswer>>,
  now: number,
  max = SUGGESTION_MEMORY_MAX_ENTRIES,
): Record<string, RememberedAnswer> {
  return Object.fromEntries(
    Object.entries(answers)
      .filter(([, answer]) => now - answer.savedAt <= SUGGESTION_MEMORY_MAX_AGE_MS)
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, max),
  );
}
