import { copyFileSync } from "node:fs";
import { resolve } from "node:path";
import dts from "vite-plugin-dts";
import { defineConfig } from "vitest/config";

const isDependency = (id: string) =>
  id.startsWith("@topsort/sdk") ||
  (!id.startsWith(".") && !id.startsWith("/") && !id.includes(":") && !id.startsWith("\0"));

export default defineConfig(({ mode }) => {
  const isIIFE = mode === "iife";

  return {
    root: ".",
    build: {
      // Terser is about 3% smaller than the default minifier on both outputs. Vite also leaves the
      // ES output unminified in lib mode unless a minifier is set explicitly.
      minify: "terser",
      terserOptions: {
        ecma: 2020,
        toplevel: true,
        compress: { passes: 3 },
        // Members whose name starts with `_`: the private fields of our own classes. The IIFE
        // also inlines @topsort/sdk, which has none (checked for 0.6.2 and 0.6.3), so recheck
        // that when the SDK is bumped.
        mangle: { properties: { regex: /^_/ } },
      },
      lib: {
        entry: resolve(__dirname, "src/detector.ts"),
        name: "ts",
        formats: isIIFE ? ["iife"] : ["es", "umd"],
        fileName: (format) =>
          format === "iife" ? "ts.iife.js" : `ts.${format === "es" ? "mjs" : "js"}`,
      },
      emptyOutDir: !isIIFE,
      rollupOptions: {
        external: isIIFE ? [] : isDependency,
      },
    },
    plugins: [
      dts({
        exclude: ["./vite.config.ts", "tests/**/*", "mocks/**/*", "**/*.test.ts", "**/*.test.tsx"],
        afterBuild: () => {
          copyFileSync("src/index.d.ts", "dist/src/index.d.ts");
        },
      }),
    ],
    test: {
      environment: "jsdom",
      environmentOptions: {
        jsdom: {
          url: "http://localhost",
        },
      },
      execArgv: ["--no-experimental-webstorage"],
    },
  };
});
