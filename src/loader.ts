import { existsSync } from "node:fs";
import { join, matchesGlob, relative } from "node:path";

import { type EnvSource, evaluate } from "./evaluate.ts";

export interface LoaderOptions {
  readonly source: EnvSource;
  /** Absent, not undefined, without `inline`: Turbopack only takes JSON. */
  readonly inline?: string;
}

/** The part of the webpack loader API that Turbopack implements too. */
export interface LoaderContext {
  readonly resourcePath: string;
  readonly rootContext: string;
  /** Missing in Turbopack before Next.js 16. */
  readonly fs?: { readFile(path: string, callback: () => void): void };
  async(): (error: Error | null, code?: string) => void;
  cacheable(flag: boolean): void;
  addDependency(path: string): void;
  addMissingDependency(path: string): void;
  getOptions(): LoaderOptions;
}

/** What `next dev` reads, see `@next/env`. */
const envFiles = [".env.development.local", ".env.local", ".env.development", ".env"];

/** Registered by `withEnv` for the files that declare public variables. */
export default function loader(this: LoaderContext, code: string): void {
  const done = this.async();
  const { source, inline } = this.getOptions();
  if (inline === undefined || !matchesGlob(relative(this.rootContext, this.resourcePath), inline)) {
    return done(null, provideValues(code));
  }
  inlineValues(this, source).then((output) => done(null, output), done);
}

const inlineValues = async (context: LoaderContext, source: EnvSource): Promise<string> => {
  // webpack does not see that the result depends on the environment, and its
  // persistent cache would keep the values of an earlier build.
  context.cacheable(false);
  if (source.external !== undefined) {
    const paths = envFiles.map((name) => join(context.rootContext, name));
    const { fs } = context;
    for (const path of paths) {
      // Without `fs`, Turbopack does not report missing dependencies either.
      if (fs === undefined || existsSync(path)) context.addDependency(path);
      else context.addMissingDependency(path);
    }
    if (fs !== undefined) {
      // Turbopack starts to watch those only when the loader is done, and misses a
      // change until then. It watches what is read through `fs` from now on.
      await Promise.all(
        paths.map((path) => new Promise<void>((resolve) => fs.readFile(path, resolve))),
      );
    }
  }
  const files = [context.resourcePath];
  const { outcomes, dependencies } = await evaluate(files, context.rootContext, source, true);
  for (const path of dependencies) context.addDependency(path);
  const [outcome] = outcomes;
  if (outcome === undefined || "error" in outcome) throw new Error(outcome?.error);
  return outcome.code;
};

/**
 * Lets `publicEnv()` find a variable declared without its value. By default the
 * values are literal `process.env.NEXT_PUBLIC_…` expressions, which Next.js replaces.
 */
export const provideValues = (
  code: string,
  valueOf: (key: string) => string = (key) => `process.env.${key}`,
): string => {
  const keys = [...new Set(code.match(/\bNEXT_PUBLIC_\w+/g))];
  if (keys.length === 0) return code;
  const values = `globalThis[Symbol.for("next-effect-env/public")]`;
  const entries = keys.map((key) => `${key}: ${valueOf(key)}`).join(", ");
  // A directive must stay first, and line numbers must stay the same.
  const [directive = ""] = /^\s*(["'])use client\1;?/.exec(code) ?? [];
  return `${directive}${values} = { ...${values}, ${entries} }; ${code.slice(directive.length)}`;
};
