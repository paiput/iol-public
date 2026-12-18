import "./demo.css";
import { demoContext, instruments } from "./demo-instruments";
import { mountGesturePurchase } from "./widget";

function element<ElementType extends HTMLElement = HTMLElement>(selector: string): ElementType {
  const match = document.querySelector<ElementType>(selector);
  if (!match) throw new Error(`Missing demo element: ${selector}`);
  return match;
}

const session = element<HTMLInputElement>("#session");
const mascot = element<HTMLButtonElement>("#mascot");
const status = element("#status");
const tabs = element(".tabs");
const price = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", currencyDisplay: "code" });
let selected = instruments[0];

function render() {
  element("#category").textContent = selected.category;
  element("#symbol").textContent = selected.symbol;
  element("#name").textContent = selected.name;
  element("#basis").textContent = selected.priceBasis === 1 ? "Precio unitario" : `Precio por ${selected.priceBasis} nominales`;
  element("#price").textContent = price.format(selected.priceMinor / 100);
  mascot.disabled = !session.checked;
  status.textContent = session.checked ? `Compra mínima: ${selected.minimum} ${selected.symbol}` : "Activá la sesión simulada para probar.";
  for (const button of tabs.children) {
    button.setAttribute("aria-pressed", String(button.textContent === selected.category));
  }
}

for (const instrument of instruments) {
  const button = document.createElement("button");
  button.textContent = instrument.category;
  button.onclick = () => {
    selected = instrument;
    render();
  };
  tabs.append(button);
}
session.onchange = render;
render();
mountGesturePurchase(mascot, {
  getContext: () => session.checked ? demoContext(selected) : null,
  visionBaseUrl: new URL("vision/", document.baseURI).href,
  onConfirmed: ({ quantity, symbol }) => {
    status.textContent = `Simulaste la compra de ${quantity.toLocaleString("es-AR")} ${symbol}.`;
  },
  onUnavailable: () => { status.textContent = "Revisá la sesión y el instrumento antes de continuar."; },
});
