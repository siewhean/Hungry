// The food rankings of the in-memory service, with the server's rules (save_food_ranking and the
// other functions in 20261228090000_food_rankings.sql).

import type {
  Bite,
  FoodRankingItemInput,
  FoodRankingStyle,
  FoodRankingStyleValue,
  HungryService,
  RankedDish,
} from "@/lib/services/types";

type Service = HungryService["foodRanking"];

interface MockRanking {
  foodType: string;
  items: FoodRankingItemInput[];
  likes: Set<string>;
}

interface MockRankingPerson {
  rankings: Map<string, MockRanking>;
  styles: FoodRankingStyle[];
  /** `${styleId}:${postId}` to its value. */
  values: Map<string, FoodRankingStyleValue>;
  defaultView: string;
}

const STYLE_CHANGED = "This style was changed on another device. Open it again.";

const keyOf = (foodType: string) => foodType.trim().toLowerCase();

export function createMockFoodRanking(source: {
  viewerId: () => string;
  /** Waits for saved posts to load, then answers everyone's posts as the viewer sees them. */
  posts: () => Promise<Bite[]>;
  isPrivate: (postId: string) => boolean;
  isBlocked: (userId: string) => boolean;
  /** Keeps the older "best of its food" pick on the gold dish. */
  onGoldChanged: (userId: string, foodType: string, postId: string | undefined) => void;
  resolve: <T>(value: T) => Promise<T>;
}): {
  service: Service;
  /** A pick made elsewhere becomes gold; a dish taken out or made private leaves its ranking. */
  putFirst: (userId: string, foodType: string, postId: string) => void;
  remove: (userId: string, postId: string) => void;
} {
  const people = new Map<string, MockRankingPerson>();
  let styleCounter = 0;

  const personOf = (userId: string): MockRankingPerson => {
    const person = people.get(userId) ?? {
      rankings: new Map(),
      styles: [],
      values: new Map(),
      defaultView: "ranking",
    };
    people.set(userId, person);
    return person;
  };

  const write = (userId: string, foodType: string, items: FoodRankingItemInput[]) => {
    const { rankings } = personOf(userId);
    const key = keyOf(foodType);
    const current = rankings.get(key);
    if (items.length === 0) rankings.delete(key);
    else rankings.set(key, { foodType, likes: new Set(), ...current, items });
  };

  /** The dishes this viewer may see, with places counted over those. */
  const visibleDishes = async (userId: string, ranking: MockRanking): Promise<RankedDish[]> => {
    if (source.isBlocked(userId)) return [];
    const posts = new Map((await source.posts()).map((post) => [post.id, post]));
    const { styles, values } = personOf(userId);
    return ranking.items
      .flatMap((item) => {
        const post = posts.get(item.postId);
        if (!post || post.authorId !== userId || source.isPrivate(post.id)) return [];
        return [{ item, post }];
      })
      .map(({ item, post }, index) => ({
        place: index + 1,
        post,
        advice: item.advice,
        tip: item.tip,
        styleValues: styles.flatMap((style) => values.get(`${style.id}:${post.id}`) ?? []),
      }));
  };

  const likesOf = (ranking: MockRanking) => ({
    likeCount: ranking.likes.size,
    viewerHasLiked: ranking.likes.has(source.viewerId()),
  });

  const ownStyle = (styleId: string) => {
    const style = personOf(source.viewerId()).styles.find((option) => option.id === styleId);
    if (!style) throw new Error("Only your own styles can be changed.");
    return style;
  };

  const service: Service = {
    async listFoods(userId) {
      const person = personOf(userId);
      const foods = await Promise.all(
        [...person.rankings.values()].map(async (ranking) => {
          const dishes = await visibleDishes(userId, ranking);
          return {
            foodType: ranking.foodType,
            top: dishes.slice(0, 3).map(({ place, post }) => ({ place, post })),
            dishCount: dishes.length,
            ...likesOf(ranking),
          };
        }),
      );
      return source.resolve({
        foods: foods
          .filter((food) => food.dishCount > 0)
          .sort((a, b) => b.dishCount - a.dishCount || a.foodType.localeCompare(b.foodType)),
        styles: source.isBlocked(userId) ? [] : person.styles.map((style) => ({ ...style })),
        defaultView: person.defaultView,
      });
    },

    async getRanking(userId, foodType) {
      const ranking = personOf(userId).rankings.get(keyOf(foodType));
      if (!ranking) {
        return source.resolve({ foodType, dishes: [], likeCount: 0, viewerHasLiked: false });
      }
      return source.resolve({
        foodType: ranking.foodType,
        dishes: await visibleDishes(userId, ranking),
        ...likesOf(ranking),
      });
    },

    async saveRanking(foodType, items) {
      const viewerId = source.viewerId();
      if (!foodType.trim()) throw new Error("Choose a food to rank.");
      if (items.length > 50) throw new Error("You can rank up to 50 dishes of one food.");
      if (new Set(items.map((item) => item.postId)).size !== items.length) {
        throw new Error("A dish can be in a ranking only once.");
      }
      const mine = (await source.posts()).filter((post) => post.authorId === viewerId);
      for (const item of items) {
        const post = mine.find((candidate) => candidate.id === item.postId);
        if (!post) throw new Error("Only your own live dishes can be ranked.");
        if (source.isPrivate(post.id)) {
          throw new Error("Make this dish public before ranking it.");
        }
        if (keyOf(post.dishName) !== keyOf(foodType)) {
          throw new Error(`Only ${keyOf(foodType)} dishes can go in this ranking.`);
        }
      }
      const { rankings, values } = personOf(viewerId);
      const before = rankings.get(keyOf(foodType))?.items ?? [];
      const top = (list: FoodRankingItemInput[]) =>
        list
          .slice(0, 3)
          .map((item) => item.postId)
          .join();
      const kept = new Set(items.map((item) => item.postId));
      for (const { postId } of before) {
        if (kept.has(postId)) continue;
        for (const key of [...values.keys()]) if (key.endsWith(`:${postId}`)) values.delete(key);
      }
      write(
        viewerId,
        foodType.trim(),
        items.map((item) => ({ ...item, tip: item.tip?.trim() || undefined })),
      );
      source.onGoldChanged(viewerId, foodType.trim(), items[0]?.postId);
      const posted = mine.filter(
        (post) => keyOf(post.dishName) === keyOf(foodType) && !source.isPrivate(post.id),
      ).length;
      return source.resolve({
        announced: items.length >= 3 && posted >= 5 && top(items) !== top(before),
      });
    },

    async setLike(ownerId, foodType, liked) {
      const viewerId = source.viewerId();
      if (ownerId === viewerId) throw new Error("You can't like your own ranking.");
      const ranking = personOf(ownerId).rankings.get(keyOf(foodType));
      if (!ranking || source.isBlocked(ownerId)) throw new Error("This ranking isn't available.");
      if (liked) ranking.likes.add(viewerId);
      else ranking.likes.delete(viewerId);
      return source.resolve({ likeCount: ranking.likes.size, liked });
    },

    async saveStyle({ id, name, method, labels }) {
      const { styles } = personOf(source.viewerId());
      const cleanName = name.trim();
      if (!cleanName) throw new Error("Give your style a name.");
      if (method !== "order" && (labels.length < 1 || labels.length > 5)) {
        throw new Error("Scores and groups need 1 to 5 labels.");
      }
      if (styles.some((style) => style.id !== id && keyOf(style.name) === keyOf(cleanName))) {
        throw new Error("You already have a style with this name.");
      }
      const next = { name: cleanName, method, labels: method === "order" ? [] : [...labels] };
      if (id) {
        const style = ownStyle(id);
        if (style.method !== method) {
          throw new Error("A style keeps the way it works. Make a new style instead.");
        }
        moveValues(style, next.labels);
        Object.assign(style, next);
        return source.resolve({ ...style });
      }
      if (styles.length >= 5) throw new Error("You can have up to 5 styles.");
      const style = { id: `mock-style-${++styleCounter}`, ...next };
      styles.push(style);
      return source.resolve({ ...style });
    },

    async deleteStyle(styleId) {
      const person = personOf(source.viewerId());
      person.styles = person.styles.filter((style) => style.id !== styleId);
      for (const key of [...person.values.keys()]) {
        if (key.startsWith(`${styleId}:`)) person.values.delete(key);
      }
      if (person.defaultView === styleId) person.defaultView = "ranking";
      return source.resolve(undefined);
    },

    async saveStyleValues(styleId, foodType, items, labels) {
      const style = ownStyle(styleId);
      if (labels && JSON.stringify(labels) !== JSON.stringify(style.labels)) {
        throw Object.assign(new Error(STYLE_CHANGED), { code: "22023" });
      }
      const { rankings, values } = personOf(source.viewerId());
      const ranked = (rankings.get(keyOf(foodType))?.items ?? []).map((item) => item.postId);
      if (items.some((item) => !ranked.includes(item.postId))) {
        throw new Error("Add this dish to your ranking first.");
      }
      for (const postId of ranked) values.delete(`${styleId}:${postId}`);
      for (const { postId, ...value } of items) {
        values.set(`${styleId}:${postId}`, { styleId, ...value });
      }
      return source.resolve(undefined);
    },

    async setDefaultView(view) {
      const person = personOf(source.viewerId());
      if (!["ranking", "recommended", "location"].includes(view)) ownStyle(view);
      person.defaultView = view;
      return source.resolve(undefined);
    },
  };

  /** A label's scores and groups follow it when labels are added, moved or taken off. */
  function moveValues(style: FoodRankingStyle, labels: string[]) {
    const { values } = personOf(source.viewerId());
    const from = labels.map((label) =>
      style.labels.findIndex((old) => keyOf(old) === keyOf(label)),
    );
    for (const [key, value] of [...values]) {
      if (value.styleId !== style.id) continue;
      if (value.scores) {
        const scores = from.map((index) => value.scores?.[index] ?? 0);
        if (scores.some((score) => score > 0)) values.set(key, { ...value, scores });
        else values.delete(key);
      } else if (value.group !== undefined) {
        const group = from.indexOf(value.group);
        if (group >= 0) values.set(key, { ...value, group });
        else values.delete(key);
      }
    }
  }

  return {
    service,
    putFirst(userId, foodType, postId) {
      const items = personOf(userId).rankings.get(keyOf(foodType))?.items ?? [];
      const own = items.find((item) => item.postId === postId) ?? { postId };
      write(userId, foodType, [own, ...items.filter((item) => item.postId !== postId)]);
    },
    remove(userId, postId) {
      const { rankings, values } = personOf(userId);
      for (const key of [...values.keys()]) if (key.endsWith(`:${postId}`)) values.delete(key);
      for (const { foodType, items } of [...rankings.values()]) {
        const kept = items.filter((item) => item.postId !== postId);
        if (kept.length === items.length) continue;
        write(userId, foodType, kept);
        source.onGoldChanged(userId, foodType, kept[0]?.postId);
      }
    },
  };
}
