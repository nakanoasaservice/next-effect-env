import { type Config, ConfigProvider, Effect, Result } from "effect";

import { format, inspect } from "./fields.ts";

type Entry = readonly [value: string | undefined, config: Config.Config<any>];

type ClientFields<F> = {
  readonly [K in keyof F]: K extends `NEXT_PUBLIC_${string}`
    ? F[K]
    : `${K & string} must start with NEXT_PUBLIC_`;
};

type ClientValues<F> = {
  readonly [K in keyof F]: F[K] extends readonly [unknown, Config.Config<infer A>] ? A : never;
};

/**
 * Declares public environment variables. Next.js inlines them at build time, so
 * they are constants: this returns plain values and throws if any is invalid.
 *
 * Write `process.env.NEXT_PUBLIC_…` out in full. Next.js only inlines the
 * literal expression.
 *
 * @example
 * ```ts
 * export const env = client({
 *   NEXT_PUBLIC_API_URL: [process.env.NEXT_PUBLIC_API_URL, Config.URL()],
 * });
 * ```
 */
export const client = <const F extends Readonly<Record<string, Entry>>>(
  fields: F & ClientFields<F>,
): ClientValues<F> => {
  const entries = Object.entries<Entry>(fields);
  const values = Object.fromEntries(entries.map(([key, [value]]) => [key, value]));
  const configs = Object.fromEntries(entries.map(([key, [, config]]) => [key, config]));
  const result = Effect.runSync(inspect(configs).parse(ConfigProvider.fromEnvRecord(values)));
  const problems = [...mismatches(values), ...(Result.isFailure(result) ? result.failure : [])];
  if (problems.length > 0)
    throw new Error(format("Invalid public environment variables", problems));
  return Result.getOrThrow(result) as ClientValues<F>;
};

/**
 * Finds keys paired with another variable's value. Only during `next build`:
 * later the real environment may differ from what was inlined.
 */
const mismatches = (values: Record<string, string | undefined>): Array<string> => {
  if (typeof window !== "undefined" || process.env.NEXT_PHASE !== "phase-production-build") {
    return [];
  }
  return Object.entries(values).flatMap(([key, value]) => {
    const actual = process.env[key];
    return actual === undefined || actual === value
      ? []
      : [`${key}: the value passed is not process.env.${key}`];
  });
};
