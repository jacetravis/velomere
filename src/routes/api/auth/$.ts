import { createFileRoute } from "@tanstack/react-router";
import { createOriginHandoff } from "@/lib/auth/origin-handoff.server";
import { auth, authConfigured } from "@/lib/auth/server";

const handle = authConfigured
  ? createOriginHandoff(auth, process.env.BETTER_AUTH_URL?.trim())
  : (request: Request) => auth.handler(request);

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => handle(request),
      POST: ({ request }) => handle(request),
    },
  },
});
