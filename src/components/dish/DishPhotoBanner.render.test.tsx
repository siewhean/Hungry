import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import React, { act } from "react";

import { cleanup, render } from "@/test/render";
import { AppText } from "@/components/ui";
import { DishPhotoBanner } from "./DishPhotoBanner";

afterEach(() => cleanup());

const PHOTO = "https://example.com/laksa.jpg";

test("the photo fills the card's width, with whatever is drawn over it", async () => {
  const view = await render(
    <DishPhotoBanner uri={PHOTO} onError={() => {}}>
      <AppText>3 photos</AppText>
    </DishPhotoBanner>,
  );
  const image = view.container.querySelector<HTMLElement>(`[data-uri="${PHOTO}"]`);
  assert.ok(image);
  assert.match(image.parentElement?.getAttribute("style") ?? "", /width: 100%/);
  assert.ok(view.findByText("3 photos"));
});

test("a photo that fails to load is reported, so the card can drop it", async () => {
  let failed = 0;
  const view = await render(<DishPhotoBanner uri={PHOTO} onError={() => (failed += 1)} />);
  await act(async () => {
    view.container
      .querySelector<HTMLElement & { __triggerError?: () => void }>(`[data-uri="${PHOTO}"]`)
      ?.__triggerError?.();
  });
  assert.equal(failed, 1);
});
