import { createFileRoute } from "@tanstack/react-router";
import { listingHead } from "@/components/site/LearnPages";
import { courseItem, LearnSectionDirectory } from "@/components/site/LearnSections";
import { fetchContentList } from "@/lib/content/api";
import type { CourseCard } from "@/lib/content/model";

export const Route = createFileRoute("/learn/books/")({
  loader: async () => ({
    items: ((await fetchContentList({ data: "courses" })).items as CourseCard[]).filter(
      (c) => c.kind === "book",
    ),
  }),
  staleTime: Infinity,
  head: ({ loaderData }) =>
    listingHead(
      "/learn/books",
      "AI Books Worth Reading",
      "AI books with their real covers: textbooks and practical guides on deep learning, LLMs, NLP and using AI at work, several free online. Author, topic and price for each.",
      loaderData?.items.length ?? 0,
    ),
  component: BooksPage,
});

function BooksPage() {
  const { items } = Route.useLoaderData();
  return <LearnSectionDirectory kind="book" items={items.map(courseItem)} />;
}
