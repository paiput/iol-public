import template from "./dialog.html?raw";
import styles from "./dialog.css?inline";
import type { Action, PurchaseContext, PurchaseState } from "../types";
import type { Feedback } from "../services/gestures";
import { largeStepCount } from "../services/purchase";

const formatQuantity = new Intl.NumberFormat("es-AR").format;

export function createDialog(context: PurchaseContext, dispatch: (action: Action) => void) {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = template;
  const style = document.createElement("style");
  style.textContent = styles;
  root.prepend(style);
  document.body.append(host);

  function find<ElementType extends HTMLElement = HTMLElement>(selector: string): ElementType {
    const element = root.querySelector<ElementType>(selector);
    if (!element) throw new Error(`Missing dialog element: ${selector}`);
    return element;
  }

  const dialog = find<HTMLDialogElement>("dialog");
  const video = find<HTMLVideoElement>("video");
  const canvas = find<HTMLCanvasElement>("canvas");
  const tracking = find("#tracking");
  const retry = find<HTMLButtonElement>("#retry");
  const accept = find<HTMLButtonElement>("#accept");
  const minus = find<HTMLButtonElement>("#minus");
  const plus = find<HTMLButtonElement>("#plus");
  const feedback = find("#feedback");
  const progress = find<HTMLProgressElement>("progress");
  const money = new Intl.NumberFormat("es-AR", {
    style: "currency", currency: context.currency, currencyDisplay: "code",
  });
  const step = formatQuantity(context.step);
  const bigStep = formatQuantity(context.step * largeStepCount);
  find("#small-step").textContent = `+${step}`;
  find("#large-step").textContent = `+${bigStep}`;
  find("#decrement").textContent = `−${step}`;
  find("#limits").textContent = `Mínimo: ${formatQuantity(context.minimum)} · Lote: ${step} · Máximo: ${formatQuantity(context.maximum)}`;
  find("#instrument").textContent = context.name;
  minus.onclick = () => dispatch("decrease");
  plus.onclick = () => dispatch("increase");
  accept.onclick = () => dispatch("accept");
  find("#edit").onclick = () => dispatch("edit");
  find("#cancel").onclick = () => dispatch("cancel");
  find("#close").onclick = () => dialog.close();

  let unlockTimer: number | undefined;
  function render({ draft, stage, hasQuoteChanged }: PurchaseState) {
    const reviewing = stage === "review";
    const finished = stage === "confirmed";
    const quantity = formatQuantity(draft.quantity);
    const summary = `${quantity} ${draft.symbol}`;
    find("#step").textContent = finished ? "Simulación finalizada" : reviewing ? "Paso 2 de 2 · Revisión" : "Paso 1 de 2 · Cantidad";
    find("#question").textContent = finished ? `Confirmaste ${summary}` :
      reviewing ? `¿Confirmás la compra de ${summary}?` : `¿Querés comprar ${summary}?`;
    find("#quantity").textContent = quantity;
    minus.disabled = draft.quantity === context.minimum;
    plus.disabled = draft.quantity + context.step > context.maximum;
    find("#controls").hidden = reviewing || finished;
    find("#limits").hidden = reviewing || finished;
    find("#basis").textContent = draft.priceBasis === 1 ? "Precio unitario" : `Precio por ${formatQuantity(draft.priceBasis)}`;
    find("#price").textContent = money.format(draft.priceMinor / 100);
    find("#fees").textContent = money.format(draft.feesMinor / 100);
    find("#total").textContent = money.format(draft.totalMinor / 100);
    const warning = find("#warning");
    warning.hidden = !hasQuoteChanged;
    warning.textContent = hasQuoteChanged ? "Cambió la estimación. Revisá los nuevos importes antes de confirmar." : "";
    find("#camera").hidden = finished;
    dialog.classList.toggle("finished", finished);
    for (const item of root.querySelectorAll<HTMLElement>("#one, #two, #down")) item.hidden = reviewing;
    find("#accept-guide").textContent = reviewing ? "Confirmar con uno o dos pulgares" : "Elegir cantidad con uno o dos pulgares";
    find("#edit").hidden = !reviewing;
    find("#cancel").hidden = finished;
    accept.textContent = finished ? "Cerrar" : reviewing ? "Confirmar simulación" : "Revisar compra";
    window.clearTimeout(unlockTimer);
    accept.disabled = reviewing;
    if (reviewing) unlockTimer = window.setTimeout(() => { accept.disabled = false; }, 1000);
    if (finished) {
      accept.onclick = () => dialog.close();
      accept.focus();
    }
  }

  function cameraStatus(message: string, isError = false, value = 0) {
    if (isError) tracking.hidden = true;
    if (feedback.textContent !== message) feedback.textContent = message;
    retry.hidden = !isError;
    progress.value = value;
  }

  function showGesture({ gesture, progress, needsRelease }: Feedback, state: PurchaseState, handCount: number, mixed: boolean) {
    const reviewing = state.stage === "review";
    const count = handCount === 1 ? "1 mano detectada" : "2 manos detectadas";
    tracking.hidden = !handCount;
    if (handCount && tracking.textContent !== count) tracking.textContent = count;
    if (needsRelease) {
      cameraStatus(reviewing ? "Abrí una o ambas manos para seguir" : "Retirá las manos para ajustar o hacé 👍");
      return;
    }
    if (mixed || !handCount) {
      cameraStatus(mixed ? "Hacé el mismo gesto con ambas manos" : "Mostrá las manos a la cámara");
      return;
    }
    const labels = {
      increase: `Sumar ${step}`, increaseMore: `Sumar ${bigStep}`, decrease: `Restar ${step}`,
      accept: reviewing ? "👍 Mantené para confirmar" : "👍 Mantené para elegir la cantidad", cancel: "👎 Mantené para cancelar",
    };
    const hint = reviewing ? "👍 para confirmar o 👎 para cancelar" : "Mantené el gesto un segundo";
    cameraStatus(gesture ? labels[gesture] : hint, false, progress);
  }

  function remove() {
    window.clearTimeout(unlockTimer);
    dialog.close();
    host.remove();
  }

  return { dialog, video, canvas, retry, render, showGesture, cameraStatus, remove };
}
