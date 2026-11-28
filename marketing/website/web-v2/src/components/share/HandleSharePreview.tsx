import { notFound } from "next/navigation";

import { SharePreview, sharePreviewMetadata } from "@/components/share/SharePreview";
import { supabaseFetch } from "@/lib/supabase/server";

interface ProfilePreviewRow {
  handle: string;
  display_name: string | null;
}

export type HandlePageProps = { params: Promise<{ handle: string }> };

export function getHandlePreviewMetadata(handle: string, invite: boolean) {
  return sharePreviewMetadata(
    invite ? "An invite to Hungry" : "Profile on Hungry",
    "Discover Singapore’s hawker dishes with Hungry.",
    `${invite ? "/i" : "/u"}/${encodeURIComponent(handle.toLowerCase())}`,
  );
}

export async function HandleSharePreview({
  handle: value,
  invite,
}: {
  handle: string;
  invite: boolean;
}) {
  const handle = value.toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(handle)) notFound();

  const { data } = await supabaseFetch<ProfilePreviewRow[]>(
    "rest/v1/rpc/find_public_profile_by_handle",
    { method: "POST", body: { p_handle: handle }, cache: "no-store", revalidateSeconds: 0 },
  );
  const profile = data[0];
  if (!profile) notFound();

  const name = profile.display_name || `@${profile.handle}`;
  return (
    <SharePreview
      eyebrow={invite ? "Hungry invite" : "Profile on Hungry"}
      title={invite ? `${name} invited you to Hungry` : name}
      lead={invite ? "Find your next dish and follow your friend on Hungry." : null}
      facts={[{ label: "Handle", value: `@${profile.handle}` }]}
      appPath={`${invite ? "i" : "u"}/${encodeURIComponent(profile.handle)}`}
    />
  );
}
