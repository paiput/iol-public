use super::*;
use crate::book::{Rule, number};
use gpui::{ClickEvent, ElementId, KeyDownEvent, PathBuilder, SharedString, Stateful, deferred};
use rust_decimal::Decimal;

const CONTROL_HEIGHT: f32 = 28.;
const MENU_GAP: f32 = 4.;
const MENU_TRAVEL: f32 = 4.;
const CHEVRON_DOWN: [(f32, f32); 3] = [(1.5, 3.5), (5., 6.5), (8.5, 3.5)];
const CHEVRON_UP: [(f32, f32); 3] = [(1.5, 6.5), (5., 3.5), (8.5, 6.5)];
const CHEVRON_RIGHT: [(f32, f32); 3] = [(3.5, 1.5), (6.5, 5.), (3.5, 8.5)];
const CHECK: [(f32, f32); 3] = [(1.5, 5.5), (4., 8.), (8.5, 2.5)];
const COMMAND_EXAMPLES: [(&str, Metric); 3] = [
    ("Avisame si SPY llega a 700 dólares", Metric::Price),
    ("Si Apple baja un 5 %, avisame", Metric::Change),
    ("Avisame si mi cartera cae un 3 %", Metric::Portfolio),
];

#[derive(Clone, Copy, PartialEq)]
enum Tone {
    Selected,
    Unselected,
    Shortcut,
    Subtle,
}

fn glyph(points: [(f32, f32); 3], color: u32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            let [start, middle, end] = points.map(|(x, y)| bounds.origin + point(px(x), px(y)));
            let mut path = PathBuilder::stroke(px(1.6));
            path.move_to(start);
            path.line_to(middle);
            path.line_to(end);
            if let Ok(path) = path.build() {
                window.paint_path(path, rgb(color));
            }
        },
    )
    .size(px(10.))
    .flex_shrink_0()
}

fn switch(on: bool, palette: Palette) -> Div {
    div()
        .relative()
        .w(px(28.))
        .h(px(16.))
        .flex_shrink_0()
        .rounded_full()
        .bg(if on {
            rgb(palette.primary)
        } else {
            rgb(palette.ink).opacity(0.3)
        })
        .child(
            div()
                .absolute()
                .top(px(2.))
                .left(px(if on { 14. } else { 2. }))
                .size(px(12.))
                .rounded_full()
                .bg(rgb(palette.paper)),
        )
}

fn distance_label(current: Decimal, target: Decimal) -> Option<String> {
    let percent = target
        .checked_sub(current)?
        .checked_div(current.abs())?
        .checked_mul(Decimal::ONE_HUNDRED)?
        .round_dp(2);
    Some(match percent.cmp(&Decimal::ZERO) {
        Ordering::Greater => format!("+{} % sobre el precio actual", local(percent)),
        Ordering::Less => format!("−{} % bajo el precio actual", local(percent.abs())),
        Ordering::Equal => "En el precio actual".into(),
    })
}

impl Pet {
    fn caption(&self, text: impl Into<String>) -> Div {
        self.small(text).text_size(px(13.)).line_height(px(16.))
    }

    // The ring is always laid out and only tinted on focus, so focusing never shifts the text.
    fn quiet_surface(&self, id: impl Into<ElementId>, description: String) -> Stateful<Div> {
        let palette = self.colors;
        div()
            .id(id)
            .aria_label(description)
            .relative()
            .h(px(CONTROL_HEIGHT))
            .px(px(6.))
            .flex()
            .items_center()
            .flex_shrink_0()
            .rounded(px(6.))
            .border_2()
            .border_color(gpui::transparent_black())
            .text_size(px(14.))
            .block_mouse_except_scroll()
            .cursor_pointer()
            .tab_index(0)
            // GPUI accepts a single hover style per element, so every quiet control shares this one.
            .hover(move |s| s.bg(palette.tint(0.08)).text_color(rgb(palette.primary)))
            .active(move |s| s.bg(palette.tint(0.15)))
            .focus_visible(move |s| s.border_color(rgb(palette.primary)))
    }

    fn quiet(
        &self,
        id: impl Into<ElementId>,
        label: impl Into<SharedString>,
        description: String,
        action: Action,
        tone: Tone,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let palette = self.colors;
        let selected = tone == Tone::Selected;
        let color = match tone {
            Tone::Selected | Tone::Shortcut => palette.primary,
            Tone::Unselected | Tone::Subtle => palette.muted,
        };
        self.quiet_surface(id, description)
            .justify_center()
            .text_color(rgb(color))
            .when(tone != Tone::Unselected, |item| {
                item.font_weight(FontWeight::SEMIBOLD)
            })
            .on_click(cx.listener(move |this, event: &ClickEvent, window, cx| {
                this.activate(action, event, window, cx);
                // A pointer click hands the keyboard back to the form, so typing and Enter keep working.
                if !event.is_keyboard() {
                    window.focus(&this.focus, cx);
                }
            }))
            .child(label.into())
            .when(selected, |item| {
                item.child(
                    div()
                        .absolute()
                        .left(px(6.))
                        .right(px(6.))
                        .bottom(px(1.))
                        .h(px(2.))
                        .rounded_full()
                        .bg(rgb(palette.primary)),
                )
            })
    }

    fn choice(
        &self,
        label: &'static str,
        description: &'static str,
        action: Action,
        selected: bool,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let tone = if selected {
            Tone::Selected
        } else {
            Tone::Unselected
        };
        self.quiet(label, label, description.to_owned(), action, tone, cx)
    }

    // An example only fills the field: reviewing it stays a separate, explicit step.
    fn command_example(
        &self,
        index: usize,
        text: &'static str,
        metric: Metric,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        self.quiet_surface(
            ("command-example", index),
            format!("Completar el pedido con «{text}»"),
        )
        .w_full()
        .gap(px(8.))
        .justify_between()
        .on_click(cx.listener(move |this, event: &ClickEvent, window, cx| {
            this.workspace.entry = text.into();
            this.workspace.replace_quantity = true;
            this.workspace.notice.clear();
            // A keyboard click keeps its focus, so the same Enter cannot also submit the field.
            if !event.is_keyboard() {
                window.focus(&this.focus, cx);
            }
            cx.notify();
        }))
        .child(div().flex_1().min_w_0().truncate().child(text))
        .child(self.caption(metric.label()).flex_shrink_0())
    }

    pub(super) fn command_form(&self, cx: &mut Context<Self>) -> Div {
        let has_request = !self.workspace.entry.trim().is_empty();
        let examples = COMMAND_EXAMPLES
            .into_iter()
            .enumerate()
            .map(|(index, (text, metric))| self.command_example(index, text, metric, cx))
            .collect::<Vec<_>>();
        column()
            .px(px(GUTTER))
            .py(px(8.))
            .child(
                div()
                    .h(px(CONTROL_HEIGHT))
                    .mb(px(4.))
                    .flex()
                    .items_center()
                    .flex_shrink_0()
                    .child(heading("Escribile a Tori")),
            )
            .child(
                div()
                    .flex_shrink_0()
                    .child(self.entry("Escribí tu pedido", "", cx)),
            )
            .child(
                self.caption("Completá con un ejemplo")
                    .mt(px(12.))
                    .mb(px(4.))
                    .flex_shrink_0(),
            )
            // The hover surface bleeds into the gutter so the phrases align with the field.
            .child(
                div()
                    .mx(px(-8.))
                    .flex()
                    .flex_col()
                    .flex_shrink_0()
                    .children(examples),
            )
            .child(div().flex_1())
            .child(
                row()
                    .flex_shrink_0()
                    .child(div().ml(px(-8.)).child(self.control(
                        "Cancelar",
                        Action::Back,
                        false,
                        false,
                        cx,
                    )))
                    .child(self.button("Revisar", Action::RunCommand, !has_request, cx)),
            )
    }

    pub(super) fn alerts(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let mut list = div().id("alerts").flex_1().min_h_0().overflow_y_scroll();
        if self.book.alerts.is_empty() {
            let bell = [0x18, 0x3c, 0x42, 0x42, 0x42, 0x81, 0xff, 0, 0x18];
            let empty = div()
                .px(px(GUTTER))
                .pt(px(16.))
                .flex()
                .gap(px(12.))
                .child(
                    div()
                        .size(px(32.))
                        .rounded(px(8.))
                        .bg(rgb(PRIMARY))
                        .child(super::glyph(bell, 32.)),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .flex()
                        .flex_col()
                        .gap(px(5.))
                        .child(heading("Avisos de precio"))
                        .child(
                            self.small(
                                "Elegí un activo y el precio al que querés recibir el aviso.",
                            )
                            .whitespace_normal(),
                        )
                        .child(
                            self.small("«Avisame si SPY baja a 690 dólares»")
                                .text_size(px(13.))
                                .text_color(rgb(palette.primary)),
                        ),
                );
            list = list.child(empty);
        }
        for (index, rule) in self.book.alerts.iter().enumerate() {
            list = list.child(self.alert_row(index, rule, cx));
        }
        let reached = self.workspace.alert_message.as_ref().map(|message| {
            div().px(px(GUTTER)).pb(px(4.)).flex_shrink_0().child(
                div()
                    .h(px(CONTROL_HEIGHT))
                    .px(px(10.))
                    .flex()
                    .items_center()
                    .rounded(px(6.))
                    .bg(rgb(palette.positive).opacity(0.1))
                    .child(
                        self.caption(message.clone())
                            .text_color(rgb(palette.positive))
                            .truncate(),
                    ),
            )
        });
        let dividends = self.book.dividends;
        let state = if dividends {
            "Activados"
        } else {
            "Desactivados"
        };
        column()
            .child(
                strip(44.)
                    .child(heading("Mis alertas"))
                    .child(self.control("Probar", Action::DemoAlert(true), false, false, cx))
                    .child(self.control("Escribir", Action::WriteCommand, false, false, cx))
                    .child(self.button("Crear alerta", Action::NewAlert, false, cx)),
            )
            .children(reached)
            .child(list)
            .child(
                strip(40.)
                    .pr(px(8.))
                    .border_t_1()
                    .border_color(rgb(palette.line))
                    .child(self.small("Avisos de dividendos"))
                    .child(
                        self.quiet_surface(
                            "dividendos",
                            format!("Avisos de dividendos, {}", state.to_lowercase()),
                        )
                        .gap(px(8.))
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.action(Action::Dividends, window, cx)
                        }))
                        .child(self.caption(state).text_color(rgb(if dividends {
                            palette.ink
                        } else {
                            palette.muted
                        })))
                        .child(switch(dividends, palette)),
                    ),
            )
    }

    fn alert_equivalent(
        &self,
        metric: Metric,
        amount: Option<Decimal>,
        currency: &str,
    ) -> Option<Div> {
        if metric != Metric::Price {
            return None;
        }
        let price = amount.filter(|value| *value > Decimal::ZERO)?;
        let text = self.prices.equivalent(price, currency)?;
        Some(self.small(text).text_size(px(12.)).line_height(px(14.)))
    }

    fn alert_row(&self, index: usize, rule: &Rule, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let portfolio = rule.metric == Metric::Portfolio;
        let label = match rule.key.split_once(':') {
            Some((market, _)) => format!("{} · {market}", ticker(&rule.key)),
            None if rule.key.is_empty() => "Cartera argentina".into(),
            None => rule.key.clone(),
        };
        let (status, color) = match self.rule_value(rule) {
            None => ("Sin datos", palette.muted),
            Some(_) if rule.active() => ("Alcanzada", palette.positive),
            Some(_) => ("Activa", palette.primary),
        };
        let subject = if portfolio {
            "cartera"
        } else {
            ticker(&rule.key)
        };
        let description = rule.description();
        let remove = format!("Quitar alerta de {subject} · {description}");
        let currency = if rule.usd {
            "USD"
        } else {
            rule.key.split(':').nth(2).unwrap_or("ARS")
        };
        row()
            .flex_shrink_0()
            .pl(px(GUTTER))
            .pr(px(8.))
            .py(px(7.))
            .gap(px(8.))
            .when(index > 0, |line| {
                line.border_t_1().border_color(rgb(palette.line))
            })
            .child(if portfolio {
                div()
                    .size(px(26.))
                    .flex_shrink_0()
                    .rounded(px(6.))
                    .bg(rgb(BADGE_FILL))
                    .child(super::glyph(RATE, 26.))
            } else {
                mark(subject, 26.)
            })
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(8.))
                            .child(heading(label).truncate())
                            .child(
                                self.small(status)
                                    .flex_shrink_0()
                                    .text_size(px(12.))
                                    .text_color(rgb(color)),
                            ),
                    )
                    .child(self.small(description).text_color(rgb(palette.ink)))
                    .children(self.alert_equivalent(rule.metric, Some(rule.target), currency)),
            )
            .child(self.quiet(
                ("alert", index),
                "Quitar",
                remove,
                Action::RemoveAlert(index),
                Tone::Subtle,
                cx,
            ))
    }

    pub(super) fn alert_picker(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let choices = self.alert_candidates();
        let list = div()
            .id("alert-instruments")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .when(choices.is_empty(), |list| {
                list.child(strip(48.).child(self.small("No encontré ese instrumento.")))
            })
            .children(choices.iter().take(40).enumerate().map(|(index, key)| {
                let symbol = ticker(key);
                let selected = key == self.selected_key();
                let detail = key.split_once(':').map_or_else(
                    || "Cripto".into(),
                    |(market, _)| {
                        let mut parts = key.split(':').skip(2);
                        let currency = parts.next().unwrap_or_default();
                        let asset = parts.next().unwrap_or_default();
                        format!("{market} · {currency} · {asset}")
                    },
                );
                strip(40.)
                    .id(("alert-instrument", index))
                    .aria_label(format!("Elegir {symbol}, {detail}"))
                    .tab_index(0)
                    .block_mouse_except_scroll()
                    .cursor_pointer()
                    .px(px(GUTTER - 2.))
                    .gap(px(8.))
                    .border_2()
                    .border_color(gpui::transparent_black())
                    .when(selected, |item| item.bg(palette.tint(0.06)))
                    .hover(move |s| s.bg(palette.tint(0.09)))
                    .active(move |s| s.bg(palette.tint(0.15)))
                    .focus_visible(move |s| s.border_color(rgb(palette.primary)))
                    .on_click(cx.listener(move |this, event, window, cx| {
                        this.activate(Action::PickInstrument(index), event, window, cx);
                        // The picked row is gone after the page swap; typing the target must still work.
                        window.focus(&this.focus, cx);
                    }))
                    .child(coin(symbol))
                    .child(heading(symbol).text_size(px(15.)))
                    .child(self.caption(detail).flex_1().truncate())
                    .when(selected, |item| item.child(glyph(CHECK, palette.primary)))
            }));
        column()
            .child(
                strip(44.)
                    .pr(px(8.))
                    .child(heading("Elegí un instrumento"))
                    .child(self.control("Cancelar", Action::Back, false, false, cx)),
            )
            .child(div().px(px(GUTTER)).pb(px(8.)).child(self.entry(
                "Buscar por símbolo o nombre",
                "",
                cx,
            )))
            .child(list)
    }

    fn alert_metric_options(&self) -> Vec<Metric> {
        let has_position = self
            .selected()
            .and_then(|quote| quote.return_percent)
            .is_some();
        [
            Metric::Price,
            Metric::Change,
            Metric::Volume,
            Metric::Return,
            Metric::Portfolio,
        ]
        .into_iter()
        .filter(|option| *option != Metric::Return || has_position)
        .collect()
    }

    pub(crate) fn browse_alert_metric(
        &mut self,
        key: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        let current = self
            .workspace
            .metric_preview
            .unwrap_or(self.workspace.metric);
        let step = match key {
            "down" => 1,
            "up" => -1,
            "space" | "enter" => {
                self.action(Action::SetMetric(current), window, cx);
                return true;
            }
            "tab" => {
                self.action(Action::AlertMetrics, window, cx);
                return false;
            }
            _ => return false,
        };
        let options = self.alert_metric_options();
        let index = options
            .iter()
            .position(|option| *option == current)
            .unwrap_or(0);
        let next = index
            .saturating_add_signed(step)
            .min(options.len().saturating_sub(1));
        self.workspace.metric_preview = options.get(next).copied();
        cx.notify();
        true
    }

    fn alert_subject(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let metric = self.workspace.metric;
        let currency = self.alert_currency();
        let value = self.alert_value();
        let equivalent = self.alert_equivalent(metric, value, currency);
        let current = match value {
            None => "Sin datos".into(),
            Some(_) if metric == Metric::Price && currency == "USD" => {
                let display = self.prices.display(
                    self.selected_key(),
                    self.selected(),
                    &self.history,
                    Range::Source,
                    true,
                );
                let unit = if display.estimated { "USD MEP" } else { "USD" };
                format!("{} {unit}", display.last)
            }
            Some(amount) if metric == Metric::Price && amount >= Decimal::ONE => {
                format!("{} {currency}", pesos(amount))
            }
            Some(amount) => format!("{} {}", local(amount.round_dp(8)), metric.unit(currency)),
        };
        let source = if metric == Metric::Price
            && self.workspace.alert_usd
            && self.selected_key().contains(':')
            && self.can_switch_alert_currency()
        {
            "Estimado al MEP"
        } else if self.public_ars_alert() {
            "Precio CoinGecko"
        } else if metric == Metric::Price {
            "Precio actual"
        } else {
            "Valor actual"
        };
        let detail = |text: &str| self.small(text).text_size(px(12.)).line_height(px(16.));
        let subject = if metric == Metric::Portfolio {
            div()
                .flex_1()
                .min_w_0()
                .child(heading("Cartera argentina").truncate())
                .child(detail("Variación diaria estimada").truncate())
        } else {
            let key = self.selected_key();
            let symbol = ticker(key);
            let market = key.split_once(':').map_or("Cripto", |(market, _)| market);
            div().flex_1().min_w_0().flex().child(
                self.quiet_surface(
                    "instrumento",
                    format!("Elegir instrumento, {symbol} · {market}"),
                )
                .h(px(40.))
                .ml(px(-8.))
                .gap(px(8.))
                .flex_shrink(1.)
                .min_w_0()
                .on_click(cx.listener(|this, event, window, cx| {
                    this.activate(Action::PickAlert, event, window, cx)
                }))
                .child(coin(symbol))
                .child(
                    div()
                        .min_w_0()
                        .child(
                            div()
                                .flex()
                                .items_center()
                                .gap(px(4.))
                                .child(heading(symbol).truncate())
                                .child(glyph(CHEVRON_RIGHT, palette.muted)),
                        )
                        .child(detail(market).truncate()),
                ),
            )
        };
        row()
            .h(px(44.))
            .flex_shrink_0()
            .gap(px(12.))
            .child(subject)
            .child(
                div()
                    .flex_shrink_0()
                    .text_right()
                    .child(detail(source).line_height(px(14.)))
                    .child(heading(current).text_size(px(15.)).line_height(px(16.)))
                    .children(equivalent),
            )
    }

    fn alert_condition(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let metric = self.workspace.metric;
        let open = self.workspace.alert_metrics;
        let menu = open.then(|| deferred(self.alert_metric_menu(cx)).with_priority(1));
        let trigger = self
            .quiet_surface("métrica", format!("Elegir métrica, {}", metric.label()))
            .gap(px(4.))
            .font_weight(FontWeight::SEMIBOLD)
            .text_color(rgb(palette.primary))
            .when(open, |item| item.bg(palette.tint(0.08)))
            .on_click(cx.listener(|this, click: &ClickEvent, window, cx| {
                this.action(Action::AlertMetrics, window, cx);
                this.workspace.metric_by_pointer = !click.is_keyboard();
            }))
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                if !this.workspace.alert_metrics
                    && matches!(event.keystroke.key.as_str(), "down" | "up")
                {
                    this.action(Action::AlertMetrics, window, cx);
                    cx.stop_propagation();
                }
            }))
            .child(metric.label())
            .child(glyph(
                if open { CHEVRON_UP } else { CHEVRON_DOWN },
                palette.primary,
            ));
        row()
            .h(px(32.))
            .flex_shrink_0()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(2.))
                    .child(self.small("Avisame si"))
                    .child(div().relative().child(trigger).children(menu)),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .mr(px(-8.))
                    .child(self.choice(
                        "Sube a",
                        "Avisarme si sube al objetivo",
                        Action::Direction(true),
                        self.workspace.above,
                        cx,
                    ))
                    .child(self.choice(
                        "Baja a",
                        "Avisarme si baja al objetivo",
                        Action::Direction(false),
                        !self.workspace.above,
                        cx,
                    )),
            )
    }

    fn alert_target_label(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let currency = self.alert_currency();
        let line = div()
            .h(px(CONTROL_HEIGHT))
            .flex_shrink_0()
            .flex()
            .items_center();
        if self.workspace.metric != Metric::Price {
            return line.child(self.caption("Valor objetivo"));
        }
        let line = line.child(self.caption("Precio objetivo en"));
        if !self.can_switch_alert_currency() {
            return line.child(
                self.caption(currency)
                    .ml(px(4.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(rgb(palette.ink)),
            );
        }
        line.child(self.choice(
            "ARS",
            "Objetivo en pesos, ARS",
            Action::AlertUsd(false),
            currency == "ARS",
            cx,
        ))
        .child(self.choice(
            "USD",
            "Objetivo en dólares, USD",
            Action::AlertUsd(true),
            currency == "USD",
            cx,
        ))
    }

    fn alert_shortcuts(&self, cx: &mut Context<Self>) -> Div {
        let entry = &self.workspace.entry;
        let target = number(entry);
        let equivalent =
            self.alert_equivalent(self.workspace.metric, target, self.alert_currency());
        let current = self
            .alert_value()
            .filter(|_| self.workspace.metric == Metric::Price);
        let hint = current.and_then(|current| {
            if entry.is_empty() {
                Some("Escribí un precio o usá un atajo".into())
            } else {
                distance_label(current, target?)
            }
        });
        let shortcut = |label: &'static str, percent: i32, cx: &mut Context<Self>| {
            self.quiet(
                label,
                label,
                format!("Fijar el objetivo en el precio actual {label}"),
                Action::OffsetAlert(percent),
                Tone::Shortcut,
                cx,
            )
        };
        let shortcuts = row()
            .h(px(CONTROL_HEIGHT))
            .gap(px(8.))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .children(hint.map(|text: String| self.caption(text).truncate())),
            )
            .when(current.is_some(), |shortcuts| {
                shortcuts.child(
                    div()
                        .flex()
                        .items_center()
                        .mr(px(-8.))
                        .child(shortcut("−5 %", -5, cx))
                        .child(shortcut("+5 %", 5, cx)),
                )
            });
        div().flex_shrink_0().children(equivalent).child(shortcuts)
    }

    pub(super) fn alert_form(&self, cx: &mut Context<Self>) -> Div {
        let unit = self.workspace.metric.unit(self.alert_currency());
        column()
            .relative()
            .px(px(GUTTER))
            .py(px(8.))
            .gap(px(2.))
            .child(self.alert_subject(cx))
            .child(self.alert_condition(cx))
            .child(self.alert_target_label(cx))
            .child(div().flex_shrink_0().child(self.entry("0,00", unit, cx)))
            .child(self.alert_shortcuts(cx))
            .child(div().flex_1())
            .child(
                row()
                    .flex_shrink_0()
                    .child(div().ml(px(-8.)).child(self.control(
                        "Cancelar",
                        Action::Back,
                        false,
                        false,
                        cx,
                    )))
                    .child(self.button(
                        "Crear alerta",
                        Action::SaveAlert,
                        self.workspace.entry.is_empty(),
                        cx,
                    )),
            )
            .when(self.workspace.alert_metrics, |form| {
                form.child(div().absolute().inset_0().occlude().on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, _, window, cx| {
                        this.action(Action::AlertMetrics, window, cx)
                    }),
                ))
            })
    }

    fn alert_metric_menu(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let palette = self.colors;
        let glides = self.workspace.metric_by_pointer && !self.state.reduced;
        let rest = CONTROL_HEIGHT + MENU_GAP;
        div()
            .absolute()
            .top(px(rest))
            .left(px(-4.))
            .occlude()
            .flex()
            .flex_col()
            .w(px(168.))
            .p(px(4.))
            .rounded(px(8.))
            .bg(rgb(palette.paper))
            .border_1()
            .border_color(rgb(palette.line))
            .shadow_md()
            .children(
                self.alert_metric_options()
                    .into_iter()
                    .enumerate()
                    .map(|(index, option)| {
                        let selected = self.workspace.metric == option;
                        let label = if option == Metric::Portfolio {
                            "Cartera argentina"
                        } else {
                            option.label()
                        };
                        row()
                            .id(("alert-metric", index))
                            .aria_label(label)
                            .aria_selected(selected)
                            .when(self.workspace.metric_preview == Some(option), |item| {
                                item.bg(palette.tint(0.12))
                            })
                            .h(px(CONTROL_HEIGHT))
                            .px(px(8.))
                            .rounded(px(4.))
                            .block_mouse_except_scroll()
                            .cursor_pointer()
                            .text_size(px(14.))
                            .when(selected, |item| {
                                item.font_weight(FontWeight::SEMIBOLD)
                                    .text_color(rgb(palette.primary))
                            })
                            .hover(move |s| s.bg(palette.tint(0.08)))
                            .active(move |s| s.bg(palette.tint(0.15)))
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.action(Action::SetMetric(option), window, cx);
                                window.focus(&this.focus, cx);
                            }))
                            .child(label)
                            .when(selected, |item| item.child(glyph(CHECK, palette.primary)))
                    }),
            )
            .with_animation(
                "alert-metric-menu",
                Animation::new(Duration::from_millis(if glides { 150 } else { 1 }))
                    .with_easing(ease_out_quint()),
                move |menu, progress| {
                    if !glides {
                        return menu;
                    }
                    menu.opacity(progress)
                        .top(px(rest - (1. - progress) * MENU_TRAVEL))
                },
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn distance_states_the_signed_gap_to_the_current_price() {
        for (current, target, expected) in [
            ("1000", "1050", "+5,00 % sobre el precio actual"),
            ("1000", "950", "−5,00 % bajo el precio actual"),
            ("12,33", "12,33", "En el precio actual"),
        ] {
            let label = distance_label(number(current).unwrap(), number(target).unwrap());
            assert_eq!(label.as_deref(), Some(expected));
        }
        assert_eq!(distance_label(Decimal::ZERO, Decimal::ONE), None);
    }

    #[test]
    fn command_examples_parse_as_the_alerts_they_announce() {
        use crate::speech::{Intent, parse};
        let expected = [
            ("SPY", true, true, Some("USD"), "700"),
            ("AAPL", false, false, None, "-5"),
            ("", false, false, None, "-3"),
        ];
        for ((text, metric), (symbol, above, auto_direction, currency, amount)) in
            COMMAND_EXAMPLES.into_iter().zip(expected)
        {
            let alert = Intent::Alert {
                symbol: symbol.into(),
                metric,
                above,
                auto_direction,
                currency: currency.map(str::to_owned),
                amount: amount.into(),
            };
            assert_eq!(parse(text), Some(alert), "{text}");
        }
    }
}
