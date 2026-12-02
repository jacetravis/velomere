export type TutorialKind = "welcome" | "page" | "advanced";

export type TutorialSlide = {
  title: string;
  body: string;
  demo: string;
  /** One deeper sentence, shown smaller. Never required to use the page. */
  aside?: string;
  /** Hidden when the reader has not enabled AI. */
  requiresAi?: boolean;
};

export type Tutorial = {
  id: string;
  version: number;
  kind: TutorialKind;
  title: string;
  description: string;
  slides: TutorialSlide[];
  /** Another tutorial offered at the end. */
  advancedId?: string;
  /** Hidden entirely when the reader has not enabled AI. */
  requiresAi?: boolean;
};
