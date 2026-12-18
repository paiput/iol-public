use crate::{
    prices::Prices,
    watcher::{Quote, pesos},
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::{env, fs, io::Write, os::unix::fs::OpenOptionsExt, path::PathBuf};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Metric {
    #[default]
    Price,
    Change,
    Volume,
    Return,
    Portfolio,
}

impl Metric {
    pub fn label(self) -> &'static str {
        match self {
            Self::Price => "Precio",
            Self::Change => "Variación",
            Self::Volume => "Volumen",
            Self::Return => "Rendimiento",
            Self::Portfolio => "Cartera AR",
        }
    }

    pub fn value(self, quote: Option<&Quote>, portfolio: Option<Decimal>) -> Option<Decimal> {
        match self {
            Self::Price => quote?.price,
            Self::Volume => quote?.volume,
            Self::Change => quote?.change_percent,
            Self::Return => quote?.return_percent,
            Self::Portfolio => portfolio,
        }
    }

    pub fn unit(self, currency: &str) -> &str {
        match self {
            Self::Price => currency,
            Self::Volume => "unid.",
            _ => "%",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Rule {
    pub key: String,
    pub metric: Metric,
    #[serde(default)]
    pub usd: bool,
    // Keep a public reference alert on its original feed if Ripio lists the asset later.
    #[serde(default)]
    pub public_ars: bool,
    pub above: bool,
    #[serde(with = "rust_decimal::serde::str")]
    pub target: Decimal,
    reached: bool,
}

impl Rule {
    pub fn new(key: &str, metric: Metric, above: bool, target: Decimal) -> Self {
        Self {
            key: if metric == Metric::Portfolio {
                String::new()
            } else {
                key.to_owned()
            },
            metric,
            usd: false,
            public_ars: false,
            above,
            target,
            reached: false,
        }
    }

    pub fn value(
        &self,
        quote: Option<&Quote>,
        portfolio: Option<Decimal>,
        prices: &Prices,
    ) -> Option<Decimal> {
        if self.usd && self.metric == Metric::Price {
            return prices.usd_price(&self.key, quote);
        }
        if self.public_ars && self.metric == Metric::Price {
            return prices.ars_reference(&self.key);
        }
        self.metric.value(quote, portfolio)
    }

    pub fn description(&self) -> String {
        let comparison = if self.above { "≥" } else { "≤" };
        let currency = match self.key.split(':').nth(2) {
            Some("ARS") if self.usd => "USD (MEP)",
            None if self.usd => "USD",
            None if self.public_ars => "ARS (CoinGecko)",
            native => native.unwrap_or("ARS"),
        };
        format!(
            "{} {comparison} {} {}",
            self.metric.label(),
            local(self.target),
            self.metric.unit(currency)
        )
    }

    pub fn message(&self) -> String {
        let symbol = if self.key.is_empty() {
            "IOL"
        } else {
            ticker(&self.key)
        };
        format!("{symbol} · {}", self.description())
    }

    pub fn observe(&mut self, value: Option<Decimal>) -> bool {
        let Some(value) = value else { return false };
        let hit = if self.above {
            value >= self.target
        } else {
            value <= self.target
        };
        let crossed = hit && !self.reached;
        self.reached = hit;
        crossed
    }

    pub fn active(&self) -> bool {
        self.reached
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Book {
    pub usd: bool,
    pub theme: crate::tray::Theme,
    pub range: crate::history::Range,
    pub keys: Vec<String>,
    pub market_defaults_added: bool,
    pub selected: String,
    pub alerts: Vec<Rule>,
    pub dividends: bool,
}

impl Default for Book {
    fn default() -> Self {
        Self {
            theme: crate::tray::Theme::System,
            usd: false,
            range: crate::history::Range::Source,
            market_defaults_added: false,
            keys: ["BTC", "ETH", "USDC"].map(String::from).into(),
            selected: "BTC".into(),
            alerts: Vec::new(),
            dividends: true,
        }
    }
}

impl Book {
    pub fn add_market_defaults(&mut self, quotes: &[Quote]) -> bool {
        if self.market_defaults_added || self.keys.iter().any(|key| key.contains(':')) {
            return false;
        }
        let mut additions = Vec::new();
        for (market, symbol) in [("NYSE", "SPY"), ("BCBA", "GGAL"), ("NASDAQ", "AAPL")] {
            if let Some(q) = quotes
                .iter()
                .find(|q| q.market == market && q.symbol == symbol && q.price.is_some())
            {
                additions.push(q.key());
            }
        }
        if !additions.iter().any(|key| ticker(key) == "SPY") {
            let Some(q) = quotes
                .iter()
                .find(|q| q.market == "BCBA" && q.symbol == "SPY" && q.price.is_some())
            else {
                return false;
            };
            additions.insert(0, q.key());
        }
        for (i, key) in additions.into_iter().enumerate() {
            self.keys.insert((i * 2).min(self.keys.len()), key);
        }
        self.market_defaults_added = true;
        true
    }

    pub fn symbols(&self, preview: Option<&str>) -> Vec<String> {
        let mut symbols = Vec::new();
        for key in preview
            .into_iter()
            .chain(self.alerts.iter().map(|a| a.key.as_str()))
            .chain(self.keys.iter().map(String::as_str))
        {
            let Some((market, rest)) = key.split_once(':') else {
                continue;
            };
            let Some((ticker, _)) = rest.split_once(':') else {
                continue;
            };
            if !matches!(market, "BCBA" | "NYSE" | "NASDAQ")
                || ticker.len() > 40
                || !ticker
                    .as_bytes()
                    .first()
                    .is_some_and(u8::is_ascii_alphanumeric)
                || !ticker
                    .bytes()
                    .all(|ch| ch.is_ascii_alphanumeric() || b"._-".contains(&ch))
            {
                continue;
            }
            let symbol = format!("{market}:{ticker}");
            if !symbols.contains(&symbol) {
                symbols.push(symbol);
            }
            if symbols.len() == 30 {
                break;
            }
        }
        symbols
    }

    fn path() -> anyhow::Result<PathBuf> {
        let root = env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
            .ok_or_else(|| anyhow::anyhow!("Missing configuration directory"))?;
        Ok(root.join("iol/desktop-pet/watchlist.json"))
    }

    pub fn load() -> Self {
        let mut book: Self = Self::path()
            .ok()
            .and_then(|path| fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        if book.keys.is_empty() {
            book.keys = Self::default().keys;
        }
        if !book.keys.contains(&book.selected) {
            book.selected = book.keys[0].clone();
        }
        book
    }

    pub fn save(&self) -> anyhow::Result<()> {
        let path = Self::path()?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
        let mut file = fs::OpenOptions::new()
            .mode(0o600)
            .create(true)
            .write(true)
            .truncate(true)
            .open(&temporary)?;
        file.write_all(&serde_json::to_vec(self)?)?;
        fs::rename(temporary, path)?;
        Ok(())
    }

    pub fn readings(
        &mut self,
        quotes: &[Quote],
        portfolio: Option<Decimal>,
        broker: bool,
    ) -> Vec<String> {
        self.observe_readings(
            quotes,
            |rule| {
                !rule.usd
                    && !rule.public_ars
                    && (rule.metric == Metric::Portfolio || rule.key.contains(':')) == broker
            },
            |rule, quote| rule.metric.value(quote, portfolio),
        )
    }

    pub fn reference_readings(&mut self, quotes: &[Quote], prices: &Prices) -> Vec<String> {
        self.observe_readings(
            quotes,
            |rule| (rule.usd || rule.public_ars) && rule.metric == Metric::Price,
            |rule, quote| rule.value(quote, None, prices),
        )
    }

    fn observe_readings(
        &mut self,
        quotes: &[Quote],
        applies: impl Fn(&Rule) -> bool,
        value: impl Fn(&Rule, Option<&Quote>) -> Option<Decimal>,
    ) -> Vec<String> {
        let mut messages = vec![];
        let mut changed = false;
        for rule in &mut self.alerts {
            if !applies(rule) {
                continue;
            }
            let quote = quotes.iter().find(|q| q.key() == rule.key);
            let was_active = rule.active();
            if rule.observe(value(rule, quote)) {
                messages.push(rule.message());
            }
            changed |= rule.active() != was_active;
        }
        if changed && self.save().is_err() {
            eprintln!("Could not save alert state");
        }
        messages
    }
}

pub fn local(value: Decimal) -> String {
    if value.normalize().scale() > 2 {
        value.normalize().to_string().replace('.', ",")
    } else {
        pesos(value)
    }
}

pub fn number(input: &str) -> Option<Decimal> {
    let clean = input.trim().trim_end_matches('%');
    let unsigned = clean.strip_prefix(['-', '+']).unwrap_or(clean);
    let mut parts = unsigned.split(',');
    let whole = parts.next()?;
    let fraction = parts.next().unwrap_or("");
    if parts.next().is_some() || fraction.len() > 8 || !fraction.bytes().all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let mut groups = whole.split('.');
    let first = groups.next()?;
    if first.is_empty()
        || !first.bytes().all(|c| c.is_ascii_digit())
        || (whole.contains('.') && first.len() > 3)
        || groups.any(|group| group.len() != 3 || !group.bytes().all(|c| c.is_ascii_digit()))
    {
        return None;
    }
    Decimal::from_str_exact(&clean.replace('.', "").replace(',', ".")).ok()
}

pub fn ticker(key: &str) -> &str {
    key.split(':').nth(1).unwrap_or(key)
}

pub fn reorder(items: &mut Vec<String>, source: &str, target: &str) {
    let Some(from) = items.iter().position(|item| item == source) else {
        return;
    };
    let Some(to) = items.iter().position(|item| item == target) else {
        return;
    };
    if from != to {
        let item = items.remove(from);
        items.insert(to, item);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_alerts_keep_their_currency_and_crossing_state() {
        let rule: Rule = serde_json::from_str(
            r#"{"key":"BTC","metric":"Price","above":true,"target":"100","reached":true}"#,
        )
        .unwrap();
        assert!(!rule.usd);
        assert!(rule.active());
        assert_eq!(rule.description(), "Precio ≥ 100,00 ARS");

        let native = Rule::new("NYSE:ABC:USD:stock", Metric::Price, true, 100.into());
        assert!(!native.usd);
        assert_eq!(native.description(), "Precio ≥ 100,00 USD");
    }

    #[test]
    fn crosses_once_and_rearms_only_after_an_observed_reversal() {
        let mut rule = Rule::new("BTC", Metric::Price, false, Decimal::from(100));
        assert!(!rule.observe(Some(101.into())));
        assert!(rule.observe(Some(100.into())));
        let mut restored: Rule =
            serde_json::from_slice(&serde_json::to_vec(&rule).unwrap()).unwrap();
        assert!(!restored.observe(None));
        assert!(!restored.observe(Some(98.into())));
        assert!(!restored.observe(Some(102.into())));
        assert!(restored.observe(Some(99.into())));
    }
    #[test]
    fn parses_argentine_thresholds_without_rounding_or_ambiguous_grouping() {
        assert_eq!(number("1.234.567,89"), Some(Decimal::new(123456789, 2)));
        assert_eq!(number("-0,005%"), Some(Decimal::new(-5, 3)));
        for invalid in ["1.5", "3.02.25", "1,23,4", "1e4", "-", "1,000000001"] {
            assert_eq!(number(invalid), None);
        }
    }
}
