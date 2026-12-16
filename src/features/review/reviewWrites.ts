/**
 * Counts reviews written on this device this session. Pages that skip a refresh when the user
 * comes back quickly (the dish page) still read again after a review was written.
 */
let reviewWriteCount = 0;

export function noteReviewWritten(): void {
  reviewWriteCount += 1;
}

export function getReviewWriteCount(): number {
  return reviewWriteCount;
}
