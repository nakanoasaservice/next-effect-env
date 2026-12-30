"use client";

import { env } from "./map.env";

export function Map() {
  return <p>{`map: ${env.NEXT_PUBLIC_MAP_URL.host} at zoom ${env.NEXT_PUBLIC_MAP_ZOOM}`}</p>;
}
