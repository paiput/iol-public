import { formatVariation, getVariationTrend } from "../services/formatters";
import { TrendDownIcon, TrendFlatIcon, TrendUpIcon } from "./Icons";

interface PriceVariationProps {
  readonly changePercent: number | null;
  readonly label: string;
}

const TREND_ICONS = {
  up: TrendUpIcon,
  down: TrendDownIcon,
  flat: TrendFlatIcon,
} as const;

export function PriceVariation({ changePercent, label }: PriceVariationProps) {
  if (changePercent === null) {
    return <span className="iol-variation iol-variation--flat">{label}: sin datos</span>;
  }

  const trend = getVariationTrend(changePercent);
  const TrendIcon = TREND_ICONS[trend];

  return (
    <span className={`iol-variation iol-variation--${trend}`}>
      <span className="iol-visually-hidden">{label}: </span>
      <TrendIcon />
      {formatVariation(changePercent)}
    </span>
  );
}
