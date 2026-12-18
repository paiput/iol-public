import type { Currency, DailyCandle } from "@iol/api-contracts";
import { formatDate, formatPrice, formatVariation } from "../services/formatters";
import { PriceVariation } from "./PriceVariation";

interface PriceSparklineProps {
  readonly candles: readonly DailyCandle[];
  readonly currency: Currency;
}

const CHART_WIDTH = 400;
const CHART_HEIGHT = 72;
const VERTICAL_PADDING = 4;

export function PriceSparkline({ candles, currency }: PriceSparklineProps) {
  const firstCandle = candles.at(0);
  const lastCandle = candles.at(-1);

  if (candles.length < 2 || !firstCandle || !lastCandle) {
    return <p className="iol-muted">No hay historial suficiente para graficar.</p>;
  }

  const closes = candles.map((candle) => candle.close);
  const lowestClose = Math.min(...closes);
  const highestClose = Math.max(...closes);
  const periodChangePercent = (lastCandle.close / firstCandle.close - 1) * 100;
  const startLabel = formatDate(firstCandle.date);

  return (
    <figure className="iol-sparkline">
      <figcaption className="iol-sparkline__caption">
        <span>Desde el {startLabel}</span>
        <PriceVariation changePercent={periodChangePercent} label="Variación del período" />
      </figcaption>
      <svg
        className="iol-sparkline__chart"
        viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Precio de cierre desde el ${startLabel}: de ${formatPrice(firstCandle.close, currency)} a ${formatPrice(lastCandle.close, currency)} (${formatVariation(periodChangePercent)}).`}
      >
        <polyline
          points={toPolylinePoints(closes, lowestClose, highestClose)}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="iol-sparkline__range">
        <span>Mín. {formatPrice(lowestClose, currency)}</span>
        <span>Máx. {formatPrice(highestClose, currency)}</span>
      </div>
    </figure>
  );
}

function toPolylinePoints(closes: readonly number[], lowestClose: number, highestClose: number): string {
  const priceRange = highestClose - lowestClose || 1;
  const drawableHeight = CHART_HEIGHT - 2 * VERTICAL_PADDING;

  return closes
    .map((close, index) => {
      const x = (index / (closes.length - 1)) * CHART_WIDTH;
      const y = VERTICAL_PADDING + (1 - (close - lowestClose) / priceRange) * drawableHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}
