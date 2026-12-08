import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Evalia — AI-Native Learning, Spaced Practice & Exams",
    short_name: "Evalia",
    description:
      "Open-source AI-native platform unifying structured lessons, FSRS spaced practice, CAT diagnostics, and rubric-graded exams.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#fafafa",
    theme_color: "#171717",
    categories: ["education", "productivity"],
    icons: [
      {
        src: "/icons/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Spaced Practice",
        short_name: "Practice",
        description: "Review due FSRS flashcards (works offline)",
        url: "/practice",
      },
      {
        name: "Subjects",
        short_name: "Subjects",
        description: "Open Knowledge Concept Trees",
        url: "/subjects",
      },
      {
        name: "Community Templates",
        short_name: "Templates",
        description: "Browse and import community study packs",
        url: "/templates",
      },
    ],
  };
}
