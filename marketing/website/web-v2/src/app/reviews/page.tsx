import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Reviews | Hungry",
  description: "Explore diner reviews in Hungry.",
};

export default function ReviewsPage() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center gap-4 px-6 py-16">
      <h1 className="text-4xl font-bold">Reviews</h1>
      <p>Find dishes and read what diners think in the Hungry app.</p>
      <a className="font-semibold underline underline-offset-4" href="hungry://reviews">
        Open Reviews in Hungry
      </a>
      <Link href="/">Visit Hungry</Link>
    </main>
  );
}
