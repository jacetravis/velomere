import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { EncounterAdoption } from "@/components/encounter-adoption";
import { SolacePage } from "@/components/solace-page";
import { useAiRoute } from "@/lib/ai/client";

export const Route = createFileRoute("/solace")({
  validateSearch: (search: Record<string, unknown>): { draft?: string; card?: string } => {
    const draft = typeof search.draft === "string" && /^[a-f0-9]{32}$/.test(search.draft) ? search.draft : "";
    const card = typeof search.card === "string" && /^[a-f0-9]{32}$/.test(search.card) ? search.card : "";
    return {
      ...(draft ? { draft } : {}),
      ...(card ? { card } : {}),
    };
  },
  component: function SolaceRoute() {
    const { draft, card } = Route.useSearch();
    const gate = useAiRoute();
    const navigate = useNavigate();
    useEffect(() => {
      if (gate === "off") void navigate({ to: "/", replace: true });
    }, [gate, navigate]);
    if (gate !== "on") return null;
    if (draft && card) return <EncounterAdoption draftId={draft} cardId={card} />;
    return <SolacePage />;
  },
});
