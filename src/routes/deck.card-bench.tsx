import { createFileRoute } from "@tanstack/react-router";
import { DeveloperOnly } from "@/components/developer-only";
import { CardGeometryBench } from "@/components/card-geometry-bench";

export const Route = createFileRoute("/deck/card-bench")({
  component: function CardBenchRoute() {
    return (
      <DeveloperOnly>
        <CardGeometryBench />
      </DeveloperOnly>
    );
  },
});
