import type { TutorialType } from "@/lib/content/learn-media";

// Public shapes of the content sections (AI Courses, AI Gadgets, Guest Articles, Blog). Only fields a visitor may see:
// guest-article contributor emails and payment details never leave the database (see reader.ts).

export const CONTENT_SECTIONS = [
  "courses",
  "tutorials",
  "gadgets",
  "guest-articles",
  "blog",
  "agents",
] as const;
export type ContentSection = (typeof CONTENT_SECTIONS)[number];
export const isContentSection = (v: string): v is ContentSection =>
  (CONTENT_SECTIONS as readonly string[]).includes(v);

export type PublicImage = { url: string; alt: string; width: number | null; height: number | null };

type Base = {
  slug: string;
  title: string;
  image: PublicImage | null;
  publishedAt: string;
  updatedAt: string;
};

export type CourseCard = Base & {
  kind: "course" | "book";
  provider: string | null;
  summary: string | null;
  level: "beginner" | "intermediate" | "advanced" | "all";
  format: string | null;
  duration: string | null;
  price: string | null;
  isFree: boolean;
  url: string | null;
  topics: string[];
  featured: boolean;
  /** LEARN_CATEGORIES key, or null when not yet categorised */
  category: string | null;
  subcategory: string | null;
  objectives: string[];
  prerequisites: string[];
  /** how a certificate is offered, as the provider states it; null when none or not stated */
  certificate: string | null;
  /** practical work it includes (exercises, notebooks, projects), as stated */
  handsOn: string | null;
  sources: string[];
  verifiedAt: string | null;
  /** an image on the official source (cover / course page preview); see learn-media.ts */
  imageUrl: string | null;
};
export type TutorialCard = Base & {
  author: string | null;
  summary: string | null;
  difficulty: "beginner" | "intermediate" | "advanced";
  format: string | null;
  duration: string | null;
  url: string | null;
  isAffiliate: boolean;
  isFree: boolean;
  topics: string[];
  featured: boolean;
  /** LEARN_CATEGORIES key, or null when not yet categorised */
  category: string | null;
  subcategory: string | null;
  objectives: string[];
  prerequisites: string[];
  /** how a certificate is offered, as the provider states it; null when none or not stated */
  certificate: string | null;
  /** practical work it includes (exercises, notebooks, projects), as stated */
  handsOn: string | null;
  sources: string[];
  verifiedAt: string | null;
  /** an image on the official source (guide preview, YouTube thumbnail); see learn-media.ts */
  imageUrl: string | null;
  /** video | article | hands-on | lab; null until classified */
  contentType: TutorialType | null;
  /** YouTube video ID when the tutorial is a single YouTube video */
  videoId: string | null;
};
export type GadgetCard = Base & {
  brand: string | null;
  type: string;
  summary: string | null;
  features: string[];
  price: string | null;
  retailer: string | null;
  url: string | null;
  otherRetailers: { name: string; url: string }[];
  featured: boolean;
  /** the maker's own page (never an affiliate link) */
  officialUrl: string | null;
  availability: GadgetAvailability;
  subcategory: string | null;
  /** where it is sold or works, as the maker states it */
  region: string | null;
  capabilities: string[];
  useCases: string[];
  sources: string[];
  verifiedAt: string | null;
  /** the site's own copy of the maker's product image (/gadget-images/<name>.webp, an .avif beside it) */
  imageUrl: string | null;
  /** where that image came from on the maker's site */
  imageSource: string | null;
  /** key specifications as the maker states them */
  specs: { label: string; value: string }[];
};
export type GuestCard = Base & {
  excerpt: string | null;
  topic: string | null;
  contributor: string;
  sponsor: string;
  sponsorLabel: string;
};
export type PostCard = Base & {
  excerpt: string | null;
  author: string | null;
  tags: string[];
  minutes: number;
};

/** An AI Agents directory entry. Every list is plain text taken from the official pages listed in `sources`. */
export type AgentCard = Base & {
  vendor: string | null;
  agentType: AgentType;
  category: AgentCategory;
  subcategory: string | null;
  summary: string | null;
  capabilities: string[];
  useCases: string[];
  audience: string[];
  integrations: string[];
  platforms: string[];
  languages: string[];
  pros: string[];
  limitations: string[];
  pricingModel: AgentPricing;
  price: string | null;
  hasFreePlan: boolean;
  isOpenSource: boolean;
  isNoCode: boolean;
  license: string | null;
  url: string | null;
  docsUrl: string | null;
  pricingUrl: string | null;
  repoUrl: string | null;
  sources: string[];
  verifiedAt: string | null;
  featured: boolean;
};

/** The detail page adds the long text and the page's SEO fields. */
type Detail = {
  body: string;
  indexable: boolean;
  seoTitle: string | null;
  seoDescription: string | null;
  /** Another URL this page is a copy of (guest articles and blog posts), or null for itself. */
  canonical: string | null;
};
export type CourseDetail = CourseCard & Detail;
export type TutorialDetail = TutorialCard & Detail;
export type GadgetDetail = GadgetCard & Detail;
export type GuestDetail = GuestCard & Detail & { sponsorUrl: string | null };
export type PostDetail = PostCard & Detail;
export type AgentDetail = AgentCard & Detail;

export type ContentList = {
  courses: CourseCard[];
  tutorials: TutorialCard[];
  gadgets: GadgetCard[];
  "guest-articles": GuestCard[];
  blog: PostCard[];
  agents: AgentCard[];
};
export type ContentDetail = {
  courses: CourseDetail;
  tutorials: TutorialDetail;
  gadgets: GadgetDetail;
  "guest-articles": GuestDetail;
  blog: PostDetail;
  agents: AgentDetail;
};

/** Gadget categories in sidebar order (migrations/0015 lists the same keys in the table's CHECK constraint). */
export const GADGET_TYPES: Record<string, string> = {
  drones: "AI drones",
  robots: "AI robots",
  "companion-robots": "Companion robots",
  toys: "AI toys",
  "educational-robots": "Learning robots",
  wearables: "AI wearables",
  "smart-glasses": "Smart glasses",
  productivity: "Personal AI devices",
  "smart-speakers": "Smart home",
  "home-robots": "Home robots",
  cameras: "AI cameras",
  pets: "Pet tech",
  "health-fitness": "Health & fitness",
  audio: "AI audio",
  translators: "Translators",
  "ai-pcs": "AI computers",
  automotive: "Automotive",
  creative: "3D printing & creative",
  other: "Emerging hardware",
};
export const GADGET_AVAILABILITY = {
  available: "Available",
  preorder: "Pre-order",
  announced: "Announced",
  limited: "Limited availability",
  concept: "Concept",
  discontinued: "Discontinued",
} as const;
export type GadgetAvailability = keyof typeof GADGET_AVAILABILITY;
/** Learning Hub categories in sidebar order; resources store the key in `category` (migrations/0016). */
export const LEARN_CATEGORIES: Record<string, string> = {
  fundamentals: "AI fundamentals",
  "generative-ai": "Generative AI",
  prompting: "Prompt engineering",
  llms: "LLMs",
  agents: "AI agents",
  automation: "AI automation",
  coding: "AI coding",
  "machine-learning": "Machine learning",
  "deep-learning": "Deep learning",
  nlp: "NLP",
  "computer-vision": "Computer vision",
  "image-generation": "Image generation",
  "video-generation": "Video generation",
  robotics: "Robotics",
  "data-science": "Data science",
  research: "AI research",
  "safety-ethics": "AI safety & ethics",
  business: "AI for business",
};
/** Learning Hub resource kinds and their URL segments (/learn/<segment>/<slug>). */
export type LearnKind = "course" | "book" | "tutorial";
export const LEARN_PATH: Record<LearnKind, string> = {
  course: "/learn/courses",
  book: "/learn/books",
  tutorial: "/learn/tutorials",
};
export const learnPathOf = (kind: LearnKind, slug: string) => `${LEARN_PATH[kind]}/${slug}`;

export const LEVELS: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  all: "All levels",
};

/** Reading time from the Markdown length (about 220 words, ~1,300 characters, a minute), at least 1. */
export const readingMinutes = (chars: number) => Math.max(1, Math.round(chars / 1300));

// ---------------------------------------------------------------- AI Agents directory
export const AGENT_TYPES = {
  dedicated: "Dedicated agent",
  assistant: "Assistant with agent features",
  platform: "Agent building platform",
  workflow: "Workflow automation",
  framework: "Developer framework / SDK",
} as const;
export type AgentType = keyof typeof AGENT_TYPES;
export const AGENT_CATEGORIES = {
  coding: "Coding agents",
  general: "General & browser agents",
  research: "Research agents",
  productivity: "Personal & productivity",
  workflow: "Workflow automation",
  builders: "Agent builder platforms",
  support: "Customer support",
  "sales-marketing": "Sales & marketing",
  frameworks: "Frameworks & SDKs",
} as const;
export type AgentCategory = keyof typeof AGENT_CATEGORIES;
export const AGENT_PRICING = {
  free: "Free",
  freemium: "Free plan + paid",
  "open-source": "Open source",
  paid: "Paid",
  contact: "Contact sales",
} as const;
export type AgentPricing = keyof typeof AGENT_PRICING;
