import { Config } from "effect";
import { client } from "next-effect-env";

export const env = client({
  NEXT_PUBLIC_MAP_URL: [process.env.NEXT_PUBLIC_MAP_URL, Config.URL()],
  NEXT_PUBLIC_MAP_ZOOM: [
    process.env.NEXT_PUBLIC_MAP_ZOOM,
    Config.Int().pipe(Config.withDefault(10)),
  ],
});
