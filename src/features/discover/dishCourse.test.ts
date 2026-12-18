import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyMealCourse,
  mealCourseScoreAdjustment,
  preferMainMealsForSlot,
} from "@/features/discover/dishCourse";

test("classifyMealCourse separates Singapore snacks/bread/desserts/drinks from main meals", () => {
  assert.equal(
    classifyMealCourse({ dishName: "Homemade Pancake", venueName: "Munchi Pancakes" }),
    "snack_bread",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Floss Bun", venueName: "BreadTalk" }),
    "snack_bread",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Curry Puff", venueName: "Old Chang Kee" }),
    "snack_bread",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Strawberry Shortcake", venueName: "Chateraise" }),
    "dessert",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Golden Bubble Milk Tea", venueName: "KOI Thé" }),
    "drink",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Kaya Butter Toast", venueName: "Ya Kun" }),
    "breakfast_staple",
  );

  // Savoury mains stay main_meal
  assert.equal(
    classifyMealCourse({ dishName: "Black Carrot Cake", venueName: "Bedok Carrot Cake" }),
    "main_meal",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Katong Laksa", venueName: "328 Katong Laksa" }),
    "main_meal",
  );
  assert.equal(
    classifyMealCourse({ dishName: "Hainanese Chicken Rice", venueName: "Tian Tian" }),
    "main_meal",
  );
});

test("preferMainMealsForSlot filters out snacks/desserts/drinks during lunch and dinner when mains exist", () => {
  const pool = [
    { dishId: "snack", dishName: "Peanut Min Jiang Kueh", venueName: "Munchi Pancakes" },
    { dishId: "dessert", dishName: "Matcha Cake", venueName: "Chateraise" },
    { dishId: "drink", dishName: "Oolong Milk Tea", venueName: "LiHO" },
    { dishId: "m1", dishName: "Hainanese Chicken Rice", venueName: "Tian Tian" },
    { dishId: "m2", dishName: "Katong Laksa", venueName: "Janggut Laksa" },
    { dishId: "m3", dishName: "Bak Chor Mee", venueName: "Tai Hwa" },
  ];

  const lunchIds = preferMainMealsForSlot(pool, undefined, "lunch", 3).map((d) => d.dishId);
  assert.deepEqual(lunchIds, ["m1", "m2", "m3"]);

  const dinnerIds = preferMainMealsForSlot(pool, undefined, "dinner", 3).map((d) => d.dishId);
  assert.deepEqual(dinnerIds, ["m1", "m2", "m3"]);

  assert.ok(
    mealCourseScoreAdjustment("main_meal", "dinner") >
      mealCourseScoreAdjustment("snack_bread", "dinner"),
  );
  assert.ok(
    mealCourseScoreAdjustment("breakfast_staple", "breakfast") >
      mealCourseScoreAdjustment("dessert", "breakfast"),
  );
});
