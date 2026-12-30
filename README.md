# next-effect-env

Environment variables for [Next.js](https://nextjs.org), declared next to the code that uses them and built on [Effect](https://effect.website)'s `Config`.

> Experimental. The API may change before 1.0.

- 📍 **Colocated** — each service declares its own variables. There is no central `env.ts`
- 🚦 **Checked together at boot** — every declaration your runtime can reach is validated before the first request, and every problem is listed
- 🧱 **Server stays on the server** — importing a server declaration from a Client Component fails the build
- 🪶 **No cost in the browser** — public variables are validated during the build and inlined, so the client bundle does not contain Effect
- 🧩 **Just a `Config`** — `yield*` it, compose it, or swap the `ConfigProvider` in tests

```ts
// services/db.ts
import { Config, Context, Effect, Layer } from "effect";
import { serverEnv } from "@nakanoaas/next-effect-env/server";

const env = serverEnv({
  DATABASE_URL: Config.Redacted(),
  DB_POOL: Config.Int().pipe(Config.withDefault(10)),
});

export class Db extends Context.Service<Db, Pool>()("Db") {
  static readonly layer = Layer.effect(
    Db,
    Effect.gen(function* () {
      const { DATABASE_URL, DB_POOL } = yield* env;
      return yield* connect(DATABASE_URL, DB_POOL);
    }),
  );
}
```

```
Invalid environment variables
  - DATABASE_URL: missing
  - MAIL_PORT: Expected a value between 1 and 65535 at ["MAIL_PORT"]
```

## Install

```sh
npm i @nakanoaas/next-effect-env effect
```

Requires Effect 4, Next.js 15.5 or 16, and Node.js 22.18 or later. It also works with [vinext](#vinext).

### AI coding agents

The package includes this README and the example app, so an agent can read the documentation for the installed version. Paste this prompt into your agent:

```text
Add this section to AGENTS.md at the root of this project, or to CLAUDE.md if the project uses that instead:

## Environment variables

Declare environment variables with `@nakanoaas/next-effect-env`, next to the code that uses them. Do not read them from `process.env` (`NODE_ENV` and `NEXT_RUNTIME` are fine), and do not collect them in one file. Before you add or change one, read `node_modules/@nakanoaas/next-effect-env/README.md` and the code in `node_modules/@nakanoaas/next-effect-env/examples/nextjs`. They match the installed version, so follow them over what you remember.
```

## Server variables

Declare them with `serverEnv()`, wherever they are used. Then check all of them when the server starts:

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bootCheck } = await import("@nakanoaas/next-effect-env/server");
    await bootCheck(() => import("./runtime")); // the module that composes your layers
  }
}
```

Importing `./runtime` loads every service it uses, and with them their declarations. `bootCheck` validates those and exits with code 1 if anything is wrong, just after Next.js prints `Ready`. It does not build your layers, so nothing connects to a database. Under `next dev` it only logs.

`next build` does not run `register()`, so building an image needs no server variables, unless a page reads them while it is prerendered.

### Names

A config without a name is read from its key. A config with a name keeps it, so an existing `Config.all({ … })` can become `serverEnv({ … })` as it is:

```ts
serverEnv({
  DATABASE_URL: Config.Redacted(), // DATABASE_URL
  port: Config.Port("MAIL_PORT"), // MAIL_PORT
});
```

### Optional and empty variables

`Config.withDefault(value)` and `Config.option` make a variable optional. An invalid value is still a problem. An empty one, as in `NAME=`, counts as missing.

### Outside the runtime

A variable that only a route handler uses can be declared there. Read it inside the function, so that `next build` does not need it:

```ts
// app/api/health/route.ts
const env = serverEnv({ HEALTH_TOKEN: Config.Redacted() });

export async function GET(request: Request) {
  const { HEALTH_TOKEN } = await Effect.runPromise(env);
  if (request.headers.get("authorization") !== `Bearer ${Redacted.value(HEALTH_TOKEN)}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json({ ok: true });
}
```

If the handler runs an Effect anyway, `yield* env` in it instead.

`./runtime` does not import this file, so pass it to `bootCheck` as well:

```ts
await bootCheck(() => Promise.all([import("./runtime"), import("./app/api/health/route")]));
```

### What `bootCheck` does not see

- A plain `Config` that is not wrapped in `serverEnv()`. It still works, and fails when it is first used.
- Declarations in modules that the callback does not import, directly or indirectly.
- Combinators applied to the result. Write `Config.withDefault` on the field, not on `serverEnv({ … })`.

If your runtime replaces the `ConfigProvider`, pass the same layer: `bootCheck(load, providerLayer)`.

## Public variables

Declare them with `publicEnv()`, in `*.env.ts` files next to the components that use them:

```ts
// app/map/map.env.ts
import { Config } from "effect";
import { publicEnv } from "@nakanoaas/next-effect-env";

export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: Config.URL(),
  NEXT_PUBLIC_MAP_ZOOM: Config.Int().pipe(Config.withDefault(10)),
});
```

Then wrap your Next.js configuration:

```ts
// next.config.ts
import type { NextConfig } from "next";
import { withEnv } from "@nakanoaas/next-effect-env/config";

const nextConfig: NextConfig = {};

export default withEnv(nextConfig, { inline: "**/*.env.ts" });
```

Next.js fixes public variables at build time, so `publicEnv()` returns plain values, not an effect: `env.NEXT_PUBLIC_MAP_URL` is a `URL`. An invalid value fails `next build`, even if only dynamic pages use it. `next dev` picks up changes to your `.env` files.

### `inline`

Files that match `inline` are replaced with their validated values, so the browser downloads neither Effect nor the declarations.

- Their exports must be strings, numbers, booleans, `null`, `undefined`, `URL`s, `Date`s, arrays or plain objects. Anything else, such as an `Option` or a `serverEnv()` declaration, fails the build.
- For an optional variable, use `Config.withDefault(undefined)` instead of `Config.option`.
- They only see `NEXT_PUBLIC_` variables while they are evaluated, so they cannot leak a server variable into the bundle.

Files that do not match are validated in the browser as well. That adds Effect and its Schema module to the client bundle, about 80–90 kB gzipped, unless you already use them there.

### `files`

`withEnv` looks for declarations in `**/*.env.ts`. Set `files` to use another pattern. Node.js loads the files directly, so they cannot use path aliases, JSX, or local imports without a file extension.

### Without `withEnv`

Pair each config with its value:

```ts
export const env = publicEnv({
  NEXT_PUBLIC_MAP_URL: [process.env.NEXT_PUBLIC_MAP_URL, Config.URL()],
});
```

Write `process.env.NEXT_PUBLIC_…` out in full: Next.js only replaces the literal expression. These values are validated when the module is loaded, so a mistake in a variable that only dynamic pages use is not found until someone opens one of them.

## vinext

[vinext](https://github.com/cloudflare/vinext) runs Next.js apps on Vite and ignores what `withEnv` adds to `next.config`. Use the Vite plugin instead, before `vinext()`. It takes the same options:

```ts
// vite.config.ts
import { nextEffectEnv } from "@nakanoaas/next-effect-env/vite";
import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [nextEffectEnv({ inline: "**/*.env.ts" }), vinext()],
});
```

`bootCheck` needs no changes, but it runs later: vinext calls `register()` for the first request, not when the server starts. With `vinext start`, a missing variable stops the server at that point, so send it a request after you deploy. On Cloudflare Workers nothing can exit: every request fails with status 500, and the log lists the problems.

Tested with vinext 1.4 and Vite 8. On Linux, restart `vite dev` after you add a new `.env` file: vinext 1.4.9 does not notice it, with or without this plugin. Changes to existing files are picked up.

## Testing

Provide a `ConfigProvider`, as with any other `Config`:

```ts
const TestEnv = ConfigProvider.layer(
  ConfigProvider.fromEnv({ env: { DATABASE_URL: "postgres://localhost/test" } }),
);

program.pipe(Effect.provide(Db.layer.pipe(Layer.provide(TestEnv))));
```

Outside Next.js, `publicEnv()` reads `process.env`, so set the variables before you import the declaration.

## Secrets

- Problem messages name the variable and what was expected, never the value that was rejected.
- Use `Config.Redacted()` for secrets. It accepts any text. To check the format too, use a schema: `Config.schema(Schema.Redacted(Schema.URL))`.
- A `Redacted` value passed to a Client Component arrives as the string `<redacted>`.

## Notes

- `serverEnv()` works in the Edge Runtime, but Next.js prints a warning about `process.exit`, which only `bootCheck` uses. Next.js has deprecated the Edge Runtime.
- On Next.js 15.5 and 16.0, Turbopack rejects a leaked server declaration without saying which file imported it. Current versions print the import trace.

## Example

[`examples/nextjs`](./examples/nextjs) is a complete app. The E2E tests run it with Turbopack and webpack.

## License

[MIT](./LICENSE)
