import { createFileRoute } from "@tanstack/react-router";
import { LearnLanding } from "@/components/site/DirectoryLandings";
import { listingHead } from "@/components/site/LearnPages";
import { fetchContentList } from "@/lib/content/api";
import type { CourseCard, TutorialCard } from "@/lib/content/model";

// /learn: the AI Learning Hub. Indexable once any course, book or tutorial is published.
export const Route = createFileRoute("/learn/")({
  loader: async () => {
    const [c, t] = await Promise.all([
      fetchContentList({ data: "courses" }),
      fetchContentList({ data: "tutorials" }),
    ]);
    return { resources: c.items as CourseCard[], tutorials: t.items as TutorialCard[] };
  },
  staleTime: Infinity, // pre-built HTML: never refetch in the browser
  head: ({ loaderData }) =>
    listingHead(
      "/learn",
      "AI Learning Hub: Courses, Books & Tutorials",
      "Learn AI with hand-checked courses, books, docs, videos, projects and certifications, organised by topic from AI fundamentals to robotics, with roadmaps.",
      (loaderData?.resources.length ?? 0) + (loaderData?.tutorials.length ?? 0),
    ),
  component: LearnHubPage,
});

function LearnHubPage() {
  const { resources, tutorials } = Route.useLoaderData();
  const courses = resources.filter((r) => r.kind === "course");
  const books = resources.filter((r) => r.kind === "book");
  return <LearnLanding courses={courses} books={books} tutorials={tutorials} />;
}
