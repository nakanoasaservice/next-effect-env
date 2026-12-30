import { Config } from "effect";

import { publicEnv } from "../../src/index.ts";

export const env = publicEnv({
  NEXT_PUBLIC_URL: Config.URL(),
  NEXT_PUBLIC_SIZE: [process.env.NEXT_PUBLIC_SIZE, Config.Int().pipe(Config.withDefault(20))],
});
export const other = [new Date(0), { "a-b": null, on: true, none: undefined }, 'quote " \n'];
export default 1.5;
