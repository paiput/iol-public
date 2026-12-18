use crate::{
    Pet,
    history::{History, Range, cache_path, read_cache, write_cache},
    watcher::{Quote, local_time, percentage, pesos},
};
use jiff::Timestamp;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;

// Small token prices can round to zero at the usual two currency decimals.
fn display_price(price: Decimal) -> String {
    if price >= Decimal::ONE {
        return pesos(price);
    }
    let rounded = price.round_dp(8);
    if rounded.is_zero() {
        return "< 0,00000001".into();
    }
    let value = rounded.normalize().to_string();
    if rounded.scale() <= 2 {
        pesos(rounded)
    } else {
        value.replace('.', ",")
    }
}

const CACHE: &str = "coingecko.json";
const MAX_BYTES: u64 = 128 * 1024;

pub struct DisplayQuote {
    pub last: String,
    pub currency: String,
    pub change: Option<(String, Ordering)>,
    pub source: String,
    pub estimated: bool,
}

#[derive(Deserialize)]
pub(crate) struct Snapshot {
    quotes: Vec<serde_json::Value>,
}

impl Snapshot {
    fn rows(self) -> impl Iterator<Item = MarketQuote> {
        self.quotes
            .into_iter()
            .filter_map(|row| serde_json::from_value(row).ok())
    }
}

#[derive(Clone, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct MarketQuote {
    symbol: String,
    currency: String,
    #[serde(with = "rust_decimal::serde::str")]
    last_price: Decimal,
    change_percent24h: Option<Decimal>,
    change_percent7d: Option<Decimal>,
    change_percent30d: Option<Decimal>,
    change_percent1y: Option<Decimal>,
    updated_at: Timestamp,
    #[serde(skip)]
    time: String,
}

impl MarketQuote {
    fn change(&self, range: Range) -> Option<(String, Ordering)> {
        match range {
            Range::Source | Range::Day => self.change_percent24h,
            Range::Week => self.change_percent7d,
            Range::Month => self.change_percent30d,
            Range::Year => self.change_percent1y,
        }
        .map(percentage)
    }

    fn current(&self, now: Timestamp) -> bool {
        self.last_price > Decimal::ZERO
            && matches!(self.currency.as_str(), "ARS" | "USD")
            && (-30_000..=900_000)
                .contains(&(now.as_millisecond() - self.updated_at.as_millisecond()))
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Mep {
    #[serde(with = "rust_decimal::serde::str")]
    sell_price: Decimal,
    updated_at: Timestamp,
}

impl Mep {
    fn rate(&self, now: Timestamp) -> Option<Decimal> {
        let age = now.as_millisecond() - self.updated_at.as_millisecond();
        if self.sell_price <= Decimal::ZERO || !(0..=4 * 86_400_000).contains(&age) {
            return None;
        }
        Some(self.sell_price)
    }

    fn convert(&self, price: Decimal, now: Timestamp) -> Option<Decimal> {
        price.checked_div(self.rate(now)?)
    }
}

#[derive(Clone, Default)]
pub struct Prices {
    quotes: Vec<MarketQuote>,
    mep: Option<Mep>,
}

impl Prices {
    pub(crate) fn load() -> Self {
        let mut prices = Self::default();
        if let Ok(path) = cache_path(CACHE)
            && let Ok(quotes) = read_cache::<Vec<MarketQuote>>(&path, MAX_BYTES)
        {
            prices.merge(quotes, Timestamp::now());
        }
        prices
    }

    pub(crate) fn update(&mut self, snapshot: Option<Snapshot>, mep: Option<Mep>) {
        self.mep = mep;
        let rows = snapshot.into_iter().flat_map(Snapshot::rows);
        if self.merge(rows, Timestamp::now())
            && let Ok(path) = cache_path(CACHE)
            && let Ok(bytes) = serde_json::to_vec(&self.quotes)
            && bytes.len() as u64 <= MAX_BYTES
            && let Err(error) = write_cache(&path, &bytes)
        {
            eprintln!("Could not persist market prices: {error}");
        }
    }

    // A partial response can omit one currency during rate limiting.
    fn merge(&mut self, rows: impl IntoIterator<Item = MarketQuote>, now: Timestamp) -> bool {
        let count = self.quotes.len();
        self.quotes.retain(|row| row.current(now));
        let mut changed = self.quotes.len() != count;
        for mut row in rows.into_iter().filter(|row| row.current(now)) {
            row.time = local_time(row.updated_at, "%H:%M");
            if let Some(old) = self
                .quotes
                .iter_mut()
                .find(|old| old.symbol == row.symbol && old.currency == row.currency)
            {
                if old.updated_at > row.updated_at || *old == row {
                    continue;
                }
                *old = row;
            } else {
                self.quotes.push(row);
            }
            changed = true;
        }
        changed
    }

    fn market_quote(&self, symbol: &str, currency: &str) -> Option<&MarketQuote> {
        let now = Timestamp::now();
        self.quotes
            .iter()
            .find(|row| row.symbol == symbol && row.currency == currency && row.current(now))
    }

    pub fn symbols(&self) -> impl Iterator<Item = String> + '_ {
        let now = Timestamp::now();
        self.quotes
            .iter()
            .filter(move |row| row.current(now))
            .map(|row| row.symbol.clone())
    }

    pub fn mep_rate(&self) -> Option<Decimal> {
        self.mep.as_ref()?.rate(Timestamp::now())
    }

    pub fn equivalent(&self, amount: Decimal, currency: &str) -> Option<String> {
        let rate = self.mep_rate()?;
        let (other, value) = match currency {
            "ARS" => ("USD", amount.checked_div(rate)?),
            "USD" => ("ARS", amount.checked_mul(rate)?),
            _ => return None,
        };
        let formatted = if value.is_zero() {
            pesos(value)
        } else {
            display_price(value)
        };
        Some(format!("≈ {other} {formatted} · MEP"))
    }

    pub fn ars_reference(&self, key: &str) -> Option<Decimal> {
        Some(self.market_quote(key, "ARS")?.last_price)
    }

    pub fn usd_price(&self, key: &str, quote: Option<&Quote>) -> Option<Decimal> {
        if !key.contains(':') {
            return Some(self.market_quote(key, "USD")?.last_price);
        }
        let quote = quote.filter(|quote| quote.currency == "ARS" && quote.key() == key)?;
        self.mep.as_ref()?.convert(quote.price?, Timestamp::now())
    }

    pub(crate) fn display(
        &self,
        key: &str,
        native: Option<&Quote>,
        history: &History,
        range: Range,
        usd: bool,
    ) -> DisplayQuote {
        let native = native.filter(|quote| quote.key() == key);
        let crypto = !key.contains(':');
        let currency = key.split(':').nth(2).unwrap_or("ARS");
        if crypto && (usd || native.is_none()) {
            let currency = if usd { "USD" } else { "ARS" };
            let quote = self.market_quote(key, currency);
            return DisplayQuote {
                last: quote
                    .map(|row| display_price(row.last_price))
                    .unwrap_or_else(|| "—".into()),
                currency: currency.into(),
                change: quote.and_then(|row| row.change(range)),
                source: quote
                    .map(|row| format!("CoinGecko · {}", row.time))
                    .unwrap_or_else(|| "CoinGecko sin datos".into()),
                estimated: false,
            };
        }
        if usd && currency == "ARS" {
            let converted = self.usd_price(key, native);
            return DisplayQuote {
                last: converted
                    .map(|price| format!("≈ {}", display_price(price)))
                    .unwrap_or_else(|| "—".into()),
                currency: "USD".into(),
                change: native.and_then(|quote| history.change(quote, range)),
                source: if converted.is_some() {
                    "MEP · var. en ARS"
                } else if native.is_none_or(|q| q.price.is_none()) {
                    "IOL sin precio"
                } else {
                    "Sin MEP · var. en ARS"
                }
                .into(),
                estimated: converted.is_some(),
            };
        }
        let public_change = if crypto
            && (matches!(range, Range::Week | Range::Month | Range::Year)
                || native.is_none_or(|quote| quote.change.is_none()))
        {
            self.market_quote(key, "ARS")
                .and_then(|row| row.change(range))
        } else {
            None
        };
        let provider = if crypto { "Ripio" } else { "IOL" };
        let source = match native {
            Some(_) if public_change.is_some() => "Ripio · var. CoinGecko".into(),
            None if public_change.is_some() => "Var. de CoinGecko".into(),
            Some(quote) => format!("{provider} · {}", quote.time),
            None => format!("{provider} sin datos"),
        };
        DisplayQuote {
            last: native
                .and_then(|quote| quote.last.clone())
                .unwrap_or_else(|| "—".into()),
            currency: if currency.is_empty() { "—" } else { currency }.into(),
            change: public_change.or_else(|| native.and_then(|quote| history.change(quote, range))),
            source,
            estimated: false,
        }
    }
}

impl Pet {
    pub fn display_quote(&self, key: &str) -> DisplayQuote {
        self.prices.display(
            key,
            self.quote(key),
            &self.history,
            self.book.range,
            self.book.usd,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::{Metric, Rule};
    use serde_json::json;

    #[test]
    fn usd_alert_uses_exact_coingecko_price_without_ripio_and_ignores_expired_data() {
        let now = Timestamp::now();
        let snapshot: Snapshot = serde_json::from_value(json!({"quotes":[
            {"symbol":"BTC","currency":"USD","lastPrice":"1234.567","updatedAt":now},
            {"symbol":"ETH","currency":"USDC","lastPrice":"100","updatedAt":now}
        ]}))
        .unwrap();
        let mut prices = Prices::default();
        prices.merge(snapshot.rows(), now);
        assert_eq!(prices.usd_price("ETH", None), None);

        let mut rule = Rule::new("BTC", Metric::Price, false, Decimal::new(1234568, 3));
        assert_eq!(rule.value(None, None, &prices), None);
        rule.usd = true;
        assert_eq!(rule.description(), "Precio ≤ 1234,568 USD");
        assert!(rule.observe(rule.value(None, None, &prices)));
        assert!(!rule.observe(rule.value(None, None, &prices)));
        prices.quotes[0].updated_at = Timestamp::UNIX_EPOCH;
        assert_eq!(rule.value(None, None, &prices), None);
    }

    fn peso_quote(now: Timestamp) -> Quote {
        Quote {
            symbol: "ABC".into(),
            market: "BCBA".into(),
            currency: "ARS".into(),
            name: "ABC".into(),
            asset_type: "CEDEAR".into(),
            price: Some(Decimal::new(3000123, 3)),
            last: Some("3.000,12".into()),
            buy_price: None,
            sell_price: None,
            change_percent: None,
            historical: Default::default(),
            volume: None,
            return_percent: None,
            change: None,
            buy: String::new(),
            sell: String::new(),
            time: String::new(),
            sampled_at: Some(now),
            direction: Ordering::Equal,
        }
    }

    #[test]
    fn equivalents_use_the_current_rate_in_both_directions() {
        let mut prices = Prices::default();
        for time in [Timestamp::UNIX_EPOCH, Timestamp::now()] {
            prices.mep = Some(Mep {
                sell_price: 1500.into(),
                updated_at: time,
            });
            let valid = time != Timestamp::UNIX_EPOCH;
            assert_eq!(
                prices.equivalent(Decimal::new(125, 2), "USD").as_deref(),
                valid.then_some("≈ ARS 1.875,00 · MEP")
            );
            assert_eq!(
                prices.equivalent(15.into(), "ARS").as_deref(),
                valid.then_some("≈ USD 0,01 · MEP")
            );
            assert!(prices.equivalent(1.into(), "USDC").is_none());
        }
    }

    #[test]
    fn mep_alert_uses_the_matching_peso_price_and_preserves_native_values() {
        let now = Timestamp::now();
        let quote = peso_quote(now);
        let mut prices = Prices::default();
        let mut rule = Rule::new(&quote.key(), Metric::Price, true, 2.into());
        assert_eq!(rule.value(Some(&quote), None, &prices), quote.price);
        rule.usd = true;
        assert_eq!(rule.description(), "Precio ≥ 2,00 USD (MEP)");
        for time in [Timestamp::UNIX_EPOCH, now] {
            prices.mep = Some(Mep {
                sell_price: 1500.into(),
                updated_at: time,
            });
            let expected = (time == now).then_some(Decimal::new(2000082, 6));
            assert_eq!(rule.value(Some(&quote), None, &prices), expected);
        }
        assert_eq!(prices.usd_price("BCBA:XYZ:ARS:CEDEAR", Some(&quote)), None);
    }

    #[test]
    fn ripio_daily_change_takes_priority_and_only_ars_history_supplements_it() {
        let now = Timestamp::now();
        let mut native = Quote {
            symbol: "BTC".into(),
            market: "Cripto".into(),
            asset_type: "Cripto".into(),
            ..peso_quote(now)
        };
        let snapshot: Snapshot = serde_json::from_value(json!({"quotes":[
            {"symbol":"BTC","currency":"ARS","lastPrice":"4000","updatedAt":now,
             "changePercent24h":"1","changePercent7d":"3"},
            {"symbol":"BTC","currency":"USD","lastPrice":"4","updatedAt":now,
             "changePercent24h":"5","changePercent7d":"8","changePercent1y":"10"}
        ]}))
        .unwrap();
        let mut prices = Prices::default();
        prices.merge(snapshot.rows(), now);
        let history = History::default();
        let display =
            |quote: &Quote, range| prices.display("BTC", Some(quote), &history, range, false);
        assert_eq!(display(&native, Range::Day).change.unwrap().0, "+1,00%");
        native.change_percent = Some(Decimal::ZERO);
        native.change = native.change_percent.map(percentage);
        assert_eq!(display(&native, Range::Day).change.unwrap().0, "0,00%");
        assert_eq!(display(&native, Range::Week).change.unwrap().0, "+3,00%");
        assert_eq!(display(&native, Range::Year).change, None);
    }

    #[test]
    fn small_dollar_references_never_display_as_zero() {
        assert_eq!(display_price(Decimal::new(12345, 7)), "0,0012345");
        assert_eq!(display_price(Decimal::new(1, 10)), "< 0,00000001");
        assert_eq!(display_price(Decimal::new(99, 2)), "0,99");
    }

    #[test]
    fn maps_each_range_in_usd_without_ripio_and_expires_partial_batches() {
        let now = Timestamp::now();
        let snapshot: Snapshot = serde_json::from_value(json!({"source":"CoinGecko","quotes":[
            {"symbol":"BTC","currency":"USD","lastPrice":"1234.567","updatedAt":now,
             "changePercent24h":"-1","changePercent7d":"2","changePercent30d":"3","changePercent1y":"4"},
            {"symbol":"ETH","currency":"USDC","lastPrice":"100","updatedAt":now},
            {"symbol":"ETH","currency":"USD","lastPrice":"invalid","updatedAt":now}
        ]})).unwrap();
        let mut prices = Prices::default();
        prices.merge(snapshot.rows(), now);
        let cached = serde_json::to_vec(&prices.quotes).unwrap();
        let mut prices = Prices::default();
        prices.merge(
            serde_json::from_slice::<Vec<MarketQuote>>(&cached).unwrap(),
            now,
        );
        let ars = serde_json::from_value::<MarketQuote>(json!({"symbol":"BTC","currency":"ARS",
            "lastPrice":"5000","updatedAt":now,"changePercent7d":"9","changePercent1y":null}))
        .unwrap();
        prices.merge([ars], now);
        assert!(prices.symbols().any(|key| key == "BTC"));
        assert!(!prices.symbols().any(|key| key == "ETH"));
        let mut rule = Rule::new("BTC", Metric::Price, true, 5000.into());
        assert_eq!(rule.value(None, None, &prices), None);
        rule.public_ars = true;
        assert_eq!(rule.value(None, None, &prices), Some(5000.into()));
        let history = History::default();
        for (range, change) in [
            (Range::Source, -1),
            (Range::Day, -1),
            (Range::Week, 2),
            (Range::Month, 3),
            (Range::Year, 4),
        ] {
            let display = prices.display("BTC", None, &history, range, true);
            assert_eq!(display.last, "1.234,57");
            assert_eq!(display.change, Some(percentage(Decimal::from(change))));
            assert_eq!(display.currency, "USD");
        }
        assert_eq!(
            prices.display("ETH", None, &history, Range::Day, true).last,
            "—"
        );
        assert_eq!(
            prices
                .display("BTC", None, &history, Range::Week, false)
                .change,
            Some(percentage(Decimal::from(9)))
        );
        prices.merge([], Timestamp::from_second(now.as_second() + 901).unwrap());
        assert!(prices.quotes.is_empty());
        assert_eq!(rule.value(None, None, &prices), None);
    }
}
