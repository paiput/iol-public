use crate::{Action, desktop::Side};
use std::sync::mpsc::Sender;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Clone, PartialEq)]
pub struct State {
    pub theme: Theme,
    pub dock: Option<Side>,
    pub visible: bool,
    pub paused: bool,
    pub reduced: bool,
    pub account: String,
    pub market: String,
    pub unread: usize,
    pub simulate_purchases: bool,
}

pub const SEND_ORDERS: &str = "Enviar órdenes a IOL";

const THEMES: [(&str, Theme); 3] = [
    ("Sistema", Theme::System),
    ("Claro", Theme::Light),
    ("Oscuro", Theme::Dark),
];

const POSITIONS: [(&str, Option<Side>); 3] = [
    ("Libre", None),
    ("Asomar por la izquierda", Some(Side::Left)),
    ("Asomar por la derecha", Some(Side::Right)),
];

pub struct Menu {
    pub send: Sender<Action>,
    pub state: State,
}

#[cfg(target_os = "linux")]
#[path = "linux_menu.rs"]
mod linux;

#[cfg(target_os = "macos")]
#[path = "mac_menu.rs"]
mod mac;
#[cfg(target_os = "macos")]
pub use mac::Handle;
#[cfg(target_os = "linux")]
pub type Handle = ksni::blocking::Handle<Menu>;
