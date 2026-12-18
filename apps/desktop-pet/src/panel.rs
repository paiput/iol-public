mod alert_demo;
pub(crate) mod favorites;
use gpui::{
    Bounds, Context, Div, FontFeatures, FontWeight, IntoElement, canvas, div, fill, point,
    prelude::*, px, rgb, size,
};

use crate::{
    Action, Pet,
    book::{Metric, local, reorder, ticker},
    desktop::RADIUS,
    history::Range,
    interactions::Page,
    watcher::{Account, Quote, pesos},
};
use std::cmp::Ordering;

const GUTTER: f32 = 16.;
const ROW_INSET: f32 = 8.;
const CHANGE_WIDTH: f32 = 94.;
const TABLE_HEADER: f32 = 36.;
// Room for the period trigger's hover surface beyond its text, which stays on the column edge.
const PERIOD_INSET: f32 = 6.;
const INK: u32 = 0x070542;
const PRIMARY: u32 = 0x2309d6;
const PAPER: u32 = 0xffffff;
const MINT: u32 = 0x00ffb3;
const LAVENDER: u32 = 0x9696ff;

#[derive(Clone, Copy)]
pub struct Palette {
    paper: u32,
    ink: u32,
    primary: u32,
    muted: u32,
    secondary_on_glass: u32,
    line: u32,
    field: u32,
    disabled: u32,
    positive: u32,
    negative: u32,
}
impl Palette {
    pub const LIGHT: Self = Self {
        paper: PAPER,
        ink: INK,
        primary: PRIMARY,
        muted: 0x49495f,
        secondary_on_glass: 0x302f54,
        line: 0xddddeb,
        field: 0x808090,
        disabled: 0xe5e5ef,
        positive: 0x087a55,
        negative: 0xc62828,
    };
    pub const DARK: Self = Self {
        paper: 0x13132a,
        ink: 0xf5f5ff,
        primary: 0xb7b3ff,
        muted: 0xbcbcd0,
        secondary_on_glass: 0xe1e0fa,
        line: 0x40405a,
        field: LAVENDER,
        disabled: 0x3a365f,
        positive: 0x55e5b4,
        negative: 0xff929c,
    };

    fn tint(self, opacity: f32) -> gpui::Rgba {
        rgb(self.primary).opacity(opacity)
    }
}

fn row() -> Div {
    div().flex().items_center().justify_between().w_full()
}

impl Pet {
    fn small(&self, text: impl Into<String>) -> Div {
        let palette = self.colors;
        div()
            .text_size(px(14.))
            .line_height(px(18.))
            .text_color(rgb(palette.muted))
            .child(text.into())
    }
}

fn skyline(open: bool, palette: Palette) -> impl IntoElement {
    let tower = if palette.paper == PAPER {
        INK
    } else {
        0x5149ce
    };
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            let mut rect = |x: i32, y: i32, w: i32, h: i32, color| {
                window.paint_quad(fill(
                    Bounds::new(
                        bounds.origin + point(px((x * 2) as f32), px((y * 2) as f32)),
                        size(px((w * 2) as f32), px((h * 2) as f32)),
                    ),
                    rgb(color),
                ));
            };
            let light = if open { 0xffaf5c } else { LAVENDER };
            for (y, inset) in [3, 1, 1, 0, 0, 0, 0, 1, 1, 3].into_iter().enumerate() {
                rect(2 + inset, 2 + y as i32, 10 - inset * 2, 1, light);
            }
            if !open {
                for (y, inset) in [2, 1, 0, 0, 0, 1, 2].into_iter().enumerate() {
                    rect(6 + inset, 1 + y as i32, 7 - inset * 2, 1, palette.paper);
                }
                for (x, y) in [(14, 5), (1, 13), (29, 6), (26, 2)] {
                    rect(x, y, 1, 1, palette.primary);
                }
            }
            rect(18, 1, 1, 12, tower);
            rect(17, 6, 3, 8, tower);
            rect(16, 9, 5, 8, tower);
            for (x, y, w, c) in [
                (0, 20, 6, LAVENDER),
                (5, 15, 6, 0x5d51fc),
                (10, 18, 6, LAVENDER),
                (15, 12, 7, tower),
                (22, 17, 4, 0x5d51fc),
                (26, 13, 5, LAVENDER),
                (30, 20, 4, tower),
            ] {
                rect(x, y, w, 26 - y, c);
                for i in (x + 1..x + w - 1).step_by(2) {
                    for j in (y + 2..25).step_by(3) {
                        if (i + j) % 4 != 0 {
                            rect(i, j, 1, 1, if c == tower { MINT } else { PAPER });
                        }
                    }
                }
            }
        },
    )
    .w(px(68.))
    .h(px(52.))
}

/// Eight by nine one-bit pixel art: one byte per row, leftmost pixel in the high bit.
type Glyph = [u8; 9];

const COIN: f32 = 20.;
const BADGE: f32 = 28.;
// Night blue disappears on the dark paper. This violet keeps 3.5:1 there and 5.2:1 on white.
const BADGE_FILL: u32 = 0x5d51fc;
const DOLLAR: Glyph = [0x18, 0x7e, 0xc0, 0xc0, 0x7e, 0x03, 0x03, 0x7e, 0x18];
const INFLOW: Glyph = [0x18, 0x18, 0x18, 0xdb, 0x7e, 0x3c, 0x18, 0x00, 0xff];
const OUTFLOW: Glyph = [0x18, 0x3c, 0x7e, 0xdb, 0x18, 0x18, 0x18, 0x00, 0xff];
const EXCHANGE: Glyph = [0x0c, 0x06, 0xff, 0x00, 0x00, 0x00, 0xff, 0x60, 0x30];
const RATE: Glyph = [0x00, 0xc3, 0xc6, 0x0c, 0x18, 0x30, 0x63, 0xc3, 0x00];
const RECORD: Glyph = [0x00, 0xff, 0x00, 0x00, 0xfc, 0x00, 0x00, 0xff, 0x00];

fn glyph(bitmap: Glyph, side: f32) -> impl IntoElement {
    // Half steps keep the 20 px coin at 1.5 px per dot and give larger badges whole pixels.
    let dot = (side * 0.15).round() / 2.;
    let inset = point(
        px(((side - 8. * dot) / 2.).floor()),
        px(((side - 9. * dot) / 2.).floor()),
    );
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            for (y, bits) in bitmap.iter().enumerate() {
                for x in 0..8 {
                    if bits & (128 >> x) != 0 {
                        let origin =
                            bounds.origin + inset + point(px(x as f32 * dot), px(y as f32 * dot));
                        window.paint_quad(fill(
                            Bounds::new(origin, size(px(dot), px(dot))),
                            rgb(PAPER),
                        ));
                    }
                }
            }
        },
    )
    .size_full()
}

// The single place that draws an instrument, so real logos only need to be wired here.
fn mark(symbol: &str, side: f32) -> Div {
    // Order symbols arrive in whatever case the broker reported them.
    let symbol = symbol.to_uppercase();
    let coin = div().size(px(side)).flex_shrink_0().rounded_full();
    if let Some(icon) = marks::instrument(&symbol) {
        return coin.child(icon);
    }
    let (color, bitmap) = match symbol.as_str() {
        "BTC" => (
            0xf7931a,
            [0x28, 0xfc, 0x46, 0x46, 0x7c, 0x46, 0x46, 0xfc, 0x28],
        ),
        "ETH" => (
            0x627eea,
            [0x18, 0x18, 0x3c, 0x7e, 0xff, 0x3c, 0x42, 0x24, 0x18],
        ),
        "USDC" => (0x2775ca, DOLLAR),
        _ => {
            let initial = symbol.chars().next().unwrap_or('?');
            return coin
                .flex()
                .items_center()
                .justify_center()
                .bg(rgb(BADGE_FILL))
                .text_color(rgb(PAPER))
                .text_size(px(side * 0.6))
                .font_weight(FontWeight::SEMIBOLD)
                .child(initial.to_string());
        }
    };
    coin.bg(rgb(color)).child(glyph(bitmap, side))
}

fn coin(symbol: &str) -> Div {
    mark(symbol, COIN)
}

/// The traded symbol of an order title such as "Compra · SPY" or the older "Compra de SPY".
fn order_symbol(title: &str) -> Option<&str> {
    if let Some((_, symbol)) = title.split_once(" · ") {
        return Some(symbol);
    }
    // "Compra de moneda" is a currency exchange, so only an upper-case ticker counts here.
    let symbol = title
        .strip_prefix("Compra de ")
        .or_else(|| title.strip_prefix("Venta de "))?;
    let is_ticker = symbol
        .chars()
        .all(|letter| letter.is_ascii_uppercase() || letter.is_ascii_digit());
    is_ticker.then_some(symbol)
}

// Squares are account movements; round coins stay reserved for instruments.
fn operation_badge(operation: &str) -> Div {
    let starts_with_any =
        |prefixes: &[&str]| prefixes.iter().any(|prefix| operation.starts_with(prefix));
    // The arrows follow the holding the title names: it either enters the account or leaves it.
    let bitmap = if starts_with_any(&["Compra de moneda", "Venta de moneda"]) {
        EXCHANGE
    } else if starts_with_any(&["Depósito", "Crédito", "Compra", "Suscripción"]) {
        INFLOW
    } else if starts_with_any(&["Extracción", "Débito", "Venta", "Rescate"]) {
        OUTFLOW
    } else if starts_with_any(&["Pago", "Amortización", "Remuneración"]) {
        DOLLAR
    } else if operation.starts_with("Caución") {
        RATE
    } else {
        RECORD
    };
    div()
        .size(px(BADGE))
        .flex_shrink_0()
        .rounded(px(6.))
        .bg(rgb(BADGE_FILL))
        .child(glyph(bitmap, BADGE))
}

impl Pet {
    fn activate(
        &mut self,
        action: Action,
        click: &gpui::ClickEvent,
        window: &mut gpui::Window,
        cx: &mut Context<Self>,
    ) {
        let page = self.page;
        self.action(action, window, cx);
        if self.panel && self.page != page && !click.is_keyboard() {
            self.workspace.pointer_navigations += 1;
        }
    }

    fn control(
        &self,
        label: &'static str,
        action: Action,
        selected: bool,
        disabled: bool,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let palette = self.colors;
        let close = matches!(action, Action::Toggle);
        let period = matches!(action, Action::Range(_));
        let segment = matches!(action, Action::Direction(_) | Action::AlertUsd(_));
        let metric = matches!(action, Action::SetMetric(_));
        let tab = matches!(
            action,
            Action::ShowAccount | Action::ShowMarket | Action::ShowAlerts
        );
        div()
            .id(if matches!(action, Action::ClearEntry) {
                "clear-input"
            } else {
                label
            })
            .aria_label(match action {
                Action::Toggle => "Cerrar panel".to_owned(),
                Action::ClearEntry => "Borrar texto".to_owned(),
                Action::NewAlert => format!("Crear alerta para {}", ticker(self.selected_key())),
                Action::OffsetAlert(_) => format!("Fijar el objetivo en el precio actual {label}"),
                Action::RemoveAlert(index) => {
                    let rule = &self.book.alerts[index];
                    let name = if rule.metric == Metric::Portfolio {
                        "cartera"
                    } else {
                        ticker(&rule.key)
                    };
                    format!("Quitar alerta de {name} · {}", rule.description())
                }
                _ => label.to_owned(),
            })
            .h(px(32.))
            .px(px(8.))
            .flex()
            .items_center()
            .justify_center()
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(14.))
            .text_color(rgb(palette.primary))
            .when(tab, |item| {
                item.h_full()
                    .flex_1()
                    .text_color(rgb(palette.secondary_on_glass))
            })
            .when(!tab && !selected, |item| item.rounded(px(6.)))
            .when(
                matches!(action, Action::EditList | Action::Refresh | Action::Pause),
                |item| {
                    item.text_color(rgb(palette.secondary_on_glass))
                        .text_size(px(13.))
                },
            )
            .when(period, |item| {
                item.w_full()
                    .rounded(px(4.))
                    .text_size(px(13.))
                    .text_color(rgb(palette.ink))
                    .when(selected, |item| {
                        item.bg(palette.tint(0.12)).text_color(rgb(palette.primary))
                    })
            })
            .when(matches!(action, Action::NewAlert), |item| {
                item.flex_shrink_0()
            })
            .when(matches!(action, Action::OffsetAlert(_)), |item| {
                item.bg(palette.tint(0.07))
            })
            .when(segment || metric, |item| {
                item.rounded(px(4.))
                    .text_color(rgb(palette.muted))
                    .when(segment, |item| item.flex_1().h_full())
                    .when(metric, |item| item.w_full().justify_start())
                    .when(selected, |item| {
                        item.bg(rgb(palette.paper))
                            .text_color(rgb(palette.primary))
                            .border_1()
                            .border_color(rgb(palette.primary))
                    })
            })
            .when(selected, |item| item.aria_selected(true))
            .when(selected && !period && !segment && !metric, |item| {
                // A border would shrink the content box and lift the selected label by 1px.
                item.text_color(rgb(palette.primary)).child(
                    div()
                        .absolute()
                        .bottom_0()
                        .left_0()
                        .w_full()
                        .h(px(2.))
                        .bg(rgb(palette.primary)),
                )
            })
            .when(close, |item| {
                item.w(px(32.))
                    .text_size(px(20.))
                    .text_color(rgb(palette.secondary_on_glass))
            })
            .when(disabled, |item| item.text_color(rgb(palette.muted)))
            .when(!disabled, |item| {
                item.when(!tab, |item| item.block_mouse_except_scroll())
                    .cursor_pointer()
                    .tab_index(0)
                    .hover(move |s| s.bg(palette.tint(0.08)).text_color(rgb(palette.primary)))
                    .active(move |s| s.bg(palette.tint(0.2)).text_color(rgb(palette.primary)))
                    .focus_visible(move |s| s.border_2().border_color(rgb(palette.primary)))
                    .on_click(cx.listener(move |this, click, window, cx| {
                        if !tab || !this.desktop.dragged_panel(click) {
                            this.activate(action, click, window, cx)
                        }
                    }))
            })
            .child(label)
    }
}

fn change_column(text: impl Into<String>) -> Div {
    div()
        .w(px(CHANGE_WIDTH))
        .flex_shrink_0()
        .text_right()
        .child(text.into())
}

use gpui::{Animation, AnimationExt, MouseButton, Window, ease_out_quint};
use std::time::Duration;

fn strip(height: f32) -> Div {
    row().px(px(GUTTER)).h(px(height)).flex_shrink_0()
}
fn column() -> Div {
    div().flex().flex_col().size_full()
}
fn heading(text: impl Into<String>) -> Div {
    div()
        .font_weight(FontWeight::SEMIBOLD)
        .text_size(px(16.))
        .child(text.into())
}

impl Pet {
    fn button(
        &self,
        label: &'static str,
        action: Action,
        disabled: bool,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let palette = self.colors;
        let (background, foreground, hover, pressed) = if palette.paper != PAPER {
            (MINT, INK, 0x75ffd4, 0x00d99a)
        } else {
            (PRIMARY, PAPER, 0x5d51fc, 0x1e0069)
        };
        div()
            .id(label)
            .h(px(32.))
            .px(px(12.))
            .rounded(px(6.))
            .bg(rgb(background))
            .text_color(rgb(foreground))
            .text_size(px(14.))
            .font_weight(FontWeight::SEMIBOLD)
            .flex()
            .items_center()
            .justify_center()
            .child(label)
            .when(disabled, |item| {
                item.bg(rgb(palette.disabled))
                    .text_color(rgb(palette.muted))
            })
            .when(!disabled, |item| {
                item.tab_index(0)
                    .block_mouse_except_scroll()
                    .cursor_pointer()
                    .hover(move |s| s.bg(rgb(hover)))
                    .active(move |s| s.bg(rgb(pressed)))
                    .focus_visible(move |s| {
                        s.border_2().border_color(rgb(if palette.paper != PAPER {
                            palette.primary
                        } else {
                            palette.ink
                        }))
                    })
                    .on_click(cx.listener(move |this, click, window, cx| {
                        this.activate(action, click, window, cx)
                    }))
            })
    }
}

impl Pet {
    fn quote_row(
        &self,
        index: usize,
        key: &str,
        selected: bool,
        mixed: bool,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let palette = self.colors;
        let display = self.display_quote(key);
        let (change, color) = match display.change {
            Some((label, direction)) => (
                label,
                match direction {
                    Ordering::Greater => palette.positive,
                    Ordering::Less => palette.negative,
                    _ => palette.muted,
                },
            ),
            None => ("—".to_owned(), palette.muted),
        };
        let name = ticker(key);
        let currency = key.split(':').nth(2).unwrap_or("ARS");
        let currency = if currency.is_empty() { "—" } else { currency };
        let market = key.split_once(':').map_or("Cripto", |(market, _)| market);
        let caption = |text: String| {
            self.small(text)
                .font_weight(FontWeight::NORMAL)
                .text_size(px(11.))
                .line_height(px(13.))
        };
        strip(34.5)
            .id(("instrument", index))
            .aria_selected(selected)
            .px(px(GUTTER - ROW_INSET))
            .rounded(px(6.))
            .whitespace_nowrap()
            .tab_index(0)
            .cursor_pointer()
            .font_weight(FontWeight::SEMIBOLD)
            // Tighter than the panel's 20 px, so each instrument's two lines read as one group.
            .line_height(px(18.))
            .when(selected, |item| item.bg(rgb(palette.ink).opacity(0.065)))
            .hover(move |s| s.bg(rgb(palette.ink).opacity(if selected { 0.09 } else { 0.04 })))
            .active(move |s| s.bg(rgb(palette.ink).opacity(0.12)))
            .focus_visible(move |s| s.border_1().border_color(rgb(palette.primary)))
            .on_click(cx.listener(move |this, click, window, cx| {
                if !this.desktop.dragged_panel(click) {
                    this.action(Action::Select(index), window, cx)
                }
            }))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(8.))
                    .min_w_0()
                    .child(coin(name))
                    .child(
                        div()
                            .min_w_0()
                            .child(div().truncate().child(name.to_owned()))
                            .when(mixed, |label| {
                                label.child(
                                    caption(if currency == display.currency {
                                        market.to_owned()
                                    } else {
                                        format!("{market} · {currency}")
                                    })
                                    .truncate(),
                                )
                            }),
                    ),
            )
            .child(
                div()
                    .flex_grow(1.)
                    .flex_shrink_0()
                    .text_right()
                    .child(display.last)
                    .when(mixed, |amount| {
                        amount.child(caption(if display.estimated {
                            format!("{} MEP", display.currency)
                        } else {
                            display.currency
                        }))
                    }),
            )
            .child(change_column(change).text_color(rgb(color)))
    }
}

const EDIT_ROW: f32 = 40.;
const ROW_TOOL: f32 = 28.;
const MAX_MATCHES: usize = 40;
const CHECK: [u8; 7] = [0x01, 0x03, 0x06, 0x8c, 0xd8, 0x70, 0x20];

// Barlow has no ≡ or ✓, so these are drawn instead of relying on a fallback font.
fn grip(color: u32) -> Div {
    div()
        .flex()
        .flex_col()
        .flex_shrink_0()
        .gap(px(2.))
        .children((0..3).map(|_| div().w(px(12.)).h(px(2.)).rounded_full().bg(rgb(color))))
}

fn check(color: u32) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            for (y, bits) in CHECK.iter().enumerate() {
                for x in 0..8 {
                    if bits & (128 >> x) != 0 {
                        let origin = bounds.origin + point(px(x as f32 * 1.5), px(y as f32 * 1.5));
                        window.paint_quad(fill(
                            Bounds::new(origin, size(px(1.5), px(1.5))),
                            rgb(color),
                        ));
                    }
                }
            }
        },
    )
    .w(px(12.))
    .h(px(CHECK.len() as f32 * 1.5))
}

fn instrument_detail(key: &str, quote: Option<&Quote>, has_price: bool) -> String {
    let fields: Vec<&str> = key.split(':').collect();
    let mut detail = match fields.as_slice() {
        [market, _, currency, rest @ ..] => {
            let currency = if currency.is_empty() { "—" } else { currency };
            match rest.first().filter(|asset_type| !asset_type.is_empty()) {
                Some(asset_type) => format!("{market} · {currency} · {asset_type}"),
                None => format!("{market} · {currency}"),
            }
        }
        // The price column already names the currency on screen, which can be USD for a peso pair.
        _ if has_price => "Cripto".to_owned(),
        _ => "Cripto".to_owned(),
    };
    match quote {
        Some(quote) if !quote.name.is_empty() && !quote.name.eq_ignore_ascii_case(ticker(key)) => {
            detail.push_str(" · ");
            detail.push_str(&quote.name);
        }
        None if !has_price => detail.push_str(" · Sin cotización"),
        _ => {}
    }
    detail
}

/// Whether the period menu was last opened with the pointer. Only then does it glide in, so
/// opening it from the keyboard stays instant.
#[derive(Default)]
struct PeriodMenuByPointer(bool);
impl gpui::Global for PeriodMenuByPointer {}

#[derive(Clone, Copy)]
enum EditRow {
    Listed(usize),
    Added,
    Candidate { adds_on_enter: bool },
}

#[derive(Clone)]
struct DragSymbol {
    width: f32,
    key: String,
    index: usize,
    palette: Palette,
}
impl Render for DragSymbol {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let palette = self.palette;
        let name = ticker(&self.key);
        // Same box as the row it came from, so the row itself seems to lift under the pointer.
        div()
            .w(px(self.width - 2. * ROW_INSET))
            .h(px(EDIT_ROW))
            .px(px(ROW_INSET))
            .flex()
            .items_center()
            .gap(px(8.))
            .rounded(px(6.))
            .bg(rgb(palette.paper))
            .border_1()
            .border_color(rgb(palette.primary))
            .shadow_md()
            .font_family("Barlow")
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(14.))
            .text_color(rgb(palette.ink))
            .child(
                div()
                    .w(px(20.))
                    .flex()
                    .justify_center()
                    .child(grip(palette.primary)),
            )
            .child(coin(name).flex_shrink_0())
            .child(name.to_owned())
    }
}

impl Pet {
    fn add_symbol_button(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let palette = self.colors;
        div()
            .id("add-symbol")
            .aria_label("Agregar un símbolo a mi lista")
            .tab_index(0)
            .size(px(ROW_TOOL))
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(6.))
            .block_mouse_except_scroll()
            .cursor_pointer()
            .text_color(rgb(palette.primary))
            .text_size(px(18.))
            .font_weight(FontWeight::SEMIBOLD)
            .hover(move |s| s.bg(palette.tint(0.1)))
            .active(move |s| s.bg(palette.tint(0.2)))
            .focus_visible(move |s| s.border_2().border_color(rgb(palette.primary)))
            .on_click(cx.listener(|this, click, window, cx| {
                this.activate(Action::AddSymbol, click, window, cx)
            }))
            .child("+")
    }

    fn edit_row(
        &self,
        key: &str,
        kind: EditRow,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let palette = self.colors;
        let id = key.to_owned();
        let name = ticker(key).to_owned();
        let in_list = !matches!(kind, EditRow::Candidate { .. });
        let is_new = in_list && !self.book.keys.iter().any(|saved| saved == key);
        let display = self.display_quote(key);
        let has_price = display.last != "—";
        let detail = instrument_detail(key, self.quote(key), has_price);
        let detail = match kind {
            EditRow::Added if !is_new => format!("En tu lista · {detail}"),
            _ => detail,
        };
        let tool = div()
            .id("toggle-symbol")
            .aria_label(if in_list {
                format!("Quitar {name} de mi lista")
            } else {
                format!("Agregar {name} a mi lista")
            })
            .tab_index(0)
            .size(px(ROW_TOOL))
            .flex_shrink_0()
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(6.))
            .block_mouse_except_scroll()
            .cursor_pointer()
            .text_size(px(18.))
            .font_weight(FontWeight::SEMIBOLD)
            .focus_visible(move |s| s.border_2().border_color(rgb(palette.primary)))
            .on_click(cx.listener({
                let id = id.clone();
                move |this, _, window, cx| {
                    let workspace = &mut this.workspace;
                    if in_list {
                        workspace.draft.retain(|key| key != &id);
                    } else if !workspace.draft.contains(&id) {
                        workspace.draft.push(id.clone());
                    }
                    workspace.notice.clear();
                    window.focus(&this.focus, cx);
                    cx.notify();
                }
            }));
        let tool = match kind {
            EditRow::Listed(_) => tool
                .text_color(rgb(palette.muted))
                .hover(move |s| {
                    s.bg(rgb(palette.negative).opacity(0.12))
                        .text_color(rgb(palette.negative))
                })
                .active(move |s| s.bg(rgb(palette.negative).opacity(0.2)))
                .child("×"),
            EditRow::Added => tool
                .bg(rgb(palette.positive).opacity(0.12))
                .hover(move |s| s.bg(rgb(palette.positive).opacity(0.2)))
                .active(move |s| s.bg(rgb(palette.positive).opacity(0.28)))
                .child(check(palette.positive)),
            EditRow::Candidate { .. } => tool
                .bg(palette.tint(0.08))
                .text_color(rgb(palette.primary))
                .hover(move |s| s.bg(palette.tint(0.16)))
                .active(move |s| s.bg(palette.tint(0.24)))
                .child("+"),
        };
        div()
            .id(gpui::SharedString::from(format!("edit-{key}")))
            .h(px(EDIT_ROW))
            .flex_shrink_0()
            .flex()
            .items_center()
            .gap(px(8.))
            .pl(px(ROW_INSET))
            .pr(px(4.))
            // Swapped for a 2 px border while a dragged row hovers, so the drop line never shifts content.
            .py(px(2.))
            .rounded(px(6.))
            .whitespace_nowrap()
            .hover(move |s| s.bg(palette.tint(0.05)))
            .when_some(
                match kind {
                    EditRow::Listed(index) => Some(index),
                    _ => None,
                },
                |item, index| {
                    let target = id.clone();
                    let moved = id.clone();
                    item.block_mouse_except_scroll()
                        .cursor_grab()
                        .on_drag(
                            DragSymbol {
                                width: self.desktop.panel_width() as f32,
                                key: id.clone(),
                                index,
                                palette,
                            },
                            |info, _, _, cx| cx.new(|_| info.clone()),
                        )
                        .drag_over::<DragSymbol>(move |style, dragged, _, _| {
                            let lands_above = match dragged.index.cmp(&index) {
                                Ordering::Equal => return style.opacity(0.4),
                                order => order == Ordering::Greater,
                            };
                            let line = style
                                .rounded(px(0.))
                                .border_color(rgb(palette.primary))
                                .bg(palette.tint(0.06));
                            if lands_above {
                                line.pt(px(0.)).border_t_2()
                            } else {
                                line.pb(px(0.)).border_b_2()
                            }
                        })
                        .on_drop(cx.listener(move |this, source: &DragSymbol, _, cx| {
                            reorder(&mut this.workspace.draft, &source.key, &target);
                            cx.notify();
                        }))
                        .child(
                            div()
                                .id("reorder")
                                .aria_label(format!(
                                    "Reordenar {name}. Usá las flechas arriba y abajo."
                                ))
                                .tab_index(0)
                                .w(px(20.))
                                .h(px(ROW_TOOL))
                                .flex_shrink_0()
                                .flex()
                                .items_center()
                                .justify_center()
                                .rounded(px(6.))
                                .focus_visible(move |s| {
                                    s.border_2().border_color(rgb(palette.primary))
                                })
                                .on_key_down(cx.listener(
                                    move |this, event: &gpui::KeyDownEvent, _, cx| {
                                        let moves_up = match event.keystroke.key.as_str() {
                                            "up" => true,
                                            "down" => false,
                                            _ => return,
                                        };
                                        // The panel would otherwise move the search caret and take the focus.
                                        cx.stop_propagation();
                                        let draft = &mut this.workspace.draft;
                                        let Some(from) =
                                            draft.iter().position(|item| item == &moved)
                                        else {
                                            return;
                                        };
                                        let to = if moves_up {
                                            from.checked_sub(1)
                                        } else {
                                            Some(from + 1).filter(|to| *to < draft.len())
                                        };
                                        if let Some(to) = to {
                                            draft.swap(from, to);
                                            cx.notify();
                                        }
                                    },
                                ))
                                .child(grip(palette.muted)),
                        )
                },
            )
            .child(coin(&name).flex_shrink_0())
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .truncate()
                            .text_size(px(14.))
                            .line_height(px(18.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .child(name),
                    )
                    .child(
                        div()
                            .flex()
                            .gap(px(4.))
                            .text_size(px(11.))
                            .line_height(px(13.))
                            .when(is_new, |line| {
                                line.child(
                                    div()
                                        .flex_shrink_0()
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .text_color(rgb(palette.primary))
                                        .child("Nuevo"),
                                )
                            })
                            .child(
                                self.small(detail)
                                    .min_w_0()
                                    .truncate()
                                    .text_size(px(11.))
                                    .line_height(px(13.)),
                            ),
                    ),
            )
            .when(has_price, |item| {
                item.child(
                    div()
                        .flex_shrink_0()
                        .text_right()
                        .text_size(px(14.))
                        .line_height(px(18.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(display.last)
                        .child(
                            self.small(if display.estimated {
                                format!("{} MEP", display.currency)
                            } else {
                                display.currency
                            })
                            .text_size(px(11.))
                            .line_height(px(13.)),
                        ),
                )
            })
            .when(
                matches!(
                    kind,
                    EditRow::Candidate {
                        adds_on_enter: true
                    }
                ),
                |item| {
                    item.child(
                        self.small("Enter")
                            .flex_shrink_0()
                            .px(px(4.))
                            .rounded(px(4.))
                            .border_1()
                            .border_color(rgb(palette.line))
                            .text_size(px(11.))
                            .line_height(px(14.)),
                    )
                },
            )
            .child(tool)
    }
}
impl Pet {
    fn header(&self, status: Option<&str>, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let header = strip(56.).pr(px(8.)).gap(px(8.));
        let close = self.control("×", Action::Toggle, false, false, cx);
        if !self.workspace.notice.is_empty() {
            return header
                .child(
                    self.small(self.workspace.notice.clone())
                        .flex_1()
                        .min_w_0()
                        .whitespace_normal()
                        .text_size(px(13.))
                        .line_height(px(16.))
                        .text_color(rgb(palette.ink))
                        .line_clamp(3),
                )
                .child(
                    div().flex().flex_col().items_center().child(
                        div()
                            .id("dismiss")
                            .aria_label("Cerrar aviso")
                            .tab_index(0)
                            .block_mouse_except_scroll()
                            .cursor_pointer()
                            .rounded(px(6.))
                            .px(px(8.))
                            .py(px(6.))
                            .text_size(px(14.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(rgb(palette.primary))
                            .hover(move |s| s.bg(palette.tint(0.08)))
                            .active(move |s| s.bg(palette.tint(0.16)))
                            .focus_visible(move |s| s.border_1().border_color(rgb(palette.primary)))
                            .child("Ocultar")
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.workspace.notice.clear();
                                cx.notify();
                            })),
                    ),
                )
                .child(close);
        }
        let open = self.session.as_ref().is_some_and(|session| session.open);
        let next = self.session.as_ref().map(|s| format!("{} AR", s.label));
        header
            .child(skyline(open, self.colors))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .flex()
                    .flex_col()
                    .gap(px(2.))
                    .child(
                        row()
                            .justify_start()
                            .gap(px(8.))
                            .child(heading("Wall Street"))
                            .when(self.session.is_some(), |row| {
                                row.child(
                                    self.small(if open { "Abierto" } else { "Cerrado" })
                                        .text_color(rgb(if open {
                                            palette.positive
                                        } else {
                                            palette.secondary_on_glass
                                        }))
                                        .text_size(px(13.)),
                                )
                            }),
                    )
                    .child(
                        self.small(status.or(next.as_deref()).unwrap_or("Sin horario"))
                            .text_size(px(12.))
                            .line_height(px(16.))
                            .text_color(rgb(palette.secondary_on_glass)),
                    ),
            )
            .child(close)
    }

    fn activity(&self) -> Div {
        let palette = self.colors;
        if self.recent.is_empty() {
            let (title, message) = match &self.account {
                _ if self.state.paused => {
                    ("Seguimiento en pausa", "Reanudalo para ver tu actividad.")
                }
                Some(Account::Connected) => (
                    "Sin movimientos",
                    "No hubo actividad en los últimos 7 días.",
                ),
                Some(Account::Disabled) => (
                    "Cuenta sin vincular",
                    "Vinculá tu cuenta de IOL para ver tus movimientos.",
                ),
                Some(Account::Error(reason)) => ("Sin conexión", reason.as_str()),
                None => ("Consultando tu cuenta…", "Buscando movimientos recientes."),
            };
            return column()
                .px(px(GUTTER))
                .items_center()
                .justify_center()
                .text_center()
                .gap(px(8.))
                .child(heading(title))
                .child(self.small(message));
        }
        // The gutter lives on the caption and on each row, so the hairlines reach both panel edges.
        column()
            .child(
                strip(32.)
                    .text_size(px(12.))
                    .text_color(rgb(palette.muted))
                    .child("Últimos 7 días"),
            )
            .child(
                div()
                    .id("activity-items")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .pb(px(4.))
                    .children(
                        self.recent
                            .iter()
                            .enumerate()
                            .map(|(index, item)| self.activity_row(index, item)),
                    ),
            )
    }

    fn activity_row(&self, index: usize, item: &crate::watcher::RecentActivity) -> Div {
        let palette = self.colors;
        let (state, currency) = match item.detail.rsplit_once(" · ") {
            Some((state, currency @ ("ARS" | "USD"))) => (state, currency),
            _ => (item.detail.as_str(), ""),
        };
        let (color, is_open) = match state {
            "Completado" | "Ejecutado" | "Finalizado" => (palette.positive, false),
            "Rechazado" => (palette.negative, false),
            "Pendiente" | "Ejecución parcial" => (palette.ink, true),
            _ => (palette.muted, false),
        };
        let badge = match order_symbol(&item.title) {
            Some(symbol) => mark(symbol, BADGE),
            None => operation_badge(&item.title),
        };
        // Hollow while the order can still change, so the state never rests on colour alone.
        let dot = div().size(px(6.)).flex_shrink_0().rounded_full();
        let dot = if is_open {
            dot.border_1().border_color(rgb(color))
        } else {
            dot.bg(rgb(color))
        };
        let caption = |text: &str| self.small(text).text_size(px(12.)).line_height(px(16.));
        let headline = div()
            .flex()
            .items_start()
            .justify_between()
            .gap(px(12.))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .font_weight(FontWeight::SEMIBOLD)
                    .line_clamp(2)
                    .child(item.title.clone()),
            )
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(6.))
                    .flex_shrink_0()
                    .text_size(px(13.))
                    .text_color(rgb(color))
                    .child(dot)
                    .child(state.to_owned()),
            );
        let details = div()
            .flex_1()
            .min_w_0()
            .child(headline)
            .child(row().child(caption(currency)).child(caption(&item.date)));
        div()
            .flex()
            .items_center()
            .gap(px(12.))
            .px(px(GUTTER))
            .py(px(8.))
            // The hairline takes one pixel of the top padding, so every row keeps the same height.
            .when(index > 0, |entry| {
                entry
                    .pt(px(7.))
                    .border_t_1()
                    .border_color(rgb(palette.line))
            })
            .child(badge)
            .child(details)
    }

    fn currency_selector(&self, only_crypto: bool, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        div()
            .flex()
            .p(px(2.))
            .rounded(px(6.))
            .bg(rgb(palette.ink).opacity(0.07))
            .children(
                [
                    (if only_crypto { "ARS" } else { "Origen" }, false),
                    ("USD", true),
                ]
                .into_iter()
                .map(|(label, usd)| {
                    let selected = self.book.usd == usd;
                    div()
                        .id(label)
                        .aria_label(format!("Mostrar precios en {label}"))
                        .tab_index(0)
                        .block_mouse_except_scroll()
                        .cursor_pointer()
                        .flex()
                        .items_center()
                        .justify_center()
                        .w(px(if label == "Origen" { 46. } else { 36. }))
                        .h(px(22.))
                        .rounded(px(4.))
                        .text_size(px(12.))
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(rgb(palette.muted))
                        .when(selected, |item| {
                            item.bg(rgb(palette.paper)).text_color(rgb(palette.ink))
                        })
                        .when(!selected, |item| {
                            item.hover(move |s| s.bg(palette.tint(0.08)))
                                .active(move |s| s.bg(palette.tint(0.15)))
                        })
                        .focus_visible(move |s| s.border_1().border_color(rgb(palette.primary)))
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.action(Action::Currency(usd), window, cx)
                        }))
                        .child(label)
                }),
            )
    }

    fn market(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let glides = !self.state.reduced
            && cx
                .try_global::<PeriodMenuByPointer>()
                .is_some_and(|opened| opened.0);
        let only_crypto = self.book.keys.iter().all(|key| !key.contains(':'));
        let period_label = |range: Range| match range {
            Range::Source | Range::Day if only_crypto => "24 h",
            Range::Source | Range::Day => "Día",
            range => range.label(),
        };
        let label = period_label(self.book.range);
        let detail = if let Some(quote) = self.selected() {
            let display = self.display_quote(self.selected_key());
            let ripio_reference = self.book.usd && quote.market == "Cripto";
            let side = |title: &str, price: &str| {
                let label = if ripio_reference {
                    title.to_owned()
                } else {
                    format!("{title} {}", quote.currency)
                };
                div()
                    .flex()
                    .items_center()
                    .gap(px(4.))
                    .whitespace_nowrap()
                    .child(self.small(label).text_size(px(12.)))
                    .child(heading(price.to_owned()).text_size(px(13.)))
            };
            let no_prices = quote.buy_price.is_none() && quote.sell_price.is_none();
            let summary = if no_prices {
                let name = if quote.name.is_empty() {
                    &quote.symbol
                } else {
                    &quote.name
                };
                strip(22.).child(self.small(format!("{} · {name}", quote.market)).truncate())
            } else {
                strip(22.)
                    .when(ripio_reference, |item| {
                        item.child(
                            self.small(format!("Ripio {}", quote.currency))
                                .text_size(px(12.)),
                        )
                    })
                    .child(side("Compra", &quote.buy))
                    .child(side("Venta", &quote.sell))
            };
            let missing_change = display.change.is_none() && display.last != "—";
            let source = div()
                .flex_1()
                .min_w_0()
                .child(
                    self.small(display.source)
                        .text_size(px(12.))
                        .line_height(px(16.))
                        .truncate(),
                )
                .when(missing_change, |item| {
                    item.child(
                        self.small(format!("Sin variación disponible · {label}"))
                            .text_size(px(11.))
                            .line_height(px(14.))
                            .truncate(),
                    )
                });
            column().justify_center().gap(px(4.)).child(summary).child(
                strip(32.)
                    .gap(px(6.))
                    .child(source)
                    .child(self.control("Crear alerta", Action::NewAlert, false, false, cx))
                    .child(self.button(
                        if self.state.simulate_purchases
                            && quote.buy_price.is_none()
                            && quote.sell_price.is_some()
                        {
                            "Vender"
                        } else {
                            "Comprar"
                        },
                        Action::Trade(
                            !self.state.simulate_purchases
                                || quote.simulation_price(true).is_some(),
                        ),
                        self.state.paused
                            || (self.state.simulate_purchases
                                && no_prices
                                && quote.price.is_none()),
                        cx,
                    )),
            )
        } else {
            let display = self.display_quote(self.selected_key());
            let message = if display.last != "—" {
                format!("{} · Sin puntas de Ripio en ARS", display.source)
            } else if self.loading {
                "Buscando cotizaciones…".into()
            } else if self.workspace.broker_error && self.book.selected.contains(':') {
                "IOL no respondió. Volvé a intentar.".into()
            } else {
                self.error
                    .clone()
                    .unwrap_or_else(|| format!("Sin cotización de {}", ticker(self.selected_key())))
            };
            strip(72.)
                .gap(px(8.))
                .child(self.small(message).flex_1().line_clamp(3))
                .child(self.control("Crear alerta", Action::NewAlert, false, false, cx))
        };
        let selector = div()
            .id("change-period")
            .aria_label(format!("Var. {label}"))
            .tab_index(0)
            .block_mouse_except_scroll()
            .cursor_pointer()
            .w(px(CHANGE_WIDTH + PERIOD_INSET))
            .pr(px(PERIOD_INSET))
            .flex_shrink_0()
            .whitespace_nowrap()
            .h(px(28.))
            .flex()
            .justify_end()
            .items_center()
            .gap(px(4.))
            .font_weight(FontWeight::SEMIBOLD)
            .text_color(rgb(palette.ink))
            .rounded(px(6.))
            .hover(move |s| s.bg(palette.tint(0.08)))
            .active(move |s| s.bg(palette.tint(0.15)))
            .focus_visible(move |s| s.border_1().border_color(rgb(palette.primary)))
            .on_click(cx.listener(|this, click: &gpui::ClickEvent, window, cx| {
                cx.default_global::<PeriodMenuByPointer>().0 = !click.is_keyboard();
                this.action(Action::Ranges, window, cx)
            }))
            .child(
                div()
                    .font_weight(FontWeight::NORMAL)
                    .text_color(rgb(palette.muted))
                    .child("Var."),
            )
            .child(format!("{label} ▾"));
        let periods = [Range::Day, Range::Week, Range::Month, Range::Year];
        column()
            .relative()
            .child(
                strip(TABLE_HEADER)
                    // Centers the add button over the coin column of the rows below.
                    .pl(px(12.))
                    .pr(px(GUTTER - PERIOD_INSET))
                    .text_size(px(13.))
                    .text_color(rgb(palette.muted))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(2.))
                            .child(self.add_symbol_button(cx))
                            .child(self.control("Editar", Action::EditList, false, false, cx)),
                    )
                    .child(
                        div()
                            .flex_1()
                            .flex()
                            .items_center()
                            .justify_end()
                            .gap(px(8.))
                            .child("Último")
                            .child(self.currency_selector(only_crypto, cx)),
                    )
                    .child(selector),
            )
            .child(
                div()
                    .id("watchlist")
                    .px(px(ROW_INSET))
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .children(self.book.keys.iter().enumerate().map(|(i, key)| {
                        self.quote_row(i, key, *key == self.book.selected, !only_crypto, cx)
                    })),
            )
            .child(
                div()
                    .h(px(72.))
                    .flex_shrink_0()
                    .border_t_1()
                    .border_color(rgb(palette.line))
                    .child(detail),
            )
            .when(self.workspace.ranges, |list| {
                list.child(div().absolute().inset_0().occlude().on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, _, window, cx| this.action(Action::Ranges, window, cx)),
                ))
                .child(
                    div()
                        .absolute()
                        .top(px(TABLE_HEADER))
                        .right(px(8.))
                        .flex()
                        .flex_col()
                        .occlude()
                        .w(px(CHANGE_WIDTH + 8.))
                        .p(px(4.))
                        .bg(rgb(palette.paper))
                        .rounded(px(8.))
                        .shadow_md()
                        .border_1()
                        .border_color(rgb(palette.line))
                        .children(periods.into_iter().map(|range| {
                            let selected = range == self.book.range
                                || (range == Range::Day && self.book.range == Range::Source);
                            self.control(
                                period_label(range),
                                Action::Range(range),
                                selected,
                                false,
                                cx,
                            )
                        }))
                        // Drops out of its trigger on a pointer click; otherwise it is just there.
                        .with_animation(
                            "period-menu",
                            Animation::new(Duration::from_millis(if glides { 140 } else { 1 }))
                                .with_easing(ease_out_quint()),
                            move |menu, progress| {
                                if !glides {
                                    return menu;
                                }
                                menu.opacity(progress)
                                    .top(px(TABLE_HEADER - 4. * (1. - progress)))
                            },
                        ),
                )
            })
    }

    fn entry(&self, placeholder: &'static str, unit: &str, cx: &mut Context<Self>) -> Div {
        use crate::text_field::Selection;
        use gpui::{
            BorderStyle, ContentMask, DispatchPhase, HitboxBehavior, MouseDownEvent,
            MouseMoveEvent, MouseUpEvent, TextAlign, TextRun, quad, transparent_black,
        };
        const INSET: f32 = 10.;
        let palette = self.colors;
        let cursor = &self.workspace.cursor;
        let text = self.workspace.entry.clone();
        let is_empty = text.is_empty();
        let selection = cursor.selection(&text, self.workspace.replace_quantity);
        let is_caret_lit = self.state.reduced || cursor.is_caret_lit(self.start);
        let until_blink = Duration::from_millis(cursor.until_blink(self.start));
        let blinks = !self.state.reduced && selection.is_empty();
        let blink_scheduled = cursor.blink_scheduled.clone();
        let focus = self.focus.clone();
        let ring_focus = focus.clone();
        let pet = cx.weak_entity();
        // The signature has no window, so everything that depends on focus is painted.
        let ring = canvas(
            |_, _, _| (),
            move |bounds, _, window, _| {
                if ring_focus.is_focused(window) {
                    window.paint_quad(quad(
                        bounds.dilate(px(1.)),
                        px(6.),
                        transparent_black(),
                        px(2.),
                        rgb(palette.primary),
                        BorderStyle::Solid,
                    ));
                }
            },
        )
        .absolute()
        .inset_0();
        let line = canvas(
            |bounds, window, _| window.insert_hitbox(bounds, HitboxBehavior::Normal),
            move |bounds, hitbox, window, cx| {
                let style = window.text_style();
                let shown: gpui::SharedString = if is_empty {
                    placeholder.into()
                } else {
                    text.into()
                };
                let run = TextRun {
                    len: shown.len(),
                    font: style.font(),
                    color: if is_empty {
                        rgb(palette.muted).into()
                    } else {
                        style.color
                    },
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let shaped = window.text_system().shape_line(
                    shown,
                    style.font_size.to_pixels(window.rem_size()),
                    &[run],
                    None,
                );
                let offset = |index: usize| {
                    if is_empty {
                        px(0.)
                    } else {
                        shaped.x_for_index(index)
                    }
                };
                let height = window.line_height();
                let top = bounds.top() + (bounds.size.height - height) / 2.;
                // Long values scroll just enough to keep the caret inside the field.
                let overflow = offset(selection.head) + px(INSET + 2.) - bounds.size.width;
                let left = bounds.left() + px(INSET) - overflow.max(px(0.));
                let focused = focus.is_focused(window);
                let visible = Bounds::from_corners(
                    point(bounds.left() + px(INSET - 2.), bounds.top()),
                    bounds.bottom_right(),
                );
                window.with_content_mask(Some(ContentMask { bounds: visible }), |window| {
                    if !selection.is_empty() {
                        let range = selection.range();
                        window.paint_quad(fill(
                            Bounds::from_corners(
                                point(left + offset(range.start), top),
                                point(left + offset(range.end), top + height),
                            ),
                            palette.tint(if focused { 0.24 } else { 0.12 }),
                        ));
                    }
                    let _ =
                        shaped.paint(point(left, top), height, TextAlign::Left, None, window, cx);
                    if focused && selection.is_empty() && is_caret_lit {
                        window.paint_quad(fill(
                            Bounds::new(
                                point(left + offset(selection.head), top),
                                size(px(1.5), height),
                            ),
                            rgb(palette.primary),
                        ));
                    }
                });
                if focused && blinks && !blink_scheduled.replace(true) {
                    let pet = pet.clone();
                    cx.spawn(async move |cx| {
                        cx.background_executor().timer(until_blink).await;
                        blink_scheduled.set(false);
                        let _ = pet.update(cx, |_, cx| cx.notify());
                    })
                    .detach();
                }
                let index_at = move |x: gpui::Pixels| {
                    if is_empty {
                        0
                    } else {
                        shaped.closest_index_for_x(x - left)
                    }
                };
                let point_to = move |pet: &mut Self, head: usize, extend: bool| {
                    let workspace = &mut pet.workspace;
                    let current = workspace
                        .cursor
                        .selection(&workspace.entry, workspace.replace_quantity);
                    let next = if extend {
                        Selection { head, ..current }
                    } else {
                        Selection::caret(head)
                    };
                    workspace.replace_quantity = false;
                    workspace.cursor.place(&workspace.entry, next);
                    next != current
                };
                window.on_mouse_event({
                    let (pet, index_at) = (pet.clone(), index_at.clone());
                    move |event: &MouseDownEvent, phase, window, cx| {
                        if phase != DispatchPhase::Bubble || event.button != MouseButton::Left {
                            return;
                        }
                        let pressed = hitbox.is_hovered_at(event.position, window);
                        let head = index_at(event.position.x);
                        let _ = pet.update(cx, |pet, cx| {
                            pet.workspace.cursor.dragging = pressed && event.click_count == 1;
                            if !pressed {
                                return;
                            }
                            if event.click_count > 1 {
                                pet.workspace.replace_quantity = !pet.workspace.entry.is_empty();
                            } else {
                                point_to(pet, head, event.modifiers.shift);
                            }
                            cx.notify();
                        });
                    }
                });
                window.on_mouse_event({
                    let pet = pet.clone();
                    move |event: &MouseMoveEvent, phase, _, cx| {
                        if phase != DispatchPhase::Bubble
                            || event.pressed_button != Some(MouseButton::Left)
                        {
                            return;
                        }
                        let head = index_at(event.position.x);
                        let _ = pet.update(cx, |pet, cx| {
                            if pet.workspace.cursor.dragging && point_to(pet, head, true) {
                                cx.notify();
                            }
                        });
                    }
                });
                window.on_mouse_event(move |_: &MouseUpEvent, _, _, cx| {
                    let _ = pet.update(cx, |pet, _| pet.workspace.cursor.dragging = false);
                });
            },
        )
        .flex_1()
        .h_full();
        row()
            .h(px(36.))
            .pr(px(INSET))
            .bg(rgb(palette.paper))
            .border_1()
            .border_color(rgb(palette.field))
            .hover(move |s| s.border_color(rgb(palette.primary)))
            .rounded(px(6.))
            .block_mouse_except_scroll()
            .cursor_text()
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, _, window, cx| window.focus(&this.focus, cx)),
            )
            .child(ring)
            .child(line)
            .when(!is_empty, |entry| {
                entry.child(self.control("×", Action::ClearEntry, false, false, cx))
            })
            .child(self.small(unit))
    }

    fn editor(&self, cx: &mut Context<Self>) -> Div {
        let searching = self.workspace.browse || !self.workspace.entry.is_empty();
        let draft = &self.workspace.draft;
        let query = self.workspace.entry.trim();
        let has_changes = *draft != self.book.keys;
        let list = div()
            .id(if searching { "matches" } else { "editor" })
            .px(px(ROW_INSET))
            .flex_1()
            .min_h_0()
            .overflow_y_scroll();
        let note = |title: String, message: &str| {
            div()
                .px(px(GUTTER - ROW_INSET))
                .py(px(20.))
                .flex()
                .flex_col()
                .items_center()
                .gap(px(4.))
                .child(heading(title).text_size(px(14.)))
                .child(self.small(message.to_owned()).text_size(px(12.)))
        };
        let list = if searching {
            // Typed searches keep saved symbols in place with a check, so nothing looks missing.
            // Browsing shows what was just added first and hides the rest of the saved list.
            let matches: Vec<(String, bool)> = if query.is_empty() {
                draft
                    .iter()
                    .rev()
                    .filter(|key| !self.book.keys.contains(key))
                    .map(|key| (key.clone(), true))
                    .chain(self.candidates().into_iter().map(|key| (key, false)))
                    .collect()
            } else {
                self.instrument_candidates(true)
                    .into_iter()
                    .map(|key| {
                        let in_draft = draft.contains(&key);
                        (key, in_draft)
                    })
                    .collect()
            };
            let enter_target = if self.workspace.entry.is_empty() {
                None
            } else {
                self.candidates().into_iter().next()
            };
            let hidden = matches.len().saturating_sub(MAX_MATCHES);
            let list = list.children(matches.iter().take(MAX_MATCHES).map(|(key, in_draft)| {
                let kind = if *in_draft {
                    EditRow::Added
                } else {
                    EditRow::Candidate {
                        adds_on_enter: enter_target.as_ref() == Some(key),
                    }
                };
                self.edit_row(key, kind, cx)
            }));
            if !matches.is_empty() {
                list.when(hidden > 0, |list| {
                    list.child(
                        self.small(format!("{hidden} más · Escribí para acotar"))
                            .px(px(GUTTER - ROW_INSET))
                            .py(px(8.))
                            .text_size(px(12.)),
                    )
                })
            } else if !query.is_empty() {
                list.child(
                    note(
                        "Sin coincidencias en Tori".into(),
                        "Probá otro nombre o agregá el ticker en IOL.",
                    )
                    .child(self.control(
                        "Agregar en Favoritos IOL",
                        Action::Favorite(favorites::Action::Open),
                        false,
                        false,
                        cx,
                    )),
                )
            } else if self.loading {
                list.child(note(
                    "Buscando símbolos…".into(),
                    "Esto tarda unos segundos.",
                ))
            } else {
                list.child(note(
                    "No hay más símbolos para agregar".into(),
                    "Ya tenés todos los disponibles en tu lista.",
                ))
            }
        } else if draft.is_empty() {
            list.child(note(
                "Tu lista quedó vacía".into(),
                "Agregá al menos un símbolo para guardar.",
            ))
        } else {
            list.children(
                draft
                    .iter()
                    .enumerate()
                    .map(|(index, key)| self.edit_row(key, EditRow::Listed(index), cx)),
            )
        };
        column()
            .child(
                strip(44.)
                    .pl(px(8.))
                    .child(div().flex_1().flex().child(self.control(
                        "Cancelar",
                        Action::Back,
                        false,
                        false,
                        cx,
                    )))
                    .child(heading(if searching {
                        "Agregar símbolo"
                    } else {
                        "Editar lista"
                    }))
                    .child(div().flex_1().flex().justify_end().child(self.button(
                        "Guardar acá",
                        Action::SaveList,
                        draft.is_empty() || !has_changes,
                        cx,
                    ))),
            )
            .child(if searching {
                row()
                    .flex_shrink_0()
                    .pl(px(GUTTER))
                    .pr(px(8.))
                    .pb(px(6.))
                    .gap(px(4.))
                    .child(div().flex_1().min_w_0().child(self.entry(
                        "Buscar por símbolo o nombre",
                        "",
                        cx,
                    )))
                    .child(self.control("Ver mi lista", Action::Browse(false), false, false, cx))
            } else {
                strip(32.)
                    .pr(px(8.))
                    .child(
                        self.small(if draft.len() > 1 {
                            "Arrastrá para ordenar"
                        } else {
                            ""
                        })
                        .text_size(px(12.)),
                    )
                    .child(self.control(
                        "Favoritos IOL",
                        Action::Favorite(favorites::Action::Open),
                        false,
                        false,
                        cx,
                    ))
                    .child(self.control("+ Agregar", Action::Browse(true), false, false, cx))
            })
            .child(list)
    }

    pub fn panel(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let palette = self.colors;
        let connected = self.account == Some(Account::Connected);
        let warning = if self.state.paused {
            Some("Seguimiento en pausa")
        } else if let Some(Account::Error(message)) = &self.account {
            Some(message.as_str())
        } else if self.workspace.partial {
            Some("Datos parciales")
        } else if self.workspace.broker_error && connected {
            Some("Sin lista de IOL")
        } else {
            None
        };
        let tabs = row()
            .h(px(32.))
            .flex_shrink_0()
            .child(self.control(
                "Mi lista",
                Action::ShowMarket,
                matches!(
                    self.page,
                    Page::Market
                        | Page::Editor
                        | Page::Favorites
                        | Page::Trade
                        | Page::Purchase
                        | Page::Review
                        | Page::Receipt
                ),
                false,
                cx,
            ))
            .child(self.control(
                "Alertas",
                Action::ShowAlerts,
                matches!(
                    self.page,
                    Page::Alerts | Page::WriteCommand | Page::Alert | Page::AlertPicker
                ),
                false,
                cx,
            ))
            .child(self.control(
                "Movimientos",
                Action::ShowAccount,
                self.page == Page::Account,
                false,
                cx,
            ));
        let body = match self.page {
            Page::Market => self.market(cx),
            Page::Account => self.activity(),
            Page::Editor => self.editor(cx),
            Page::Favorites => self.favorites_view(cx),
            Page::Alerts => self.alerts(cx),
            Page::WriteCommand => self.command_form(cx),
            Page::Alert => self.alert_form(cx),
            Page::AlertPicker => self.alert_picker(cx),
            Page::Trade if !self.state.simulate_purchases => self.purchase_entry(cx),
            Page::Trade => self.trade(cx),
            Page::Purchase => self.purchase_review(cx),
            Page::Review | Page::Receipt => self.review(cx),
        };
        #[cfg(target_os = "macos")]
        let footer = self.voice_bar(cx);
        #[cfg(not(target_os = "macos"))]
        let footer = {
            let footer = strip(42.)
                .pr(px(8.))
                .border_t_1()
                .border_color(rgb(palette.line));
            let confirm_hint = self.page == Page::Alert
                && !self.workspace.entry.is_empty()
                && !self.state.paused
                && self.workspace.notice.is_empty();
            if confirm_hint {
                footer.child(self.small("Enter para crear la alerta").text_size(px(12.)))
            } else {
                let status = warning.unwrap_or(if connected {
                    "IOL conectado"
                } else {
                    &self.state.account
                });
                footer
                    .child(
                        div()
                            .flex()
                            .min_w_0()
                            .gap(px(6.))
                            .items_center()
                            .child(div().size(px(7.)).flex_shrink_0().rounded_full().bg(rgb(
                                if !self.state.paused && connected {
                                    palette.positive
                                } else {
                                    LAVENDER
                                },
                            )))
                            .child(self.small(status).text_size(px(12.)).truncate()),
                    )
                    .child(if self.state.paused {
                        self.control("Reanudar", Action::Pause, false, false, cx)
                    } else {
                        self.control(
                            if self.loading {
                                "Actualizando…"
                            } else {
                                "Actualizar"
                            },
                            Action::Refresh,
                            false,
                            self.loading,
                            cx,
                        )
                    })
            }
        };
        let header_status = if cfg!(target_os = "macos") {
            warning
        } else {
            None
        };
        let glass = self.glass;
        let pointer_navigations = self.workspace.pointer_navigations;
        let fade_in = glass && self.workspace.panel_by_pointer && !self.state.reduced;
        let fade_page = pointer_navigations > 0 && !self.state.reduced;
        let background_opacity = match (glass, palette.paper) {
            (false, _) => 1.,
            (true, PAPER) => 0.08,
            (true, _) => 0.14,
        };
        div()
            .absolute()
            .top(px(self.desktop.panel_y() as f32))
            .cursor_grab()
            .when(self.desktop.moving_panel(), |panel| panel.cursor_grabbing())
            .on_mouse_down(MouseButton::Left, cx.listener(Self::press_panel))
            .left_0()
            .w(px(self.desktop.panel_width() as f32))
            .h(px(self.desktop.panel_height() as f32))
            .flex()
            .flex_col()
            .bg(rgb(palette.paper).opacity(background_opacity))
            .when(!glass, |panel| {
                panel.border_1().border_color(rgb(palette.line))
            })
            .rounded(px(RADIUS as f32))
            .overflow_hidden()
            .font_family("Barlow")
            .font_features(FontFeatures(vec![("tnum".into(), 1)].into()))
            .text_size(px(15.))
            .line_height(px(20.))
            .text_color(rgb(palette.ink))
            .child(self.header(header_status, cx))
            .child(tabs)
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .overflow_hidden()
                    .when(glass, |content| {
                        content.bg(rgb(palette.paper).opacity(0.90))
                    })
                    .child(
                        body.with_animation(
                            ("pet-page", pointer_navigations),
                            Animation::new(Duration::from_millis(if fade_page { 120 } else { 1 }))
                                .with_easing(ease_out_quint()),
                            move |body, progress| {
                                if fade_page {
                                    body.opacity(0.6 + progress * 0.4)
                                } else {
                                    body
                                }
                            },
                        ),
                    ),
            )
            .child(footer)
            .map(|panel| {
                // The native camera forwards background drags. Shield hidden form controls.
                #[cfg(target_os = "macos")]
                if self.gestures_active() {
                    return panel.child(div().absolute().inset_0().occlude());
                }
                panel
            })
            .child(self.resize_handle(cx))
            .with_animation(
                "panel-open",
                Animation::new(Duration::from_millis(if fade_in { 160 } else { 1 }))
                    .with_easing(ease_out_quint()),
                move |item, t| if fade_in { item.opacity(t) } else { item },
            )
    }
}

#[cfg(target_os = "macos")]
fn microphone(color: u32) -> Div {
    div()
        .relative()
        .w(px(14.))
        .h(px(18.))
        .flex_shrink_0()
        .child(
            div()
                .absolute()
                .left(px(4.))
                .top_0()
                .w(px(6.))
                .h(px(11.))
                .rounded(px(3.))
                .bg(rgb(color)),
        )
        .child(
            div()
                .absolute()
                .left_0()
                .top(px(6.))
                .w(px(14.))
                .h(px(9.))
                .border_l_2()
                .border_r_2()
                .border_b_2()
                .rounded_b(px(7.))
                .border_color(rgb(color)),
        )
        .child(
            div()
                .absolute()
                .left(px(6.))
                .bottom_0()
                .w(px(2.))
                .h(px(4.))
                .bg(rgb(color)),
        )
}

mod alert_views;
mod marks;
mod purchase_views;
mod resize;
mod simulation;
#[cfg(target_os = "macos")]
pub(crate) mod voice_bar;
