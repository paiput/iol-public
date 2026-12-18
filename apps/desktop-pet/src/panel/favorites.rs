use super::*;
use crate::{
    Action as Root,
    favorite_sync::{Command, Event, Item, List, Plan, Preview},
};
use gpui::{ClickEvent, Stateful, pulsating_between};
use std::time::Instant;

const MARKETS: [&str; 3] = ["BCBA", "NASDAQ", "NYSE"];
const SUGGESTED_NAME: &str = "Tori";
const TICKER_LENGTH: usize = 12;
const CONSENT_WINDOW: Duration = Duration::from_secs(60);

// Writing to the real account has no variant on purpose: only the review button can confirm.
#[derive(Clone, Copy)]
pub(crate) enum Action {
    Open,
    Reload,
    Choose(usize),
    Create,
    Accept,
    Ticker,
    Market(usize),
    Include(usize),
    IncludeAll,
    Remove(usize),
    Discard(usize),
    Review,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Step {
    #[default]
    Loading,
    Unavailable,
    Lists,
    Name,
    Changes,
    Ticker,
    Preparing,
    Review,
    Saving,
    Uncertain,
}

#[derive(Default)]
pub(crate) struct Manager {
    step: Step,
    lists: Vec<List>,
    target: Option<usize>,
    name: String,
    add: Vec<Item>,
    remove: Vec<Item>,
    market: usize,
    pending_ticker: Option<String>,
    message: String,
    preview: Option<Preview>,
    prepared: Option<Instant>,
}

impl Manager {
    fn remote(&self) -> &[Item] {
        self.target
            .and_then(|index| self.lists.get(index))
            .map_or(&[][..], |list| list.items.as_slice())
    }

    fn kept(&self) -> Vec<&Item> {
        self.remote()
            .iter()
            .filter(|item| !holds(&self.remove, item))
            .collect()
    }

    fn local_only(&self, draft: &[String]) -> Vec<Item> {
        favorites(draft)
            .into_iter()
            .filter(|item| !holds(self.remote(), item) && !holds(&self.add, item))
            .collect()
    }

    fn title(&self) -> String {
        self.target
            .and_then(|index| self.lists.get(index))
            .map_or_else(|| self.name.clone(), |list| list.name.clone())
    }
}

fn favorite(key: &str) -> Option<Item> {
    let mut parts = key.split(':');
    let market = parts.next()?;
    let symbol = parts.next()?;
    (MARKETS.contains(&market) && !symbol.is_empty()).then(|| Item {
        symbol: symbol.into(),
        market: market.into(),
    })
}

fn same(left: &Item, right: &Item) -> bool {
    left.symbol.eq_ignore_ascii_case(&right.symbol)
        && left.market.eq_ignore_ascii_case(&right.market)
}

fn holds(items: &[Item], item: &Item) -> bool {
    items.iter().any(|other| same(other, item))
}

fn removable(item: &Item) -> bool {
    MARKETS
        .iter()
        .any(|market| market.eq_ignore_ascii_case(&item.market))
}

fn favorites(keys: &[String]) -> Vec<Item> {
    let mut items = Vec::new();
    for item in keys.iter().filter_map(|key| favorite(key)) {
        if !holds(&items, &item) {
            items.push(item);
        }
    }
    items
}

// Only what the local edit changed is proposed. Symbols IOL holds that Tori never
// tracked stay untouched unless the user removes them one by one.
fn changes(saved: &[String], draft: &[String], remote: &[Item]) -> (Vec<Item>, Vec<Item>) {
    let before = favorites(saved);
    let after = favorites(draft);
    let add = after
        .iter()
        .filter(|item| !holds(&before, item) && !holds(remote, item))
        .cloned()
        .collect();
    let remove = remote
        .iter()
        .filter(|item| holds(&before, item) && !holds(&after, item))
        .cloned()
        .collect();
    (add, remove)
}

fn manual(entry: &str, market: &str) -> Option<Item> {
    let symbol = entry.trim().to_uppercase();
    let is_ticker = (1..=TICKER_LENGTH).contains(&symbol.len())
        && symbol
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '.');
    is_ticker.then(|| Item {
        symbol,
        market: market.into(),
    })
}

fn symbols(count: usize) -> String {
    match count {
        0 => "Sin símbolos".into(),
        1 => "1 símbolo".into(),
        _ => format!("{count} símbolos"),
    }
}

fn tally(added: usize, removed: usize) -> String {
    let plural = |count: usize, one: &str, many: &str| {
        format!("{count} {}", if count == 1 { one } else { many })
    };
    match (added, removed) {
        (_, 0) => plural(added, "alta", "altas"),
        (0, _) => plural(removed, "baja", "bajas"),
        _ => format!(
            "{} · {}",
            plural(added, "alta", "altas"),
            plural(removed, "baja", "bajas")
        ),
    }
}

impl Pet {
    pub(crate) fn favorite_naming(&self) -> bool {
        self.favorites.step == Step::Name
    }

    pub(crate) fn favorite_editing(&self) -> bool {
        matches!(self.favorites.step, Step::Name | Step::Ticker)
    }

    pub(crate) fn favorite_action(&mut self, action: Action) {
        self.workspace.notice.clear();
        match (action, self.favorites.step) {
            // A menu can ask to open again mid-flow; the lists and the plan stay as they are.
            (Action::Open, _) if self.page != Page::Favorites => {
                let ticker = manual(&self.workspace.entry, MARKETS[0]).map(|item| item.symbol);
                self.navigate(Page::Favorites);
                self.load_favorites();
                self.favorites.pending_ticker = ticker;
            }
            (Action::Reload, Step::Unavailable | Step::Uncertain) => self.load_favorites(),
            (Action::Choose(index), Step::Lists) if index < self.favorites.lists.len() => {
                self.plan_favorites(Some(index));
            }
            (Action::Create, Step::Lists) => self.name_favorites(),
            (Action::Accept, Step::Name) => self.accept_favorite_name(),
            (Action::Accept, Step::Ticker) => self.accept_favorite_ticker(),
            (Action::Ticker, Step::Changes) => {
                self.favorites.step = Step::Ticker;
                self.workspace.entry.clear();
            }
            (Action::Market(index), Step::Ticker) if index < MARKETS.len() => {
                self.favorites.market = index;
            }
            (Action::Include(index), Step::Changes) => {
                let mut local = self.favorites.local_only(&self.workspace.draft);
                if index < local.len() {
                    self.favorites.add.push(local.swap_remove(index));
                }
            }
            (Action::IncludeAll, Step::Changes) => {
                let local = self.favorites.local_only(&self.workspace.draft);
                self.favorites.add.extend(local);
            }
            (Action::Remove(index), Step::Changes) => {
                let item = self.favorites.kept().get(index).copied().cloned();
                if let Some(item) = item.filter(removable) {
                    self.favorites.remove.push(item);
                }
            }
            (Action::Discard(index), Step::Changes) => {
                let manager = &mut self.favorites;
                let added = manager.add.len();
                if index < added {
                    manager.add.remove(index);
                } else if index - added < manager.remove.len() {
                    manager.remove.remove(index - added);
                }
            }
            (Action::Review, Step::Changes) => self.prepare_favorites(),
            _ => {}
        }
    }

    pub(crate) fn favorite_event(&mut self, event: Event) {
        match (event, self.favorites.step) {
            (Event::Loaded(lists), Step::Loading) => {
                self.favorites.lists = lists;
                if self.favorites.lists.is_empty() {
                    self.name_favorites();
                } else {
                    self.favorites.step = Step::Lists;
                }
            }
            (Event::Prepared(preview), Step::Preparing) => {
                self.favorites.prepared = Some(Instant::now());
                self.favorites.preview = Some(preview);
                self.favorites.step = Step::Review;
            }
            (Event::Saved, Step::Saving) => {
                // finish_favorites leaves the page, which resets this flow.
                if let Some(preview) = self.favorites.preview.take() {
                    self.finish_favorites(&preview.add, &preview.remove);
                }
            }
            (Event::Failed(reason), Step::Loading) => {
                self.favorites.message = reason;
                self.favorites.step = Step::Unavailable;
            }
            (Event::Failed(reason), Step::Preparing) => {
                self.favorites.prepared = None;
                self.favorites.step = Step::Changes;
                self.workspace.notice = reason;
            }
            // The write may have reached IOL. Sending it again could apply it twice,
            // so the only way forward is reading the lists back.
            (Event::Failed(reason), Step::Saving) => {
                self.favorites.preview = None;
                self.favorites.prepared = None;
                self.favorites.message = reason;
                self.favorites.step = Step::Uncertain;
            }
            _ => {}
        }
    }

    pub(crate) fn favorite_back(&mut self) {
        self.workspace.notice.clear();
        let has_lists = !self.favorites.lists.is_empty();
        match self.favorites.step {
            Step::Saving => {}
            Step::Ticker => {
                self.favorites.step = Step::Changes;
                self.workspace.entry.clear();
            }
            // Cancelling the worker would close its session, so the preview is dropped
            // here instead. Its token cannot be confirmed without this copy and expires.
            Step::Review => {
                self.favorites.preview = None;
                self.favorites.prepared = None;
                self.favorites.step = Step::Changes;
            }
            Step::Changes if self.favorites.target.is_none() => {
                self.workspace.entry = self.favorites.name.clone();
                self.favorites.step = Step::Name;
            }
            Step::Changes | Step::Name if has_lists => {
                self.favorites.step = Step::Lists;
                self.workspace.entry.clear();
            }
            _ => self.navigate(Page::Editor),
        }
    }

    fn load_favorites(&mut self) {
        self.favorites = Manager::default();
        self.workspace.entry.clear();
        self.favorite_sync.send(Command::Load);
    }

    fn name_favorites(&mut self) {
        self.favorites.step = Step::Name;
        self.workspace.entry.clear();
    }

    fn accept_favorite_name(&mut self) {
        let typed = self.workspace.entry.trim();
        let name = if typed.is_empty() {
            SUGGESTED_NAME
        } else {
            typed
        };
        if name.chars().count() > 80
            || !name
                .chars()
                .all(|c| c.is_alphanumeric() || " ._-".contains(c))
        {
            self.workspace.notice = "Usá letras, números, espacios, puntos o guiones.".into();
            return;
        }
        let lowered = name.to_lowercase();
        if self
            .favorites
            .lists
            .iter()
            .any(|list| list.name.trim().to_lowercase() == lowered)
        {
            self.workspace.notice =
                format!("Ya tenés una lista «{name}». Elegila o usá otro nombre.");
            return;
        }
        self.favorites.name = name.to_owned();
        self.plan_favorites(None);
    }

    fn plan_favorites(&mut self, target: Option<usize>) {
        self.favorites.target = target;
        let (add, remove) = changes(
            &self.book.keys,
            &self.workspace.draft,
            self.favorites.remote(),
        );
        self.favorites.add = add;
        self.favorites.remove = remove;
        if let Some(ticker) = self.favorites.pending_ticker.take() {
            self.favorites.step = Step::Ticker;
            self.workspace.entry = ticker;
        } else {
            self.favorites.step = Step::Changes;
            self.workspace.entry.clear();
        }
    }

    fn accept_favorite_ticker(&mut self) {
        let manager = &mut self.favorites;
        let Some(item) = manual(&self.workspace.entry, MARKETS[manager.market]) else {
            self.workspace.notice = "Escribí un ticker válido, como GGAL.".into();
            return;
        };
        if let Some(index) = manager.remove.iter().position(|other| same(other, &item)) {
            manager.remove.remove(index);
        } else if holds(manager.remote(), &item) || holds(&manager.add, &item) {
            self.workspace.notice =
                format!("{} · {} ya está en la lista.", item.symbol, item.market);
            return;
        } else {
            manager.add.push(item);
        }
        manager.step = Step::Changes;
        self.workspace.entry.clear();
    }

    fn prepare_favorites(&mut self) {
        let manager = &mut self.favorites;
        if manager.add.is_empty() && manager.remove.is_empty() {
            return;
        }
        let limit = if manager.target.is_some() { 20 } else { 50 };
        if manager.add.len() + manager.remove.len() > limit {
            self.workspace.notice = format!("Revisá hasta {limit} cambios por vez.");
            return;
        }
        let list_id = match manager.target {
            Some(index) => match manager.lists.get(index) {
                Some(list) => Some(list.id.clone()),
                None => return,
            },
            None => None,
        };
        let plan = Plan {
            name: list_id.is_none().then(|| manager.name.clone()),
            list_id,
            add: manager.add.clone(),
            remove: manager.remove.clone(),
        };
        manager.step = Step::Preparing;
        self.favorite_sync.send(Command::Prepare(plan));
    }

    fn confirm_favorites(&mut self) {
        let manager = &mut self.favorites;
        if manager.step != Step::Review {
            return;
        }
        let Some(token) = manager
            .preview
            .as_ref()
            .map(|preview| preview.token.clone())
        else {
            return;
        };
        let is_fresh = manager
            .prepared
            .is_some_and(|sent| sent.elapsed() < CONSENT_WINDOW);
        if !is_fresh {
            manager.preview = None;
            manager.prepared = None;
            manager.step = Step::Changes;
            self.workspace.notice = "La revisión venció. Volvé a revisar los cambios.".into();
            return;
        }
        manager.step = Step::Saving;
        self.favorite_sync.send(Command::Confirm(token));
        if !self.favorite_sync.saving {
            self.favorites.preview = None;
            self.favorites.prepared = None;
            self.favorites.step = Step::Changes;
            self.workspace.notice = "No pude enviar los cambios. Volvé a revisarlos.".into();
        }
    }
}

impl Pet {
    pub(crate) fn favorites_view(&self, cx: &mut Context<Self>) -> Div {
        let step = self.favorites.step;
        match step {
            Step::Loading => self.favorite_wait(
                "Buscando tus listas en IOL…",
                "Solo lectura: todavía no cambia nada.",
                true,
                cx,
            ),
            Step::Unavailable => self.favorite_problem(
                "No pude abrir tus favoritos",
                "No cambió nada en IOL. Tu lista de Tori sigue en edición.",
                "Reintentar",
                cx,
            ),
            Step::Lists => self.favorite_lists(cx),
            Step::Name => self.favorite_name(cx),
            Step::Changes => self.favorite_changes(cx),
            Step::Ticker => self.favorite_ticker(cx),
            Step::Preparing => self.favorite_wait(
                "Preparando la revisión…",
                "Todavía no se guardó nada.",
                true,
                cx,
            ),
            Step::Review => self.favorite_review(cx),
            Step::Saving => self.favorite_wait(
                "Guardando en IOL…",
                "Esperá a que termine antes de cerrar Tori.",
                false,
                cx,
            ),
            Step::Uncertain => self.favorite_problem(
                "Guardado sin confirmar",
                "No lo reintento por mi cuenta. Mirá cómo quedó la lista antes de volver a enviar.",
                "Ver listas de IOL",
                cx,
            ),
        }
    }

    fn favorite_bar(
        &self,
        back: &'static str,
        title: impl Into<String>,
        cx: &mut Context<Self>,
    ) -> Div {
        strip(44.)
            .pl(px(8.))
            .gap(px(4.))
            .child(self.control(back, Root::Back, false, false, cx))
            .child(heading(title).flex_1().min_w_0().truncate())
    }

    fn favorite_label(&self, text: impl Into<String>) -> Div {
        self.small(text).text_size(px(13.)).line_height(px(16.))
    }

    fn favorite_caption(&self, text: impl Into<String>) -> Div {
        strip(28.).pr(px(8.)).gap(px(8.)).child(
            self.small(text)
                .text_size(px(12.))
                .line_height(px(16.))
                .font_weight(FontWeight::MEDIUM)
                .truncate(),
        )
    }

    fn favorite_control(
        &self,
        id: (&'static str, usize),
        label: &'static str,
        description: String,
        action: Action,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let palette = self.colors;
        div()
            .id(id)
            .aria_label(description)
            .h(px(28.))
            .px(px(8.))
            .flex()
            .flex_shrink_0()
            .items_center()
            .rounded(px(6.))
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(px(13.))
            .text_color(rgb(palette.primary))
            .block_mouse_except_scroll()
            .cursor_pointer()
            .tab_index(0)
            .hover(move |s| s.bg(palette.tint(0.08)))
            .active(move |s| s.bg(palette.tint(0.15)))
            .focus_visible(move |s| s.border_2().border_color(rgb(palette.primary)))
            .on_click(cx.listener(move |this, event, window, cx| {
                this.activate(Root::Favorite(action), event, window, cx)
            }))
            .child(label)
    }

    fn favorite_item(&self, item: &Item, added: Option<bool>) -> Div {
        let palette = self.colors;
        let (mark, tone, detail) = match added {
            Some(true) => ("+", palette.positive, format!("{} · Alta", item.market)),
            Some(false) => ("−", palette.negative, format!("{} · Baja", item.market)),
            None => ("", palette.muted, item.market.clone()),
        };
        strip(36.)
            .pr(px(8.))
            .gap(px(8.))
            .child(
                div()
                    .w(px(12.))
                    .flex_shrink_0()
                    .text_center()
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(rgb(tone))
                    .child(mark),
            )
            .child(
                heading(item.symbol.clone())
                    .text_size(px(14.))
                    .flex_shrink_0(),
            )
            .child(
                self.small(detail)
                    .text_size(px(12.))
                    .flex_1()
                    .min_w_0()
                    .truncate(),
            )
    }

    fn favorite_wait(
        &self,
        title: &'static str,
        detail: &'static str,
        cancellable: bool,
        cx: &mut Context<Self>,
    ) -> Div {
        let dot = div()
            .size(px(8.))
            .rounded_full()
            .bg(rgb(self.colors.primary));
        let dot = if self.state.reduced {
            dot.into_any_element()
        } else {
            dot.with_animation(
                "favorite-wait",
                Animation::new(Duration::from_millis(900))
                    .repeat()
                    .with_easing(pulsating_between(0.3, 1.)),
                |dot, opacity| dot.opacity(opacity),
            )
            .into_any_element()
        };
        column()
            .child(strip(44.).pl(px(8.)).when(cancellable, |bar| {
                bar.child(self.control("Cancelar", Root::Back, false, false, cx))
            }))
            .child(
                div()
                    .flex_1()
                    .flex()
                    .flex_col()
                    .items_center()
                    .justify_center()
                    .gap(px(8.))
                    .px(px(GUTTER))
                    .pb(px(44.))
                    .child(dot)
                    .child(heading(title))
                    .child(self.small(detail).text_size(px(13.)).text_center()),
            )
    }

    fn favorite_problem(
        &self,
        title: &'static str,
        hint: &'static str,
        retry: &'static str,
        cx: &mut Context<Self>,
    ) -> Div {
        column()
            .px(px(GUTTER))
            .pt(px(12.))
            .pb(px(8.))
            .justify_between()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(8.))
                    .child(heading(title))
                    .child(
                        self.small(self.favorites.message.clone())
                            .text_color(rgb(self.colors.negative)),
                    )
                    .child(self.small(hint).text_size(px(13.))),
            )
            .child(
                row()
                    .child(self.control("Volver", Root::Back, false, false, cx))
                    .child(self.button(retry, Root::Favorite(Action::Reload), false, cx)),
            )
    }

    fn favorite_lists(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let lists = self
            .favorites
            .lists
            .iter()
            .enumerate()
            .map(|(index, list)| {
                let count = symbols(list.items.len());
                strip(44.)
                    .id(("favorite-list", index))
                    .aria_label(format!("Elegir {}, {count}", list.name))
                    .tab_index(0)
                    .block_mouse_except_scroll()
                    .cursor_pointer()
                    .gap(px(8.))
                    .border_b_1()
                    .border_color(rgb(palette.line))
                    .hover(move |s| s.bg(palette.tint(0.06)))
                    .active(move |s| s.bg(palette.tint(0.15)))
                    .focus_visible(move |s| s.border_1().border_color(rgb(palette.primary)))
                    .on_click(cx.listener(move |this, event, window, cx| {
                        this.activate(Root::Favorite(Action::Choose(index)), event, window, cx)
                    }))
                    .child(
                        heading(list.name.clone())
                            .text_size(px(15.))
                            .flex_1()
                            .min_w_0()
                            .truncate(),
                    )
                    .child(self.small(count).text_size(px(13.)).flex_shrink_0())
                    .child(div().text_color(rgb(palette.primary)).child("›"))
            })
            .collect::<Vec<_>>();
        column()
            .child(self.favorite_bar("Volver", "Elegí una lista de IOL", cx))
            .child(
                div()
                    .id("favorite-lists")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .children(lists)
                    .child(strip(44.).pl(px(8.)).child(self.favorite_control(
                        ("favorite-create", 0),
                        "+ Crear una lista nueva",
                        "Crear una lista nueva en IOL".into(),
                        Action::Create,
                        cx,
                    ))),
            )
    }

    fn favorite_name(&self, cx: &mut Context<Self>) -> Div {
        let is_first = self.favorites.lists.is_empty();
        column()
            .child(self.favorite_bar(
                if is_first { "Cancelar" } else { "Volver" },
                "Nueva lista en IOL",
                cx,
            ))
            .child(
                div()
                    .flex_1()
                    .px(px(GUTTER))
                    .flex()
                    .flex_col()
                    .gap(px(4.))
                    .child(self.favorite_label("Nombre de la lista"))
                    .child(self.entry(SUGGESTED_NAME, "", cx))
                    .child(
                        self.small(if is_first {
                            "Todavía no tenés listas en IOL. Si no escribís un nombre, se llama Tori."
                        } else {
                            "Si no escribís un nombre, se llama Tori."
                        })
                        .text_size(px(13.))
                        .mt(px(4.)),
                    ),
            )
            .child(
                strip(48.)
                    .child(self.small("Se crea recién al confirmar.").text_size(px(12.)))
                    .child(self.button("Continuar", Root::Favorite(Action::Accept), false, cx)),
            )
    }

    fn favorite_changes(&self, cx: &mut Context<Self>) -> Div {
        let manager = &self.favorites;
        let kept = manager.kept();
        let local = manager.local_only(&self.workspace.draft);
        let pending = manager.add.len() + manager.remove.len();
        let mut list = div()
            .id("favorite-changes")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .child(
                self.favorite_caption(if manager.target.is_none() {
                    "Cambios · lista nueva"
                } else {
                    "Cambios para IOL"
                })
                .child(self.favorite_control(
                    ("favorite-ticker", 0),
                    "+ Por ticker",
                    "Agregar un símbolo por ticker".into(),
                    Action::Ticker,
                    cx,
                )),
            );
        if pending == 0 {
            list = list.child(
                strip(36.).child(
                    self.small("Todavía no hay cambios para enviar.")
                        .text_size(px(13.)),
                ),
            );
        }
        let changed = manager
            .add
            .iter()
            .map(|item| (item, true))
            .chain(manager.remove.iter().map(|item| (item, false)));
        for (index, (item, added)) in changed.enumerate() {
            list = list.child(
                self.favorite_item(item, Some(added))
                    .child(self.favorite_control(
                        ("favorite-discard", index),
                        "Descartar",
                        format!(
                            "Descartar la {} de {}",
                            if added { "alta" } else { "baja" },
                            item.symbol
                        ),
                        Action::Discard(index),
                        cx,
                    )),
            );
        }
        if !kept.is_empty() {
            list = list.child(self.favorite_caption(format!("Ya en IOL · {}", kept.len())));
        }
        for (index, item) in kept.into_iter().enumerate() {
            list = list.child(self.favorite_item(item, None).when(removable(item), |row| {
                row.child(self.favorite_control(
                    ("favorite-remove", index),
                    "Quitar",
                    format!("Quitar {} de la lista de IOL", item.symbol),
                    Action::Remove(index),
                    cx,
                ))
            }));
        }
        if !local.is_empty() {
            list = list.child(
                self.favorite_caption(format!("Solo en Tori · {}", local.len()))
                    .child(self.favorite_control(
                        ("favorite-include-all", 0),
                        "Agregar todos",
                        "Agregar a IOL todos los símbolos que solo están en Tori".into(),
                        Action::IncludeAll,
                        cx,
                    )),
            );
        }
        for (index, item) in local.iter().enumerate() {
            list = list.child(self.favorite_item(item, None).child(self.favorite_control(
                ("favorite-include", index),
                "Agregar",
                format!("Agregar {} a la lista de IOL", item.symbol),
                Action::Include(index),
                cx,
            )));
        }
        column()
            .child(
                self.favorite_bar("Volver", manager.title(), cx)
                    .child(self.button(
                        "Revisar",
                        Root::Favorite(Action::Review),
                        pending == 0,
                        cx,
                    )),
            )
            .child(list)
    }

    fn favorite_ticker(&self, cx: &mut Context<Self>) -> Div {
        let palette = self.colors;
        let chosen = self.favorites.market;
        let markets = MARKETS.iter().enumerate().map(|(index, market)| {
            div()
                .id(("favorite-market", index))
                .aria_label(format!("Mercado {market}"))
                .flex_1()
                .h_full()
                .flex()
                .items_center()
                .justify_center()
                .rounded(px(4.))
                .font_weight(FontWeight::SEMIBOLD)
                .text_size(px(14.))
                .text_color(rgb(palette.muted))
                .block_mouse_except_scroll()
                .cursor_pointer()
                .tab_index(0)
                .when(index == chosen, |segment| {
                    segment
                        .bg(rgb(palette.paper))
                        .text_color(rgb(palette.primary))
                        .border_1()
                        .border_color(rgb(palette.primary))
                })
                .hover(move |s| s.bg(palette.tint(0.08)).text_color(rgb(palette.primary)))
                .active(move |s| s.bg(palette.tint(0.15)))
                .focus_visible(move |s| s.border_2().border_color(rgb(palette.primary)))
                .on_click(cx.listener(move |this, event, window, cx| {
                    this.activate(Root::Favorite(Action::Market(index)), event, window, cx)
                }))
                .child(*market)
        });
        let markets = markets.collect::<Vec<_>>();
        column()
            .child(self.favorite_bar("Volver", "Agregar por ticker", cx))
            .child(
                div()
                    .flex_1()
                    .px(px(GUTTER))
                    .flex()
                    .flex_col()
                    .gap(px(4.))
                    .child(self.favorite_label("Ticker"))
                    .child(self.entry("Ej.: GGAL", MARKETS[chosen], cx))
                    .child(self.favorite_label("Mercado").mt(px(8.)))
                    .child(
                        div()
                            .flex()
                            .h(px(32.))
                            .p(px(2.))
                            .rounded(px(6.))
                            .bg(rgb(palette.ink).opacity(0.07))
                            .children(markets),
                    ),
            )
            .child(
                strip(48.)
                    .child(
                        self.small("Lo revisás antes de guardar.")
                            .text_size(px(12.)),
                    )
                    .child(self.button(
                        "Agregar",
                        Root::Favorite(Action::Accept),
                        self.workspace.entry.trim().is_empty(),
                        cx,
                    )),
            )
    }

    fn favorite_review(&self, cx: &mut Context<Self>) -> Div {
        let Some(preview) = self.favorites.preview.as_ref() else {
            return div();
        };
        let palette = self.colors;
        let manager = &self.favorites;
        let draft = &self.workspace.draft;
        let tracked = favorites(draft);
        let stays = |key: &&String| favorite(key).is_none_or(|item| !holds(&preview.remove, &item));
        let total = draft.iter().filter(stays).count()
            + preview
                .add
                .iter()
                .filter(|item| !holds(&tracked, item))
                .count();
        let only_local = draft
            .iter()
            .filter(stays)
            .filter(|key| {
                favorite(key).is_none_or(|item| {
                    !holds(manager.remote(), &item) && !holds(&preview.add, &item)
                })
            })
            .count();
        let destination = if manager.target.is_none() {
            format!("En IOL · {} (lista nueva)", preview.list_name)
        } else {
            format!("En IOL · {}", preview.list_name)
        };
        let changed = preview
            .add
            .iter()
            .map(|item| (item, true))
            .chain(preview.remove.iter().map(|item| (item, false)));
        let list = div()
            .id("favorite-review")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .child(
                self.favorite_caption(destination).pr(px(GUTTER)).child(
                    self.small(tally(preview.add.len(), preview.remove.len()))
                        .text_size(px(12.))
                        .flex_shrink_0(),
                ),
            )
            .children(changed.map(|(item, added)| self.favorite_item(item, Some(added))));
        let local = div()
            .flex_1()
            .min_w_0()
            .child(
                self.small(format!("En Tori · {}", symbols(total)))
                    .text_size(px(12.))
                    .line_height(px(16.))
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(rgb(palette.ink))
                    .truncate(),
            )
            .child(
                self.small(match only_local {
                    0 => "Se guarda con estos cambios".into(),
                    1 => "1 queda solo en Tori".into(),
                    count => format!("{count} quedan solo en Tori"),
                })
                .text_size(px(12.))
                .line_height(px(16.))
                .truncate(),
            );
        column()
            .child(self.favorite_bar("Volver", "Revisá antes de guardar", cx))
            .child(list)
            .child(
                strip(52.)
                    .gap(px(12.))
                    .border_t_1()
                    .border_color(rgb(palette.line))
                    .child(local)
                    .child(self.favorite_confirm(cx)),
            )
    }

    fn favorite_confirm(&self, cx: &mut Context<Self>) -> Stateful<Div> {
        let (background, foreground, hover, pressed) = if self.colors.paper == PAPER {
            (PRIMARY, PAPER, 0x5d51fc, 0x1e0069)
        } else {
            (MINT, INK, 0x75ffd4, 0x00d99a)
        };
        // No tab stop and no keyboard clicks: only a deliberate pointer click may
        // write to the real account.
        div()
            .id("favorite-confirm")
            .aria_label("Guardar los cambios en IOL")
            .h(px(32.))
            .px(px(12.))
            .flex()
            .flex_shrink_0()
            .items_center()
            .justify_center()
            .rounded(px(6.))
            .bg(rgb(background))
            .text_color(rgb(foreground))
            .text_size(px(14.))
            .font_weight(FontWeight::SEMIBOLD)
            .block_mouse_except_scroll()
            .cursor_pointer()
            .hover(move |s| s.bg(rgb(hover)))
            .active(move |s| s.bg(rgb(pressed)))
            .on_click(cx.listener(|this, event: &ClickEvent, _, cx| {
                if matches!(event, ClickEvent::Mouse(_)) && event.standard_click() {
                    this.confirm_favorites();
                    cx.notify();
                }
            }))
            .child("Guardar en IOL")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(symbol: &str, market: &str) -> Item {
        Item {
            symbol: symbol.into(),
            market: market.into(),
        }
    }

    fn keys(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_owned()).collect()
    }

    #[test]
    fn proposes_only_local_edits_and_never_touches_foreign_remote_symbols() {
        let saved = keys(&["BTC", "BCBA:GGAL:ARS:stock", "NYSE:KO:USD:stock"]);
        let draft = keys(&[
            "BTC",
            "ETH",
            "BCBA:GGAL:ARS:stock",
            "BCBA:AL30:ARS:bond",
            "BCBA:AL30:USD:bond",
            "NASDAQ:AAPL:USD:stock",
            "ROFX:DLR:ARS:future",
        ]);
        let remote = [
            item("KO", "NYSE"),
            item("AAPL", "nASDAQ"),
            item("YPFD", "BCBA"),
        ];

        let (add, remove) = changes(&saved, &draft, &remote);

        assert_eq!(add, [item("AL30", "BCBA")]);
        assert_eq!(remove, [item("KO", "NYSE")]);
    }

    #[test]
    fn a_removal_needs_the_symbol_in_the_remote_list() {
        let saved = keys(&["NYSE:KO:USD:stock"]);
        let (add, remove) = changes(&saved, &[], &[item("YPFD", "BCBA")]);
        assert!(add.is_empty() && remove.is_empty());
    }

    #[test]
    fn manual_tickers_are_normalized_and_bounded() {
        assert_eq!(manual(" brk.b ", "NYSE"), Some(item("BRK.B", "NYSE")));
        for invalid in ["", "GG AL", "GGAL:ARS", "ABCDEFGHIJKLM"] {
            assert_eq!(manual(invalid, "BCBA"), None);
        }
    }
}
