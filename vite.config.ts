import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    typecheck: { include: ["test/**/*.test-d.ts"] },
  },
  fmt: {},
  lint: {
    // The example resolves the workspace package via dist/; the E2E tests build it.
    ignorePatterns: ["dist/**", "examples/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  pack: {
    entry: [
      "src/index.ts",
      "src/server.ts",
      "src/config.ts",
      "src/vite.ts",
      "src/client-boundary.ts",
      // Loaded by path: by the bundler, and as a thread.
      "src/loader.ts",
      "src/evaluate-worker.ts",
    ],
    format: ["esm"],
    unbundle: true,
    // `exports` in package.json is written by hand: ./server needs conditions.
    exports: false,
    dts: true,
    sourcemap: true,
    clean: true,
    deps: { neverBundle: ["effect", "next", "server-only", "vite"] },
  },
});
