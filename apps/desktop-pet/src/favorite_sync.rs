use crate::private_mcp::{Client, Scope, connect, request};
use crate::{Pet, book::ticker, interactions::Page, watcher};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    path::PathBuf,
    sync::mpsc,
    time::{Duration, Instant},
};
use tokio::{
    runtime::Builder,
    sync::mpsc::{UnboundedSender, unbounded_channel},
};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq, Hash)]
pub struct Item {
    pub symbol: String,
    pub market: String,
}

impl Item {
    fn matches(&self, key: &str) -> bool {
        key.split_once(':')
            .is_some_and(|(market, _)| market == self.market && ticker(key) == self.symbol)
    }
}

#[derive(Clone, Debug, Deserialize)]
pub struct List {
    pub id: String,
    pub name: String,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub list_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub add: Vec<Item>,
    pub remove: Vec<Item>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    pub token: String,
    pub list_name: String,
    pub add: Vec<Item>,
    pub remove: Vec<Item>,
}

pub enum Command {
    Load,
    Prepare(Plan),
    Confirm(String),
    Cancel,
}
pub enum Event {
    Loaded(Vec<List>),
    Prepared(Preview),
    Saved,
    Failed(String),
}

#[derive(Deserialize)]
struct Lists {
    lists: Vec<List>,
}
#[derive(Deserialize)]
struct ResultCount {
    ok: bool,
    applied: usize,
}

struct Consent {
    token: String,
    expected: usize,
    started: Instant,
}

impl Consent {
    fn accepts(self, token: &str) -> bool {
        !token.is_empty() && self.token == token && self.started.elapsed() < Duration::from_secs(60)
    }
}

pub struct FavoriteSync {
    server: PathBuf,
    tx: Option<UnboundedSender<Command>>,
    rx: Option<mpsc::Receiver<Event>>,
    pending: bool,
    pub saving: bool,
}

impl FavoriteSync {
    pub fn new(server: PathBuf) -> Self {
        Self {
            server,
            tx: None,
            rx: None,
            pending: false,
            saving: false,
        }
    }

    pub fn send(&mut self, command: Command) {
        if self.saving {
            return;
        }
        match command {
            Command::Cancel => {
                self.tx = None;
                self.rx = None;
                self.pending = false;
                return;
            }
            Command::Load => {
                // Replacing both channels discards late replies from a cancelled editor.
                let (tx, mut commands) = unbounded_channel();
                let (events, rx) = mpsc::channel();
                self.rx = Some(rx);
                self.tx = Some(tx);
                let server = self.server.clone();
                std::thread::spawn(move || {
                    let Ok(runtime) = Builder::new_current_thread().enable_all().build() else {
                        return;
                    };
                    runtime.block_on(async move {
                        let mut consent = None;
                        let mut client = None;
                        while let Some(command) = commands.recv().await {
                            if client.is_none() {
                                match connect(&server, Scope::Favorites).await {
                                    Ok(connection) => client = Some(connection),
                                    Err(reason) => {
                                        if events.send(Event::Failed(reason.into())).is_err() {
                                            break;
                                        }
                                        continue;
                                    }
                                }
                            }
                            let Some(connection) = client.as_ref() else {
                                break;
                            };
                            let event = execute(connection, &mut consent, command)
                                .await
                                .unwrap_or_else(|reason| Event::Failed(reason.into()));
                            if events.send(event).is_err() {
                                break;
                            }
                        }
                        if let Some(mut client) = client {
                            let _ = client.close().await;
                        }
                    });
                });
            }
            _ if self.pending => return,
            Command::Confirm(_) => self.saving = true,
            Command::Prepare(_) => {}
        }
        self.pending = true;
        if let Some(tx) = &self.tx {
            let _ = tx.send(command);
        }
    }

    pub fn receive(&mut self) -> Option<Event> {
        if !self.pending {
            return None;
        }
        let event = match self.rx.as_ref().map(mpsc::Receiver::try_recv) {
            Some(Ok(event)) => event,
            Some(Err(mpsc::TryRecvError::Empty)) => return None,
            _ if self.saving => Event::Failed(UNCERTAIN.into()),
            _ => Event::Failed(UNAVAILABLE.into()),
        };
        self.pending = false;
        self.saving = false;
        Some(event)
    }
}

const UNAVAILABLE: &str = "No pude leer los favoritos de IOL.";
const UNCERTAIN: &str =
    "No pude verificar el resultado. Revisá tus favoritos en IOL antes de reintentar.";

async fn execute(
    client: &Client,
    consent: &mut Option<Consent>,
    command: Command,
) -> Result<Event, &'static str> {
    let current = consent.take();
    match command {
        Command::Load => {
            let data: Lists = request(client, "get_iol_favorites", json!({}), UNAVAILABLE).await?;
            Ok(Event::Loaded(data.lists))
        }
        Command::Prepare(plan) => {
            let failure = "No pude preparar los cambios. Revisá la lista y los símbolos.";
            let preview: Preview = request(
                client,
                "prepare_iol_favorites",
                serde_json::to_value(&plan).map_err(|_| failure)?,
                failure,
            )
            .await?;
            if preview.token.is_empty()
                || (plan.list_id.is_none() && preview.list_name.trim().is_empty())
                || plan
                    .name
                    .as_ref()
                    .is_some_and(|name| name.trim() != preview.list_name)
                || preview.add != plan.add
                || preview.remove != plan.remove
            {
                return Err("Los cambios no coinciden con la edición. Volvé a revisar.");
            }
            *consent = Some(Consent {
                token: preview.token.clone(),
                expected: preview.add.len() + preview.remove.len(),
                started: Instant::now(),
            });
            Ok(Event::Prepared(preview))
        }
        Command::Confirm(token) => {
            let expected = current.as_ref().map(|pending| pending.expected);
            if !current.is_some_and(|pending| pending.accepts(&token)) {
                return Err("La confirmación venció. Volvé a revisar los cambios.");
            }
            let response: ResultCount = request(
                client,
                "confirm_iol_favorites",
                json!({"token":token,"confirm":true}),
                UNCERTAIN,
            )
            .await?;
            if !response.ok || Some(response.applied) != expected {
                return Err(UNCERTAIN);
            }
            Ok(Event::Saved)
        }
        Command::Cancel => Err(UNAVAILABLE),
    }
}

// Favorites are identified by market and ticker. The feed supplies type and currency
// later. A portfolio may also hold a different instrument with the same symbol.
fn resolve_key(key: &str, quotes: &[watcher::Quote]) -> Option<String> {
    let (market, symbol) = key.strip_suffix("::")?.split_once(':')?;
    let mut matches = quotes
        .iter()
        .filter(|q| q.symbol == symbol && q.market == market);
    let instrument = matches.next()?;
    if instrument.currency.is_empty() || matches.next().is_some() {
        return None;
    }
    Some(instrument.key())
}

impl Pet {
    pub fn resolve_favorite_keys(&mut self) {
        let mut changed = false;
        for key in &mut self.book.keys {
            let Some(next) = resolve_key(key, &self.quotes) else {
                continue;
            };
            if self.book.selected == *key {
                self.book.selected = next.clone();
            }
            for draft in &mut self.workspace.draft {
                if draft == key {
                    *draft = next.clone();
                }
            }
            for rule in &mut self.book.alerts {
                if &rule.key == key {
                    rule.key = next.clone();
                }
            }
            *key = next;
            changed = true;
        }
        if changed {
            let mut seen = std::collections::HashSet::new();
            self.book.keys.retain(|key| seen.insert(key.clone()));
            self.persist();
        }
    }

    pub fn finish_favorites(&mut self, added: &[Item], removed: &[Item]) {
        let draft = &mut self.workspace.draft;
        draft.retain(|key| !removed.iter().any(|item| item.matches(key)));
        for item in added {
            if draft.iter().any(|key| item.matches(key)) {
                continue;
            }
            let provisional = format!("{}:{}::", item.market, item.symbol);
            draft.push(resolve_key(&provisional, &self.quotes).unwrap_or(provisional));
        }
        self.navigate(Page::Editor);
        if self.workspace.draft.is_empty() {
            self.workspace.notice =
                "IOL actualizado. Elegí un símbolo para la lista de Tori.".into();
        } else {
            self.save_local_list();
            if self.page == Page::Editor {
                self.workspace.notice = "IOL actualizado. Falta guardar la lista local.".into();
            }
        }
        if !self.state.paused {
            let _ = self.commands.send(watcher::Command::Refresh);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn favorites_do_not_remove_another_market_or_a_crypto_with_the_same_ticker() {
        let item = Item {
            market: "BCBA".into(),
            symbol: "ABC".into(),
        };
        assert!(item.matches("BCBA:ABC:ARS:CEDEAR"));
        assert!(item.matches("BCBA:ABC::"));
        assert!(!item.matches("NASDAQ:ABC:USD:Stock"));
        assert!(!item.matches("ABC"));
    }

    #[test]
    fn an_approval_only_applies_to_its_recent_preview() {
        let make = |age| Consent {
            token: "plan-a".into(),
            expected: 1,
            started: Instant::now() - Duration::from_secs(age),
        };
        assert!(make(1).accepts("plan-a"));
        assert!(!make(1).accepts("plan-b"));
        assert!(!make(61).accepts("plan-a"));
    }
}
