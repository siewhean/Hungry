import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { readRepoFile } from "@/test/sourceContracts";

// Every chip you can tap is `Chip` (or ChipGroup, FilterChipRail) and every small label you cannot
// tap is `Badge`: docs/DESIGN_STANDARDS.md, "Chips and labels". This looks for the way copies were
// made by hand: a fully round box with padding around a few words.

/** Round and padded, but not a chip or a label. Add a file here only for something else. */
const NOT_CHIPS: Record<string, string> = {
  "app/screens/home/ActivityInboxScreen.tsx": "round icon mark",
  "app/screens/home/AddStoryScreen.tsx": "round icon mark",
  "app/screens/onboarding/ManualLocationPickerScreen.tsx": "search field",
  "app/screens/profile/ProfileHomeScreen.tsx": "count dot",
  "components/decide/DecideCardStack.tsx": "swipe cue",
  "components/detail/DetailActionBar.tsx": "action bar",
  "components/foodPortfolio/ActivityBellButton.tsx": "count dot",
  "components/gamification/CredEarnedToast.tsx": "toast",
  "components/map/MapSurface.tsx": "map pin",
  "components/map/MapSurface.web.tsx": "map pin",
  "components/review/ReviewFeedCard.tsx": "round icon mark",
  "components/saved/SpinSavedPill.tsx": "floating button",
  "components/share/ReviewShareCard.tsx": "picture made for sharing, drawn to its own scale",
  "components/social/FeedPostCard.tsx": "follow button",
  "components/social/FollowPillButton.tsx": "follow button",
  "features/paywall/HungryPlusQuickSheet.tsx": "button",
};

const src = path.join(process.cwd(), "src");
const screens = (readdirSync(src, { recursive: true }) as string[])
  .map((file) => file.split(path.sep).join("/"))
  .filter((file) => file.endsWith(".tsx") && !file.includes(".test."))
  .filter((file) => !file.startsWith("components/ui/") && !file.startsWith("test/"));

function handMadePills(file: string): string[] {
  const styles = readRepoFile(`src/${file}`).match(/\{[^{}]*\}/g) ?? [];
  return styles.filter(
    (style) =>
      /borderRadius: (radii\.pill|999)\b/.test(style) && /padding(Horizontal|Left)?:/.test(style),
  );
}

test("no screen draws its own chip or label pill", () => {
  assert.ok(screens.length > 200, "the scan reads the app's source");
  const found = screens.filter((file) => !(file in NOT_CHIPS) && handMadePills(file).length > 0);
  assert.deepEqual(found, [], "use Chip (tappable) or Badge (not tappable) from components/ui");
});

test("a chip's look comes from the shared chip, never from the screen", () => {
  for (const file of screens) {
    const source = readRepoFile(`src/${file}`);
    assert.doesNotMatch(source, /solidSelected|solidTone|SearchFilterPill|StatusChip/, file);
    for (const [style] of source.matchAll(/(?<=<(?:Chip|Badge)\b[^<>]*?style=)\{\{[^{}]*\}\}/g)) {
      assert.doesNotMatch(
        style,
        /backgroundColor|border|padding|[hH]eight|[^x]Width:/,
        `${file}: a chip's style only places it`,
      );
    }
  }
});

test("the shared sizes are the standard: 34pt chip, 24pt label, 44pt touch area", () => {
  const tokens = readRepoFile("src/theme/tokens.ts");
  assert.match(tokens, /touchTarget: 44,/);
  assert.match(tokens, /chip: 34,/);
  assert.match(tokens, /label: 24,/);
  assert.match(readRepoFile("src/components/ui/Chip.tsx"), /minHeight: componentSizes\.chip/);
  assert.match(readRepoFile("src/components/ui/Badge.tsx"), /minHeight: componentSizes\.label/);
});
