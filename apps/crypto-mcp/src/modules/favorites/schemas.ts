import { z } from "zod";
import { instrument, watchlistId } from "../broker/index.js";

const favorite = z.strictObject(instrument);
const favorites = z.array(favorite).max(50);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const favoriteLists = z.object({
  lists: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      items: z.array(z.object({ symbol: z.string(), market: z.string() })),
    }),
  ),
});
export const prepareInput = z.strictObject({
  listId: watchlistId.optional().describe("Lista existente a editar. Omitilo para crear una lista."),
  // Lists created on IOL may carry names outside the rule for new lists.
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .optional()
    .describe("Nombre de la lista nueva. Con listId debe coincidir con el nombre actual."),
  add: favorites.default([]),
  remove: favorites.default([]),
});
export const preparedPlan = z.object({
  token,
  listName: z.string(),
  add: favorites,
  remove: favorites,
});
export const confirmInput = z.strictObject({ token, confirm: z.literal(true) });
export const confirmResult = z.object({ ok: z.boolean(), applied: z.int().nonnegative() });

export type Favorite = z.infer<typeof favorite>;
export type PreparedPlan = z.infer<typeof preparedPlan>;
export type FavoritesBackend = {
  list(): Promise<z.infer<typeof favoriteLists>>;
  prepare(input: z.infer<typeof prepareInput>): Promise<PreparedPlan>;
  confirm(token: string, signal: AbortSignal): Promise<z.infer<typeof confirmResult>>;
};
