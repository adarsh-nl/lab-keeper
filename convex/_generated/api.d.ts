/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agent from "../agent.js";
import type * as agentData from "../agentData.js";
import type * as audio from "../audio.js";
import type * as crons from "../crons.js";
import type * as events from "../events.js";
import type * as items from "../items.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_interpret from "../lib/interpret.js";
import type * as lib_match from "../lib/match.js";
import type * as lib_time from "../lib/time.js";
import type * as loans from "../loans.js";
import type * as locations from "../locations.js";
import type * as notifications from "../notifications.js";
import type * as reminders from "../reminders.js";
import type * as seed from "../seed.js";
import type * as users from "../users.js";
import type * as utterances from "../utterances.js";
import type * as voice from "../voice.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agent: typeof agent;
  agentData: typeof agentData;
  audio: typeof audio;
  crons: typeof crons;
  events: typeof events;
  items: typeof items;
  "lib/access": typeof lib_access;
  "lib/interpret": typeof lib_interpret;
  "lib/match": typeof lib_match;
  "lib/time": typeof lib_time;
  loans: typeof loans;
  locations: typeof locations;
  notifications: typeof notifications;
  reminders: typeof reminders;
  seed: typeof seed;
  users: typeof users;
  utterances: typeof utterances;
  voice: typeof voice;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
