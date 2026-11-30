import { createFileRoute } from "@tanstack/react-router";
import { DeveloperOnly } from "@/components/developer-only";
import { TestBench } from "@/components/velomere-bench";

export const Route = createFileRoute("/deck/bench")({
  component: function BenchRoute() {
    return (
      <DeveloperOnly>
        <TestBench />
      </DeveloperOnly>
    );
  },
});