import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");
const MIGRATE = "node /app/db/dist/migrate.mjs";

describe.each(["web", "worker"])("Railway config for %s", (app) => {
  const config = JSON.parse(read(`apps/${app}/railway.json`));
  const dockerfile = read(`apps/${app}/Dockerfile`);

  it("builds its own Dockerfile and migrates before deploying", () => {
    expect(config.build.builder).toBe("DOCKERFILE");
    expect(config.build.dockerfilePath).toBe(`apps/${app}/Dockerfile`);
    expect(config.deploy.preDeployCommand).toEqual([MIGRATE]);
    expect(config.deploy.restartPolicyType).toBe("ON_FAILURE");
    expect(config.deploy.restartPolicyMaxRetries).toBe(10);
  });

  it("rebuilds on its own code, shared packages and the lockfile", () => {
    expect(config.build.watchPatterns).toEqual(
      expect.arrayContaining([`/apps/${app}/**`, "/packages/**", "/pnpm-lock.yaml"]),
    );
  });

  it("ships the migration bundle next to the migrations", () => {
    expect(dockerfile).toContain("/app/packages/db/dist/migrate.mjs ./db/dist/migrate.mjs");
    expect(dockerfile).toContain("/app/packages/db/migrations ./db/migrations");
  });
});

it("only the web service has a healthcheck", () => {
  const web = JSON.parse(read("apps/web/railway.json"));
  const worker = JSON.parse(read("apps/worker/railway.json"));
  expect(web.deploy.healthcheckPath).toBe("/api/health");
  expect(web.deploy.healthcheckTimeout).toBe(120);
  expect(worker.deploy.healthcheckPath).toBeUndefined();
});
