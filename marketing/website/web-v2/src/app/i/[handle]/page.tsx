import {
  HandleSharePreview,
  getHandlePreviewMetadata,
  type HandlePageProps,
} from "@/components/share/HandleSharePreview";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: HandlePageProps) {
  return getHandlePreviewMetadata((await params).handle, true);
}

export default async function InvitePage({ params }: HandlePageProps) {
  return <HandleSharePreview handle={(await params).handle} invite />;
}
