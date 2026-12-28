import { notFound } from "next/navigation";

import { SharePreview, sharePreviewMetadata } from "@/components/share/SharePreview";
import { getSharedProfile, readShareSource } from "@/lib/share/sharedLinks";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ src?: string | string[]; food?: string | string[] }>;
};

/** "laksa" from ?food=laksa. Anyone can write a link, so only short, plain food names are shown. */
function readFood(value: string | string[] | undefined): string | undefined {
  const food = (Array.isArray(value) ? value[0] : value)?.trim();
  return food && food.length <= 80 && /^[\p{L}\p{M}\d '&()-]+$/u.test(food) ? food : undefined;
}

export async function generateMetadata({ params, searchParams }: PageProps) {
  const { id } = await params;
  const food = readFood((await searchParams).food);
  const profile = await getSharedProfile(id);
  if (!profile) {
    return sharePreviewMetadata(
      "Food Portfolio not found",
      "This profile is private or no longer on Hungry.",
      `/user/${id}/portfolio`,
    );
  }
  return sharePreviewMetadata(
    `${profile.displayName}'s ${food ?? "Food Portfolio"}`,
    `See the dishes ${profile.displayName} ranks best on Hungry.`,
    `/user/${profile.id}/portfolio`,
    profile.avatarUrl,
  );
}

export default async function SharedFoodPortfolioPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const query = await searchParams;
  const food = readFood(query.food);
  const profile = await getSharedProfile(id);
  if (!profile) notFound();

  return (
    <SharePreview
      eyebrow="Food Portfolio on Hungry"
      title={`${profile.displayName}'s ${food ?? "Food Portfolio"}`}
      lead={`Open the app to see the dishes ${profile.displayName} ranks best.`}
      facts={[
        { label: "Dishes reviewed", value: String(profile.dishesReviewed) },
        { label: "Stalls visited", value: String(profile.stallsVisited) },
      ]}
      appPath={`user/${encodeURIComponent(profile.id)}/portfolio${
        food ? `?food=${encodeURIComponent(food)}` : ""
      }`}
      shareSource={readShareSource(query.src)}
    />
  );
}
