use crate::{
    Pet,
    book::number,
    interactions::Page,
    private_mcp::{Scope, connect, request},
    watcher::{Account, Quote},
};
use jiff::Timestamp;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    path::PathBuf,
    sync::mpsc,
    time::{Duration, Instant},
};
use tokio::{runtime::Builder, sync::oneshot, time::timeout};

const REVIEW_TIME: Duration = Duration::from_secs(55);
const EXPIRED: &str = "La revisión venció. Volvé a pedir una estimación.";
const UNAVAILABLE: &str =
    "IOL no pudo estimar esta compra. Verificá el mercado, la cantidad y el límite.";
pub const UNCERTAIN: &str =
    "Revisá tus órdenes en IOL antes de intentar otra compra. Tori no vuelve a enviarla.";

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Order {
    pub symbol: String,
    pub market: String,
    pub currency: String,
    #[serde(with = "rust_decimal::serde::str")]
    pub quantity: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub limit_price: Decimal,
}

impl Order {
    fn valid(&self) -> bool {
        matches!(self.market.as_str(), "BCBA" | "NYSE" | "NASDAQ")
            && matches!(self.currency.as_str(), "ARS" | "USD")
            && !self.symbol.is_empty()
            && self.quantity > Decimal::ZERO
            && self.quantity.is_integer()
            && self.limit_price > Decimal::ZERO
            && self.limit_price.scale() <= 8
            && self.quantity.checked_mul(self.limit_price).is_some()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preview {
    token: String,
    #[serde(flatten)]
    pub order: Order,
    pub due_date: String,
    settlement_term: String,
    #[serde(with = "rust_decimal::serde::str")]
    pub amount: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub commission: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub vat: Decimal,
    #[serde(with = "rust_decimal::serde::str")]
    pub market_fee: Decimal,
}

impl Preview {
    fn today(&self) -> bool {
        Timestamp::now()
            .in_tz("America/Argentina/Buenos_Aires")
            .is_ok_and(|now| now.date().to_string() == self.due_date)
    }
    fn matches(&self, order: &Order) -> bool {
        self.order == *order
            && order.valid()
            && self.today()
            && self.settlement_term == "T1"
            && !self.token.is_empty()
            && self.amount > Decimal::ZERO
            && [self.commission, self.vat, self.market_fee]
                .into_iter()
                .all(|n| n >= Decimal::ZERO)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    order_id: String,
}

#[derive(Default)]
pub enum Stage {
    #[default]
    Entry,
    Estimating,
    Review(Box<Preview>, Instant),
    Sending,
    Sent(String),
    Failed(&'static str),
    Uncertain,
}

pub struct Purchase {
    server: PathBuf,
    pub stage: Stage,
    pub quantity: Option<Decimal>,
    approval: Option<oneshot::Sender<()>>,
    events: Option<mpsc::Receiver<Stage>>,
}

impl Purchase {
    pub fn new(server: PathBuf) -> Self {
        Self {
            server,
            stage: Stage::Entry,
            quantity: None,
            approval: None,
            events: None,
        }
    }
    pub fn editable(&self) -> bool {
        matches!(
            self.stage,
            Stage::Review(..) | Stage::Failed(_) | Stage::Estimating
        )
    }
    pub fn sending(&self) -> bool {
        matches!(self.stage, Stage::Sending)
    }
    pub fn discard(&mut self) {
        if !self.sending() {
            self.approval = None;
            self.events = None;
            self.stage = Stage::Entry;
            self.quantity = None;
        }
    }
    fn estimate(&mut self, order: Order) {
        let (tx, events) = mpsc::channel();
        let (approval, click) = oneshot::channel();
        self.stage = Stage::Estimating;
        self.events = Some(events);
        self.approval = Some(approval);
        let server = self.server.clone();
        std::thread::spawn(move || {
            let Ok(runtime) = Builder::new_current_thread().enable_all().build() else {
                return;
            };
            runtime.block_on(async move {
                let mut client = match connect(&server, Scope::Purchases).await {
                    Ok(client) => client,
                    Err(error) => {
                        let _ = tx.send(Stage::Failed(error));
                        return;
                    }
                };
                let preview: Result<Preview, _> =
                    request(&client, "prepare_iol_purchase", json!(order), UNAVAILABLE).await;
                if let Ok(preview) = preview
                    && preview.matches(&order)
                {
                    let token = preview.token.clone();
                    // Only the original session may consume the click. Dropping this form cancels the receiver.
                    if tx
                        .send(Stage::Review(Box::new(preview), Instant::now()))
                        .is_ok()
                    {
                        match timeout(REVIEW_TIME, click).await {
                            Ok(Ok(())) => {
                                let receipt: Result<Receipt, _> = request(
                                    &client,
                                    "confirm_iol_purchase",
                                    json!({"token":token,"confirm":true}),
                                    UNCERTAIN,
                                )
                                .await;
                                let result = match receipt {
                                    Ok(sent) if !sent.order_id.trim().is_empty() => {
                                        Stage::Sent(sent.order_id)
                                    }
                                    _ => Stage::Uncertain,
                                };
                                let _ = tx.send(result);
                            }
                            Err(_) => {
                                let _ = tx.send(Stage::Failed(EXPIRED));
                            }
                            Ok(Err(_)) => {}
                        }
                    }
                } else {
                    let _ = tx.send(Stage::Failed(UNAVAILABLE));
                }
                let _ = client.close().await;
            });
        });
    }
    pub fn poll(&mut self) -> bool {
        let Some(events) = &self.events else {
            return false;
        };
        let next = match events.try_recv() {
            Ok(event) => event,
            Err(mpsc::TryRecvError::Empty) => return false,
            Err(_) if self.sending() => Stage::Uncertain,
            Err(_) => Stage::Failed(UNAVAILABLE),
        };
        if !matches!(next, Stage::Review(..)) {
            self.events = None;
            self.approval = None;
        }
        self.stage = next;
        true
    }
    fn approve(&mut self, order: &Order) {
        let Stage::Review(preview, started) = &self.stage else {
            return;
        };
        if !preview.matches(order) || started.elapsed() >= REVIEW_TIME {
            self.discard();
            self.stage = Stage::Failed(EXPIRED);
            return;
        }
        if self
            .approval
            .take()
            .is_some_and(|click| click.send(()).is_ok())
        {
            self.stage = Stage::Sending;
        } else {
            self.stage = Stage::Failed(EXPIRED);
        }
    }
}

pub fn supported(quote: &Quote) -> bool {
    matches!(quote.market.as_str(), "BCBA" | "NASDAQ" | "NYSE")
        && matches!(quote.currency.as_str(), "ARS" | "USD")
}

impl Pet {
    pub fn cancel_trade(&mut self) {
        if matches!(
            self.page,
            Page::Trade | Page::Review | Page::Receipt | Page::Purchase
        ) {
            self.navigate(Page::Market);
        }
    }
    pub fn can_purchase(&self) -> bool {
        !self.state.simulate_purchases
            && !self.state.paused
            && self.account == Some(Account::Connected)
            && self.selected().is_some_and(supported)
    }
    fn purchase_order(&self) -> Option<Order> {
        let quote = self.selected()?;
        let order = Order {
            symbol: quote.symbol.clone(),
            market: quote.market.clone(),
            currency: quote.currency.clone(),
            quantity: self.purchase.quantity?,
            limit_price: number(&self.workspace.entry)?.normalize(),
        };
        order.valid().then_some(order)
    }
    pub fn prepare_purchase(&mut self) {
        if !self.can_purchase() || !self.workspace.buy {
            self.workspace.notice = "Revisá la cuenta y el instrumento.".into();
            return;
        }
        if self.purchase.quantity.is_none() {
            let Some(quantity) =
                number(&self.workspace.entry).filter(|q| q.is_integer() && *q > Decimal::ZERO)
            else {
                self.workspace.notice = "Ingresá una cantidad entera positiva.".into();
                return;
            };
            self.purchase.quantity = Some(quantity.normalize());
            self.workspace.entry = self
                .selected()
                .and_then(|q| q.buy_price.or(q.price))
                .map(crate::book::local)
                .unwrap_or_default();
            self.workspace.replace_quantity = true;
            return;
        }
        let Some(order) = self.purchase_order() else {
            self.workspace.notice = "Ingresá un precio límite positivo.".into();
            return;
        };
        self.page = Page::Purchase;
        self.purchase.estimate(order);
    }
    pub fn submit_purchase_click(&mut self) {
        if self.page != Page::Purchase || !self.panel || !self.can_purchase() || !self.workspace.buy
        {
            return;
        }
        if let Some(order) = self.purchase_order() {
            self.purchase.approve(&order);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn order() -> Order {
        Order {
            symbol: "GGAL".into(),
            market: "BCBA".into(),
            currency: "ARS".into(),
            quantity: 2.into(),
            limit_price: Decimal::new(152535, 2),
        }
    }
    fn review(age: u64) -> (Purchase, oneshot::Receiver<()>) {
        let mut purchase = Purchase::new(PathBuf::new());
        let (tx, rx) = oneshot::channel();
        purchase.approval = Some(tx);
        let preview = Preview {
            order: order(),
            token: "fixture".into(),
            settlement_term: "T1".into(),
            due_date: Timestamp::now()
                .in_tz("America/Argentina/Buenos_Aires")
                .unwrap()
                .date()
                .to_string(),
            amount: 3050.into(),
            commission: 1.into(),
            vat: Decimal::ZERO,
            market_fee: Decimal::ZERO,
        };
        purchase.stage =
            Stage::Review(Box::new(preview), Instant::now() - Duration::from_secs(age));
        (purchase, rx)
    }
    #[test]
    fn mode_change_expiry_and_edited_limit_drop_purchase_approval() {
        for case in 0..3 {
            let (mut purchase, mut rx) = review(if case == 1 { 60 } else { 1 });
            let mut input = order();
            if case == 0 {
                purchase.discard();
            }
            if case == 2 {
                input.limit_price += Decimal::ONE;
            }
            purchase.approve(&input);
            assert!(!purchase.sending());
            assert!(rx.try_recv().is_err());
        }
    }
    #[test]
    fn only_one_click_can_reach_the_order_session() {
        let (mut purchase, mut rx) = review(1);
        purchase.approve(&order());
        purchase.approve(&order());
        assert!(purchase.sending());
        assert!(rx.try_recv().is_ok());
        assert!(rx.try_recv().is_err());
    }
}
