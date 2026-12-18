use crate::{
    Action, Metric, Mood, Pet,
    book::number,
    watcher::{Quote, simulate},
};
use gpui::{Context, KeyDownEvent, Window};
use rust_decimal::Decimal;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Page {
    Market,
    Account,
    Alerts,
    Editor,
    Favorites,
    WriteCommand,
    Alert,
    AlertPicker,
    Trade,
    Purchase,
    Review,
    Receipt,
}

impl Page {
    pub fn is_root(self) -> bool {
        matches!(self, Self::Market | Self::Account | Self::Alerts)
    }
}

#[derive(Default)]
pub struct Workspace {
    pub catalog: Vec<String>,
    pub broker_catalog: Vec<String>,
    pub draft: Vec<String>,
    pub entry: String,
    pub cursor: crate::text_field::Cursor,
    pub browse: bool,
    pub panel_by_pointer: bool,
    pub pointer_navigations: usize,
    pub ranges: bool,
    pub partial: bool,
    pub instrument: Option<String>,
    pub replace_quantity: bool,
    pub notice: String,
    pub portfolio: Option<Decimal>,
    pub broker_error: bool,
    pub metric: Metric,
    pub alert_metrics: bool,
    pub metric_preview: Option<Metric>,
    pub metric_by_pointer: bool,
    pub alert_usd: bool,
    pub direction_chosen: bool,
    pub alert_origin: Option<Page>,
    pub pending_target: String,
    pub pending_command: bool,
    pub above: bool,
    pub buy: bool,
    pub limit: Option<SimulationLimit>,
    pub review: Option<Estimate>,
    pub alert_message: Option<String>,
    #[cfg(target_os = "macos")]
    pub listening: bool,
    #[cfg(target_os = "macos")]
    gesture: Option<GestureQuote>,
}

#[cfg(target_os = "macos")]
#[derive(PartialEq)]
struct GestureQuote {
    key: String,
    currency: String,
    price: Decimal,
    buy: bool,
}

pub struct SimulationLimit {
    pub price: Decimal,
    pub currency: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct SimulationQuantity(Decimal);

impl SimulationQuantity {
    const PRECISION: u32 = 6;

    fn new(value: Decimal) -> Option<Self> {
        (value.scale() <= Self::PRECISION
            && value > Decimal::ZERO
            && value <= Decimal::ONE_THOUSAND)
            .then_some(Self(value))
    }

    pub fn parse(entry: &str) -> Option<Self> {
        Self::new(number(entry)?)
    }

    fn initial(price: Decimal) -> Option<Self> {
        // One unit is the usual draft. A sub-cent price may need more to round to a cent.
        if price <= Decimal::ZERO {
            return None;
        }
        let units = Decimal::new(5, 3).checked_div(price)?.ceil();
        Self::new(units.max(Decimal::ONE))
    }

    pub fn value(self) -> Decimal {
        self.0
    }

    pub fn total(self, quote: &Quote, buy: bool) -> Option<String> {
        simulate(quote, buy, self.0)
    }

    pub fn step(self, direction: i32) -> Decimal {
        let scale = if self.0.scale() > 2 {
            self.0.scale()
        } else if !self.0.is_integer() || (direction < 0 && self.0 == Decimal::ONE) {
            2
        } else {
            0
        };
        Decimal::new(i64::from(direction), scale)
    }

    pub fn adjust(entry: &str, direction: i32) -> Option<Self> {
        if entry.is_empty() {
            return Self::new(Decimal::from(direction));
        }
        let current = Self::parse(entry)?;
        Self::new(current.0.checked_add(current.step(direction))?)
    }

    fn entry(self) -> String {
        // Keep the typed scale across steps such as 0,009999 → 0,010000 → 0,010001.
        self.0.to_string().replace('.', ",")
    }

    #[cfg(any(target_os = "macos", test))]
    fn millionths(self) -> u32 {
        let mut value = self.0;
        value.rescale(Self::PRECISION);
        u32::try_from(value.mantissa()).expect("validated simulation quantity fits in u32")
    }

    #[cfg(any(target_os = "macos", test))]
    fn from_millionths(value: u32) -> Option<Self> {
        Self::new(Decimal::new(i64::from(value), Self::PRECISION).normalize())
    }
}

#[derive(PartialEq)]
pub struct Estimate {
    pub currency: String,
    pub key: String,
    pub price: Decimal,
    pub quantity: Decimal,
    pub total: String,
    pub buy: bool,
}

impl Pet {
    pub fn navigate(&mut self, page: Page) {
        if self.page == Page::Alerts && page != Page::Alerts {
            self.workspace.alert_message = None;
        }
        if self.page == Page::Favorites && page != Page::Favorites {
            self.favorite_sync
                .send(crate::favorite_sync::Command::Cancel);
            self.favorites = Default::default();
        }
        self.purchase.discard();
        #[cfg(target_os = "macos")]
        self.cancel_gestures();
        self.page = page;
        self.workspace.limit = None;
        self.workspace.instrument = None;
        self.workspace.browse = false;
        self.workspace.ranges = false;
        self.workspace.alert_metrics = false;
        self.workspace.pending_target.clear();
        self.workspace.pending_command = false;
        self.workspace.replace_quantity = false;
        self.workspace.notice.clear();
        self.workspace.entry.clear();
        self.workspace.review = None;
    }

    pub fn quote(&self, key: &str) -> Option<&Quote> {
        self.quotes.iter().find(|quote| quote.key() == key)
    }

    pub fn selected_key(&self) -> &str {
        self.workspace
            .instrument
            .as_deref()
            .unwrap_or(&self.book.selected)
    }

    pub fn selected(&self) -> Option<&Quote> {
        self.quote(self.selected_key())
    }

    pub fn persist(&mut self) {
        if self.book.save().is_err() {
            self.workspace.notice = "No pude guardar los cambios.".into();
        }
    }

    pub fn receive_prices(&mut self, quotes: Vec<Quote>, broker: bool, cx: &mut Context<Self>) {
        if let Err(error) = self.history.record(&quotes) {
            eprintln!("Could not persist quote history: {error}");
        }
        let messages = self
            .book
            .readings(&quotes, self.workspace.portfolio, broker);
        self.quotes
            .retain(|quote| (quote.market == "Cripto") == broker);
        self.quotes.extend(quotes);
        if broker {
            self.resolve_favorite_keys();
        }
        self.notify_alerts(messages, cx);
        if broker {
            self.check_reference_alerts(cx);
        }
    }

    pub fn check_reference_alerts(&mut self, cx: &mut Context<Self>) {
        let messages = self.book.reference_readings(&self.quotes, &self.prices);
        self.notify_alerts(messages, cx);
    }

    pub fn notify_alerts(&mut self, messages: Vec<String>, cx: &mut Context<Self>) {
        for message in messages {
            self.react(Mood::Alert);
            self.workspace.alert_message = Some(message.clone());
            cx.show_system_notification(gpui::SystemNotification {
                tag: "iol-alert".into(),
                title: "IOL · Se alcanzó tu objetivo".into(),
                body: message.into(),
                actions: vec![],
            });
        }
    }

    pub fn track_symbols(&self, preview: Option<&str>) {
        let _ = self
            .commands
            .send(crate::watcher::Command::Track(self.book.symbols(preview)));
    }

    pub fn candidates(&self) -> Vec<String> {
        self.instrument_candidates(false)
    }

    pub fn save_local_list(&mut self) {
        let mut next = self.book.clone();
        next.keys = self.workspace.draft.clone();
        next.market_defaults_added = true;
        if !next.keys.contains(&next.selected) {
            let Some(first) = next.keys.first() else {
                self.workspace.notice = "Elegí al menos un símbolo.".into();
                return;
            };
            next.selected = first.clone();
        }
        if next.save().is_err() {
            self.workspace.notice =
                "No pude guardar la lista. Conservé tus cambios para que reintentes.".into();
            return;
        }
        self.book = next;
        self.track_symbols(None);
        self.navigate(Page::Market);
    }

    // A hypothetical limit applies to this draft only. Keep the live book and broker
    // quotes untouched, including the ARS book used for crypto alerts.
    pub fn simulation_quote(&self) -> Option<std::borrow::Cow<'_, Quote>> {
        let quote = self.selected()?;
        let Some(limit) = &self.workspace.limit else {
            return Some(std::borrow::Cow::Borrowed(quote));
        };
        if !self.state.simulate_purchases || self.workspace.instrument.is_none() {
            return None;
        }
        let mut draft = quote.clone();
        draft.currency.clone_from(&limit.currency);
        draft.buy_price = Some(limit.price);
        draft.sell_price = Some(limit.price);
        Some(std::borrow::Cow::Owned(draft))
    }

    fn estimate(&self) -> Option<Estimate> {
        let quote = self.simulation_quote()?;
        let quantity = SimulationQuantity::parse(&self.workspace.entry)?;
        let buy = self.workspace.buy;
        Some(Estimate {
            currency: quote.currency.clone(),
            key: quote.key(),
            quantity: quantity.0,
            buy,
            price: quote.simulation_price(buy)?,
            total: quantity.total(&quote, buy)?,
        })
    }

    pub fn interact(&mut self, action: Action) {
        #[cfg(target_os = "macos")]
        if matches!(
            action,
            Action::Trade(_) | Action::Review | Action::Adjust(_)
        ) {
            self.cancel_gestures();
        }
        self.workspace.notice.clear();
        match action {
            Action::Select(index) => {
                if let Some(key) = self.book.keys.get(index) {
                    self.book.selected = key.clone();
                    self.persist();
                }
            }
            Action::EditList | Action::AddSymbol => {
                if self.page != Page::Editor {
                    self.navigate(Page::Editor);
                    self.workspace.draft = self.book.keys.clone();
                }
                self.workspace.browse = matches!(action, Action::AddSymbol);
                self.workspace.entry.clear();
            }
            Action::ClearEntry => {
                self.workspace.entry.clear();
                self.workspace.replace_quantity = false;
            }
            Action::Browse(active) => {
                self.workspace.browse = active;
                self.workspace.entry.clear();
            }
            Action::Adjust(delta) if self.page == Page::Trade && self.state.simulate_purchases => {
                if let Some(next) = SimulationQuantity::adjust(&self.workspace.entry, delta) {
                    self.workspace.entry = next.entry();
                    self.workspace.replace_quantity = true;
                }
            }
            Action::SaveList => self.save_local_list(),
            Action::Back => match self.page {
                Page::Trade if self.purchase.quantity.is_some() => {
                    self.workspace.entry = self
                        .purchase
                        .quantity
                        .take()
                        .unwrap_or_default()
                        .to_string();
                    self.workspace.replace_quantity = true;
                }
                Page::Purchase if self.purchase.editable() => {
                    let quantity = self.purchase.quantity;
                    self.purchase.discard();
                    self.purchase.quantity = quantity;
                    self.page = Page::Trade;
                }
                Page::Review => {
                    self.page = Page::Trade;
                    self.workspace.review = None;
                }
                Page::Alert => self.navigate(self.workspace.alert_origin.unwrap_or(Page::Alerts)),
                Page::AlertPicker => self.close_picker(),
                Page::WriteCommand => self.navigate(Page::Alerts),
                _ => self.navigate(Page::Market),
            },
            Action::NewAlert => self.start_alert(),
            Action::PickAlert => self.open_picker(String::new()),
            Action::PickInstrument(index) => self.pick_instrument(index),
            Action::AlertMetrics => {
                self.workspace.alert_metrics = !self.workspace.alert_metrics;
                self.workspace.metric_preview = None;
                self.workspace.metric_by_pointer = false;
            }
            Action::AlertUsd(usd) if self.can_switch_alert_currency() => {
                if self.workspace.alert_usd != usd {
                    self.workspace.alert_usd = usd;
                    self.reset_target();
                }
            }
            Action::OffsetAlert(percent) => self.offset_target(percent),
            Action::SetMetric(metric) => {
                self.workspace.alert_metrics = false;
                if self.workspace.metric != metric {
                    self.workspace.metric = metric;
                    self.reset_target();
                }
            }
            Action::Direction(above) => {
                self.workspace.above = above;
                self.workspace.direction_chosen = true;
            }
            Action::RemoveAlert(index) if index < self.book.alerts.len() => {
                self.book.alerts.remove(index);
                self.track_symbols(None);
                self.workspace.alert_message = None;
                self.persist();
            }
            Action::Dividends => {
                self.book.dividends = !self.book.dividends;
                self.persist();
            }
            Action::Trade(false) if !self.state.simulate_purchases => {
                self.workspace.notice =
                    "Desactivá el envío de órdenes para calcular una venta.".into();
            }
            Action::Trade(buy) => {
                if self.page != Page::Trade {
                    self.navigate(Page::Trade);
                    self.workspace.entry = "1".into();
                    self.workspace.replace_quantity = true;
                }
                self.workspace.buy = buy;
            }
            Action::Review if self.page == Page::Trade && !self.state.simulate_purchases => {
                self.prepare_purchase()
            }
            Action::Review if self.page == Page::Trade => {
                if let Some(estimate) = self.estimate().filter(|_| !self.state.paused) {
                    self.workspace.review = Some(estimate);
                    self.page = Page::Review;
                } else {
                    self.workspace.notice = "Revisá la cantidad y el precio disponible.".into();
                }
            }
            Action::Confirm if self.page == Page::Review && self.state.simulate_purchases => {
                if !self.state.paused
                    && self.workspace.review.is_some()
                    && self.estimate() == self.workspace.review
                {
                    self.page = Page::Receipt;
                    self.react(Mood::Happy);
                } else {
                    self.page = Page::Trade;
                    self.workspace.notice = "Cambió la cotización. Revisá el importe.".into();
                }
            }
            _ => {}
        }
    }

    pub fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        use crate::text_field::{
            Motion, PASTED_LIMIT, Selection, TYPED_LIMIT, erase, is_amount_prefix, moved,
            pasted_amount, replace,
        };
        let favorite_field = self.page == Page::Favorites && self.favorite_editing();
        if !self.panel
            || !(favorite_field
                || matches!(
                    self.page,
                    Page::Editor
                        | Page::WriteCommand
                        | Page::Trade
                        | Page::Alert
                        | Page::AlertPicker
                ))
        {
            return;
        }
        if self.workspace.alert_metrics {
            return;
        }
        let writing = self.page == Page::WriteCommand;
        let naming = writing || (favorite_field && self.favorite_naming());
        let searching =
            writing || favorite_field || matches!(self.page, Page::Editor | Page::AlertPicker);
        let key = &event.keystroke;
        let modifiers = key.modifiers;
        let command = modifiers.control || modifiers.platform;
        let focused = window.focused(cx).as_ref() == Some(&self.focus);
        let selection = self
            .workspace
            .cursor
            .selection(&self.workspace.entry, self.workspace.replace_quantity);
        let motion = Motion::for_key(
            &key.key,
            modifiers.platform,
            modifiers.alt || modifiers.control,
        );
        enum Edit<'a> {
            Erase(Motion),
            Move(Motion),
            SelectAll,
            CopyOrCut,
            Paste,
            Accept,
            Type(&'a str),
        }
        let edit = match key.key.as_str() {
            "backspace" | "delete" => {
                let Some(motion) = motion else { return };
                Edit::Erase(motion)
            }
            // Arrows, Enter and Space belong to the control that holds keyboard focus.
            _ if motion.is_some() && !focused => return,
            _ if let Some(motion) = motion => Edit::Move(motion),
            "a" if command => Edit::SelectAll,
            "c" | "x" if command && !selection.is_empty() => Edit::CopyOrCut,
            "v" if command => Edit::Paste,
            // Push-to-talk and other shortcuts must never type into the field.
            _ if command || modifiers.alt => return,
            "enter" if !focused => return,
            "enter" => Edit::Accept,
            _ => {
                let Some(typed) = key
                    .key_char
                    .as_deref()
                    .or_else(|| (key.key == "space").then_some(" "))
                    .or_else(|| (key.key.len() == 1).then_some(key.key.as_str()))
                else {
                    return;
                };
                if typed.is_empty() || (typed == " " && !focused) {
                    return;
                }
                Edit::Type(typed)
            }
        };
        // GPUI's macOS backend checks propagation before passing a key to AppKit.
        cx.stop_propagation();
        // A replayed GPUI binding may run during a different AppKit key event.
        #[cfg(target_os = "macos")]
        if !event.prefer_character_input
            && !self
                .workspace
                .cursor
                .claim_key_down(crate::text_field::current_key_down_id())
        {
            return;
        }
        let mut text = self.workspace.entry.clone();
        let selection = match edit {
            Edit::Erase(motion) => erase(&mut text, selection, motion),
            Edit::Move(motion) => moved(&text, selection, motion, modifiers.shift),
            Edit::SelectAll => Selection::all(&text),
            Edit::CopyOrCut => {
                cx.write_to_clipboard(gpui::ClipboardItem::new_string(
                    text[selection.range()].to_owned(),
                ));
                if key.key == "c" {
                    return;
                }
                replace(&mut text, selection, "")
            }
            Edit::Paste => {
                let Some(item) = cx.read_from_clipboard().and_then(|item| item.text()) else {
                    return;
                };
                let pasted = if naming {
                    item.trim().to_owned()
                } else if searching {
                    item.trim().to_uppercase()
                } else {
                    pasted_amount(&item).to_owned()
                };
                let caret = replace(&mut text, selection, &pasted);
                let fits = !pasted.is_empty()
                    && !pasted.chars().any(char::is_control)
                    && text.chars().count() <= if writing { 240 } else { PASTED_LIMIT };
                if fits && (searching || number(&text).is_some()) {
                    caret
                } else if !searching && number(&pasted).is_some() {
                    // A pasted amount that cannot join the typed digits replaces them.
                    text = pasted;
                    Selection::caret(text.len())
                } else {
                    self.workspace.notice = if searching {
                        "Pegá un solo símbolo o nombre."
                    } else {
                        "Pegá un importe como 1.500,50."
                    }
                    .into();
                    cx.notify();
                    return;
                }
            }
            Edit::Accept => {
                if writing {
                    self.action(Action::RunCommand, window, cx);
                    return;
                }
                if favorite_field {
                    self.action(
                        Action::Favorite(crate::panel::favorites::Action::Accept),
                        window,
                        cx,
                    );
                    return;
                }
                if self.page == Page::AlertPicker {
                    if self.alert_candidates().len() == 1 {
                        self.action(Action::PickInstrument(0), window, cx);
                    } else {
                        self.workspace.notice = "Elegí un instrumento de la lista.".into();
                    }
                } else if self.page == Page::Editor {
                    if !self.workspace.entry.is_empty()
                        && let Some(key) = self.candidates().first()
                    {
                        self.workspace.draft.push(key.clone());
                        self.workspace.entry.clear();
                    }
                } else {
                    self.action(
                        if self.page == Page::Trade {
                            Action::Review
                        } else {
                            Action::SaveAlert
                        },
                        window,
                        cx,
                    );
                }
                cx.notify();
                return;
            }
            Edit::Type(typed) => {
                let typed = if searching && !naming {
                    typed.to_uppercase()
                } else {
                    typed.to_owned()
                };
                let is_allowed = typed.chars().all(|c| {
                    if writing {
                        !c.is_control()
                    } else if searching {
                        c.is_alphanumeric() || " .-".contains(c) || (naming && c == '_')
                    } else {
                        c.is_ascii_digit() || ",.-".contains(c)
                    }
                });
                let caret = replace(&mut text, selection, &typed);
                if !is_allowed
                    || text.chars().count() > if writing { 240 } else { TYPED_LIMIT }
                    || !(searching || is_amount_prefix(&text))
                {
                    return;
                }
                caret
            }
        };
        let edited = text != self.workspace.entry;
        if edited {
            self.workspace.entry = text;
            self.workspace.notice.clear();
        }
        self.workspace
            .cursor
            .place(&self.workspace.entry, selection);
        self.workspace.replace_quantity = false;
        if edited {
            self.infer_direction();
        }
        if !focused {
            window.focus(&self.focus, cx);
        }
        cx.notify();
    }
}

#[cfg(target_os = "macos")]
impl Pet {
    pub fn gestures_active(&self) -> bool {
        self.workspace.gesture.is_some()
    }

    pub fn cancel_gestures(&mut self) {
        if self.workspace.gesture.take().is_some() {
            self.voice.close_gesture();
        }
    }

    fn gesture_quote(&self) -> Option<GestureQuote> {
        if !self.panel
            || self.page != Page::Trade
            || !self.state.simulate_purchases
            || self.state.paused
        {
            return None;
        }
        let quote = self.simulation_quote()?;
        let buy = self.workspace.buy;
        Some(GestureQuote {
            key: quote.key(),
            currency: quote.currency.clone(),
            price: quote.simulation_price(buy)?,
            buy,
        })
    }

    pub fn open_gestures(&mut self) {
        self.workspace.notice.clear();
        let Some(terms) = self.gesture_quote() else {
            self.workspace.notice = "Falta una cotización para esta operación.".into();
            return;
        };
        // An empty limit-order draft still needs a starting point for the pinch.
        let initial = self.workspace.entry.trim();
        let quantity = if initial.is_empty() {
            SimulationQuantity::initial(terms.price)
        } else {
            SimulationQuantity::parse(initial)
        };
        let Some(quantity) = quantity else {
            self.workspace.notice = if initial.is_empty() {
                "Con ese precio, ni 1.000 unidades alcanzan un centavo.".into()
            } else {
                "Ingresá de 0,000001 a 1.000 con hasta 6 decimales.".into()
            };
            return;
        };
        self.cancel_gestures();
        let Some(quote) = self.simulation_quote() else {
            return;
        };
        if quantity.total(&quote, terms.buy).is_none() {
            self.workspace.notice = format!(
                "El total tiene que ser de al menos {} 0,01.",
                terms.currency
            );
            return;
        }
        match self.voice.gesture(
            &quote,
            terms.price,
            quantity.millionths(),
            terms.buy,
            self.state.reduced,
            self.prices.mep_rate(),
        ) {
            Ok(()) => self.workspace.gesture = Some(terms),
            Err(message) => self.workspace.notice = message.into(),
        }
    }

    pub fn voice_input(
        &mut self,
        input: crate::voice::Input,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        use crate::voice::Input;
        match input {
            Input::Listening(active) => {
                self.workspace.listening = active;
            }
            Input::GestureCancelled => self.workspace.gesture = None,
            Input::Gesture { symbol, millionths } => {
                let Some(terms) = self.workspace.gesture.take() else {
                    return;
                };
                // The camera approves one simulation at the price and side shown on opening.
                if let Some(quantity) = SimulationQuantity::from_millionths(millionths)
                    && crate::book::ticker(&terms.key) == symbol
                    && self.gesture_quote().as_ref() == Some(&terms)
                    && self
                        .simulation_quote()
                        .is_some_and(|quote| quantity.total(&quote, terms.buy).is_some())
                {
                    self.workspace.entry = quantity.entry();
                    self.interact(Action::Review);
                    self.interact(Action::Confirm);
                } else {
                    self.workspace.notice = "Cambió el precio. Volvé a revisarlo.".into();
                }
            }
            Input::Transcript(_) if self.gestures_active() => return,
            Input::Transcript(_) if self.page == Page::Purchase => {
                self.workspace.notice = "Hacé clic para enviar la orden a IOL.".into();
            }
            Input::Transcript(_) if self.page == Page::Favorites => {
                self.workspace.notice = "Usá los botones para revisar los cambios en IOL.".into();
            }
            Input::Transcript(text) => {
                if !self.panel {
                    self.action(Action::ShowMarket, window, cx);
                }
                self.spoken(&text, window, cx);
            }
            Input::Error(message) => {
                if !self.panel {
                    self.action(Action::ShowMarket, window, cx);
                }
                self.workspace.notice = message;
            }
        }
        cx.notify();
    }
}

impl Pet {
    pub fn spoken(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        use crate::{
            book::ticker,
            speech::{Intent, parse},
        };
        let Some(intent) = parse(text) else {
            if self.page.is_root() {
                self.action(Action::WriteCommand, window, cx);
                self.workspace.entry = text.chars().take(240).collect();
            }
            self.workspace.notice = "No pude interpretarlo. Revisá el pedido.".into();
            return;
        };
        let (symbol, currency) = match &intent {
            Intent::Trade { symbol, .. } => (Some(symbol), None),
            Intent::LimitTrade {
                symbol, currency, ..
            } => (Some(symbol), Some(currency)),
            _ => (None, None),
        };
        let mut instrument = None;
        if let Some(symbol) = symbol
            && !symbol.is_empty()
        {
            let matches: Vec<_> = self
                .quotes
                .iter()
                .filter(|q| q.symbol.eq_ignore_ascii_case(symbol))
                .filter(|q| currency.is_none_or(|c| &q.currency == c || q.market == "Cripto"))
                .collect();
            let [quote] = matches.as_slice() else {
                self.interact(Action::EditList);
                self.workspace.entry = symbol.clone();
                self.workspace.notice = "Elegí el instrumento y la moneda en tu lista.".into();
                return;
            };
            instrument = Some(quote.key());
        }
        let action = match intent {
            Intent::Market => Action::ShowMarket,
            Intent::Account => Action::ShowAccount,
            Intent::Alerts => Action::ShowAlerts,
            Intent::NewAlert => Action::NewAlert,
            Intent::AlertFor(symbol) => {
                self.action(Action::NewAlert, window, cx);
                self.prepare_spoken_alert(&symbol, Metric::Price, true, true, None, String::new());
                return;
            }
            Intent::Edit => Action::EditList,
            Intent::Refresh => Action::Refresh,
            Intent::Pause(value) if self.state.paused != value => Action::Pause,
            Intent::Pause(_) => return,
            Intent::Cancel => Action::Back,
            Intent::Review => Action::Review,
            Intent::Confirm
                if !crate::speech::confirmation_matches(text, self.page == Page::Alert) =>
            {
                self.workspace.notice = "Abrí el formulario que querés confirmar.".into();
                return;
            }
            Intent::Confirm if self.page == Page::WriteCommand => {
                self.workspace.notice = "Primero prepará una alerta.".into();
                return;
            }
            Intent::Confirm => match self.page {
                Page::Editor => Action::SaveList,
                Page::Alert => Action::SaveAlert,
                _ => Action::Confirm,
            },
            Intent::Search(symbol) => {
                let mut found = self
                    .book
                    .keys
                    .iter()
                    .enumerate()
                    .filter(|(_, key)| ticker(key).eq_ignore_ascii_case(&symbol));
                if let Some((index, _)) = found.next()
                    && found.next().is_none()
                {
                    self.navigate(Page::Market);
                    Action::Select(index)
                } else {
                    self.interact(Action::EditList);
                    self.workspace.entry = symbol;
                    return;
                }
            }
            Intent::Add(symbol) => {
                if self.page != Page::Editor {
                    self.interact(Action::EditList);
                }
                self.workspace.entry = symbol.to_uppercase();
                let candidates = self.candidates();
                if let [only] = candidates.as_slice() {
                    self.workspace.draft.push(only.clone());
                    self.workspace.entry.clear();
                }
                return;
            }
            Intent::Remove(symbol) => {
                if self.page != Page::Editor {
                    self.interact(Action::EditList);
                }
                let keys: Vec<_> = self
                    .workspace
                    .draft
                    .iter()
                    .enumerate()
                    .filter_map(|(index, key)| {
                        ticker(key).eq_ignore_ascii_case(&symbol).then_some(index)
                    })
                    .collect();
                match keys.as_slice() {
                    [index] => {
                        self.workspace.draft.remove(*index);
                    }
                    [] => self.workspace.notice = "Ese símbolo no está en tu lista.".into(),
                    _ => {
                        self.workspace.notice = "Elegí la fila según el mercado y la moneda.".into()
                    }
                }
                return;
            }
            Intent::LimitTrade {
                buy,
                price,
                currency,
                quantity,
                ..
            } => {
                let Some(key) = instrument else {
                    self.workspace.notice = "Elegí el instrumento.".into();
                    return;
                };
                let switched = !self.state.simulate_purchases;
                if switched {
                    self.action(Action::SimulatePurchases(true), window, cx);
                }
                self.cancel_trade();
                self.action(Action::Trade(buy), window, cx);
                self.workspace.instrument = Some(key);
                self.workspace.limit = Some(SimulationLimit { price, currency });
                self.workspace.entry = match quantity {
                    Some(units) => units.to_string().replace('.', ","),
                    None => SimulationQuantity::initial(price)
                        .map(SimulationQuantity::entry)
                        .unwrap_or_default(),
                };
                self.workspace.replace_quantity = !self.workspace.entry.is_empty();
                if switched {
                    self.workspace.notice =
                        "Precio límite listo. Se desactivó el envío de órdenes.".into();
                }
                return;
            }
            Intent::Trade { buy, quantity, .. } => {
                if !self.state.simulate_purchases {
                    if crate::speech::requests_simulation(text) {
                        self.action(Action::SimulatePurchases(true), window, cx);
                    } else if !buy {
                        self.workspace.notice =
                            "Para calcular una venta, desactivá el envío de órdenes.".into();
                        return;
                    }
                }
                self.cancel_trade();
                self.interact(Action::Trade(buy));
                self.workspace.instrument = instrument;
                self.workspace.replace_quantity = true;
                self.workspace.entry = quantity;
                return;
            }
            Intent::Alert {
                symbol,
                metric,
                above,
                auto_direction,
                currency,
                amount,
            } => {
                self.action(Action::NewAlert, window, cx);
                self.prepare_spoken_alert(
                    &symbol,
                    metric,
                    above,
                    auto_direction,
                    currency.as_deref(),
                    amount,
                );
                return;
            }
        };
        self.action(action, window, cx);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gesture_quantities_round_trip_in_millionths_without_truncation() {
        for (entry, millionths) in [
            ("0,000001", 1),
            ("0,05", 50_000),
            ("1", 1_000_000),
            ("12,345678", 12_345_678),
            ("1.000", 1_000_000_000),
        ] {
            let quantity = SimulationQuantity::parse(entry).unwrap();
            assert_eq!(quantity.millionths(), millionths);
            assert_eq!(
                SimulationQuantity::from_millionths(millionths),
                Some(quantity)
            );
        }
        for invalid in ["0", "-1", "1.5", "0,0000009", "1,0000000", "1.000,000001"] {
            assert_eq!(SimulationQuantity::parse(invalid), None, "{invalid}");
        }
        for invalid in [0, 1_000_000_001, u32::MAX] {
            assert_eq!(SimulationQuantity::from_millionths(invalid), None);
        }
    }

    #[test]
    fn quantity_steps_cross_one_and_keep_fine_precision_across_carries() {
        for (entry, direction, expected) in [
            ("2", -1, "1"),
            ("1", 1, "2"),
            ("1", -1, "0,99"),
            ("0,5", 1, "0,51"),
            ("1,01", 1, "1,02"),
            ("0,009999", 1, "0,010000"),
            ("0,010000", 1, "0,010001"),
            ("0,001", 1, "0,002"),
        ] {
            let next = SimulationQuantity::adjust(entry, direction).unwrap();
            assert_eq!(next.entry(), expected);
        }
        assert_eq!(SimulationQuantity::adjust("0,000001", -1), None);
        assert_eq!(SimulationQuantity::adjust("1.000", 1), None);
        assert_eq!(SimulationQuantity::adjust("1,0000001", -1), None);
    }

    #[test]
    fn empty_drafts_start_at_one_or_enough_whole_units_to_round_to_a_cent() {
        for (price, expected) in [
            ("50.000", Some("1")),
            ("0,005", Some("1")),
            ("0,002", Some("3")),
            ("0,000005", Some("1000")),
            ("0,00000499", None),
            ("0", None),
        ] {
            let draft = SimulationQuantity::initial(number(price).unwrap());
            assert_eq!(draft.map(SimulationQuantity::entry).as_deref(), expected);
        }
    }

    #[test]
    fn simulation_rounds_once_after_multiplying_the_exact_quantity_by_the_side_price() {
        let quote = Quote {
            symbol: "ABC".into(),
            market: "NYSE".into(),
            currency: "USD".into(),
            name: "ABC".into(),
            asset_type: "stock".into(),
            price: None,
            buy_price: number("5.000"),
            sell_price: number("4.999,995"),
            change_percent: None,
            historical: Default::default(),
            volume: None,
            return_percent: None,
            last: None,
            change: None,
            buy: String::new(),
            sell: String::new(),
            time: String::new(),
            sampled_at: None,
            direction: std::cmp::Ordering::Equal,
        };
        let fraction = SimulationQuantity::from_millionths(1).unwrap();
        assert_eq!(fraction.total(&quote, true).as_deref(), Some("USD 0,01"));
        assert_eq!(fraction.total(&quote, false), None);
        let mixed = SimulationQuantity::parse("1,000001").unwrap();
        assert_eq!(mixed.total(&quote, true).as_deref(), Some("USD 5.000,01"));
    }
}
