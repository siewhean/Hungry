import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import { mapActivityEventToUpdate } from "./activity";

const base = {
  id: "evt-1",
  actorId: "user-2",
  actorName: "Ahmad",
  targetId: "11111111-1111-4111-8111-111111111111",
  createdAt: "2026-10-19T08:00:00.000Z",
};

test("activity events never use raw ids or timestamps as the visible target", () => {
  const like = mapActivityEventToUpdate({ ...base, eventType: "new_like", targetType: "post" });
  assert.equal(like.kind, "like");
  assert.equal(like.postId, base.targetId);
  assert.equal(like.target, "");
  assert.equal(like.unread, true);
});

test("new followers open the follower's profile, not a dead share row", () => {
  const follow = mapActivityEventToUpdate({
    ...base,
    eventType: "new_follower",
    targetType: "profile",
    readAt: "2026-10-19T09:00:00.000Z",
  });
  assert.equal(follow.kind, "follow");
  assert.equal(follow.postId, "");
  assert.equal(follow.actorId, "user-2");
  assert.equal(follow.unread, false);
});

test("reply events point at the comment's post when the service resolved it", () => {
  const reply = mapActivityEventToUpdate({
    ...base,
    eventType: "new_reply",
    targetType: "comment",
    postId: "post-9",
  });
  assert.equal(reply.kind, "comment");
  assert.equal(reply.postId, "post-9");
  assert.equal(reply.text, "replied to your comment");
});

test("inbox formats times and routes follows to UserProfile", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/app/screens/home/ActivityInboxScreen.tsx"),
    "utf8",
  );
  assert.match(source, /\{formatTimeAgo\(update\.time\)\}/);
  assert.match(source, /update\.kind === "follow"\) \{\s*navigation\.navigate\("UserProfile"/);
  assert.doesNotMatch(source, /Open update for \$\{update\.target\}/);
  // Each update row shows who acted.
  assert.match(
    source,
    /<Avatar uri=\{update\.actorAvatarUrl\} name=\{update\.actorName\} size=\{40\} \/>/,
  );
});

test("a top picks row names the food, keeps its words and opens that person's food page", () => {
  const pick = (id: string, foodType?: string) =>
    mapActivityEventToUpdate({
      ...base,
      id,
      eventType: "top_picks",
      targetType: "food_ranking",
      foodType,
    });
  const row = pick("evt-1", "Chicken Rice");
  assert.equal(row.kind, "top_picks");
  assert.equal(row.actorId, "user-2");
  assert.equal(row.actorName, "Ahmad");
  assert.equal(row.foodType, "Chicken Rice");
  assert.equal(row.postId, "", "the food page opens, not a post");
  assert.match(row.text, /chicken rice$/);
  assert.deepEqual(pick("evt-1", "Chicken Rice"), row, "the same row always reads the same");
  const words = new Set(Array.from({ length: 40 }, (_, i) => pick(`evt-${i}`, "Laksa").text));
  assert.deepEqual([...words].sort(), [
    "gave out medals for laksa",
    "picked their best laksa",
    "ranked their top 3 for laksa",
    "shared their top picks for laksa",
  ]);
  const unnamed = pick("evt-1");
  assert.equal(unnamed.text, "shared their top picks");
  assert.equal("foodType" in unnamed, false);
  const inbox = readFileSync(resolve("src/app/screens/home/ActivityInboxScreen.tsx"), "utf8");
  assert.match(
    inbox,
    /update\.kind === "top_picks" && update\.actorId\) \{\s*navigation\.navigate\("FoodRanking", \{\s*userId: update\.actorId,\s*userName: update\.actorName,\s*foodType: update\.foodType,/,
  );
});

test("a top ten row is titled by the board and opens nothing but the Leaderboard", () => {
  const board = mapActivityEventToUpdate({
    ...base,
    actorId: "me",
    actorName: "Me",
    eventType: "board_top_ten",
    targetType: "profile",
  });
  assert.equal(board.kind, "board");
  assert.equal(board.actorName, "This week's board");
  assert.equal(board.text, "You made this week's top ten");
  assert.equal(board.target, "See the Leaderboard");
  assert.equal(board.postId, "", "no post to open");
  const inbox = readFileSync(resolve("src/app/screens/home/ActivityInboxScreen.tsx"), "utf8");
  assert.match(inbox, /update\.kind === "board"\) \{\s*navigation\.navigate\("Leaderboard"\)/);
});
