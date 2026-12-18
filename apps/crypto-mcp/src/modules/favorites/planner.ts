import { randomBytes } from "node:crypto";
import { z } from "zod";
import { ProviderError } from "../../shared/http.js";
import {
  symbol,
  watchlistId,
  watchlistName,
  type BrokerApi,
  type Change,
} from "../broker/index.js";
import type { Favorite, FavoritesBackend, PreparedPlan } from "./schemas.js";

const planLifetime = 60_000;
// Keeps the confirmation shorter than the usual 60 s request timeout of MCP clients.
const confirmBudget = 30_000;
const maxEdits = 20;
const lookupBatch = 8;

const brokerLists = z.array(
  z.object({
    id: z.union([z.int().nonnegative(), watchlistId]).transform(String),
    name: z
      .string()
      .nullish()
      .transform((value) => value?.trim() ?? ""),
    items_count: z.int().nonnegative().nullish(),
    items: z.array(
      z.object({
        symbol,
        market: z
          .string()
          .nullish()
          .transform((value) => value ?? ""),
      }),
    ),
  }),
);
const created = z.object({
  id: z.union([z.number(), z.string()]),
  items: z.array(z.unknown()),
});

type Outcome = "done" | "rejected" | "uncertain";
type Step = { change: Change; size: number; outcome: (data: unknown) => Outcome };
type Plan = PreparedPlan & {
  expiresAt: number;
  listId?: string;
  members: string[];
  // Removals as IOL stores them. The plan echoes the request unchanged.
  stored: Favorite[];
};

const memberKey = (item: Favorite | { symbol: string; market: string }) =>
  item.market + ":" + item.symbol.toUpperCase();
const sameName = (left: string, right: string) =>
  left.toLocaleLowerCase("es-AR") === right.toLocaleLowerCase("es-AR");

function flagOutcome(flag: "added" | "removed") {
  return (data: unknown): Outcome => {
    const result = z.object({ [flag]: z.boolean() }).safeParse(data);
    if (!result.success) return "uncertain";
    return result.data[flag] ? "done" : "rejected";
  };
}

function steps({ listId, listName, add, stored }: Plan): Step[] {
  if (listId === undefined) {
    const body = add.length ? { name: listName, items: add } : { name: listName };
    return [
      {
        change: { method: "POST", path: "/watchlists", body },
        size: add.length,
        outcome: (data) => {
          const list = created.safeParse(data);
          return list.success && list.data.items.length === add.length ? "done" : "uncertain";
        },
      },
    ];
  }
  const items = `/watchlists/${listId}/items`;
  return [
    ...add.map((body) => ({
      change: { method: "POST" as const, path: items, body },
      size: 1,
      outcome: flagOutcome("added"),
    })),
    ...stored.map(({ symbol, market }) => ({
      change: { method: "DELETE" as const, path: `${items}/${symbol}`, params: { market } },
      size: 1,
      outcome: flagOutcome("removed"),
    })),
  ];
}

// Each MCP session owns one planner, so a code is valid only in the session that prepared it.
export function createFavoritesPlanner(api: BrokerApi): FavoritesBackend {
  let pending: Plan | undefined;

  async function fetchLists() {
    const lists = brokerLists.parse(await api.query("/watchlists"));
    const isIncomplete = lists.some(
      (list) => list.items_count != null && list.items_count !== list.items.length,
    );
    if (isIncomplete || new Set(lists.map((list) => list.id)).size !== lists.length) {
      throw new ProviderError("IOL devolvió una lista incompleta. Volvé a intentar más tarde.");
    }
    return lists.map(({ id, name, items }) => ({
      id,
      name,
      items: [...new Map(items.map((item) => [memberKey(item), item])).values()],
    }));
  }

  async function assertInstrumentsExist(items: Favorite[]) {
    for (let start = 0; start < items.length; start += lookupBatch) {
      await Promise.all(
        items.slice(start, start + lookupBatch).map(async ({ symbol, market }) => {
          try {
            await api.query("/assets/" + symbol, { market });
          } catch (error) {
            const status = error instanceof ProviderError ? error.status : undefined;
            if (status === 400 || status === 404 || status === 422)
              throw new ProviderError(`IOL no reconoce ${symbol} en ${market}.`);
            throw error;
          }
        }),
      );
    }
  }

  return {
    async list() {
      return { lists: await fetchLists() };
    },

    async prepare({ listId, name, add, remove }) {
      if (listId === undefined && name === undefined)
        throw new ProviderError("Indicá la lista a editar o el nombre de una lista nueva.");
      if (new Set([...add, ...remove].map(memberKey)).size !== add.length + remove.length)
        throw new ProviderError("Hay instrumentos repetidos entre los que querés agregar o quitar.");
      const lists = await fetchLists();
      let plan: Omit<Plan, "token" | "expiresAt">;
      if (listId === undefined) {
        const listName = name ?? "";
        if (!watchlistName.safeParse(listName).success)
          throw new ProviderError(
            "El nombre admite hasta 80 letras, números, espacios, puntos y guiones.",
          );
        if (remove.length) throw new ProviderError("Una lista nueva no admite quitar instrumentos.");
        if (lists.some((list) => sameName(list.name, listName)))
          throw new ProviderError("Ya tenés una lista con ese nombre.");
        plan = { listName, members: [], add, remove, stored: [] };
      } else {
        const list = lists.find((item) => item.id === listId);
        if (!list) throw new ProviderError("La lista no existe. Consultá tus favoritos de nuevo.");
        if (name !== undefined && name !== list.name)
          throw new ProviderError("El nombre no coincide con la lista. No se puede renombrar.");
        if (!add.length && !remove.length)
          throw new ProviderError("Indicá al menos un instrumento para agregar o quitar.");
        if (add.length + remove.length > maxEdits)
          throw new ProviderError(`Prepará hasta ${maxEdits} cambios por vez.`);
        const members = new Map(list.items.map((item) => [memberKey(item), item]));
        const present = add.find((item) => members.has(memberKey(item)));
        if (present)
          throw new ProviderError(`${present.symbol} (${present.market}) ya está en la lista.`);
        const stored = remove.map((item) => {
          const member = members.get(memberKey(item));
          if (!member)
            throw new ProviderError(`${item.symbol} (${item.market}) no está en la lista.`);
          return { symbol: member.symbol, market: item.market };
        });
        plan = {
          listId,
          listName: list.name,
          members: [...members.keys()].sort(),
          add,
          remove,
          stored,
        };
      }
      await assertInstrumentsExist(add);
      pending = {
        ...plan,
        token: randomBytes(32).toString("base64url"),
        expiresAt: Date.now() + planLifetime,
      };
      return {
        token: pending.token,
        listName: pending.listName,
        add: pending.add,
        remove: pending.remove,
      };
    },

    async confirm(token, signal) {
      const plan = pending;
      if (!plan || plan.token !== token)
        throw new ProviderError(
          "No hay cambios pendientes con ese código. Prepará los cambios de nuevo.",
        );
      // Consume the code before any await so it can never be used twice.
      pending = undefined;
      if (Date.now() >= plan.expiresAt)
        throw new ProviderError(
          "La confirmación venció. No se envió nada a IOL. Prepará los cambios de nuevo.",
        );
      const deadline = Date.now() + confirmBudget;
      const lists = await fetchLists().catch(() => {
        throw new ProviderError(
          "No se pudo verificar el estado actual de tus favoritos. No se envió nada a IOL.",
        );
      });
      const list = lists.find((item) => item.id === plan.listId);
      const isUnchanged =
        plan.listId === undefined
          ? !lists.some((item) => sameName(item.name, plan.listName))
          : list?.name === plan.listName &&
            list.items.map(memberKey).sort().join("\n") === plan.members.join("\n");
      if (!isUnchanged)
        throw new ProviderError(
          "Tus favoritos cambiaron desde que preparaste los cambios. No se envió nada a IOL. Prepará los cambios de nuevo.",
        );

      // A broker error with an HTTP status is a definite refusal. Anything else may have been applied.
      const send = (step: Step) =>
        api
          .apply(step.change, signal)
          .then(step.outcome, (error: unknown): Outcome =>
            error instanceof ProviderError && error.status !== undefined ? "rejected" : "uncertain",
          );
      const planned = steps(plan);
      const total = plan.add.length + plan.remove.length;
      let applied = 0;
      for (const [index, step] of planned.entries()) {
        const isInterrupted = signal.aborted || Date.now() >= deadline;
        const outcome = isInterrupted ? "rejected" : await send(step);
        if (outcome === "done") {
          applied += step.size;
          continue;
        }
        if (outcome === "rejected" && index === 0)
          throw new ProviderError("IOL no aplicó los cambios. Tus favoritos no se modificaron.");
        throw new ProviderError(
          `Resultado parcial o incierto. Se confirmaron ${applied} de ${total} cambios. Revisá tus favoritos en IOL antes de volver a intentar. No reintentes automáticamente.`,
        );
      }
      return { ok: true, applied };
    },
  };
}
