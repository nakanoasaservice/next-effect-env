import { Config, type Option, type Redacted } from "effect";
import { expectTypeOf, test } from "vite-plus/test";

import { client } from "../src/index.ts";
import { server } from "../src/server.ts";

test("server infers the decoded values", () => {
  const env = server({
    TOKEN: Config.Redacted(),
    PORT: Config.Port().pipe(Config.withDefault(1)),
    MODE: Config.Literals(["a", "b"]),
    OPT: Config.option(Config.String()),
  });
  expectTypeOf<Config.Success<typeof env>>().toEqualTypeOf<{
    readonly TOKEN: Redacted.Redacted;
    readonly PORT: number;
    readonly MODE: "a" | "b";
    readonly OPT: Option.Option<string>;
  }>();
});

test("client infers the decoded values", () => {
  const env = client({
    NEXT_PUBLIC_URL: Config.URL(),
    NEXT_PUBLIC_MODE: ["a", Config.Literals(["a", "b"])],
  });
  expectTypeOf(env).toEqualTypeOf<{
    readonly NEXT_PUBLIC_URL: URL;
    readonly NEXT_PUBLIC_MODE: "a" | "b";
  }>();
});

test("the NEXT_PUBLIC_ prefix decides which side a variable belongs to", () => {
  // @ts-expect-error NEXT_PUBLIC_X is public
  server({ NEXT_PUBLIC_X: Config.String() });
  // @ts-expect-error SECRET is not public
  client({ SECRET: ["s", Config.String()] });
  // @ts-expect-error SECRET is not public
  client({ SECRET: Config.String() });
});
