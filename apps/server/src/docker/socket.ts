import { existsSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

export function resolveDockerSocket(env: NodeJS.ProcessEnv = process.env): string {
  if (env.AIO_DOCKER_SOCKET) {
    return env.AIO_DOCKER_SOCKET;
  }
  if (env.DOCKER_HOST?.startsWith("unix://")) {
    return env.DOCKER_HOST.slice("unix://".length);
  }
  const home = os.homedir();
  const candidates = [
    "/var/run/docker.sock",
    join(home, ".docker/run/docker.sock"),
    join(home, ".orbstack/run/docker.sock"),
    join(home, ".colima/default/docker.sock"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? "/var/run/docker.sock";
}
