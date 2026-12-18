use crate::{
    Metric, Mood, Pet,
    book::{Rule, local, number},
    interactions::Page,
};
use rust_decimal::Decimal;

fn native_currency(key: &str) -> &str {
    key.split(':').nth(2).unwrap_or("ARS")
}

fn alert_instruments(mut keys: Vec<String>, symbol: &str, currency: Option<&str>) -> Vec<String> {
    keys.retain(|key| crate::book::ticker(key).eq_ignore_ascii_case(symbol));
    // Crypto keys have a separate USD feed. A listed fund may share its ticker.
    if keys.iter().any(|key| !key.contains(':')) {
        keys.retain(|key| !key.contains(':'));
    } else if let Some(code) = currency {
        let native = if code == "USD" && !keys.iter().any(|key| native_currency(key) == "USD") {
            "ARS"
        } else {
            code
        };
        keys.retain(|key| native_currency(key) == native);
    }
    keys
}

fn offset_price(price: Decimal, percent: i32) -> Option<Decimal> {
    let next = price.checked_mul(Decimal::new(100 + i64::from(percent), 2))?;
    let rounded = next.round_dp(if price < Decimal::ONE { 8 } else { 2 });
    (rounded > Decimal::ZERO && rounded != price).then_some(rounded)
}

impl Pet {
    pub fn start_alert(&mut self) {
        self.workspace.alert_origin = Some(if self.page == Page::Market {
            Page::Market
        } else {
            Page::Alerts
        });
        self.navigate(Page::Alert);
        self.workspace.metric = Metric::Price;
        self.workspace.alert_usd = self.book.usd;
        self.reset_target();
    }

    pub fn reset_target(&mut self) {
        self.workspace.above = true;
        self.workspace.direction_chosen = false;
        self.workspace.entry.clear();
        self.workspace.replace_quantity = false;
    }

    pub fn alert_currency(&self) -> &str {
        if self.workspace.alert_usd && self.can_switch_alert_currency() {
            "USD"
        } else {
            native_currency(self.selected_key())
        }
    }

    pub fn can_switch_alert_currency(&self) -> bool {
        self.workspace.metric == Metric::Price && native_currency(self.selected_key()) == "ARS"
    }

    pub fn public_ars_alert(&self) -> bool {
        self.workspace.metric == Metric::Price
            && !self.workspace.alert_usd
            && self.selected().is_none()
            && !self.selected_key().contains(':')
            && self.prices.ars_reference(self.selected_key()).is_some()
    }

    pub fn alert_value(&self) -> Option<Decimal> {
        if self.workspace.alert_usd && self.can_switch_alert_currency() {
            self.prices.usd_price(self.selected_key(), self.selected())
        } else if self.public_ars_alert() {
            self.prices.ars_reference(self.selected_key())
        } else {
            self.workspace
                .metric
                .value(self.selected(), self.workspace.portfolio)
        }
    }

    pub fn rule_value(&self, rule: &Rule) -> Option<Decimal> {
        rule.value(
            self.quote(&rule.key),
            self.workspace.portfolio,
            &self.prices,
        )
    }

    pub fn infer_direction(&mut self) {
        if self.page == Page::Alert
            && !self.workspace.direction_chosen
            && let (Some(target), Some(current)) =
                (number(&self.workspace.entry), self.alert_value())
        {
            self.workspace.above = target >= current;
        }
    }

    pub fn offset_target(&mut self, percent: i32) {
        if self.workspace.metric != Metric::Price {
            return;
        }
        if let Some(next) = self
            .alert_value()
            .and_then(|value| offset_price(value, percent))
        {
            self.workspace.entry = local(next);
            self.workspace.above = percent > 0;
            self.workspace.direction_chosen = false;
            self.workspace.replace_quantity = true;
        } else {
            self.workspace.notice = "Ingresá el precio objetivo a mano.".into();
        }
    }

    pub fn alert_candidates(&self) -> Vec<String> {
        let mut choices = self.instrument_candidates(true);
        if self.workspace.pending_command {
            let query = self.workspace.entry.trim();
            let exact = |key: &String| crate::book::ticker(key).eq_ignore_ascii_case(query);
            if choices.iter().any(exact) {
                choices.retain(exact);
            }
        }
        choices
    }

    pub fn open_picker(&mut self, query: String) {
        self.workspace.alert_metrics = false;
        self.workspace.pending_target = std::mem::replace(&mut self.workspace.entry, query);
        self.page = Page::AlertPicker;
    }

    pub fn close_picker(&mut self) {
        if self.workspace.pending_command {
            self.navigate(Page::Alerts);
            return;
        }
        self.workspace.entry = std::mem::take(&mut self.workspace.pending_target);
        self.page = Page::Alert;
    }

    pub fn pick_instrument(&mut self, index: usize) {
        let Some(key) = self.alert_candidates().into_iter().nth(index) else {
            return;
        };
        let pending = self.workspace.pending_command;
        self.workspace.pending_command = false;
        self.close_picker();
        if self.quote(&key).is_none() {
            self.track_symbols(Some(&key));
        }
        if pending {
            self.workspace.instrument = Some(key);
            self.workspace.notice.clear();
            self.workspace.replace_quantity = !self.workspace.entry.is_empty();
            self.infer_direction();
            return;
        }
        if self.selected_key() == key {
            return;
        }
        self.workspace.instrument = Some(key);
        if self.workspace.metric == Metric::Return && self.alert_value().is_none() {
            self.workspace.metric = Metric::Price;
        }
        self.reset_target();
    }

    pub fn prepare_spoken_alert(
        &mut self,
        symbol: &str,
        metric: Metric,
        above: bool,
        auto_direction: bool,
        currency: Option<&str>,
        amount: String,
    ) {
        if metric != Metric::Portfolio {
            let keys = alert_instruments(self.alert_candidates(), symbol, currency);
            let [key] = keys.as_slice() else {
                self.workspace.metric = metric;
                self.workspace.alert_usd = currency.map_or(self.book.usd, |code| code == "USD");
                self.workspace.direction_chosen = !auto_direction;
                self.workspace.above = above;
                self.workspace.entry = number(&amount).map(local).unwrap_or(amount);
                self.workspace.pending_command = true;
                self.open_picker(symbol.to_string());
                self.workspace.notice = if keys.is_empty() {
                    "No encontré esa cotización. Buscá otro símbolo."
                } else {
                    "Hay varias coincidencias. Elegí el mercado."
                }
                .into();
                return;
            };
            if self.quote(key).is_none() {
                self.track_symbols(Some(key));
            }
            self.workspace.instrument = Some(key.clone());
        }
        self.workspace.metric = metric;
        self.workspace.alert_usd = currency.map_or(self.book.usd, |code| code == "USD");
        self.workspace.direction_chosen = !auto_direction;
        self.workspace.above = above;
        self.workspace.entry = number(&amount).map(local).unwrap_or(amount);
        self.workspace.replace_quantity = !self.workspace.entry.is_empty();
        self.infer_direction();
        if auto_direction && !self.workspace.entry.is_empty() && self.alert_value().is_none() {
            self.workspace.notice = "Sin cotización. Revisá la condición.".into();
        }
    }

    pub fn save_alert(&mut self, cx: &mut gpui::Context<Self>) {
        self.workspace.notice.clear();
        let metric = self.workspace.metric;
        let Some(target) = number(&self.workspace.entry).filter(|value| {
            !matches!(metric, Metric::Price | Metric::Volume) || *value > Decimal::ZERO
        }) else {
            self.workspace.notice = "Ingresá un objetivo válido, por ejemplo 1.500,50.".into();
            return;
        };
        let mut rule = Rule::new(self.selected_key(), metric, self.workspace.above, target);
        rule.usd = self.workspace.alert_usd && self.can_switch_alert_currency();
        rule.public_ars = self.public_ars_alert();
        if self.book.alerts.iter().any(|a| {
            a.key == rule.key
                && a.metric == metric
                && a.usd == rule.usd
                && a.public_ars == rule.public_ars
                && a.target == target
                && a.above == rule.above
        }) {
            self.workspace.notice = "Ya tenés esa alerta.".into();
            return;
        }
        // Reuse the visible quote. Refreshing on every save can rate-limit the whole watchlist.
        let reached = !self.state.paused && rule.observe(self.rule_value(&rule));
        self.book.alerts.insert(0, rule);
        if self.book.save().is_err() {
            self.book.alerts.remove(0);
            self.workspace.notice = "No pude guardar la alerta. Volvé a intentar.".into();
            return;
        }
        self.track_symbols(None);
        self.navigate(Page::Alerts);
        self.workspace.alert_message = None;
        self.react(Mood::Happy);
        if self.state.paused {
            self.workspace.notice =
                "Alerta guardada. Reanudá el seguimiento para recibir avisos.".into();
        } else if reached {
            self.notify_alerts(vec![self.book.alerts[0].message()], cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn spoken_dollar_alerts_keep_bitcoin_separate_from_the_btc_fund() {
        let keys = [
            "BTC",
            "NYSE:BTC:USD:ETF",
            "NYSE:SPY:USD:ETF",
            "BCBA:SPY:ARS:CEDEAR",
        ]
        .map(String::from);
        assert_eq!(
            alert_instruments(keys.to_vec(), "BTC", Some("USD")),
            ["BTC"]
        );
        assert_eq!(
            alert_instruments(keys.to_vec(), "SPY", Some("USD")),
            ["NYSE:SPY:USD:ETF"]
        );
        assert_eq!(
            alert_instruments(keys.to_vec(), "SPY", Some("ARS")),
            ["BCBA:SPY:ARS:CEDEAR"]
        );
        assert_eq!(alert_instruments(keys.to_vec(), "SPY", None).len(), 2);
    }

    #[test]
    fn offsets_produce_editable_targets_without_rounding_penny_prices_to_zero() {
        for (input, direction, expected) in [
            ("1000", -5, "950"),
            ("12,33", 5, "12,95"),
            ("0,0001", -5, "0,000095"),
        ] {
            let value = offset_price(number(input).unwrap(), direction).unwrap();
            assert_eq!(number(&local(value)), number(expected));
        }
    }
}
