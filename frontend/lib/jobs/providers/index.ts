/**
 * Provider Adapters Index & Registry
 * Sprint 12 - Workstream A
 */

export * from "../types";
export * from "../config";
export * from "./jsearch";
export * from "./indeed";
export * from "./glassdoor";

import { JobProviderAdapter, ProviderId } from "../types";
import { JSearchAdapter } from "./jsearch";
import { IndeedAdapter } from "./indeed";
import { GlassdoorAdapter } from "./glassdoor";

export function createJobProviderAdapter(providerId: ProviderId): JobProviderAdapter {
  switch (providerId) {
    case "jsearch":
      return new JSearchAdapter();
    case "indeed":
      return new IndeedAdapter();
    case "glassdoor":
      return new GlassdoorAdapter();
    default:
      throw new Error(`Unsupported provider ID: ${providerId}`);
  }
}

export function getAllJobProviderAdapters(): JobProviderAdapter[] {
  return [new JSearchAdapter(), new IndeedAdapter(), new GlassdoorAdapter()];
}

