use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
    env, fs,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    sync::mpsc::Sender,
    thread,
    time::Duration,
};

use jiff::{
    Timestamp,
    tz::{TimeZone, offset},
};
use rmcp::{
    RoleClient, ServiceExt, model::CallToolRequestParams, service::RunningService,
    transport::TokioChildProcess,
};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, de::DeserializeOwned};
use tokio::{
    runtime::Builder,
    sync::mpsc::{self, UnboundedReceiver, UnboundedSender},
    time::{Instant, sleep_until, timeout},
};

const CRYPTO: &str = "Cripto";
const POLL_INTERVAL: Duration = Duration::from_secs(60);
const MCP_ERROR: &str = "Sin conexión al MCP";
const TOKEN_ERROR: &str = "Renová el token de IOL";
type Client = RunningService<RoleClient, ()>;

pub enum Command {
    Track(Vec<String>),
    Refresh,
    Pause(bool),
}

pub enum Event {
    Loading,
    Catalog(Vec<String>),
    Quotes(Vec<Quote>),
    Prices(crate::prices::Prices),
    Broker {
        catalog: Vec<String>,
        quotes: Vec<Quote>,
        portfolio: Option<Decimal>,
        partial: bool,
    },
    BrokerError,
    QuoteError(String),
    Account(Account),
    Recent(Vec<RecentActivity>),
    Activity {
        title: String,
        detail: String,
    },
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Account {
    Disabled,
    Connected,
    Error(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RecentActivity {
    pub title: String,
    pub detail: String,
    pub date: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HistoricalChanges {
    pub change_percent7d: Option<Decimal>,
    pub change_percent30d: Option<Decimal>,
    pub change_percent1y: Option<Decimal>,
}

#[derive(Clone, Debug)]
pub struct Quote {
    pub symbol: String,
    pub market: String,
    pub currency: String,
    pub name: String,
    pub asset_type: String,
    pub price: Option<Decimal>,
    pub buy_price: Option<Decimal>,
    pub sell_price: Option<Decimal>,
    pub change_percent: Option<Decimal>,
    pub(crate) historical: HistoricalChanges,
    pub volume: Option<Decimal>,
    pub return_percent: Option<Decimal>,
    pub last: Option<String>,
    pub change: Option<(String, Ordering)>,
    pub buy: String,
    pub sell: String,
    pub time: String,
    pub sampled_at: Option<Timestamp>,
    pub direction: Ordering,
}

impl Quote {
    pub fn simulation_price(&self, buy: bool) -> Option<Decimal> {
        if self.buy_price.is_none() && self.sell_price.is_none() && self.market != CRYPTO {
            return self.price;
        }
        if buy { self.buy_price } else { self.sell_price }
    }

    pub fn key(&self) -> String {
        if self.market == CRYPTO {
            return self.symbol.clone();
        }
        format!(
            "{}:{}:{}:{}",
            self.market, self.symbol, self.currency, self.asset_type
        )
    }
}

pub fn simulate(quote: &Quote, buy: bool, quantity: Decimal) -> Option<String> {
    if quantity <= Decimal::ZERO || quote.currency.is_empty() {
        return None;
    }
    let unit = quote.simulation_price(buy)?;
    let total = unit
        .checked_mul(quantity)?
        .round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
    (total > Decimal::ZERO).then(|| format!("{} {}", quote.currency, pesos(total)))
}

pub fn start(server: PathBuf, send: Sender<Event>) -> UnboundedSender<Command> {
    let (commands, receive) = mpsc::unbounded_channel();
    thread::spawn(
        move || match Builder::new_current_thread().enable_all().build() {
            Ok(runtime) => runtime.block_on(watch(server, send, receive)),
            Err(_) => {
                let _ = send.send(Event::QuoteError(MCP_ERROR.into()));
                let _ = send.send(Event::Account(Account::Error(MCP_ERROR.into())));
                let _ = send.send(Event::BrokerError);
            }
        },
    );
    commands
}

async fn watch(server: PathBuf, send: Sender<Event>, mut commands: UnboundedReceiver<Command>) {
    let mut watcher = Watcher {
        prices: crate::prices::Prices::load(),
        ..Watcher::default()
    };
    let mut paused = false;
    let mut next_poll = Instant::now();
    loop {
        tokio::select! {
            biased;
            command = commands.recv() => {
                match command {
                    None => break,
                    Some(Command::Track(symbols)) => {
                        if watcher.symbols != symbols {
                            watcher.symbols = symbols;
                            next_poll = Instant::now();
                        }
                    }
                    Some(Command::Refresh) => next_poll = Instant::now(),
                    Some(Command::Pause(value)) => {
                        paused = value;
                        next_poll = Instant::now();
                    }
                }
            }
            () = async {
                sleep_until(next_poll).await;
                next_poll = Instant::now() + POLL_INTERVAL;
                watcher.poll(&server, &send).await;
            }, if !paused => {}
        }
    }
    if let Some(mut client) = watcher.client {
        let _ = client.close().await;
    }
}

#[derive(Default)]
struct Watcher {
    symbols: Vec<String>,
    client: Option<Client>,
    credentials: Option<Credentials>,
    crypto_prices: HashMap<String, Decimal>,
    broker_prices: HashMap<String, Decimal>,
    activity: ActivityHistory,
    prices: crate::prices::Prices,
}

impl Watcher {
    async fn poll(&mut self, server: &Path, send: &Sender<Event>) {
        let _ = send.send(Event::Loading);
        let credentials = match credentials() {
            Ok(Some(credentials)) => Some(credentials),
            Ok(None) => {
                let _ = send.send(Event::Account(Account::Disabled));
                None
            }
            Err(message) => {
                let _ = send.send(Event::Account(Account::Error(message.into())));
                let _ = send.send(Event::BrokerError);
                None
            }
        };
        let changed = credentials != self.credentials;
        if changed || self.client.as_ref().is_none_or(Client::is_closed) {
            self.client = None;
            self.credentials = credentials;
            self.client = connect(server, self.credentials.as_ref()).await;
        }
        let Some(client) = &self.client else {
            if self.credentials.is_some() {
                let _ = send.send(Event::Account(Account::Error(MCP_ERROR.into())));
                let _ = send.send(Event::BrokerError);
            }
            let _ = send.send(Event::QuoteError(MCP_ERROR.into()));
            let _ = send.send(Event::Prices(self.prices.clone()));
            return;
        };

        let (crypto, account, ()) = tokio::join!(
            fetch_quotes(client, send, &mut self.crypto_prices),
            async {
                if self.credentials.is_none() {
                    return Ok(());
                }
                let (activity, broker) = tokio::join!(
                    self.activity.fetch(client, send),
                    fetch_broker(client, send, &mut self.broker_prices, &self.symbols)
                );
                activity.and(broker)
            },
            async {
                let (snapshot, mep) = tokio::join!(
                    call(client, "get_crypto_market_snapshot"),
                    call(client, "get_mep_reference"),
                );
                self.prices.update(snapshot.ok(), mep.ok());
                let _ = send.send(Event::Prices(self.prices.clone()));
            }
        );
        if crypto.is_err() || account.is_err() {
            self.client = None;
        }
    }
}

#[derive(PartialEq)]
enum Credentials {
    Rest(String),
    Http(PathBuf),
}

fn credentials() -> Result<Option<Credentials>, &'static str> {
    if let Some(path) = env::var_os("IOL_MCP_HTTP_KEY_FILE") {
        return Ok(Some(Credentials::Http(path.into())));
    }
    if let Some(path) = env::var_os("IOL_API_ACCESS_TOKEN_FILE") {
        return Ok(Some(Credentials::Rest(read_token(Path::new(&path))?)));
    }
    #[cfg(target_os = "macos")]
    if env::var_os("IOL_API_ACCESS_TOKEN").is_none()
        && let Some(home) = env::var_os("HOME")
    {
        let key = PathBuf::from(home).join(".config/iol/crypto-mcp/pet.env");
        if key.is_file() {
            return Ok(Some(Credentials::Http(key)));
        }
    }
    Ok(env::var("IOL_API_ACCESS_TOKEN")
        .ok()
        .filter(|value| !value.is_empty())
        .map(Credentials::Rest))
}

fn read_token(path: &Path) -> Result<String, &'static str> {
    const INVALID: &str = "Revisá el archivo del token";
    if !path.is_file() {
        return Err(INVALID);
    }
    let file = fs::File::open(path).map_err(|_| INVALID)?;
    let metadata = file.metadata().map_err(|_| INVALID)?;
    if !metadata.is_file() || metadata.len() > 16_384 || metadata.permissions().mode() & 0o077 != 0
    {
        return Err(INVALID);
    }
    let token = std::io::read_to_string(file).map_err(|_| INVALID)?;
    let token = token.trim();
    if token.is_empty() || !token.bytes().all(|byte| byte.is_ascii_graphic()) {
        return Err(INVALID);
    }
    Ok(token.to_owned())
}

async fn connect(server: &Path, credentials: Option<&Credentials>) -> Option<Client> {
    let mut command = crate::private_mcp::command(server);
    match credentials {
        Some(Credentials::Rest(token)) => {
            command.env("IOL_API_ACCESS_TOKEN", token);
        }
        Some(Credentials::Http(path)) => {
            command.env("IOL_MCP_HTTP_KEY_FILE", path);
        }
        None => {}
    }
    let transport = TokioChildProcess::new(command).ok()?;
    timeout(Duration::from_secs(8), ().serve(transport))
        .await
        .ok()?
        .ok()
}

#[derive(Debug, PartialEq)]
enum Failure {
    Offline,
    Unauthorized,
    Unavailable,
}

async fn call<T: DeserializeOwned>(client: &Client, name: &'static str) -> Result<T, Failure> {
    call_with(client, name, Default::default()).await
}

async fn call_with<T: DeserializeOwned>(
    client: &Client,
    name: &'static str,
    arguments: serde_json::Map<String, serde_json::Value>,
) -> Result<T, Failure> {
    let request = CallToolRequestParams::new(name).with_arguments(arguments);
    let result = timeout(Duration::from_secs(20), client.call_tool(request))
        .await
        .map_err(|_| Failure::Offline)?
        .map_err(|_| Failure::Offline)?;
    if result.is_error == Some(true) {
        let denied = result
            .content
            .iter()
            .filter_map(|block| block.as_text())
            .any(|text| text.text.contains("HTTP 401") || text.text.contains("HTTP 403"));
        return Err(if denied {
            Failure::Unauthorized
        } else {
            Failure::Unavailable
        });
    }
    result.into_typed().map_err(|_| Failure::Unavailable)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reference {
    symbol: String,
    currency: String,
    #[serde(default, with = "rust_decimal::serde::str_option")]
    last_price: Option<Decimal>,
    #[serde(
        default,
        alias = "changePercent24h",
        with = "rust_decimal::serde::str_option"
    )]
    change_percent: Option<Decimal>,
    #[serde(flatten)]
    historical: HistoricalChanges,
    #[serde(default, alias = "volume24h", with = "rust_decimal::serde::str_option")]
    volume: Option<Decimal>,
    #[serde(default, with = "rust_decimal::serde::str_option")]
    buy_price: Option<Decimal>,
    #[serde(default, with = "rust_decimal::serde::str_option")]
    sell_price: Option<Decimal>,
    #[serde(default, with = "rust_decimal::serde::str_option")]
    return_percent: Option<Decimal>,
    #[serde(flatten)]
    instrument: Instrument,
}

#[derive(Deserialize)]
#[serde(untagged, rename_all_fields = "camelCase")]
enum Instrument {
    Crypto {
        legs: Vec<Leg>,
    },
    Broker {
        market: String,
        name: String,
        asset_type: String,
        updated_at: Option<Timestamp>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Leg {
    updated_at: Timestamp,
}

impl Reference {
    fn quote(self, prices: &mut HashMap<String, Decimal>) -> Option<Quote> {
        let mut quote = self.into_quote()?;
        quote.record_price(prices);
        Some(quote)
    }

    fn into_quote(self) -> Option<Quote> {
        let price = self.last_price.filter(|value| *value > Decimal::ZERO);
        let buy_price = self.buy_price.filter(|value| *value > Decimal::ZERO);
        let sell_price = self.sell_price.filter(|value| *value > Decimal::ZERO);
        if matches!((buy_price, sell_price), (Some(ask), Some(bid)) if ask < bid) {
            return None;
        }
        let (market, name, asset_type, updated) = match self.instrument {
            Instrument::Crypto { legs } => {
                if self.currency != "ARS" || buy_price.is_none() || sell_price.is_none() {
                    return None;
                }
                let oldest = legs.into_iter().map(|leg| leg.updated_at).min()?;
                (
                    CRYPTO.into(),
                    self.symbol.clone(),
                    CRYPTO.into(),
                    Some(oldest),
                )
            }
            Instrument::Broker {
                market,
                name,
                asset_type,
                updated_at,
            } => (market, name, asset_type, updated_at),
        };
        let display = |price: Option<Decimal>| price.map(pesos).unwrap_or_else(|| "—".into());
        Some(Quote {
            symbol: self.symbol,
            market,
            name,
            currency: self.currency,
            asset_type,
            price,
            buy_price,
            sell_price,
            volume: self.volume.filter(|value| *value >= Decimal::ZERO),
            return_percent: self.return_percent,
            change_percent: self.change_percent,
            historical: self.historical,
            last: price.map(pesos),
            change: self.change_percent.map(percentage),
            buy: display(buy_price),
            sell: display(sell_price),
            sampled_at: updated,
            time: updated
                .map(|time| local_time(time, "%H:%M"))
                .unwrap_or_else(|| "—".into()),
            direction: Ordering::Equal,
        })
    }
}

impl Quote {
    fn merge_market_quote(&mut self, mut market: Quote) {
        // Historical changes must travel with the T1 price they were computed from.
        if market.price.is_none() || (self.price.is_some() && market.sampled_at < self.sampled_at) {
            return;
        }
        market.return_percent = self.return_percent;
        if market.buy_price.is_none() && market.sell_price.is_none() {
            market.buy_price = self.buy_price;
            market.sell_price = self.sell_price;
            market.buy.clone_from(&self.buy);
            market.sell.clone_from(&self.sell);
        }
        if market.change_percent.is_none() && market.price == self.price {
            market.change_percent = self.change_percent;
            market.change.clone_from(&self.change);
        }
        *self = market;
    }

    fn record_price(&mut self, prices: &mut HashMap<String, Decimal>) {
        if let Some(current) = self.buy_price.or(self.price)
            && let Some(previous) = prices.insert(self.key(), current)
        {
            self.direction = current.cmp(&previous);
        }
    }
}

pub(crate) fn local_time(timestamp: Timestamp, pattern: &str) -> String {
    let zone = TimeZone::get("America/Argentina/Buenos_Aires")
        .unwrap_or_else(|_| offset(-3).to_time_zone());
    timestamp
        .to_zoned_datetime(zone)
        .strftime(pattern)
        .to_string()
}

pub fn pesos(value: Decimal) -> String {
    let rounded = value.round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
    let fixed = format!("{:.2}", rounded.abs());
    let (whole, fraction) = fixed.split_once('.').unwrap_or((&fixed, "00"));
    let mut result = if rounded < Decimal::ZERO {
        "−".to_string()
    } else {
        String::new()
    };
    for (index, digit) in whole.chars().enumerate() {
        if index > 0 && (whole.len() - index).is_multiple_of(3) {
            result.push('.');
        }
        result.push(digit);
    }
    format!("{result},{fraction}")
}

pub(crate) fn percentage(value: Decimal) -> (String, Ordering) {
    let rounded = value.round_dp_with_strategy(2, RoundingStrategy::MidpointAwayFromZero);
    let direction = rounded.cmp(&Decimal::ZERO);
    let sign = match direction {
        Ordering::Less => "−",
        Ordering::Greater => "+",
        Ordering::Equal => "",
    };
    (format!("{sign}{}%", pesos(rounded.abs())), direction)
}

#[derive(Deserialize)]
struct Watchlist {
    symbols: Vec<String>,
    quotes: Vec<serde_json::Value>,
}

impl Watchlist {
    fn publish(self, send: &Sender<Event>, prices: &mut HashMap<String, Decimal>) {
        // The catalog also contains stale pairs. Isolate malformed quotes to their own rows.
        let catalog: HashSet<_> = self.symbols.iter().collect();
        let quotes: Vec<_> = self
            .quotes
            .into_iter()
            .filter_map(|value| serde_json::from_value::<Reference>(value).ok())
            .filter(|item| {
                matches!(item.instrument, Instrument::Crypto { .. })
                    && catalog.contains(&item.symbol)
            })
            .filter_map(|item| item.quote(prices))
            .collect();
        let _ = send.send(Event::Catalog(self.symbols));
        let _ = send.send(if quotes.is_empty() {
            Event::QuoteError("Sin cotizaciones recientes".into())
        } else {
            Event::Quotes(quotes)
        });
    }
}

async fn fetch_quotes(
    client: &Client,
    send: &Sender<Event>,
    prices: &mut HashMap<String, Decimal>,
) -> Result<(), Failure> {
    match call::<Watchlist>(client, "get_crypto_watchlist").await {
        Ok(watchlist) => watchlist.publish(send, prices),
        Err(Failure::Offline) => {
            let _ = send.send(Event::QuoteError(MCP_ERROR.into()));
            return Err(Failure::Offline);
        }
        Err(_) => {
            let _ = send.send(Event::QuoteError("Sin cotizaciones recientes".into()));
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrokerWatchlist {
    #[serde(default)]
    catalog: Vec<String>,
    #[serde(default)]
    market_quotes: Vec<Reference>,
    #[serde(default)]
    unavailable: Vec<String>,
    quotes: Vec<Reference>,
    #[serde(with = "rust_decimal::serde::str_option")]
    portfolio_return_percent: Option<Decimal>,
}

impl BrokerWatchlist {
    fn event(self, prices: &mut HashMap<String, Decimal>) -> Event {
        // A position and a direct quote can describe the same instrument. Track
        // its price only once, after choosing the data that will be displayed.
        let mut quotes: Vec<_> = self
            .quotes
            .into_iter()
            .filter(|item| matches!(item.instrument, Instrument::Broker { .. }))
            .filter_map(Reference::into_quote)
            .collect();
        for reference in self.market_quotes {
            if !matches!(reference.instrument, Instrument::Broker { .. }) {
                continue;
            }
            if let Some(quote) = reference.into_quote() {
                if let Some(existing) = quotes
                    .iter_mut()
                    .find(|existing| existing.key() == quote.key())
                {
                    existing.merge_market_quote(quote);
                } else {
                    quotes.push(quote);
                }
            }
        }
        for quote in &mut quotes {
            quote.record_price(prices);
        }
        Event::Broker {
            catalog: self.catalog,
            quotes,
            portfolio: self.portfolio_return_percent,
            partial: !self.unavailable.is_empty(),
        }
    }
}

async fn fetch_broker(
    client: &Client,
    send: &Sender<Event>,
    prices: &mut HashMap<String, Decimal>,
    symbols: &[String],
) -> Result<(), Failure> {
    let mut args = serde_json::Map::new();
    if !symbols.is_empty() {
        args.insert("symbols".into(), serde_json::json!(symbols));
    }
    match call_with::<BrokerWatchlist>(client, "get_iol_watchlist", args).await {
        Ok(watchlist) => {
            let _ = send.send(watchlist.event(prices));
        }
        Err(error) => {
            let _ = send.send(Event::BrokerError);
            if error == Failure::Offline {
                return Err(error);
            }
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Activity {
    occurred_at: Timestamp,
    id: String,
    status: String,
    title: String,
    detail: String,
}

#[derive(Deserialize)]
struct Snapshot {
    events: Vec<Activity>,
}

#[derive(Default)]
struct ActivityHistory {
    initialized: bool,
    statuses: HashMap<String, (String, Instant)>,
}

impl ActivityHistory {
    async fn fetch(&mut self, client: &Client, send: &Sender<Event>) -> Result<(), Failure> {
        match call::<Snapshot>(client, "get_iol_account_activity").await {
            Ok(snapshot) => {
                let _ = send.send(Event::Account(Account::Connected));
                self.update(snapshot, send);
            }
            Err(error) => {
                let message = match error {
                    Failure::Offline => MCP_ERROR,
                    Failure::Unauthorized => TOKEN_ERROR,
                    Failure::Unavailable => "No pude leer tu actividad",
                };
                let _ = send.send(Event::Account(Account::Error(message.into())));
                if error == Failure::Offline {
                    return Err(error);
                }
            }
        }
        Ok(())
    }

    fn update(&mut self, snapshot: Snapshot, send: &Sender<Event>) {
        let recent = snapshot
            .events
            .iter()
            .map(|event| RecentActivity {
                title: event.title.clone(),
                detail: event.detail.clone(),
                date: local_time(event.occurred_at, "%d/%m"),
            })
            .collect();
        let _ = send.send(Event::Recent(recent));

        // Keep missing rows longer than the seven-day query window to avoid replaying them.
        self.statuses
            .retain(|_, (_, seen)| seen.elapsed() < Duration::from_secs(8 * 86_400));
        let now = Instant::now();
        // Newest first from IOL, oldest first for notifications.
        for activity in snapshot.events.into_iter().rev() {
            if self.initialized
                && self
                    .statuses
                    .get(&activity.id)
                    .is_none_or(|(status, _)| *status != activity.status)
            {
                let _ = send.send(Event::Activity {
                    title: activity.title,
                    detail: activity.detail,
                });
            }
            self.statuses.insert(activity.id, (activity.status, now));
        }
        self.initialized = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{io::Write, os::unix::fs::OpenOptionsExt, sync::mpsc::channel};

    #[test]
    fn notifies_only_new_activity_and_status_changes_after_first_snapshot() {
        let mut history = ActivityHistory::default();
        let (send, receive) = channel();
        let snapshot = |items: &[(&str, &str)]| Snapshot {
            events: items
                .iter()
                .map(|(id, status)| Activity {
                    occurred_at: "2026-01-02T01:00:00Z".parse().unwrap(),
                    id: id.to_string(),
                    title: id.to_string(),
                    status: status.to_string(),
                    detail: status.to_string(),
                })
                .collect(),
        };
        let pending = [("order:1", "pending")];
        history.update(snapshot(&pending), &send);
        let Event::Recent(first) = receive.try_recv().unwrap() else {
            panic!("Expected history without an alert")
        };
        assert_eq!(first[0].date, "01/01");
        history.update(snapshot(&[]), &send);
        history.update(snapshot(&pending), &send);
        assert!(
            receive
                .try_iter()
                .all(|event| matches!(event, Event::Recent(_)))
        );

        let updated = [("activity:2", "completed"), ("order:1", "finished")];
        history.update(snapshot(&updated), &send);
        history.update(snapshot(&updated), &send);
        let alerts: Vec<_> = receive
            .try_iter()
            .filter_map(|event| match event {
                Event::Activity { title, detail } => Some(format!("{title} {detail}")),
                Event::Recent(_) => None,
                _ => panic!("Unexpected event"),
            })
            .collect();
        assert_eq!(alerts, ["order:1 finished", "activity:2 completed"]);
    }

    #[test]
    fn uses_oldest_leg_in_argentina_and_compares_decimal_prices_by_symbol() {
        let mut prices = HashMap::new();
        let mut quote = |symbol: &str, buy: &str| {
            let reference = serde_json::from_value::<Reference>(json!({
                "lastPrice":"1234.50", "changePercent24h":"-0.41",
                "symbol": symbol, "currency": "ARS", "buyPrice": buy, "sellPrice": "1234.1",
                "legs": [{"updatedAt":"2026-01-02T02:04:06Z"}, {"updatedAt":"2026-01-01T23:00:00-03:00"}]
            })).unwrap();
            reference.quote(&mut prices).unwrap()
        };
        let first = quote("BTC", "123456789.995");
        assert_eq!(first.buy, "123.456.790,00");
        assert_eq!(first.sell, "1.234,10");
        assert_eq!(first.time, "23:00");
        assert_eq!(first.last.as_deref(), Some("1.234,50"));
        assert_eq!(first.change, Some(("−0,41%".into(), Ordering::Less)));
        assert_eq!(
            percentage(Decimal::new(-1, 3)),
            ("0,00%".into(), Ordering::Equal)
        );
        assert_eq!(
            percentage(Decimal::new(125, 2)),
            ("+1,25%".into(), Ordering::Greater)
        );
        assert_eq!(first.direction, Ordering::Equal);
        assert_eq!(quote("ETH", "2000").direction, Ordering::Equal);
        assert_eq!(quote("BTC", "123456789.994").direction, Ordering::Less);
    }

    #[test]
    fn preserves_catalog_gaps_and_simulates_both_sides_using_unrounded_quotes() {
        let watchlist: Watchlist = serde_json::from_value(json!({
            "symbols": ["ABC", "DEF", "GHI"],
            "quotes": [
                {"symbol":"ABC","currency":"ARS","buyPrice":"100.005","sellPrice":"98.974",
                 "lastPrice":null,"volume24h":"1234.0005","changePercent24h":"0.75",
                 "legs":[{"updatedAt":"2026-02-01T04:00:00Z"}]},
                {"symbol":"GHI","currency":"ARS","buyPrice":"bad","sellPrice":"20"}
            ]
        }))
        .unwrap();
        let (send, receive) = channel();
        watchlist.publish(&send, &mut HashMap::new());
        let Event::Catalog(symbols) = receive.try_recv().unwrap() else {
            panic!("Missing catalog")
        };
        assert_eq!(symbols, ["ABC", "DEF", "GHI"]);
        let Event::Quotes(quotes) = receive.try_recv().unwrap() else {
            panic!("Missing quotes")
        };
        assert_eq!(quotes.len(), 1);
        let quote = &quotes[0];
        assert_eq!(quote.key(), "ABC");
        assert_eq!(quote.price, None);
        assert_eq!(quote.volume, Some(Decimal::new(12340005, 4)));
        assert_eq!(quote.change_percent, Some(Decimal::new(75, 2)));
        assert_eq!(
            simulate(quote, true, Decimal::TEN).as_deref(),
            Some("ARS 1.000,05")
        );
        assert_eq!(
            simulate(quote, false, Decimal::TEN).as_deref(),
            Some("ARS 989,74")
        );
        assert_eq!(simulate(quote, true, Decimal::ZERO), None);
        assert_eq!(simulate(quote, true, Decimal::MAX), None);
    }

    #[test]
    fn shows_spy_once_without_adding_it_to_favorites_or_inventing_bids() {
        let watchlist: BrokerWatchlist = serde_json::from_value(json!({
            "portfolioReturnPercent":null,"quotes":[],
            "marketQuotes":[
                {"symbol":"SPY","market":"NYSE","currency":"USD","assetType":"ETF","name":"SPDR","lastPrice":"700"},
                {"symbol":"SPY","market":"BCBA","currency":"ARS","assetType":"CEDEAR","name":"SPDR","lastPrice":"50000"}
            ],"catalog":["NYSE:SPY:USD:ETF","BCBA:SPY:ARS:CEDEAR"]
        })).unwrap();
        let Event::Broker {
            quotes, catalog, ..
        } = watchlist.event(&mut HashMap::new())
        else {
            panic!("No market data")
        };
        assert_eq!(quotes.len(), 2);
        assert_eq!(catalog.len(), 2);
        assert_eq!(quotes[0].buy_price, None);
        assert_eq!(
            simulate(&quotes[0], true, Decimal::ONE).as_deref(),
            Some("USD 700,00")
        );
        let mut book = crate::book::Book::default();
        assert!(book.add_market_defaults(&quotes));
        assert_eq!(book.keys[0], "NYSE:SPY:USD:ETF");
        assert_eq!(
            book.symbols(Some("BCBA:SPY:ARS:CEDEAR")),
            ["BCBA:SPY", "NYSE:SPY"]
        );
        book.keys.remove(0);
        assert!(!book.add_market_defaults(&quotes));
    }

    #[test]
    fn uses_t1_changes_for_matching_positions_without_merging_listings_or_alert_periods() {
        use crate::{
            history::{History, Range},
            prices::Prices,
        };
        let snapshot: BrokerWatchlist = serde_json::from_value(json!({
            "portfolioReturnPercent":null,
            "quotes":[
                {"symbol":"SPY","market":"BCBA","currency":"ARS","assetType":"CEDEAR","name":"SPY",
                 "lastPrice":"99","buyPrice":"101","sellPrice":"98","returnPercent":"3.5"}
            ],
            "marketQuotes":[
                {"symbol":"SPY","market":"BCBA","currency":"ARS","assetType":"CEDEAR","name":"SPY",
                 "lastPrice":"100","changePercent":"1.25","changePercent7d":"-2.125",
                 "changePercent30d":"0","changePercent1y":"16","updatedAt":"2026-12-11T21:00:00Z"},
                {"symbol":"SPY","market":"NYSE","currency":"USD","assetType":"ETF","name":"SPY",
                 "lastPrice":"700","changePercent":"-1","changePercent7d":"2","changePercent30d":null}
            ]
        })).unwrap();
        let Event::Broker { quotes, .. } = snapshot.event(&mut HashMap::new()) else {
            panic!("Missing broker snapshot")
        };
        assert_eq!(quotes.len(), 2);
        let local = &quotes[0];
        let us = &quotes[1];
        assert_eq!(local.price, Some(100.into()));
        assert_eq!(local.buy_price, Some(101.into()));
        assert_eq!(local.sell_price, Some(98.into()));
        assert_eq!(local.return_percent, Some(Decimal::new(35, 1)));
        let history = History::default();
        let prices = Prices::default();
        let display = |quote: &Quote, range, usd| {
            prices
                .display(&quote.key(), Some(quote), &history, range, usd)
                .change
        };
        for (range, expected) in [
            (Range::Source, "+1,25%"),
            (Range::Day, "+1,25%"),
            (Range::Week, "−2,13%"),
            (Range::Month, "0,00%"),
            (Range::Year, "+16,00%"),
        ] {
            assert_eq!(display(local, range, false).unwrap().0, expected);
            assert_eq!(display(local, range, true).unwrap().0, expected);
        }
        assert_eq!(local.change_percent, Some(Decimal::new(125, 2)));
        assert_eq!(display(us, Range::Day, true).unwrap().0, "−1,00%");
        assert_eq!(display(us, Range::Week, true).unwrap().0, "+2,00%");
        assert_eq!(display(us, Range::Month, true), None);
        assert_eq!(display(us, Range::Year, true), None);
    }

    #[test]
    fn separates_broker_prices_by_instrument_and_preserves_missing_sides() {
        let watchlist: BrokerWatchlist = serde_json::from_value(json!({
            "portfolioReturnPercent": "-2.15",
            "quotes": [
                {"market":"BCBA", "symbol":"ABC", "assetType":"CEDEAR", "currency":"ARS", "name":"Ejemplo",
                "lastPrice":"1000", "changePercent":"1.20", "volume":"0", "buyPrice":null, "sellPrice":"995",
                "returnPercent":"-3.81", "updatedAt":"2026-02-01T18:00:00Z"},
                {"market":"NYSE", "symbol":"ABC", "assetType":"stock", "currency":"USD", "name":"Ejemplo",
                "lastPrice":"50", "changePercent":null, "volume":null, "buyPrice":"51", "sellPrice":null,
                "returnPercent":null, "updatedAt":null}
            ]
        })).unwrap();
        let Event::Broker {
            quotes, portfolio, ..
        } = watchlist.event(&mut HashMap::new())
        else {
            panic!("Missing broker snapshot")
        };
        assert_eq!(portfolio, Some(Decimal::new(-215, 2)));
        assert_eq!(quotes[0].key(), "BCBA:ABC:ARS:CEDEAR");
        assert_eq!(quotes[1].key(), "NYSE:ABC:USD:stock");
        assert_eq!(quotes[0].return_percent, Some(Decimal::new(-381, 2)));
        assert_eq!(quotes[0].buy, "—");
        assert_eq!(quotes[0].time, "15:00");
        assert_eq!(quotes[1].time, "—");
        assert_eq!(simulate(&quotes[0], true, Decimal::ONE), None);
        assert_eq!(
            simulate(&quotes[1], true, Decimal::ONE).as_deref(),
            Some("USD 51,00")
        );
    }

    #[test]
    fn converts_only_peso_positions_with_valid_mep_and_keeps_native_changes() {
        use crate::{
            history::{History, Range},
            prices::Prices,
        };
        let position = |currency: &str| {
            serde_json::from_value::<Reference>(json!({
                "market":"BCBA","symbol":"BTC","currency":currency,"assetType":"CEDEAR",
                "name":"Ejemplo","lastPrice":"3000","changePercent":"-2"
            }))
            .unwrap()
            .quote(&mut HashMap::new())
            .unwrap()
        };
        let history = History::default();
        let ars = position("ARS");
        let usd = position("USD");
        let display = |prices: &Prices, quote: &Quote| {
            prices.display(&quote.key(), Some(quote), &history, Range::Source, true)
        };
        let mut prices = Prices::default();
        assert_eq!(display(&prices, &ars).last, "—");
        for (rate, time) in [
            ("0", Timestamp::now()),
            ("1500", Timestamp::UNIX_EPOCH),
            ("1500", Timestamp::now()),
        ] {
            let mep = serde_json::from_value(
                json!({"sellPrice":rate,"updatedAt":time,"source":"DolarAPI"}),
            )
            .unwrap();
            prices.update(None, Some(mep));
            let displayed = display(&prices, &ars);
            if rate == "0" || time == Timestamp::UNIX_EPOCH {
                assert_eq!(displayed.last, "—");
                assert!(!displayed.estimated);
                continue;
            }
            assert_eq!(displayed.last, "≈ 2,00");
            assert!(displayed.estimated);
            assert_eq!(displayed.change, ars.change);
            assert_eq!(display(&prices, &usd).last, "3.000,00");
            assert!(!display(&prices, &usd).estimated);
        }
    }

    #[test]
    fn reads_rotated_credentials_only_from_a_private_file() -> std::io::Result<()> {
        let path = env::temp_dir().join(format!("iol-pet-token-test-{}", std::process::id()));
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)?;
        writeln!(file, "first")?;
        assert_eq!(read_token(&path).as_deref(), Ok("first"));
        fs::write(&path, "rotated")?;
        assert_eq!(read_token(&path).as_deref(), Ok("rotated"));
        file.set_permissions(fs::Permissions::from_mode(0o644))?;
        assert!(read_token(&path).is_err());
        fs::remove_file(path)
    }
}
