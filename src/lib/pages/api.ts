// Server function behind the five managed page routes: the published version from Admin > Pages, or null (built-in page).
import { createServerFn } from "@tanstack/react-start";
import { getD1 } from "@/lib/db/env";
import { isManagedPath } from "./model";
import { readPublishedPage } from "./reader";

export const fetchSitePage = createServerFn({ method: "GET" })
  .validator((v: unknown): string => {
    if (typeof v !== "string" || !isManagedPath(v)) throw new Error("Unknown page");
    return v;
  })
  .handler(async ({ data: path }) => ({ page: await readPublishedPage((await getD1()).db, path) }));
