use super::*;
use crate::interactions::SimulationQuantity;
use gpui::{Stateful, transparent_black};
use rust_decimal::Decimal;

const STEP: f32 = 36.;
// A longer total at 20 px would squeeze its label inside the narrowest review card.
const LARGE_TOTAL_LIMIT: usize = 17;
// Groups fill the smallest panel and stop spreading once they have room to breathe.
const TRADE_SPREAD: f32 = 212.;
const REVIEW_SPREAD: f32 = 200.;

fn quantity_text(value: Decimal) -> String {
    if value.is_integer() {
        return local(value).trim_end_matches(",00").to_owned();
    }
    value.normalize().to_string().replace('.', ",")
}

fn quantity_label(quantity: Option<SimulationQuantity>) -> String {
    let Some(quantity) = quantity else {
        return "Cantidad · 0,000001 a 1.000".into();
    };
    let decrease = quantity.step(-1).abs();
    let increase = quantity.step(1);
    if decrease == increase {
        format!("Cantidad · ±{}", quantity_text(increase))
    } else {
        format!(
            "Cantidad · −{} / +{}",
            quantity_text(decrease),
            quantity_text(increase)
        )
    }
}

fn page() -> Div {
    column()
        .px(px(GUTTER))
        .pt(px(10.))
        .pb(px(12.))
        .gap(px(6.))
        .justify_between()
}

fn content(spread: f32) -> Div {
    div()
        .flex()
        .flex_col()
        .flex_1()
        .min_h_0()
        .max_h(px(spread))
        .justify_between()
}

impl Pet {
    fn simulation_control(
        &self,
        id: &'static str,
        description: &'static str,
        action: Action,
        disabled: bool,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let palette = self.colors;
        div()
            .id(id)
            .aria_label(description)
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(6.))
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(14.))
            .when(!disabled, |item| {
                item.tab_index(0)
                    .block_mouse_except_scroll()
                    .cursor_pointer()
                    .focus_visible(move |style| style.border_2().border_color(rgb(palette.primary)))
                    .on_click(cx.listener(move |this, click, window, cx| {
                        this.activate(action, click, window, cx)
                    }))
            })
    }

    fn side_option(&self, buy: bool, cx: &mut Context<Self>) -> Stateful<Div> {
        let palette = self.colors;
        let selected = self.workspace.buy == buy;
        let has_price = self
            .simulation_quote()
            .is_some_and(|quote| quote.simulation_price(buy).is_some());
        let (id, label, description) = if buy {
            ("simulation-buy", "Comprar", "Comprar")
        } else {
            ("simulation-sell", "Vender", "Vender")
        };
        self.simulation_control(id, description, Action::Trade(buy), !has_price, cx)
            .flex_1()
            .h_full()
            .rounded(px(4.))
            .border_1()
            .border_color(transparent_black())
            .text_color(rgb(palette.muted).opacity(if has_price { 1. } else { 0.45 }))
            .when(selected, |item| {
                item.aria_selected(true)
                    .bg(rgb(palette.paper))
                    .border_color(rgb(palette.primary))
                    .text_color(rgb(palette.primary))
            })
            .when(has_price && !selected, |item| {
                item.hover(move |style| style.bg(palette.tint(0.08)).text_color(rgb(palette.ink)))
                    .active(move |style| style.bg(palette.tint(0.2)))
            })
            .child(label)
    }

    fn quantity_step(&self, delta: i32, cx: &mut Context<Self>) -> Stateful<Div> {
        let palette = self.colors;
        let disabled = SimulationQuantity::adjust(&self.workspace.entry, delta).is_none();
        let (id, glyph, description) = if delta < 0 {
            ("simulation-decrease", "−", "Disminuir la cantidad")
        } else {
            ("simulation-increase", "+", "Aumentar la cantidad")
        };
        self.simulation_control(id, description, Action::Adjust(delta), disabled, cx)
            .size(px(STEP))
            .flex_shrink_0()
            .border_1()
            .border_color(rgb(if disabled {
                palette.line
            } else {
                palette.field
            }))
            .text_size(px(18.))
            .text_color(
                rgb(if disabled { palette.muted } else { palette.ink }).opacity(if disabled {
                    0.45
                } else {
                    1.
                }),
            )
            .when(!disabled, |item| {
                item.hover(move |style| {
                    style
                        .bg(palette.tint(0.08))
                        .border_color(rgb(palette.primary))
                        .text_color(rgb(palette.primary))
                })
                .active(move |style| style.bg(palette.tint(0.2)))
            })
            .child(glyph)
    }

    fn camera_button(
        &self,
        action: Action,
        disabled: bool,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let palette = self.colors;
        self.simulation_control(
            "simulation-camera",
            "Ajustar la cantidad con la cámara y gestos de la mano",
            action,
            disabled,
            cx,
        )
        .h(px(32.))
        .px(px(10.))
        .flex_shrink_0()
        .border_1()
        .border_color(if disabled {
            rgb(palette.line)
        } else {
            palette.tint(0.48)
        })
        .text_size(px(14.))
        .text_color(rgb(if disabled {
            palette.muted
        } else {
            palette.primary
        }))
        .when(!disabled, |item| {
            item.hover(move |style| style.bg(palette.tint(0.08)))
                .active(move |style| style.bg(palette.tint(0.2)))
        })
        .child("Cámara y gestos")
    }

    fn equivalent_total(
        &self,
        price: Decimal,
        quantity: Decimal,
        currency: &str,
    ) -> Option<String> {
        let amount = price
            .checked_mul(quantity)?
            .round_dp_with_strategy(2, rust_decimal::RoundingStrategy::MidpointAwayFromZero);
        self.prices.equivalent(amount, currency)
    }

    fn simulation_total(&self, total: Option<String>) -> Div {
        let palette = self.colors;
        let size = match &total {
            Some(text) if text.chars().count() > LARGE_TOTAL_LIMIT => 16.,
            _ => 20.,
        };
        row()
            .items_baseline()
            .gap(px(8.))
            .child(self.small("Total sin comisiones").min_w_0().truncate())
            .child(
                div()
                    .flex_shrink_0()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_size(px(size))
                    .line_height(px(26.))
                    .when(total.is_none(), |item| item.text_color(rgb(palette.muted)))
                    .child(total.unwrap_or_else(|| "—".into())),
            )
    }

    pub(super) fn trade(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let buy = self.workspace.buy;
        let simulation = self.simulation_quote();
        let quote = simulation.as_deref();
        let quantity = SimulationQuantity::parse(&self.workspace.entry);
        let total = quote.and_then(|quote| quantity?.total(quote, buy));
        let equivalent = quote.and_then(|q| {
            self.equivalent_total(q.simulation_price(buy)?, quantity?.value(), &q.currency)
        });
        let price = quote
            .and_then(|q| {
                q.simulation_price(buy)
                    .map(|price| format!("{} {}", q.currency, local(price)))
            })
            .unwrap_or_else(|| "—".into());
        let unavailable =
            self.state.paused || quote.is_none_or(|q| q.simulation_price(buy).is_none());
        #[cfg(target_os = "macos")]
        let camera = Some(Action::Gesture);
        #[cfg(not(target_os = "macos"))]
        let camera: Option<Action> = None;
        let form = content(TRADE_SPREAD)
            .child(
                row()
                    .h(px(36.))
                    .gap(px(8.))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(8.))
                            .flex_1()
                            .min_w_0()
                            .child(mark(ticker(self.selected_key()), 26.))
                            .child(
                                div()
                                    .min_w_0()
                                    .child(
                                        heading(ticker(self.selected_key()).to_owned()).truncate(),
                                    )
                                    .child(
                                        self.small(quote.map_or("—", |q| q.market.as_str()))
                                            .text_size(px(12.))
                                            .line_height(px(14.)),
                                    ),
                            ),
                    )
                    .child(
                        div()
                            .flex()
                            .flex_shrink_0()
                            .w(px(176.))
                            .h(px(32.))
                            .p(px(2.))
                            .gap(px(2.))
                            .rounded(px(6.))
                            .bg(palette.tint(0.08))
                            .child(self.side_option(true, cx))
                            .child(self.side_option(false, cx)),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_shrink_0()
                    .gap(px(2.))
                    .child(
                        row()
                            .h(px(24.))
                            .child(self.small(quantity_label(quantity)).text_size(px(13.))),
                    )
                    .child(
                        row()
                            .gap(px(6.))
                            .child(self.quantity_step(-1, cx))
                            .child(div().flex_1().min_w_0().child(self.entry(
                                "Ingresá la cantidad",
                                if quote.is_some_and(|q| q.market == "Cripto") {
                                    ticker(self.selected_key())
                                } else {
                                    "unidades"
                                },
                                cx,
                            )))
                            .child(self.quantity_step(1, cx)),
                    ),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_shrink_0()
                    .gap(px(2.))
                    .child(
                        row()
                            .gap(px(8.))
                            .child(self.small(
                                if self.workspace.limit.is_some() {
                                    "Precio límite"
                                } else if quote.is_some_and(|q| {
                                    q.buy_price.is_none() && q.sell_price.is_none()
                                }) {
                                    "Último precio"
                                } else {
                                    "Precio de referencia"
                                },
                            ))
                            .child(
                                div()
                                    .flex_shrink_0()
                                    .text_size(px(14.))
                                    .line_height(px(18.))
                                    .child(price),
                            ),
                    )
                    .child(self.simulation_total(total.clone()))
                    .child(
                        self.small(equivalent.unwrap_or_else(|| {
                            if total.is_some() {
                                "Sin MEP actualizado".to_string()
                            } else {
                                String::new()
                            }
                        }))
                        .text_right()
                        .text_size(px(13.))
                        .line_height(px(16.)),
                    ),
            );
        page().child(form).child(
            row()
                .flex_shrink_0()
                // The quiet button keeps its hit area while its label sits on the gutter.
                .child(div().ml(px(-8.)).child(self.control(
                    "Cancelar",
                    Action::Back,
                    false,
                    false,
                    cx,
                )))
                .child(
                    div()
                        .flex()
                        .gap(px(8.))
                        .children(camera.map(|action| self.camera_button(action, unavailable, cx)))
                        .child(self.button(
                            "Revisar",
                            Action::Review,
                            unavailable || total.is_none(),
                            cx,
                        )),
                ),
        )
    }

    pub(super) fn review(&self, cx: &mut Context<Self>) -> Div {
        let Some(value) = self.workspace.review.as_ref() else {
            return div();
        };
        let palette = self.colors;
        let receipt = self.page == Page::Receipt;
        let side = if value.buy { "Compra" } else { "Venta" };
        let market = value
            .key
            .split_once(':')
            .map_or("Cripto", |(market, _)| market);
        let quantity = quantity_text(value.quantity);
        let units = if value.quantity == Decimal::ONE {
            "unidad"
        } else {
            "unidades"
        };
        let detail = |label: &'static str, text: String| {
            row().gap(px(8.)).child(self.small(label)).child(
                div()
                    .flex_shrink_0()
                    .text_size(px(14.))
                    .line_height(px(18.))
                    .child(text),
            )
        };
        let summary = content(REVIEW_SPREAD)
            .child(
                div()
                    .flex()
                    .flex_shrink_0()
                    .items_center()
                    .gap(px(8.))
                    .h(px(24.))
                    .when(receipt, |title| title.child(check(palette.positive)))
                    .child(heading(if receipt {
                        "Confirmación"
                    } else {
                        "Revisá los importes"
                    })),
            )
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_shrink_0()
                    .gap(px(6.))
                    .px(px(12.))
                    .py(px(10.))
                    .rounded(px(10.))
                    .bg(palette.tint(0.06))
                    .child(
                        row()
                            .gap(px(8.))
                            .child(
                                div()
                                    .min_w_0()
                                    .truncate()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(format!("{side} de {}", ticker(&value.key))),
                            )
                            .child(self.small(market).flex_shrink_0()),
                    )
                    .child(detail("Cantidad", format!("{quantity} {units}")))
                    .child(detail(
                        if self.workspace.limit.is_some() {
                            "Precio límite"
                        } else {
                            "Precio por unidad"
                        },
                        format!("{} {}", value.currency, local(value.price)),
                    ))
                    .child(div().w_full().h(px(1.)).bg(rgb(palette.line)))
                    .child(self.simulation_total(Some(value.total.clone()))),
            )
            .child(
                self.small(
                    self.equivalent_total(value.price, value.quantity, &value.currency)
                        .unwrap_or_else(|| "Sin MEP actualizado".to_string()),
                )
                .text_right()
                .flex_shrink_0()
                .text_size(px(13.))
                .line_height(px(16.)),
            );
        page().child(summary).when(!receipt, |page| {
            page.child(
                row()
                    .flex_shrink_0()
                    .child(div().ml(px(-8.)).child(self.control(
                        "Editar",
                        Action::Back,
                        false,
                        false,
                        cx,
                    )))
                    .child(self.button("Ver resultado", Action::Confirm, self.state.paused, cx)),
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn review_and_receipt_quantities_keep_six_digits_and_argentine_grouping() {
        for entry in ["0,000001", "1,000001", "999,999999", "1.000"] {
            let quantity = crate::book::number(entry).unwrap();
            assert_eq!(quantity_text(quantity), entry);
        }
    }
}
