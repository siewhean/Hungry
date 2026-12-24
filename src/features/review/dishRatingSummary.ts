const MIN_RATINGS_FOR_AVERAGE = 3;

export function dishRatingSummary(rating: number | undefined, ratingCount: number) {
  const count = Math.max(0, ratingCount);
  const average =
    count >= MIN_RATINGS_FOR_AVERAGE &&
    typeof rating === "number" &&
    Number.isFinite(rating) &&
    rating > 0
      ? rating
      : undefined;

  return {
    average,
    count,
    label:
      count === 0
        ? undefined
        : average === undefined
          ? `${count} ${count === 1 ? "rating" : "ratings"} so far`
          : `${count} ratings`,
  };
}
