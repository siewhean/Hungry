// iOS Universal Links: lets usehungry.com share links open in the Hungry app.
// appID is the Apple team ID + bundle identifier from the app's app.json.
const APP_IDS = ["94R58J6LA2.app.hungry.mobile", "T6CDNA9H92.com.tohsh17.hungry.perfqa"];
const APP_PATHS = [
  "/dish/*",
  "/stall/*",
  "/venue/*",
  "/post/*",
  "/review/*",
  "/portfolio/*",
  "/user/*",
  "/reviews",
  "/u/*",
  "/i/*",
  "/join/*",
  "/home",
];

export const dynamic = "force-static";

export function GET() {
  return Response.json({
    applinks: {
      details: [{ appIDs: APP_IDS, components: APP_PATHS.map((path) => ({ "/": path })) }],
    },
  });
}
