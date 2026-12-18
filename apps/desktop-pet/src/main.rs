mod alert_demo;
mod alerts;
mod book;
mod catalog;
mod clicks;
mod desktop;
mod favorite_sync;
mod history;
mod interactions;
#[cfg(target_os = "linux")]
mod linux_options;
mod market;
mod mascot;
mod panel;
mod prices;
mod private_mcp;
mod purchase;
mod speech;
mod text_field;
mod tray;
#[cfg(target_os = "macos")]
mod voice;
mod watcher;

use book::{Book, Metric};
use desktop::{Desktop, HEIGHT, PET, WIDTH};
use gpui::{
    App, Bounds, Context, FocusHandle, KeyDownEvent, MouseButton, MouseDownEvent, Window,
    WindowBackgroundAppearance, WindowBounds, WindowKind, WindowOptions, div, point, prelude::*,
    px, size,
};
use interactions::{Page, Workspace};
use jiff::Timestamp;
#[cfg(target_os = "linux")]
use ksni::blocking::TrayMethods;
use mascot::{Frame, Mood};
use std::{
    borrow::Cow,
    cmp::Ordering,
    sync::mpsc::{self, Receiver},
    time::{Duration, Instant},
};
use tokio::sync::mpsc::UnboundedSender;
use watcher::{Account, Command, Event, Quote, RecentActivity};

#[derive(Clone, Copy)]
enum Action {
    ShowMarket,
    ShowAccount,
    ShowAlerts,
    DemoAlert(bool),
    DemoConvert,
    DemoTrade(bool),
    DemoFinish,
    DemoAdjust(i32),
    WriteCommand,
    RunCommand,
    EditList,
    AddSymbol,
    Favorite(panel::favorites::Action),
    SaveList,
    Browse(bool),
    ClearEntry,
    Adjust(i32),
    Back,
    NewAlert,
    PickAlert,
    PickInstrument(usize),
    AlertUsd(bool),
    AlertMetrics,
    OffsetAlert(i32),
    SetMetric(Metric),
    Direction(bool),
    SaveAlert,
    RemoveAlert(usize),
    Dividends,
    Trade(bool),
    SimulatePurchases(bool),
    Review,
    Confirm,
    #[cfg(target_os = "macos")]
    Gesture,
    #[cfg(target_os = "macos")]
    GestureTrade(bool),
    Dock(Option<desktop::Side>),
    Toggle,
    Visibility,
    Motion,
    Pause,
    Refresh,
    Select(usize),
    Theme(tray::Theme),
    Currency(bool),
    Ranges,
    Range(history::Range),
    Quit,
}

#[derive(PartialEq)]
struct Pose {
    mood: Mood,
    tick: u64,
    gaze: (i8, i8),
    side: i8,
    alert: u8,
}

struct Pet {
    clicks: clicks::Clicks,
    #[cfg(target_os = "linux")]
    options: bool,
    pointer_pending: bool,
    last_pointer_update: Instant,
    pose: Option<Pose>,
    desktop: Desktop,
    focus: FocusHandle,
    frame: Frame,
    start: Instant,
    last_minute: i64,
    session: Option<market::Session>,
    reaction: Option<(Mood, Instant)>,
    demo: Option<alert_demo::AlertDemo>,
    receipt_since: Option<Instant>,
    panel: bool,
    page: Page,
    book: Book,
    history: history::History,
    prices: prices::Prices,
    colors: panel::Palette,
    glass: bool,
    favorites: panel::favorites::Manager,
    favorite_sync: favorite_sync::FavoriteSync,
    purchase: purchase::Purchase,
    workspace: Workspace,
    #[cfg(target_os = "macos")]
    voice: voice::Handle,
    #[cfg(target_os = "macos")]
    inputs: Receiver<voice::Input>,
    quotes: Vec<Quote>,
    error: Option<String>,
    loading: bool,
    account: Option<Account>,
    recent: Vec<RecentActivity>,
    commands: UnboundedSender<Command>,
    events: Receiver<Event>,
    actions: Receiver<Action>,
    state: tray::State,
    tray: Option<tray::Handle>,
}

impl Pet {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        #[cfg(target_os = "linux")]
        {
            let specs = window
                .gpu_specs()
                .expect("GPUI GPU information unavailable");
            assert!(
                !specs.is_software_emulated,
                "IOL Pet needs hardware acceleration"
            );
            eprintln!("GPUI device: {} ({})", specs.device_name, specs.driver_name);
        }
        window.set_window_title("IOL Pet");
        let mut desktop = Desktop::new(window).expect("Desktop integration unavailable");
        #[cfg(target_os = "macos")]
        cx.set_reduce_motion(desktop::system_reduces_motion());
        desktop.set_reduced(cx.reduce_motion());
        let (send, actions) = mpsc::channel();
        if let Some(buy) = std::env::args_os().find_map(|arg| match arg.to_str()? {
            "--demo-alert=buy" => Some(true),
            "--demo-alert=sell" => Some(false),
            _ => None,
        }) {
            let _ = send.send(Action::DemoAlert(buy));
        }
        let notification_actions = send.clone();
        cx.on_system_notification_response(move |response, _| {
            let _ = notification_actions.send(if response.tag.as_ref() == "iol-alert" {
                Action::ShowAlerts
            } else {
                Action::ShowAccount
            });
        });
        let now = Timestamp::now();
        let session = market::session(now);
        let book = Book::load();
        let state = tray::State {
            market: market_title(session.as_ref()),
            dock: desktop.docked(),
            theme: book.theme,
            visible: true,
            paused: false,
            simulate_purchases: true,
            reduced: cx.reduce_motion(),
            account: "Conectando a IOL…".into(),
            unread: 0,
        };
        let tray = tray::Menu {
            send,
            state: state.clone(),
        }
        .spawn()
        .map_err(|err| eprintln!("Tray unavailable: {err}"))
        .ok();
        let (send, events) = mpsc::channel();
        let server = private_mcp::server_path();
        let favorite_sync = favorite_sync::FavoriteSync::new(server.clone());
        let purchase = purchase::Purchase::new(server.clone());
        let commands = watcher::start(server, send);
        let _ = commands.send(Command::Track(book.symbols(None)));
        #[cfg(target_os = "macos")]
        let (voice_send, inputs) = mpsc::channel();
        let focus = cx.focus_handle();
        window.focus(&focus, cx);
        cx.spawn_in(window, async move |this, cx| {
            loop {
                let Ok(delay) = this.update_in(cx, |pet, window, cx| pet.tick(window, cx)) else {
                    break;
                };
                cx.background_executor()
                    .timer(Duration::from_millis(delay))
                    .await;
            }
        })
        .detach();
        Self {
            desktop,
            clicks: clicks::Clicks::default(),
            #[cfg(target_os = "linux")]
            options: false,
            pointer_pending: false,
            last_pointer_update: Instant::now(),
            pose: None,
            focus,
            frame: mascot::frame(Mood::Loading, 0, (0, 0)),
            last_minute: now.as_second() / 60,
            session,
            start: Instant::now(),
            reaction: None,
            demo: None,
            receipt_since: None,
            panel: false,
            page: Page::Market,
            book,
            history: history::History::load(),
            prices: prices::Prices::default(),
            glass: false,
            colors: panel::Palette::LIGHT,
            workspace: Workspace::default(),
            purchase,
            favorite_sync,
            favorites: panel::favorites::Manager::default(),
            #[cfg(target_os = "macos")]
            voice: voice::start(voice_send),
            #[cfg(target_os = "macos")]
            inputs,
            quotes: vec![],
            error: None,
            loading: true,
            account: None,
            recent: vec![],
            commands,
            events,
            actions,
            state,
            tray,
        }
    }

    fn react(&mut self, mood: Mood) {
        self.reaction = Some((mood, Instant::now()));
    }

    fn dark_theme(&self, window: &Window) -> bool {
        match self.state.theme {
            tray::Theme::System => matches!(
                window.appearance(),
                gpui::WindowAppearance::Dark | gpui::WindowAppearance::VibrantDark
            ),
            tray::Theme::Dark => true,
            tray::Theme::Light => false,
        }
    }

    fn action(&mut self, action: Action, window: &mut Window, cx: &mut Context<Self>) {
        if self.purchase.sending() || self.favorite_sync.saving && !matches!(action, Action::Quit) {
            return;
        }
        self.clicks = clicks::Clicks::default();
        #[cfg(target_os = "linux")]
        {
            self.options = false;
        }
        let was_open = self.panel;
        let before = self.state.clone();
        if !matches!(
            action,
            Action::DemoAlert(_)
                | Action::DemoTrade(_)
                | Action::DemoFinish
                | Action::DemoConvert
                | Action::DemoAdjust(_)
                | Action::Theme(_)
                | Action::Motion
        ) {
            #[cfg(target_os = "macos")]
            if self.demo.is_some() {
                self.voice.alert_camera(false, self.state.reduced);
            }
            self.demo = None;
        }
        match action {
            Action::DemoAlert(buy) => {
                self.state.visible = true;
                self.panel = true;
                self.navigate(Page::Alerts);
                #[cfg(target_os = "macos")]
                self.voice.alert_camera(false, self.state.reduced);
                self.demo = alert_demo::AlertDemo::trigger(buy);
                if self.demo.is_some() {
                    eprintln!("Opened alert demo");
                }
                self.react(Mood::Alert);
            }
            Action::DemoConvert => {
                if let Some(demo) = &mut self.demo {
                    demo.stage = if demo.stage == alert_demo::Stage::Alert {
                        alert_demo::Stage::Conversion
                    } else {
                        alert_demo::Stage::Alert
                    };
                }
            }
            Action::DemoTrade(buy) => {
                if let Some(demo) = &mut self.demo {
                    demo.stage = alert_demo::Stage::Review(buy);
                }
            }
            Action::DemoFinish => {
                if let Some(demo) = &mut self.demo
                    && let alert_demo::Stage::Review(buy) = demo.stage
                {
                    demo.stage = alert_demo::Stage::Result(buy);
                    self.react(Mood::Happy);
                }
            }
            Action::DemoAdjust(delta) => {
                if let Some(demo) = &mut self.demo {
                    demo.adjust(delta);
                }
            }
            Action::WriteCommand => {
                self.state.visible = true;
                self.panel = true;
                self.navigate(Page::WriteCommand);
            }
            Action::RunCommand if self.page == Page::WriteCommand => {
                let text = self.workspace.entry.clone();
                self.spoken(&text, window, cx);
            }
            Action::SimulatePurchases(simulate) => {
                if self.state.simulate_purchases != simulate {
                    self.state.simulate_purchases = simulate;
                    self.cancel_trade();
                }
            }
            Action::ShowMarket | Action::ShowAccount | Action::ShowAlerts => {
                self.state.visible = true;
                self.panel = true;
                self.navigate(match action {
                    Action::ShowMarket => Page::Market,
                    Action::ShowAlerts => Page::Alerts,
                    _ => Page::Account,
                });
            }
            Action::Favorite(choice) => {
                if matches!(choice, panel::favorites::Action::Open) {
                    self.state.visible = true;
                    self.panel = true;
                    if !matches!(self.page, Page::Editor | Page::Favorites) {
                        self.interact(Action::EditList);
                    }
                } else if self.page != Page::Favorites {
                    return;
                }
                self.favorite_action(choice);
            }
            Action::Back if self.page == Page::Favorites => self.favorite_back(),
            Action::EditList | Action::AddSymbol => {
                self.state.visible = true;
                self.panel = true;
                self.interact(action);
            }
            Action::Dock(side) => {
                self.panel = false;
                self.state.visible = true;
                if let Err(error) = self.desktop.dock(side) {
                    eprintln!("Dock failed: {error}");
                }
                self.state.dock = self.desktop.docked();
            }
            Action::Toggle => {
                self.panel = !self.panel;
                if self.panel {
                    if self.state.unread > 0 {
                        self.navigate(Page::Account);
                    } else if self.workspace.alert_message.is_some() {
                        self.navigate(Page::Alerts);
                    }
                    self.react(Mood::Happy);
                }
            }
            Action::Visibility => {
                self.state.visible = !self.state.visible;
                self.panel = false;
            }
            Action::Theme(theme) => {
                self.state.theme = theme;
                self.book.theme = theme;
                self.persist();
            }
            Action::Currency(usd) => {
                self.book.usd = usd;
                self.workspace.ranges = false;
                self.persist();
            }
            Action::Ranges => self.workspace.ranges = !self.workspace.ranges,
            Action::Range(range) => {
                self.book.range = range;
                self.workspace.ranges = false;
                self.persist();
            }
            Action::Motion => {
                self.state.reduced = !self.state.reduced;
                self.desktop.set_reduced(self.state.reduced);
                cx.set_reduce_motion(self.state.reduced);
            }
            Action::SaveAlert if self.page == Page::Alert => self.save_alert(cx),
            Action::Pause => {
                self.state.paused = !self.state.paused;
                if self.state.paused {
                    self.cancel_trade();
                }
                self.loading = !self.state.paused;
                let _ = self.commands.send(Command::Pause(self.state.paused));
            }
            Action::Refresh if !self.state.paused && !self.loading => {
                self.loading = true;
                let _ = self.commands.send(Command::Refresh);
            }

            #[cfg(target_os = "macos")]
            Action::Gesture => {
                self.open_gestures();
                cx.notify();
                return;
            }
            #[cfg(target_os = "macos")]
            Action::GestureTrade(buy) => {
                if !self.state.simulate_purchases || self.state.paused {
                    return;
                }
                self.panel = true;
                self.state.visible = true;
                self.interact(Action::Trade(buy));
            }
            Action::Quit => {
                cx.quit();
                return;
            }
            Action::Refresh => return,
            _ => self.interact(action),
        }
        if !self.panel && was_open {
            #[cfg(target_os = "macos")]
            self.voice.listen(false);
            self.navigate(if self.page == Page::Account {
                Page::Account
            } else {
                Page::Market
            });
        }
        if self.panel && self.page == Page::Account {
            self.state.unread = 0;
        }
        // An empty X Shape region suspends GPUI rendering until it becomes visible again.
        self.update_shape();
        if was_open != self.panel {
            self.workspace.panel_by_pointer = false;
            self.workspace.pointer_navigations = 0;
            let _ = self.desktop.panel_focus(self.panel);
        }
        if self.panel
            && matches!(
                self.page,
                Page::Editor
                    | Page::WriteCommand
                    | Page::Trade
                    | Page::Purchase
                    | Page::Alert
                    | Page::AlertPicker
                    | Page::Favorites
            )
            || was_open != self.panel
        {
            window.focus(&self.focus, cx);
        }
        if self.state.visible {
            let _ = self.desktop.raise();
        }
        if before != self.state {
            self.sync_tray();
        }
        #[cfg(target_os = "macos")]
        if let Some(demo) = self.demo {
            self.voice
                .alert_camera(demo.camera_visible(), self.state.reduced);
        }
        // Open the camera only once the panel has a valid anchor and focus.
        #[cfg(target_os = "macos")]
        if matches!(action, Action::GestureTrade(_)) {
            self.open_gestures();
        }
        cx.notify();
    }

    fn sync_tray(&self) {
        if let Some(handle) = &self.tray {
            handle.update(|tray| tray.state = self.state.clone());
        }
    }

    fn receive(&mut self, event: Event, cx: &mut Context<Self>) {
        match event {
            Event::Prices(prices) => {
                self.prices = prices;
                self.check_reference_alerts(cx);
            }
            Event::Loading => self.loading = true,
            Event::Catalog(symbols) => self.workspace.catalog = symbols,
            Event::Broker {
                catalog,
                quotes,
                portfolio,
                partial,
            } => {
                if !self.quotes.iter().any(|q| q.market != "Cripto") {
                    eprintln!("Broker watchlist received (partial: {partial})");
                }
                self.workspace.broker_catalog = catalog;
                if !matches!(self.page, Page::Editor | Page::Favorites)
                    && self.book.add_market_defaults(&quotes)
                {
                    self.persist();
                }
                self.workspace.partial = partial;
                self.workspace.broker_error = false;
                self.workspace.portfolio = portfolio;
                self.receive_prices(quotes, true, cx);
            }
            Event::BrokerError => {
                self.workspace.broker_error = true;
                self.workspace.partial = false;
                self.workspace.portfolio = None;
                self.quotes.retain(|quote| quote.market == "Cripto");
            }
            Event::Quotes(quotes) => {
                if !self.quotes.iter().any(|q| q.market == "Cripto") {
                    eprintln!("Reference price received");
                }
                self.loading = false;
                self.error = None;
                if self.panel
                    && self.page == Page::Market
                    && let Some(quote) = quotes
                        .iter()
                        .find(|quote| quote.key() == self.book.selected)
                {
                    match quote.direction {
                        Ordering::Greater => self.react(Mood::Up),
                        Ordering::Less => self.react(Mood::Down),
                        Ordering::Equal => {}
                    }
                }
                self.receive_prices(quotes, false, cx);
            }
            Event::QuoteError(error) => {
                self.quotes.retain(|quote| quote.market != "Cripto");
                self.error = Some(error);
                self.loading = false;
            }
            Event::Account(account) => {
                if self.account.as_ref() != Some(&account) {
                    eprintln!(
                        "Activity sync: {}",
                        match account {
                            Account::Connected => "connected",
                            Account::Disabled => "disabled",
                            Account::Error(_) => "unavailable",
                        }
                    );
                }
                if account != Account::Connected {
                    self.recent.clear();
                }
                if self.account == Some(Account::Connected) && matches!(account, Account::Error(_))
                {
                    cx.show_system_notification(gpui::SystemNotification {
                        tag: "iol-connection".into(),
                        title: "IOL · Seguimiento interrumpido".into(),
                        body: "No pude leer los movimientos. Voy a volver a intentar en un minuto."
                            .into(),
                        actions: vec![],
                    });
                }
                self.account = Some(account.clone());
                self.state.account = match account {
                    Account::Connected => "Cuenta conectada".into(),
                    Account::Disabled => "Cuenta sin vincular".into(),
                    Account::Error(message) => message,
                };
            }
            Event::Recent(items) => self.recent = items,
            Event::Activity { title, detail } => {
                if !self.book.dividends && title.starts_with("Pago de dividendos") {
                    return;
                }
                self.react(Mood::Alert);
                if !(self.panel && self.page == Page::Account) {
                    self.state.unread += 1;
                }
                cx.show_system_notification(gpui::SystemNotification {
                    tag: "iol-activity".into(),
                    title: format!("IOL · {title}").into(),
                    body: detail.into(),
                    actions: vec![],
                });
            }
        }
    }

    fn mood(&self, hover: bool) -> Mood {
        if self.state.paused {
            return Mood::Sleep;
        }
        if self.state.unread > 0 {
            return Mood::Alert;
        }
        if let Some((mood, at)) = self.reaction
            && at.elapsed() < Duration::from_secs(3)
        {
            return mood;
        }
        if hover {
            return Mood::Hover;
        }
        if self.loading && self.panel {
            return Mood::Loading;
        }
        if matches!(self.account, Some(Account::Error(_)))
            || (self.error.is_some() && self.panel && self.page == Page::Market)
        {
            return Mood::Error;
        }
        match &self.session {
            Some(session) if !session.open => Mood::Closed,
            Some(_) => Mood::Open,
            None => Mood::Error,
        }
    }

    fn check_market(&mut self) {
        let now = Timestamp::now();
        let minute = now.as_second() / 60;
        if self.last_minute == minute {
            return;
        }
        self.last_minute = minute;
        let session = market::session(now);
        if let (Some(old), Some(new)) = (&self.session, &session)
            && old.open != new.open
            && now >= old.next
            && now.as_second() - old.next.as_second() < 60
            && !self.state.paused
        {
            self.react(if new.open { Mood::Bell } else { Mood::Closing });
        }
        self.state.market = market_title(session.as_ref());
        self.session = session;
    }

    fn tick(&mut self, window: &mut Window, cx: &mut Context<Self>) -> u64 {
        #[cfg(target_os = "macos")]
        if let Some(tray) = &self.tray {
            tray.dispatch();
        }
        #[cfg(target_os = "macos")]
        {
            self.voice.dispatch();
            while let Ok(input) = self.inputs.try_recv() {
                if self.demo.is_some() && matches!(&input, voice::Input::Transcript(_)) {
                    continue;
                }
                self.voice_input(input, window, cx);
            }
        }
        while let Ok(action) = self.actions.try_recv() {
            self.action(action, window, cx);
        }
        // Process clicks first. A page or amount change invalidates a queued thumb.
        #[cfg(target_os = "macos")]
        if self.voice.take_alert_thumb()
            && self.panel
            && self.state.visible
            && self.page == Page::Alerts
            && let Some(demo) = self.demo.as_mut()
            && demo.accepts_thumb()
        {
            // A thumb completes only the in-memory example, regardless of the account setting.
            demo.stage = alert_demo::Stage::Result(true);
            self.voice.alert_camera(false, self.state.reduced);
            self.react(Mood::Happy);
            cx.notify();
        }
        let demo_receipt = self
            .demo
            .is_some_and(|demo| matches!(demo.stage, alert_demo::Stage::Result(_)));
        if self.panel && (demo_receipt || self.page == Page::Receipt) {
            if self
                .receipt_since
                .get_or_insert_with(Instant::now)
                .elapsed()
                >= Duration::from_secs(4)
            {
                self.action(
                    if demo_receipt {
                        Action::Toggle
                    } else {
                        Action::ShowMarket
                    },
                    window,
                    cx,
                );
                self.receipt_since = None;
            }
        } else {
            self.receipt_since = None;
        }
        if let Some(event) = self.favorite_sync.receive()
            && self.page == Page::Favorites
        {
            self.favorite_event(event);
            window.focus(&self.focus, cx);
            cx.notify();
        }
        if self.purchase.poll() {
            cx.notify();
        }
        let before = self.state.clone();
        self.check_market();
        while let Ok(event) = self.events.try_recv() {
            if !self.state.paused {
                self.receive(event, cx);
                cx.notify();
            }
        }
        if self.state != before {
            cx.notify();
            self.sync_tray();
        }
        if !self.state.visible {
            return 200;
        }
        if !window.is_visible() {
            let _ = self.desktop.raise();
        }
        // AppKit can suspend frame callbacks when the window moves off an edge.
        // Keep the existing request pending so resuming never queues two loops.
        if !self.pointer_pending || self.last_pointer_update.elapsed() >= Duration::from_millis(24)
        {
            self.update_pointer(window, cx);
        }
        if let Some(clicks::Click::Panel) = self.clicks.due(Instant::now()) {
            self.action(Action::Toggle, window, cx);
            self.workspace.panel_by_pointer = self.panel;
        }
        if cfg!(target_os = "macos") {
            20
        } else if self.panel || self.desktop.docked().is_some() {
            32
        } else {
            64
        }
    }

    fn press_panel(&mut self, event: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        self.clicks = clicks::Clicks::default();
        self.desktop
            .press(event.position.x.into(), event.position.y.into(), true);
        self.follow_pointer(window, cx);
    }

    fn press_resize(
        &mut self,
        event: &MouseDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        cx.stop_propagation();
        self.clicks = clicks::Clicks::default();
        self.desktop
            .press_resize(event.position.x.into(), event.position.y.into());
        self.follow_pointer(window, cx);
    }

    fn follow_pointer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.pointer_pending && (self.desktop.tracking() || !self.state.reduced) {
            self.pointer_pending = true;
            cx.on_next_frame(window, |this, window, cx| {
                this.pointer_pending = false;
                this.update_pointer(window, cx);
            });
        }
    }

    fn open_menu(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.clicks = clicks::Clicks::default();
        #[cfg(target_os = "macos")]
        let _ = (window, cx);
        #[cfg(target_os = "macos")]
        if let Some(tray) = &self.tray {
            tray.popup();
        }
        #[cfg(target_os = "linux")]
        {
            self.action(Action::ShowMarket, window, cx);
            self.options = true;
            cx.notify();
        }
    }

    fn update_pointer(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.state.visible {
            return;
        }
        self.last_pointer_update = Instant::now();
        let was_pressed = self.desktop.dragging();
        let moving_panel = self.desktop.moving_panel();
        let Ok(pointer) = self.desktop.pointer() else {
            return;
        };
        if was_pressed
            && !self.desktop.dragging()
            && let Some(clicks::Click::Menu) = self.clicks.release(
                pointer.clicked,
                Instant::now(),
                desktop::double_click_interval(),
            )
        {
            self.open_menu(window, cx);
        }
        if self.state.dock != self.desktop.docked() {
            self.state.dock = self.desktop.docked();
            self.sync_tray();
        }
        self.follow_pointer(window, cx);
        if pointer.layout_changed || moving_panel != self.desktop.moving_panel() {
            cx.notify();
        }
        let (time, gaze) = if self.state.reduced {
            (0, (0, 0))
        } else {
            (self.start.elapsed().as_millis() as u64, pointer.gaze)
        };
        let gaze = if let Some(old) = &self.pose
            && !self.state.reduced
        {
            let follow = |prior: i8, next: i8| {
                let delta = next as f32 - prior as f32;
                if delta.abs() < 4. {
                    next
                } else {
                    (prior as f32 + delta * 0.27).round() as i8
                }
            };
            (follow(old.gaze.0, gaze.0), follow(old.gaze.1, gaze.1))
        } else {
            gaze
        };
        let pose = Pose {
            mood: self.mood(pointer.hover),
            tick: time / mascot::FRAME_MS,
            gaze,
            side: self.desktop.side(),
            alert: if self.state.paused {
                0
            } else if self.state.unread > 0
                || (self.workspace.alert_message.is_some() && self.page != Page::Alerts)
            {
                2
            } else {
                u8::from(!self.book.alerts.is_empty())
            },
        };
        if self.pose.as_ref() == Some(&pose) {
            return;
        }
        let next = mascot::idle_frame(pose.mood, time, gaze, pose.side, pose.alert);
        self.pose = Some(pose);
        if next != self.frame {
            self.frame = next;
            cx.notify();
        }
    }
}

fn market_title(session: Option<&market::Session>) -> String {
    match session {
        Some(session) => format!(
            "Wall Street {} · {}",
            if session.open { "abierto" } else { "cerrado" },
            session.label
        ),
        None => "Horario de Wall Street no disponible".into(),
    }
}

impl Pet {
    fn update_shape(&mut self) {
        if let Err(error) = self.desktop.shape(
            &self.frame,
            self.state.visible,
            self.panel,
            self.demo.map(|demo| demo.height()),
        ) {
            eprintln!("Failed to update window region: {error}");
        }
    }
}

impl Render for Pet {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.update_shape();
        #[cfg(target_os = "macos")]
        if !self.panel || !self.workspace.listening || self.state.reduced {
            panel::voice_bar::hide();
        }
        let dark = self.dark_theme(window);
        self.colors = if dark {
            panel::Palette::DARK
        } else {
            panel::Palette::LIGHT
        };
        self.glass = self.desktop.glass(dark);
        div()
            .size_full()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, window, cx| {
                #[cfg(target_os = "macos")]
                if this.gestures_active() {
                    cx.stop_propagation();
                    if event.keystroke.key == "escape" {
                        this.cancel_gestures();
                        cx.notify();
                    }
                    return;
                }
                if this.panel
                    && this.workspace.alert_metrics
                    && this.browse_alert_metric(&event.keystroke.key, window, cx)
                {
                    cx.stop_propagation();
                    return;
                }
                let shortcut =
                    event.keystroke.modifiers.platform || event.keystroke.modifiers.control;
                match event.keystroke.key.as_str() {
                    "k" if shortcut
                        && this.panel
                        && !matches!(this.page, Page::Purchase | Page::Favorites) =>
                    {
                        this.action(Action::WriteCommand, window, cx)
                    }
                    "f" if shortcut
                        && this.panel
                        && matches!(this.page, Page::Market | Page::Editor) =>
                    {
                        this.action(Action::AddSymbol, window, cx);
                    }
                    "s" if shortcut && this.panel && this.page == Page::Editor => {
                        this.action(Action::SaveList, window, cx);
                    }
                    "escape" if this.panel && this.workspace.alert_metrics => {
                        this.action(Action::AlertMetrics, window, cx)
                    }
                    "escape" if this.panel && this.workspace.ranges => {
                        this.action(Action::Ranges, window, cx)
                    }
                    "escape" if this.panel => this.action(
                        if this.page.is_root() {
                            Action::Toggle
                        } else {
                            Action::Back
                        },
                        window,
                        cx,
                    ),
                    "tab" if event.keystroke.modifiers.shift => window.focus_prev(cx),
                    "tab" => window.focus_next(cx),
                    _ => this.key(event, window, cx),
                }
            }))
            .when(self.panel, |root| {
                #[cfg(target_os = "linux")]
                if self.options {
                    return root.child(self.options_menu(cx));
                }
                if let Some(demo) = self.demo {
                    return root.child(self.alert_popup(demo, cx));
                }
                root.child(self.panel(cx))
            })
            .child(
                div()
                    .absolute()
                    .left(px(self.desktop.pet().0 as f32))
                    .top(px(self.desktop.pet().1 as f32))
                    .size(px(PET as f32))
                    .cursor_pointer()
                    .on_mouse_down(
                        MouseButton::Left,
                        cx.listener(|this, event: &MouseDownEvent, window, cx| {
                            if cfg!(target_os = "macos") && event.modifiers.control {
                                cx.stop_propagation();
                                this.open_menu(window, cx);
                                return;
                            }
                            this.clicks.press(event.click_count);
                            this.desktop.press(
                                event.position.x.into(),
                                event.position.y.into(),
                                false,
                            );
                            this.follow_pointer(window, cx);
                        }),
                    )
                    .on_mouse_down(
                        MouseButton::Right,
                        cx.listener(|this, _, window, cx| {
                            cx.stop_propagation();
                            this.open_menu(window, cx)
                        }),
                    )
                    .child(desktop::sprite(self.frame)),
            )
    }
}

fn acquire_instance() -> std::io::Result<Option<std::fs::File>> {
    use std::{fs, os::unix::fs::OpenOptionsExt};

    let path = history::cache_path("instance.lock")?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    // The kernel releases the lock on exit, including crashes. Keep the inode across launches.
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .mode(0o600)
        .open(path)?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(fs::TryLockError::WouldBlock) => Ok(None),
        Err(fs::TryLockError::Error(error)) => Err(error),
    }
}

fn main() -> std::io::Result<()> {
    let Some(_instance) = acquire_instance()? else {
        eprintln!("IOL Pet is already running");
        return Ok(());
    };
    gpui_platform::application().run(|cx: &mut App| {
        cx.set_app_identity("iol-pet", "IOL Pet");
        cx.text_system()
            .add_fonts(vec![
                Cow::Borrowed(include_bytes!("../assets/Barlow-Regular.ttf").as_slice()),
                Cow::Borrowed(include_bytes!("../assets/Barlow-SemiBold.ttf").as_slice()),
            ])
            .expect("Failed to load Barlow");
        let bounds = Bounds::new(
            point(px(0.), px(0.)),
            size(px(WIDTH as f32), px(HEIGHT as f32)),
        );
        let open = cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                kind: WindowKind::PopUp,
                titlebar: None,
                focus: false,
                is_resizable: false,
                is_minimizable: false,
                window_background: WindowBackgroundAppearance::Transparent,
                app_id: Some("iol-pet".into()),
                ..Default::default()
            },
            |window, cx| cx.new(|cx| Pet::new(window, cx)),
        );
        cx.spawn(async move |cx| {
            if let Err(error) = open.await {
                eprintln!("Failed to open IOL Pet: {error:#}");
                cx.update(|cx| cx.quit());
            }
        })
        .detach();
    });
    Ok(())
}
