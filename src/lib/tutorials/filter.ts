import type { Tutorial } from "./types";

export function tutorialForReader(tutorial: Tutorial | null, aiEnabled: boolean): Tutorial | null {
  if (!tutorial) return null;
  if (tutorial.requiresAi && !aiEnabled) return null;
  const slides = tutorial.slides.filter((slide) => aiEnabled || !slide.requiresAi);
  if (!slides.length) return null;
  if (slides.length === tutorial.slides.length && !tutorial.requiresAi) return tutorial;
  return { ...tutorial, slides };
}
