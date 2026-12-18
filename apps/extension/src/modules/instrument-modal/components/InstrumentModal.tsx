import type { Instrument, InstrumentType } from "@iol/tickers";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { requestMarketSnapshot } from "~/modules/market-data";
import { useInstrumentData } from "../hooks/useInstrumentData";
import { CloseIcon, ExternalLinkIcon } from "./Icons";
import { MarketSnapshotView } from "./MarketSnapshotView";
import { NewsContent } from "./NewsContent";

interface InstrumentModalProps {
  readonly instrument: Instrument;
  readonly onClosed: () => void;
}

const INSTRUMENT_TYPE_LABELS: Record<InstrumentType, string> = {
  stock: "Acción",
  cedear: "CEDEAR",
};

export function InstrumentModal({ instrument, onClosed }: InstrumentModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [isNewsActive, setNewsActive] = useState(false);
  const [hasOpenedNews, setHasOpenedNews] = useState(false);

  function selectTab(showNews: boolean) {
    setNewsActive(showNews);
    if (showNews) setHasOpenedNews(true);
  }

  function navigateTabs(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const showNews = event.key === "End" || (event.key !== "Home" && !isNewsActive);
    selectTab(showNews);
    const tabs = event.currentTarget.querySelectorAll("button");
    tabs[showNews ? 1 : 0]?.focus();
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);

  const closeDialog = (): void => dialogRef.current?.close();

  const closeOnBackdropClick = (event: MouseEvent<HTMLDialogElement>): void => {
    if (event.target === event.currentTarget) {
      closeDialog();
    }
  };

  return (
    <dialog ref={dialogRef} className="iol-modal" aria-labelledby={titleId} onClose={onClosed} onClick={closeOnBackdropClick}>
      <div className="iol-modal__panel">
        <header className="iol-modal__header">
          <div className="iol-modal__heading">
            <p className="iol-modal__eyebrow">
              <span className="iol-chip">{instrument.symbol}</span>
              <span>{INSTRUMENT_TYPE_LABELS[instrument.type]}</span>
            </p>
            <h2 id={titleId} className="iol-modal__title">
              {instrument.name}
            </h2>
          </div>
          <button type="button" className="iol-icon-button" aria-label="Cerrar" onClick={closeDialog}>
            <CloseIcon />
          </button>
        </header>

        <div className="iol-tabs" role="tablist" aria-label="Información del instrumento" onKeyDown={navigateTabs}>
          <button
            type="button" role="tab" id={`${titleId}-market-tab`} aria-controls={`${titleId}-market`}
            aria-selected={!isNewsActive} tabIndex={isNewsActive ? -1 : 0} onClick={() => selectTab(false)}
          >
            Cotización
          </button>
          <button
            type="button" role="tab" id={`${titleId}-news-tab`} aria-controls={`${titleId}-news`}
            aria-selected={isNewsActive} tabIndex={isNewsActive ? 0 : -1} onClick={() => selectTab(true)}
          >
            Noticias
          </button>
        </div>

        <div role="tabpanel" id={`${titleId}-market`} aria-labelledby={`${titleId}-market-tab`} hidden={isNewsActive} tabIndex={0}>
          <SnapshotContent symbol={instrument.symbol} />
        </div>
        <div role="tabpanel" id={`${titleId}-news`} aria-labelledby={`${titleId}-news-tab`} hidden={!isNewsActive} tabIndex={0}>
          {hasOpenedNews && <NewsContent symbol={instrument.symbol} />}
        </div>

        <a
          className="iol-button iol-button--purchase"
          href={`https://iol.invertironline.com/Operar/Comprar?pais=54&simbolo=${encodeURIComponent(instrument.symbol)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Comprar {instrument.symbol} en IOL
          <ExternalLinkIcon />
          <span className="iol-visually-hidden"> (abre en otra pestaña)</span>
        </a>

        <footer className="iol-modal__footer">
          {!isNewsActive && "Datos de InvertirOnline. "}
          La información es orientativa y no constituye una recomendación de inversión.
        </footer>
      </div>
    </dialog>
  );
}

function SnapshotContent({ symbol }: { readonly symbol: string }) {
  const { state, retry } = useInstrumentData(symbol, requestMarketSnapshot);
  switch (state.status) {
    case "loading":
      return <SnapshotSkeleton />;
    case "loaded":
      return <MarketSnapshotView snapshot={state.data} />;
    case "not_found":
      return (
        <div className="iol-state" role="status">
          <p className="iol-state__title">No encontramos la cotización de {symbol}</p>
          <p className="iol-muted">IOL no tiene datos de mercado para este instrumento.</p>
        </div>
      );
    case "unavailable":
      return (
        <div className="iol-state" role="alert">
          <p className="iol-state__title">No pudimos cargar la cotización</p>
          <p className="iol-muted">Revisá tu conexión e intentá de nuevo en unos segundos.</p>
          <button type="button" className="iol-button" onClick={retry}>
            Reintentar
          </button>
        </div>
      );
  }
}

function SnapshotSkeleton() {
  return (
    <div className="iol-skeleton" role="status" aria-live="polite">
      <span className="iol-visually-hidden">Cargando cotización…</span>
      <div className="iol-skeleton__block iol-skeleton__block--price" />
      <div className="iol-skeleton__block iol-skeleton__block--line" />
      <div className="iol-skeleton__block iol-skeleton__block--chart" />
      <div className="iol-skeleton__block iol-skeleton__block--stats" />
    </div>
  );
}
