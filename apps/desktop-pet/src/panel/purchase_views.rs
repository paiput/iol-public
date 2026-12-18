use super::*;
use crate::{
    book::number,
    purchase::{Stage, UNCERTAIN, supported},
};
use gpui::ClickEvent;
use rust_decimal::Decimal;

fn draft_total(
    quantity: Option<Decimal>,
    input: Decimal,
    reference: Option<Decimal>,
) -> Option<Decimal> {
    let (units, price) = match quantity {
        Some(units) => (units, input),
        None => (input, reference?),
    };
    units.checked_mul(price)
}

impl Pet {
    fn purchase_equivalent(&self, value: Decimal, currency: &str) -> Option<Div> {
        let text = self.prices.equivalent(value, currency)?;
        Some(
            self.small(text)
                .text_size(px(12.))
                .line_height(px(14.))
                .text_right(),
        )
    }

    fn purchase_amount(&self, label: &'static str, value: Option<Decimal>, currency: &str) -> Div {
        let amount = value
            .map(|value| format!("{currency} {}", local(value)))
            .unwrap_or_else(|| "Sin dato".into());
        div()
            .child(
                row()
                    .flex_wrap()
                    .gap_x(px(8.))
                    .child(self.small(label).text_size(px(13.)))
                    .child(
                        div()
                            .flex_grow(1.)
                            .text_right()
                            .text_size(px(14.))
                            .line_height(px(18.))
                            .child(amount),
                    ),
            )
            .children(value.and_then(|value| self.purchase_equivalent(value, currency)))
    }

    fn purchase_message(
        &self,
        title: &str,
        message: impl Into<String>,
        cx: &mut Context<Self>,
    ) -> Div {
        let back = self.purchase.editable();
        column()
            .px(px(GUTTER))
            .py(px(16.))
            .justify_between()
            .child(heading(title.to_owned()))
            .child(self.small(message).whitespace_normal())
            .child(row().justify_end().child(self.control(
                if back { "Volver" } else { "Listo" },
                if back {
                    Action::Back
                } else {
                    Action::ShowMarket
                },
                false,
                false,
                cx,
            )))
    }

    pub(super) fn purchase_entry(&self, cx: &mut Context<Self>) -> Div {
        let Some(quote) = self.selected() else {
            return self.purchase_message(
                "Sin cotización",
                "Volvé a elegir el instrumento en Mi lista.",
                cx,
            );
        };
        if !supported(quote) {
            return column().px(px(GUTTER)).py(px(16.)).justify_between()
                .child(heading(format!("{} · Sin envío a IOL",quote.symbol)))
                .child(self.small("La compra con tu cuenta IOL está disponible para instrumentos de BCBA, NASDAQ y NYSE.").whitespace_normal())
                .child(row().child(self.control("Volver", Action::Back,false,false,cx))
                    .child(self.button("Calcular importe",Action::SimulatePurchases(true),false,cx)));
        }
        if !self.can_purchase() {
            return self.purchase_message(
                "Compra no disponible",
                "Verificá la conexión con IOL y que el seguimiento esté activo.",
                cx,
            );
        }
        let quantity = self.purchase.quantity;
        let pricing = quantity.is_some();
        let input = number(&self.workspace.entry)
            .filter(|value| *value > Decimal::ZERO && (pricing || value.is_integer()));
        let reference = quote.buy_price.or(quote.price);
        let total = input.and_then(|value| draft_total(quantity, value, reference));
        let limit = input
            .filter(|_| pricing)
            .and_then(|value| self.purchase_equivalent(value, &quote.currency));
        let title = if let Some(quantity) = quantity {
            format!("{} × {} · {}", quantity, quote.symbol, quote.market)
        } else {
            format!("Comprar {} · {}", quote.symbol, quote.market)
        };
        column()
            .px(px(GUTTER))
            .py(px(10.))
            .justify_between()
            .child(heading(title))
            .child(self.purchase_amount(
                if quote.buy_price.is_some() {
                    "Punta de compra"
                } else {
                    "Último precio"
                },
                reference,
                &quote.currency,
            ))
            .child(
                div()
                    .child(
                        row()
                            .flex_wrap()
                            .gap_x(px(8.))
                            .mb(px(4.))
                            .child(
                                self.small(if pricing {
                                    "Límite por unidad"
                                } else {
                                    "Cantidad"
                                })
                                .text_size(px(13.))
                                .line_height(px(16.)),
                            )
                            .children(limit.map(|text| text.flex_grow(1.))),
                    )
                    .child(self.entry(
                        if pricing { "0,00" } else { "1" },
                        if pricing { &quote.currency } else { "unidades" },
                        cx,
                    )),
            )
            .child(self.purchase_amount("Total sin cargos", total, &quote.currency))
            .child(
                self.small(if pricing {
                    "Vence hoy · Liquidación T+1. Revisá los cargos."
                } else {
                    "En el siguiente paso elegís el precio máximo."
                })
                .text_size(px(13.))
                .line_height(px(16.))
                .whitespace_normal(),
            )
            .child(
                row()
                    .child(self.control(
                        if pricing { "Volver" } else { "Cancelar" },
                        Action::Back,
                        false,
                        false,
                        cx,
                    ))
                    .child(self.button(
                        if pricing {
                            "Revisar en IOL"
                        } else {
                            "Continuar"
                        },
                        Action::Review,
                        input.is_none(),
                        cx,
                    )),
            )
    }

    pub(super) fn purchase_review(&self, cx: &mut Context<Self>) -> Div {
        let preview = match &self.purchase.stage {
            Stage::Review(preview, _) => preview,
            Stage::Sending => {
                return column()
                    .justify_center()
                    .items_center()
                    .child(heading("Enviando la orden a IOL…"));
            }
            Stage::Estimating => {
                return self.purchase_message(
                    "Consultando a IOL…",
                    "Calculando el importe y los cargos. Todavía no enviaste la orden.",
                    cx,
                );
            }
            Stage::Sent(id) => {
                return self.purchase_message(
                    "Orden enviada a IOL",
                    format!("Orden {id}. Consultá su estado en IOL para verificar si se ejecutó."),
                    cx,
                );
            }
            Stage::Failed(reason) => {
                return self.purchase_message("Compra sin enviar", *reason, cx);
            }
            Stage::Uncertain => return self.purchase_message("Envío sin verificar", UNCERTAIN, cx),
            Stage::Entry => return div(),
        };
        let order = &preview.order;
        let cost = |label: &'static str, value: Decimal| {
            row()
                .child(self.small(label).text_size(px(13.)))
                .child(format!("{} {}", order.currency, local(value)))
                .text_size(px(14.))
        };
        let enabled = self.can_purchase();
        let dark = self.colors.paper != PAPER;
        let (bg, fg, hover, press) = if dark {
            (MINT, INK, 0x75ffd4, 0x00d99a)
        } else {
            (PRIMARY, PAPER, 0x5d51fc, 0x1e0069)
        };
        // This button deliberately has no keyboard action, default submit, voice or gesture equivalent.
        let submit = div()
            .id("approve-purchase")
            .aria_label("Enviar orden de compra a IOL")
            .h(px(32.))
            .px(px(12.))
            .flex()
            .items_center()
            .rounded(px(6.))
            .text_size(px(14.))
            .font_weight(FontWeight::SEMIBOLD)
            .bg(rgb(if enabled { bg } else { self.colors.disabled }))
            .text_color(rgb(if enabled { fg } else { self.colors.muted }))
            .when(enabled, |button| {
                button
                    .block_mouse_except_scroll()
                    .cursor_pointer()
                    .hover(move |style| style.bg(rgb(hover)))
                    .active(move |style| style.bg(rgb(press)))
                    .on_click(cx.listener(|this, event: &ClickEvent, _, cx| {
                        if let ClickEvent::Mouse(click) = event
                            && event.standard_click()
                            && click.down.click_count == 1
                        {
                            this.submit_purchase_click();
                            cx.notify();
                        }
                    }))
            })
            .child("Enviar orden a IOL");
        column()
            .px(px(GUTTER))
            .py(px(10.))
            .justify_between()
            .child(
                row().child(heading("Orden de compra")).child(
                    self.small(format!(
                        "{} × {} · {}",
                        order.quantity, order.symbol, order.market
                    ))
                    .text_color(rgb(self.colors.ink)),
                ),
            )
            .child(self.purchase_amount(
                "Límite por unidad",
                Some(order.limit_price),
                &order.currency,
            ))
            .child(self.purchase_amount("Monto estimado", Some(preview.amount), &order.currency))
            .child(cost("Comisión", preview.commission))
            .child(cost("IVA", preview.vat))
            .child(cost("Derecho de mercado", preview.market_fee))
            .child(
                self.small(if enabled {
                    "Vence hoy · Liquidación T+1"
                } else {
                    "Sin conexión con IOL · No se puede enviar"
                })
                .text_size(px(12.)),
            )
            .child(
                row()
                    .child(self.control("Editar", Action::Back, false, false, cx))
                    .child(submit),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draft_uses_the_reference_until_the_user_sets_a_limit() {
        let units = Decimal::from(3);
        let reference = Some(Decimal::new(1075, 2));
        let limit = Decimal::new(1050, 2);
        assert_eq!(
            draft_total(None, units, reference),
            Some(Decimal::new(3225, 2))
        );
        assert_eq!(draft_total(None, units, None), None);
        for quote in [reference, None] {
            assert_eq!(
                draft_total(Some(units), limit, quote),
                Some(Decimal::new(3150, 2))
            );
        }
    }
}
