import "./styles.css";
import type { Instrument } from "@iol/tickers";
import { createRoot, type Root } from "react-dom/client";
import type { ContentScriptContext } from "wxt/utils/content-script-context";
import { createShadowRootUi } from "wxt/utils/content-script-ui/shadow-root";
import { InstrumentModal } from "./components/InstrumentModal";

export interface InstrumentModalController {
  open(instrument: Instrument): void;
}

interface MountedModal {
  readonly root: Root;
  readonly wrapper: HTMLElement;
}

export async function mountInstrumentModal(context: ContentScriptContext): Promise<InstrumentModalController> {
  const ui = await createShadowRootUi<MountedModal>(context, {
    name: "iol-instrument-modal",
    position: "inline",
    anchor: "body",
    append: "last",
    // Keeps page-wide keyboard shortcuts from reacting while the user types or tabs in the modal.
    isolateEvents: ["keydown", "keyup", "keypress"],
    onMount(container) {
      const wrapper = document.createElement("div");
      container.append(wrapper);
      return { root: createRoot(wrapper), wrapper };
    },
    onRemove(mounted) {
      mounted?.root.unmount();
      mounted?.wrapper.remove();
    },
  });
  ui.mount();

  let openedCount = 0;

  return {
    open(instrument) {
      const mounted = ui.mounted;
      if (!mounted) return;

      openedCount += 1;
      mounted.root.render(
        <InstrumentModal key={openedCount} instrument={instrument} onClosed={() => mounted.root.render(null)} />,
      );
    },
  };
}
