export type GetPhotoUris<T> = (item: T) => (string | null | undefined)[];

/** The photo addresses of items[from .. from + count - 1], in order, skipping blanks. */
export function photoUrisInRange<T>(
  items: readonly T[],
  getUris: GetPhotoUris<T>,
  from: number,
  count: number,
): string[] {
  const uris: string[] = [];
  const end = Math.min(items.length, Math.max(0, from) + Math.max(0, count));
  for (let index = Math.max(0, from); index < end; index += 1) {
    for (const uri of getUris(items[index] as T)) {
      const trimmed = uri?.trim();
      if (trimmed) uris.push(trimmed);
    }
  }
  return uris;
}
