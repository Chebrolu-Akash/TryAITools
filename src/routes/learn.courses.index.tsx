import { createFileRoute } from "@tanstack/react-router";
import { listingHead } from "@/components/site/LearnPages";
import { courseItem, LearnSectionDirectory } from "@/components/site/LearnSections";
import { fetchContentList } from "@/lib/content/api";
import type { CourseCard } from "@/lib/content/model";

export const Route = createFileRoute("/learn/courses/")({
  loader: async () => ({
    items: ((await fetchContentList({ data: "courses" })).items as CourseCard[]).filter(
      (c) => c.kind === "course",
    ),
  }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    listingHead(
      "/learn/courses",
      "AI Courses for Every Level",
      "Hand-checked AI courses from universities and AI companies, from first prompts to machine learning, LLMs and agents, with level, format, length and price from each provider.",
      loaderData?.items.length ?? 0,
    ),
  component: CoursesPage,
});

function CoursesPage() {
  const { items } = Route.useLoaderData();
  return <LearnSectionDirectory kind="course" items={items.map(courseItem)} />;
}
