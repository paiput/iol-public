export type InstrumentType = "stock" | "cedear";

export interface Instrument {
  readonly symbol: string;
  readonly name: string;
  readonly type: InstrumentType;
}
