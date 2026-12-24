import assert from "node:assert/strict";
import test from "node:test";
import {
  inviteProfileUrl,
  isValidProfileHandle,
  normalizeProfileHandle,
  suggestProfileHandle,
} from "./profileHandle";

test("profile handles normalize case and reject reserved or malformed names", () => {
  assert.equal(normalizeProfileHandle(" @SiewHean "), "siewhean");
  assert.equal(isValidProfileHandle(" @SiewHean "), true);
  assert.equal(isValidProfileHandle("support"), false);
  assert.equal(isValidProfileHandle("ab"), false);
  assert.equal(isValidProfileHandle("a/b"), false);
  assert.equal(suggestProfileHandle(" Émil Ng "), "emil_ng");
  assert.match(inviteProfileUrl("@SiewHean"), /\/i\/siewhean$/);
});
