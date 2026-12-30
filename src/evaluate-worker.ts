import { createRequire, registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parentPort, workerData } from "node:worker_threads";

import type { Evaluation, Job, Outcome } from "./evaluate.ts";

const { files, dir, overrides, reload, serialize } = workerData as Job;

if (reload) {
  // The parser Next.js uses, so that precedence and $VAR expansion are the same.
  const next = createRequire(import.meta.url).resolve("next/package.json");
  const { loadEnvConfig } = createRequire(next)("@next/env");
  loadEnvConfig(dir, true, { info: () => {}, error: console.error });
}
// The exports can end up in the browser. In a client bundle process.env.SECRET is
// undefined, so it must be undefined here too, whatever the files do with it.
for (const key of Object.keys(process.env)) {
  if (!key.startsWith("NEXT_PUBLIC_")) delete process.env[key];
}
Object.assign(process.env, overrides, {
  NODE_ENV: reload ? "development" : "production",
  // publicEnv() is stricter during a build.
  NEXT_PHASE: "phase-production-build",
});

const dependencies = new Set<string>();
registerHooks({
  load: (url, context, nextLoad) => {
    if (url.startsWith("file:") && !url.includes("/node_modules/")) {
      dependencies.add(fileURLToPath(url));
    }
    return nextLoad(url, context);
  },
});

const toCode = (value: unknown, path: string): string => {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value);
  }
  if (value === undefined || typeof value === "number") return String(value);
  if (value instanceof URL) return `new URL(${JSON.stringify(value.href)})`;
  if (value instanceof Date) return `new Date(${value.getTime()})`;
  if (Array.isArray(value)) {
    return `[${value.map((item, i) => toCode(item, `${path}[${i}]`)).join(", ")}]`;
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value).map(
      ([key, item]) => `${JSON.stringify(key)}: ${toCode(item, `${path}.${key}`)}`,
    );
    return `{ ${entries.join(", ")} }`;
  }
  throw new Error(
    `${path} cannot be inlined: only strings, numbers, booleans, URLs, Dates, arrays and plain ` +
      "objects can. Decode it to one of those, or exclude this file from `inline` in withEnv()",
  );
};

const load = async (file: string): Promise<Outcome> => {
  try {
    const exports = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
    if (!serialize) return { code: "" };
    const statements = Object.entries(exports).map(([name, value]) =>
      name === "default"
        ? `export default ${toCode(value, name)};`
        : `export const ${name} = ${toCode(value, name)};`,
    );
    return { code: statements.join("\n") };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
};

const outcomes: Array<Outcome> = [];
for (const file of files) outcomes.push(await load(file));
const evaluation: Evaluation = { outcomes, dependencies: [...dependencies] };
parentPort?.postMessage(evaluation);
