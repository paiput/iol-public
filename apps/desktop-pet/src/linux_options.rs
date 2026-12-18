use crate::{
    Action, Pet,
    desktop::{RADIUS, Side},
    tray::{SEND_ORDERS, Theme},
};
use gpui::{Context, IntoElement, div, prelude::*, px, rgb};

impl Pet {
    pub fn options_menu(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let dark = match self.state.theme {
            Theme::Dark => true,
            Theme::Light => false,
            Theme::System => matches!(
                cx.window_appearance(),
                gpui::WindowAppearance::Dark | gpui::WindowAppearance::VibrantDark
            ),
        };
        let bg = if dark { 0x13132a } else { 0xffffff };
        let ink = if dark { 0xf4f4ff } else { 0x070542 };
        let highlight = if dark { 0x302e51 } else { 0xf4f4ff };
        let selected = if dark { 0xb7b3ff } else { 0x2309d6 };
        let control = if dark { 0x9696ff } else { 0x808090 };
        let simulate_purchases = self.state.simulate_purchases;
        let mut choices = vec![
            ("Mi lista", Action::ShowMarket),
            ("Editar mi lista…", Action::EditList),
            (
                "Favoritos de IOL…",
                Action::Favorite(crate::panel::favorites::Action::Open),
            ),
            ("Alertas", Action::ShowAlerts),
            ("Movimientos", Action::ShowAccount),
        ];
        choices.push((SEND_ORDERS, Action::SimulatePurchases(!simulate_purchases)));
        choices.extend([
            ("Posición libre", Action::Dock(None)),
            ("Asomar por la izquierda", Action::Dock(Some(Side::Left))),
            ("Asomar por la derecha", Action::Dock(Some(Side::Right))),
            ("Apariencia del sistema", Action::Theme(Theme::System)),
            ("Apariencia clara", Action::Theme(Theme::Light)),
            ("Apariencia oscura", Action::Theme(Theme::Dark)),
            (
                if self.state.paused {
                    "Reanudar seguimiento"
                } else {
                    "Pausar seguimiento"
                },
                Action::Pause,
            ),
            (
                if self.state.reduced {
                    "Activar movimiento"
                } else {
                    "Reducir movimiento"
                },
                Action::Motion,
            ),
        ]);
        choices.extend([
            ("Ocultar mascota", Action::Visibility),
            ("Salir de IOL Pet", Action::Quit),
        ]);
        div()
            .id("options")
            .on_mouse_down(gpui::MouseButton::Left, cx.listener(Self::press_panel))
            .absolute()
            .left_0()
            .top(px(self.desktop.panel_y() as f32))
            .w_full()
            .h(px(self.desktop.panel_height() as f32))
            .bg(rgb(bg))
            .text_color(rgb(ink))
            .font_family("Barlow")
            .text_size(px(15.))
            .rounded(px(RADIUS as f32))
            .overflow_y_scroll()
            .children(choices.into_iter().map(|(text, action)| {
                let is_selected_mode = match action {
                    Action::SimulatePurchases(_) => Some(!simulate_purchases),
                    _ => None,
                };
                div()
                    .id(text)
                    .cursor_pointer()
                    .tab_index(0)
                    .h(px(32.))
                    .px(px(16.))
                    .flex()
                    .items_center()
                    .child(text)
                    .when_some(is_selected_mode, |row, is_selected| {
                        row.justify_between().child(
                            div()
                                .flex_none()
                                .size(px(20.))
                                .rounded_full()
                                .border_2()
                                .border_color(rgb(if is_selected { selected } else { control }))
                                .flex()
                                .items_center()
                                .justify_center()
                                .when(is_selected, |ring| {
                                    ring.child(div().size(px(10.)).rounded_full().bg(rgb(selected)))
                                }),
                        )
                    })
                    .hover(move |style| style.bg(rgb(highlight)))
                    .on_click(cx.listener(move |pet, click, win, cx| {
                        if pet.desktop.dragged_panel(click) {
                            return;
                        }
                        if !matches!(
                            action,
                            Action::ShowMarket
                                | Action::EditList
                                | Action::Favorite(_)
                                | Action::ShowAlerts
                                | Action::ShowAccount
                                | Action::Quit
                        ) {
                            pet.action(Action::Toggle, win, cx);
                        }
                        pet.action(action, win, cx);
                    }))
            }))
    }
}
