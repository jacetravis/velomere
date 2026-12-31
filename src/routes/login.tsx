import { useEffect, useState } from "react";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { SignInScreen } from "@/components/sign-in-screen";
import { OpeningHold, StartupEmblem } from "@/components/startup-hold";
import { signInSurface } from "@/lib/auth/sign-in-gate";
import { endSignInFlight, useSignInDeparting } from "@/lib/auth/sign-in-flight";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export const Route = createFileRoute("/login")({ component: Login });

function Login() {
  const [mounted, setMounted] = useState(false);
  const { user, isPending } = useCurrentUserState();
  const departing = useSignInDeparting();
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (user) endSignInFlight();
  }, [user]);
  if (!mounted) return <StartupEmblem />;
  const surface = signInSurface({ isPending, hasUser: user !== null, departing });
  if (surface === "hold") return <OpeningHold />;
  if (surface === "app") return <Navigate to="/" />;
  return <SignInScreen />;
}
