import { defineConfig } from "tsup";

// Self-contained migration runner for the Docker images (spec M7b §1.3). It resolves
// ../migrations relative to itself, so images copy dist/ and migrations/ side by side.
export default defineConfig({
  entry: { migrate: "src/bin/migrate.ts" },
  format: ["esm"],
  outExtension: () => ({ js: ".mjs" }),
  platform: "node",
  target: "node22",
  noExternal: [/.*/],
  clean: true,
});
