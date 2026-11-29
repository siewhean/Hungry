// A small set of catalogue imports stored UTF-8 bytes as Windows-1252 text.
// Only decode runs that form a valid UTF-8 character, leaving ordinary Unicode intact.
const windows1252 = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const continuation = "[\\u0080-\\u00bf" + windows1252 + "]";
const misdecodedCharacter = new RegExp(
  `[\\u00c2-\\u00df]${continuation}|[\\u00e0-\\u00ef]${continuation}{2}|[\\u00f0-\\u00f4]${continuation}{3}`,
  "g",
);

export function repairCatalogueText(value: string): string;
export function repairCatalogueText(value: string | undefined): string | undefined;
export function repairCatalogueText(value: string | undefined) {
  return value?.replace(misdecodedCharacter, (run) => {
    const encoded = Array.from(run, (character) => {
      const extension = windows1252.indexOf(character);
      const byte = extension < 0 ? character.charCodeAt(0) : extension + 0x80;
      return `%${byte.toString(16).padStart(2, "0")}`;
    }).join("");
    try {
      return decodeURIComponent(encoded);
    } catch {
      return run;
    }
  });
}
