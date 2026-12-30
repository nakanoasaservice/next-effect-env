# next-effect-env

Environment variables for [Next.js](https://nextjs.org), declared next to the code that uses them and built on [Effect](https://effect.website)'s `Config`.

- 📍 **Colocated** — each service declares its own variables. There is no central `env.ts`
- 🚦 **Checked together at boot** — every declaration your runtime can reach is validated before the first request, and every problem is listed
- 🧱 **Server stays on the server** — importing a server declaration from a Client Component fails the build
- 🧩 **Just a `Config`** — `yield*` it, compose it, or swap the `ConfigProvider` in tests

```ts
// services/db.ts
import { Config, Context, Effect, Layer } from "effect";
import { server } from "next-effect-env/server";

const env = server({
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
npm i next-effect-env effect
```

Requires Effect 4, Next.js 15.5 or 16, and Node.js 22.18 or later.

## Server variables

Declare them with `server()`, wherever they are used. Then check all of them when the server starts:

```ts
// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bootCheck } = await import("next-effect-env/server");
    await bootCheck(() => import("./runtime")); // the module that composes your layers
  }
}
```

Importing `./runtime` loads every service it uses, and with them their declarations. `bootCheck` validates those and exits with code 1 if anything is wrong. It does not build your layers, so nothing connects to a database. Under `next dev` it only logs.

`next build` does not run `register()`, so building an image needs no server variables, unless a page reads them while it is prerendered.

### Names

A config without a name is read from its key. A config with a name keeps it, so an existing `Config.all({ … })` can become `server({ … })` as it is:

```ts
server({
  DATABASE_URL: Config.Redacted(), // DATABASE_URL
  port: Config.Port("MAIL_PORT"), // MAIL_PORT
});
```

### What `bootCheck` does not see

- A plain `Config` that is not wrapped in `server()`. It still works, and fails when it is first used.
- Declarations in modules that `./runtime` does not import, directly or indirectly.
- Combinators applied to the result. Write `Config.withDefault` on the field, not on `server({ … })`.

If your runtime replaces the `ConfigProvider`, pass the same layer: `bootCheck(load, providerLayer)`.

## Public variables

Next.js replaces `process.env.NEXT_PUBLIC_…` with its value at build time. `client()` therefore returns plain values, not an effect:

```ts
// app/map/map.env.ts
import { Config } from "effect";
import { client } from "next-effect-env";

export const env = client({
  NEXT_PUBLIC_MAP_URL: [process.env.NEXT_PUBLIC_MAP_URL, Config.URL()],
});
```

Write `process.env.NEXT_PUBLIC_…` out in full: Next.js only replaces the literal expression. If the value belongs to a different variable than the key, the build fails.

Keep these declarations in their own `*.env.ts` files and check them during the build:

```ts
// next.config.ts
import type { NextConfig } from "next";
import { checkClient } from "next-effect-env/config";

const nextConfig: NextConfig = {
  compiler: {
    runAfterProductionCompile: () => checkClient("app/**/*.env.ts"),
  },
};

export default nextConfig;
```

Without `checkClient`, a variable used only by dynamic pages is not validated until someone opens one of them. Node.js loads these files directly, so they cannot use path aliases or JSX.

Validating in the browser adds Effect and its Schema module to the client bundle, about 80–90 kB gzipped. That is a good trade if you already use Effect in the browser, and probably not otherwise.

## Testing

Provide a `ConfigProvider`, as with any other `Config`:

```ts
const TestEnv = ConfigProvider.layer(
  ConfigProvider.fromEnv({ env: { DATABASE_URL: "postgres://localhost/test" } }),
);

program.pipe(Effect.provide(Db.layer.pipe(Layer.provide(TestEnv))));
```

## Secrets

- Problem messages name the variable and what was expected, never the value that was rejected.
- Use `Config.Redacted` for secrets. A `Redacted` value passed to a Client Component arrives as the string `<redacted>`.

## Notes

- `server()` works in the Edge Runtime, but Next.js prints a warning about `process.exit`, which only `bootCheck` uses. Next.js has deprecated the Edge Runtime.
- On Next.js 15.5 and 16.0, Turbopack rejects a leaked server declaration without saying which file imported it. Current versions print the import trace.

## Example

[`examples/nextjs`](./examples/nextjs) is a complete app. The E2E tests run it with Turbopack and webpack.

## License

[MIT](./LICENSE)
