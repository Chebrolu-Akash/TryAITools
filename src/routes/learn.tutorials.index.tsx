import { createFileRoute } from "@tanstack/react-router";
import { listingHead } from "@/components/site/LearnPages";
import { LearnSectionDirectory, tutorialItem } from "@/components/site/LearnSections";
import { fetchContentList } from "@/lib/content/api";
import type { TutorialCard } from "@/lib/content/model";

export const Route = createFileRoute("/learn/tutorials/")({
  loader: async () => ({
    items: (await fetchContentList({ data: "tutorials" })).items as TutorialCard[],
  }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    listingHead(
      "/learn/tutorials",
      "AI Tutorials: YouTube Videos, Guides & Hands-on",
      "AI tutorials checked at the source: YouTube videos from 3Blue1Brown, Andrej Karpathy and more, plus written guides and hands-on projects, by topic and level.",
      loaderData?.items.length ?? 0,
    ),
  component: TutorialsPage,
});

function TutorialsPage() {
  const { items } = Route.useLoaderData();
  return <LearnSectionDirectory kind="tutorial" items={items.map(tutorialItem)} />;
}
