import { createFileRoute } from "@tanstack/react-router";

import { HomePage } from "../components/home/HomePage";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { NoProjectsHero } from "../components/NoProjectsHero";
import { useAllEnvironmentShellsBootstrapped, useProjects } from "../state/entities";
import { useEnvironments } from "../state/environments";

function ChatIndexRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();
  const projects = useProjects();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }
  // A pending environment cannot prove the workspace is empty.
  if (bootstrapped && projects.every((project) => project.archivedAt != null)) {
    return <NoProjectsHero />;
  }
  return <HomePage />;
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});
