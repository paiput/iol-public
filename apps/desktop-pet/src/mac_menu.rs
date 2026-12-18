use super::*;
use std::{
    cell::RefCell,
    ffi::{CString, c_char},
};

// The icon's blue channel runs from 107 (background) to 255 (both letter colors).
// Crop apps/extension/public/icon/128.png at (18, 40) and map that range to alpha.
const WORDMARK: &[u8] = include_bytes!("../assets/iol-wordmark.png");

unsafe extern "C" {
    fn pet_menu_begin(wordmark: *const u8, length: usize);
    fn pet_menu_popup();
    fn pet_menu_add(label: *const c_char, tag: i32, group: i32, selected: bool);
    fn pet_menu_action() -> i32;
}

pub struct Handle {
    menu: RefCell<Menu>,
    actions: RefCell<Vec<Action>>,
}

impl Menu {
    pub fn spawn(self) -> anyhow::Result<Handle> {
        let handle = Handle {
            menu: RefCell::new(self),
            actions: RefCell::default(),
        };
        handle.update(|_| {});
        Ok(handle)
    }
}

impl Handle {
    pub fn popup(&self) {
        unsafe { pet_menu_popup() };
    }

    pub fn dispatch(&self) {
        let tag = unsafe { pet_menu_action() };
        if tag > 0
            && let Some(action) = self.actions.borrow().get(tag as usize - 1)
        {
            let _ = self.menu.borrow().send.send(*action);
        }
    }

    pub fn update(&self, change: impl FnOnce(&mut Menu)) {
        let mut menu = self.menu.borrow_mut();
        change(&mut menu);
        let state = &menu.state;
        unsafe { pet_menu_begin(WORDMARK.as_ptr(), WORDMARK.len()) };
        let mut actions = self.actions.borrow_mut();
        actions.clear();
        let mut item = |label: &str, action: Option<Action>, group, selected| {
            let Ok(text) = CString::new(label) else {
                return;
            };
            let tag = action.map_or(0, |action| {
                actions.push(action);
                actions.len() as i32
            });
            unsafe { pet_menu_add(text.as_ptr(), tag, group, selected) };
        };
        item(&state.market, None, 0, false);
        item(&state.account, None, 0, false);
        item(
            "Actualizar",
            (!state.paused).then_some(Action::Refresh),
            0,
            false,
        );
        item("", None, 0, false);
        let activity = if state.unread > 0 {
            format!("Movimientos ({})", state.unread)
        } else {
            "Movimientos".into()
        };
        item(&activity, Some(Action::ShowAccount), 0, false);
        item("Mi lista", Some(Action::ShowMarket), 0, false);
        item("Editar mi lista…", Some(Action::EditList), 0, false);
        item(
            "Favoritos de IOL…",
            Some(Action::Favorite(crate::panel::favorites::Action::Open)),
            0,
            false,
        );
        item("Alertas", Some(Action::ShowAlerts), 0, false);
        item("Demo", Some(Action::DemoAlert(true)), 0, false);
        item(
            "Probar alerta de venta",
            Some(Action::DemoAlert(false)),
            0,
            false,
        );
        item("Escribile a Tori…", Some(Action::WriteCommand), 0, false);
        item("", None, 0, false);
        item(
            SEND_ORDERS,
            Some(Action::SimulatePurchases(!state.simulate_purchases)),
            0,
            !state.simulate_purchases,
        );
        if state.simulate_purchases && !state.paused {
            item("Cámara y gestos", None, 4, false);
            item("Comprar…", Some(Action::GestureTrade(true)), 4, false);
            item("Vender…", Some(Action::GestureTrade(false)), 4, false);
        }
        item("", None, 0, false);
        item("Apariencia", None, 2, false);
        for (label, theme) in THEMES {
            item(label, Some(Action::Theme(theme)), 2, theme == state.theme);
        }
        item("Posición", None, 3, false);
        for (label, side) in POSITIONS {
            item(label, Some(Action::Dock(side)), 3, side == state.dock);
        }
        item("Reducir movimiento", Some(Action::Motion), 0, state.reduced);
        item(
            if state.paused {
                "Reanudar seguimiento"
            } else {
                "Pausar seguimiento"
            },
            Some(Action::Pause),
            0,
            false,
        );
        item(
            if state.visible {
                "Ocultar mascota"
            } else {
                "Mostrar mascota"
            },
            Some(Action::Visibility),
            0,
            false,
        );
        item("", None, 0, false);
        item("Salir de IOL Pet", Some(Action::Quit), 0, false);
    }
}
