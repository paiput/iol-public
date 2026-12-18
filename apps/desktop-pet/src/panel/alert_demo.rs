use super::*;
use crate::alert_demo::{AlertDemo, DEMO_RATE, Stage};
use rust_decimal::Decimal;

// macOS lays the camera video over x 232..336, y 40..118 of the popup. The 1 px border shifts the
// content box, so the side inset and header height below are what land the reserved slot there.
const BORDER: f32 = 1.;
const EDGE: f32 = 15.;
const HEADER: f32 = 33.;
const CAMERA_LEFT: f32 = 232.;
const CAMERA_WIDTH: f32 = 104.;
const CAMERA_HEIGHT: f32 = 78.;
const CAMERA_GAP: f32 = 12.;
const QUOTE: f32 = 94.;
const ACTIONS: f32 = 47.;
const CONTROL_PADDING: f32 = 8.;

fn dollars(value: Decimal) -> String {
    format!("USD {}", pesos(value))
}

fn amount(value: Decimal) -> Div {
    heading(dollars(value))
        .text_size(px(26.))
        .line_height(px(30.))
}

impl Pet {
    pub fn alert_popup(&self, demo: AlertDemo, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let theme = self.colors;
        let title = match demo.stage {
            Stage::Review(true) => "Revisá la compra",
            Stage::Review(false) => "Revisá la venta",
            Stage::Result(_) => "Confirmación",
            _ if demo.buy => "Alerta de compra",
            _ => "Alerta de venta",
        };
        div()
            .absolute()
            .top(px(self.desktop.panel_y() as f32))
            .left_0()
            .w(px(self.desktop.panel_width() as f32))
            .h(px(demo.height() as f32))
            .rounded(px(RADIUS as f32))
            .overflow_hidden()
            .bg(rgb(theme.paper).opacity(if self.glass { 0.91 } else { 1. }))
            .border_1()
            .border_color(rgb(theme.line))
            .font_family("Barlow")
            .font_features(FontFeatures(vec![("tnum".into(), 1)].into()))
            .text_size(px(14.))
            .line_height(px(18.))
            .text_color(rgb(theme.ink))
            .flex()
            .flex_col()
            .pt(px(6.))
            .child(
                row()
                    .h(px(HEADER))
                    .flex_shrink_0()
                    .pl(px(EDGE))
                    .pr(px(4.))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(6.))
                            .when(matches!(demo.stage, Stage::Result(_)), |title| {
                                title.child(check(theme.positive))
                            })
                            .child(
                                heading(title)
                                    .text_size(px(14.))
                                    .text_color(rgb(theme.primary)),
                            ),
                    )
                    .child(div().flex_1())
                    .when(demo.stage == Stage::Alert, |header| {
                        header.child(self.small("Precios de ejemplo").text_size(px(12.)))
                    })
                    .child(self.control("×", Action::Toggle, false, false, cx)),
            )
            .map(|popup| match demo.stage {
                Stage::Result(buy) => popup.child(self.demo_result(demo, buy)),
                Stage::Alert => popup.child(self.demo_quote(demo).flex_1()),
                Stage::Conversion | Stage::Review(_) => popup
                    .child(self.demo_quote(demo).h(px(QUOTE)).flex_shrink_0())
                    .child(self.demo_conversion(demo, cx)),
            })
            .when(!matches!(demo.stage, Stage::Result(_)), |popup| {
                popup.child(self.demo_actions(demo, cx))
            })
            .with_animation(
                ("demo", usize::from(demo.buy)),
                Animation::new(Duration::from_millis(150)).with_easing(ease_out_quint()),
                |popup, t| popup.opacity(0.78 + t * 0.22),
            )
    }

    fn demo_instrument(&self) -> Div {
        div()
            .h(px(28.))
            .flex_shrink_0()
            .flex()
            .items_center()
            .gap(px(8.))
            .child(mark("SPY", 28.))
            .child(heading("SPY"))
            .child(self.small("NYSE · USD").text_size(px(13.)))
    }

    fn demo_quote(&self, demo: AlertDemo) -> Div {
        let has_camera = demo.camera_visible();
        let crossing = if demo.stage == Stage::Alert {
            format!(
                "{} SPY · {}",
                pesos(demo.quantity()),
                dollars(demo.conversion().0)
            )
        } else if demo.buy {
            "Bajó a tu precio objetivo".to_owned()
        } else {
            "Subió a tu precio objetivo".to_owned()
        };
        let quote = div()
            .flex()
            .flex_col()
            .child(self.demo_instrument())
            .child(amount(demo.price).mt(px(4.)))
            .child(self.small(crossing).text_size(px(13.)).mt(px(2.)));
        div()
            .flex()
            .items_start()
            .gap(px(CAMERA_GAP))
            .px(px(EDGE))
            .child(if has_camera {
                quote
                    .w(px(CAMERA_LEFT - BORDER - EDGE - CAMERA_GAP))
                    .flex_shrink_0()
            } else {
                quote.flex_1()
            })
            .when(has_camera, |hero| {
                hero.child(
                    div()
                        .w(px(CAMERA_WIDTH))
                        .h(px(CAMERA_HEIGHT))
                        .flex_shrink_0()
                        .rounded(px(9.))
                        .bg(self.colors.tint(0.06)),
                )
            })
    }

    fn demo_step(
        &self,
        label: &'static str,
        delta: i32,
        disabled: bool,
        cx: &mut Context<Self>,
    ) -> Div {
        // A column stretches the control, so the whole 32 px square is the click target.
        div()
            .w(px(32.))
            .flex()
            .flex_col()
            .rounded(px(6.))
            .bg(self.colors.tint(0.1))
            .child(self.control(label, Action::DemoAdjust(delta), false, disabled, cx))
    }

    fn demo_conversion(&self, demo: AlertDemo, cx: &mut Context<Self>) -> Div {
        let (usd, ars) = demo.conversion();
        let rate = format!("Ejemplo · 1 USD = ARS {}", pesos(Decimal::from(DEMO_RATE)));
        let label = |text: &'static str| self.small(text).text_size(px(13.));
        let quantity = div()
            .flex()
            .items_center()
            .gap(px(8.))
            .child(self.demo_step("−", -1, demo.hundredths == 1, cx))
            .child(heading(format!("{} SPY", pesos(demo.quantity()))))
            .child(self.demo_step("+", 1, demo.hundredths == 100, cx));
        div()
            .flex_1()
            .flex()
            .flex_col()
            .px(px(EDGE))
            .pt(px(6.))
            .child(
                div()
                    .flex_1()
                    .flex()
                    .flex_col()
                    .justify_center()
                    .gap(px(2.))
                    .px(px(12.))
                    .rounded(px(10.))
                    .bg(self.colors.tint(0.06))
                    .child(row().h(px(32.)).child(label("Cantidad")).child(quantity))
                    .child(
                        row()
                            .h(px(24.))
                            .child(label("Total sin comisiones"))
                            .child(heading(dollars(usd))),
                    )
                    .child(
                        row()
                            .h(px(18.))
                            .child(self.small(rate).text_size(px(12.)))
                            .child(div().child(format!("≈ ARS {}", pesos(ars)))),
                    ),
            )
    }

    fn demo_result(&self, demo: AlertDemo, buy: bool) -> Div {
        let (usd, ars) = demo.conversion();
        let operation = format!(
            "{} de {} SPY a {}",
            if buy { "Compra" } else { "Venta" },
            pesos(demo.quantity()),
            dollars(demo.price)
        );
        let equivalent = format!("≈ ARS {} · Sin envío a IOL", pesos(ars));
        div()
            .flex_1()
            .flex()
            .flex_col()
            .px(px(EDGE))
            .child(self.demo_instrument())
            .child(amount(usd).mt(px(4.)))
            .child(div().mt(px(2.)).child(operation))
            .child(self.small(equivalent).text_size(px(13.)))
    }

    fn demo_actions(&self, demo: AlertDemo, cx: &mut Context<Self>) -> Div {
        let actions = row()
            .h(px(ACTIONS))
            .flex_shrink_0()
            .pl(px(EDGE - CONTROL_PADDING))
            .pr(px(EDGE));
        let group = || div().flex().items_center().flex_shrink_0();
        match demo.stage {
            Stage::Alert | Stage::Conversion => {
                let toggle = if demo.stage == Stage::Alert {
                    "Ver conversión"
                } else {
                    "Ocultar conversión"
                };
                let (primary, secondary) = if demo.buy {
                    ("Comprar", "Vender")
                } else {
                    ("Vender", "Comprar")
                };
                actions
                    .child(self.control(toggle, Action::DemoConvert, false, false, cx))
                    .child(
                        group()
                            .gap(px(8.))
                            .child(self.control(
                                secondary,
                                Action::DemoTrade(!demo.buy),
                                false,
                                false,
                                cx,
                            ))
                            .child(self.button(primary, Action::DemoTrade(demo.buy), false, cx)),
                    )
            }
            Stage::Review(buy) => {
                let confirm = if buy {
                    "Confirmar compra"
                } else {
                    "Confirmar venta"
                };
                actions
                    .child(self.control("Volver", Action::DemoConvert, false, false, cx))
                    .child(
                        group()
                            .gap(px(12.))
                            .child(self.small("Sin envío a IOL").text_size(px(12.)))
                            .child(self.button(confirm, Action::DemoFinish, false, cx)),
                    )
            }
            Stage::Result(_) => actions,
        }
    }
}
