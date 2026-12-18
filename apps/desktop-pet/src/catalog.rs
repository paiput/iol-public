use crate::{Pet, book::ticker};
use std::collections::HashMap;

const NAMES: &[(&str, &[&str])] = &[
    (
        "BTC",
        &[
            "bitcoin",
            "bitcoins",
            "bit coin",
            "be te ce",
            "b.t.c",
            "bit coins",
        ],
    ),
    ("ETH", &["ethereum", "ether", "eter", "e te hache", "e.t.h"]),
    ("SOL", &["solana"]),
    ("USDC", &["usd coin"]),
    ("USDT", &["tether"]),
    ("DOT", &["polkadot"]),
    ("EURC", &["euro coin"]),
    ("HYPE", &["hyperliquid"]),
    ("LINK", &["chainlink"]),
    ("LTC", &["litecoin"]),
    ("PAXG", &["pax gold"]),
    ("POL", &["polygon"]),
    ("PYUSD", &["paypal usd"]),
    ("RPC", &["ripio coin"]),
    ("TRX", &["tron"]),
    ("UNI", &["uniswap"]),
    ("WLD", &["worldcoin"]),
    ("ZK", &["zksync"]),
    ("XRP", &["ripple"]),
    ("SPY", &["spy", "spdr", "ese pe i griega"]),
    ("GGAL", &["galicia", "grupo financiero galicia"]),
    ("NVDA", &["nvidia", "envidia"]),
    ("AAPL", &["apple"]),
    ("MSFT", &["microsoft"]),
    ("TSLA", &["tesla"]),
    ("AMZN", &["amazon"]),
    ("MELI", &["mercado libre", "mercadolibre"]),
];

pub fn spoken_symbol(name: &str) -> String {
    NAMES
        .iter()
        .find(|(_, aliases)| aliases.contains(&name))
        .map_or_else(|| name.to_uppercase(), |(symbol, _)| (*symbol).into())
}

fn normalized(name: &str) -> String {
    name.trim()
        .to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('í', "i")
        .replace('ó', "o")
        .replace(['ú', 'ü'], "u")
}

fn matches_name(key: &str, query: &str, name: Option<&str>) -> bool {
    let symbol_name = ticker(key);
    query.is_empty()
        || key.to_lowercase().contains(query)
        || name.is_some_and(|s| normalized(s).contains(query))
        || NAMES.iter().any(|(symbol, aliases)| {
            *symbol == symbol_name && aliases.iter().any(|s| s.contains(query))
        })
}

impl Pet {
    pub fn instrument_candidates(&self, include_saved: bool) -> Vec<String> {
        let query = normalized(&self.workspace.entry);
        let mut results = self.workspace.catalog.clone();
        results.extend(self.workspace.broker_catalog.iter().cloned());
        let names: HashMap<_, _> = self
            .quotes
            .iter()
            .map(|quote| (quote.key(), quote.name.as_str()))
            .collect();
        results.extend(names.keys().cloned());
        results.extend(self.prices.symbols());
        if include_saved {
            results.extend(self.book.keys.iter().cloned());
        }
        results.sort();
        results.dedup();
        results.retain(|key| {
            (include_saved || !self.workspace.draft.contains(key))
                && (query.is_empty() || matches_name(key, &query, names.get(key).copied()))
        });
        let upper = query.to_uppercase();
        results.sort_by_cached_key(|key| {
            (
                ticker(key) != upper,
                !ticker(key).starts_with(&upper),
                self.book
                    .keys
                    .iter()
                    .position(|k| k == key)
                    .unwrap_or(usize::MAX),
            )
        });
        results
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn name_search_and_speech_find_the_same_listed_assets() {
        for (query, key) in [
            ("solana", "SOL"),
            ("ethereum", "ETH"),
            ("mercado libre", "NASDAQ:MELI:USD:Stock"),
        ] {
            assert!(matches_name(key, query, None));
            assert_eq!(spoken_symbol(query), ticker(key));
        }
        assert!(matches_name(
            "BCBA:PAMP:ARS:Stock",
            "energia",
            Some("Pampa Energía")
        ));
        assert!(!matches_name("SOL", "bitcoin", None));
    }
}
