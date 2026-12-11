// path: src/lib/editor/write/global-schemas.ts

import { z } from "zod";
import {
  GLOBAL_KEY_MAX_LENGTH,
  GLOBAL_NAME_MAX_LENGTH,
  GLOBAL_VALUE_MAX_LENGTH,
  GLOBAL_VARIABLE_DB_TYPES,
} from "@/drizzle/schemas/globals-schema";
import { fieldDataSchema } from "./schemas";

/**
 * Runtime validation for the Global Variables write server actions. Server
 * Actions are public HTTP endpoints — TypeScript parameter types are not
 * enforced at runtime — so every client-supplied value is validated here
 * before it reaches a query. The length bounds come from globals-schema.ts so
 * zod and the table's CHECK constraints cannot drift apart.
 *
 * These schemas validate SHAPE and BOUNDS only. Whether a value is valid for
 * the variable's type (number / date / color / link / …) depends on the
 * effective type — which on an update may come from the stored row — so it is
 * checked in global-mutations.ts via `validateGlobalValue`.
 */

/** Cost limit: most global variables one funnel may hold. */
export const MAX_GLOBALS_PER_FUNNEL = 500;

/** Largest accepted `data` payload (serialized), in characters. */
export const MAX_GLOBAL_DATA_LENGTH = 10_000;

// Postgres `text` / `jsonb` cannot store NUL; reject it up front instead of
// surfacing an opaque driver error.
const hasNoNul = (s: string) => !s.includes("\u0000");
const NUL_MESSAGE = "Contains an unsupported character.";

export const globalNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required.")
  .max(GLOBAL_NAME_MAX_LENGTH)
  .refine(hasNoNul, NUL_MESSAGE);

// Stable slug; unused by the UI today but part of the data model.
export const globalKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(GLOBAL_KEY_MAX_LENGTH)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]*$/, "Invalid key.");

export const globalTypeSchema = z.enum(GLOBAL_VARIABLE_DB_TYPES);

/** Stored value: text, bounded. `""` is normalized to `null` by the mutation. */
export const globalValueSchema = z
  .string()
  .max(GLOBAL_VALUE_MAX_LENGTH)
  .refine(hasNoNul, NUL_MESSAGE)
  .nullable();

const globalDataSchema = fieldDataSchema.refine(
  (d) => {
    const json = JSON.stringify(d);
    return json.length <= MAX_GLOBAL_DATA_LENGTH && !json.includes("\\u0000");
  },
  { message: "Data too large." },
);

const globalOrderSchema = z.number().int().min(0).max(1_000_000);

export const createGlobalVariableSchema = z
  .object({
    name: globalNameSchema,
    type: globalTypeSchema,
    key: globalKeySchema.nullable().optional(),
    value: globalValueSchema.optional(),
    data: globalDataSchema.optional(),
    order: globalOrderSchema.optional(),
  })
  .strict();

export const updateGlobalVariableSchema = z
  .object({
    name: globalNameSchema.optional(),
    type: globalTypeSchema.optional(),
    key: globalKeySchema.nullable().optional(),
    value: globalValueSchema.optional(),
    data: globalDataSchema.optional(),
    order: globalOrderSchema.optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Nothing to update.",
  });

export type CreateGlobalVariableInput = z.infer<
  typeof createGlobalVariableSchema
>;
export type UpdateGlobalVariableInput = z.infer<
  typeof updateGlobalVariableSchema
>;
