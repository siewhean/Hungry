import assert from "node:assert/strict";
import test from "node:test";
import { photoUrisInRange } from "./photoUrisInRange";

type Row = { id: string; photo?: string | null };
const rows: Row[] = Array.from({ length: 50 }, (_, index) => ({
  id: `r${index}`,
  photo: index % 10 === 3 ? null : index % 10 === 5 ? "  " : `https://img.example/${index}.jpg`,
}));
const getUris = (row: Row) => [row.photo];

test("returns the photos of the rows in range and skips blanks", () => {
  assert.deepEqual(photoUrisInRange(rows, getUris, 2, 4), [
    "https://img.example/2.jpg",
    "https://img.example/4.jpg",
  ]);
});

test("stops at the end of the list and ignores a start below zero", () => {
  assert.deepEqual(photoUrisInRange(rows, getUris, 48, 10), [
    "https://img.example/48.jpg",
    "https://img.example/49.jpg",
  ]);
  assert.deepEqual(photoUrisInRange(rows, getUris, -3, 2), [
    "https://img.example/0.jpg",
    "https://img.example/1.jpg",
  ]);
});

test("takes every photo a row gives, in order", () => {
  assert.deepEqual(
    photoUrisInRange([{ a: "x", b: "y" }], (row) => [row.a, row.b], 0, 1),
    ["x", "y"],
  );
});
