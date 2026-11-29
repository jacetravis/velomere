export type TutorialKind = "welcome" | "page" | "advanced";

export type TutorialSlide = {
  title: string;
  body: string;
  demo: string;
  /** One deeper sentence, shown smaller. Never required to use the page. */
  aside?: string;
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
};
