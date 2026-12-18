use crate::book::{Metric, Rule};
use rust_decimal::Decimal;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Stage {
    Alert,
    Conversion,
    Review(bool),
    Result(bool),
}

// This isolated scenario never enters the watchlist, order flow or activity history.
#[derive(Clone, Copy)]
pub struct AlertDemo {
    pub buy: bool,
    pub price: Decimal,
    pub stage: Stage,
    pub hundredths: i32,
}

impl AlertDemo {
    pub fn trigger(buy: bool) -> Option<Self> {
        let price = Decimal::from(if buy { 690 } else { 720 });
        let mut rule = Rule::new("NYSE:SPY:USD:ETF", Metric::Price, !buy, price);
        rule.observe(Some(Decimal::from(700)));
        rule.observe(Some(price)).then_some(Self {
            buy,
            price,
            stage: Stage::Alert,
            hundredths: 10,
        })
    }

    pub fn height(self) -> i32 {
        match self.stage {
            Stage::Alert => 182,
            Stage::Conversion | Stage::Review(_) => 286,
            Stage::Result(_) => 158,
        }
    }

    pub fn camera_visible(self) -> bool {
        cfg!(target_os = "macos") && self.accepts_thumb()
    }

    pub fn accepts_thumb(self) -> bool {
        self.buy
            && matches!(
                self.stage,
                Stage::Alert | Stage::Conversion | Stage::Review(true)
            )
    }

    pub fn adjust(&mut self, delta: i32) {
        if matches!(self.stage, Stage::Conversion | Stage::Review(_)) {
            self.hundredths = (self.hundredths + delta).clamp(1, 100);
        }
    }

    pub fn quantity(self) -> Decimal {
        Decimal::new(i64::from(self.hundredths), 2)
    }

    pub fn conversion(self) -> (Decimal, Decimal) {
        let dollars = self.quantity() * self.price;
        (dollars, dollars * Decimal::from(DEMO_RATE))
    }
}

pub const DEMO_RATE: i32 = 1500;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_thumb_only_advances_the_buy_example_and_stops_at_the_receipt() {
        let mut demo = AlertDemo::trigger(true).unwrap();
        for stage in [Stage::Alert, Stage::Conversion, Stage::Review(true)] {
            demo.stage = stage;
            assert!(demo.accepts_thumb());
        }
        for stage in [
            Stage::Review(false),
            Stage::Result(true),
            Stage::Result(false),
        ] {
            demo.stage = stage;
            assert!(!demo.accepts_thumb());
        }
        let mut sale = AlertDemo::trigger(false).unwrap();
        assert!(!sale.accepts_thumb());
        sale.stage = Stage::Review(true);
        assert!(!sale.accepts_thumb());
    }

    #[test]
    fn both_demo_crossings_show_the_fractional_equivalent_in_each_currency() {
        for (buy, cents, pesos) in [(true, 690, 10350), (false, 720, 10800)] {
            let mut demo = AlertDemo::trigger(buy).unwrap();
            demo.stage = Stage::Conversion;
            demo.adjust(-9);
            assert_eq!(
                demo.conversion(),
                (Decimal::new(cents, 2), Decimal::from(pesos))
            );
        }
    }
}
