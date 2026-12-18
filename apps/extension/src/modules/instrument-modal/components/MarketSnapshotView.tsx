import type { MarketSnapshot } from "@iol/api-contracts";
import { formatAmount, formatDateTime, formatInteger, formatPrice } from "../services/formatters";
import { PriceSparkline } from "./PriceSparkline";
import { PriceVariation } from "./PriceVariation";

interface MarketSnapshotViewProps {
  readonly snapshot: MarketSnapshot;
}

export function MarketSnapshotView({ snapshot }: MarketSnapshotViewProps) {
  const { quote, currency, dailyHistory } = snapshot;

  return (
    <>
      <section className="iol-quote" aria-label="Cotización">
        <div className="iol-quote__headline">
          <p className="iol-quote__price">{formatPrice(quote.lastPrice, currency)}</p>
          <PriceVariation changePercent={quote.changePercent} label="Variación diaria" />
        </div>
        <p className="iol-muted">
          {quote.previousClose !== null && <>Cierre anterior {formatPrice(quote.previousClose, currency)} · </>}
          Actualizado el {formatDateTime(quote.updatedAt)}
        </p>
      </section>

      <PriceSparkline candles={dailyHistory} currency={currency} />

      <dl className="iol-stats">
        <div className="iol-stats__item">
          <dt>Apertura</dt>
          <dd>{formatPrice(quote.open, currency)}</dd>
        </div>
        <div className="iol-stats__item">
          <dt>Máximo</dt>
          <dd>{formatPrice(quote.high, currency)}</dd>
        </div>
        <div className="iol-stats__item">
          <dt>Mínimo</dt>
          <dd>{formatPrice(quote.low, currency)}</dd>
        </div>
        <div className="iol-stats__item iol-stats__item--wide">
          <dt>Monto operado</dt>
          <dd>{formatAmount(quote.tradedAmount, currency)}</dd>
        </div>
        <div className="iol-stats__item">
          <dt>Operaciones</dt>
          <dd>{formatInteger(quote.operationsCount)}</dd>
        </div>
      </dl>
    </>
  );
}
