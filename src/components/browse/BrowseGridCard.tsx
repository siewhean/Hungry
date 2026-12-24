import type { ComponentProps } from "react";

import { PhotoGridCard } from "@/components/discover/PhotoGridCard";

export type BrowseGridCardProps = ComponentProps<typeof PhotoGridCard>;

/** Shared grid card wrapper built on PhotoGridCard for Browse / QuickBites / Search. */
export function BrowseGridCard(props: BrowseGridCardProps) {
  return <PhotoGridCard {...props} />;
}
