import { createFileRoute } from "@tanstack/react-router";
import { KaleidoscopeStage } from "@/components/kaleidoscope-stage";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <KaleidoscopeStage />;
}
