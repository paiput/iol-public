use super::*;
use crate::mascot::{Mood, icon};
use ksni::{
    Icon, MenuItem, ToolTip, Tray,
    menu::{CheckmarkItem, RadioGroup, RadioItem, StandardItem, SubMenu},
};
impl Menu {
    fn radios<const N: usize>(
        selected: usize,
        choices: [(&'static str, Action); N],
    ) -> MenuItem<Self> {
        RadioGroup {
            selected,
            options: choices
                .iter()
                .map(|(name, _)| RadioItem {
                    label: (*name).into(),
                    ..Default::default()
                })
                .collect(),
            select: Box::new(move |this: &mut Self, index| {
                if let Some((_, action)) = choices.get(index) {
                    let _ = this.send.send(*action);
                }
            }),
        }
        .into()
    }

    fn choices<const N: usize>(
        label: &str,
        selected: usize,
        choices: [(&'static str, Action); N],
    ) -> MenuItem<Self> {
        SubMenu {
            label: label.into(),
            submenu: vec![Self::radios(selected, choices)],
            ..Default::default()
        }
        .into()
    }

    fn item(&self, label: &str, action: Action) -> MenuItem<Self> {
        StandardItem {
            label: label.into(),
            activate: Box::new(move |this: &mut Self| {
                let _ = this.send.send(action);
            }),
            ..Default::default()
        }
        .into()
    }
}

impl Tray for Menu {
    fn id(&self) -> String {
        "iol-pet".into()
    }
    fn title(&self) -> String {
        "IOL Pet".into()
    }
    fn icon_pixmap(&self) -> Vec<Icon> {
        let mood = if self.state.unread > 0 {
            Mood::Alert
        } else if self.state.paused {
            Mood::Sleep
        } else {
            Mood::Open
        };
        let data = icon(mood)
            .into_iter()
            .flatten()
            .flat_map(|pixel| {
                if pixel == 0 {
                    [0; 4]
                } else {
                    (pixel | 0xff000000).to_be_bytes()
                }
            })
            .collect();
        vec![Icon {
            width: 40,
            height: 40,
            data,
        }]
    }
    fn tool_tip(&self) -> ToolTip {
        ToolTip {
            title: self.title(),
            description: format!("{}\n{}", self.state.market, self.state.account),
            ..Default::default()
        }
    }
    fn activate(&mut self, _: i32, _: i32) {
        let _ = self.send.send(Action::ShowAccount);
    }
    fn menu(&self) -> Vec<MenuItem<Self>> {
        let state = &self.state;
        let activity = if state.unread > 0 {
            format!("Actividad ({})", state.unread)
        } else {
            "Actividad de mi cuenta".into()
        };
        vec![
            StandardItem {
                label: state.market.clone(),
                enabled: false,
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: state.account.clone(),
                enabled: false,
                ..Default::default()
            }
            .into(),
            self.item("Actualizar", Action::Refresh),
            self.item(&activity, Action::ShowAccount),
            self.item("Mi lista", Action::ShowMarket),
            self.item("Editar mi lista…", Action::EditList),
            self.item(
                "Favoritos de IOL…",
                Action::Favorite(crate::panel::favorites::Action::Open),
            ),
            self.item("Alertas", Action::ShowAlerts),
            self.item("Demo", Action::DemoAlert(true)),
            self.item("Escribile a Tori…", Action::WriteCommand),
            MenuItem::Separator,
            CheckmarkItem {
                label: SEND_ORDERS.into(),
                checked: !state.simulate_purchases,
                activate: Box::new(|menu: &mut Self| {
                    let _ = menu
                        .send
                        .send(Action::SimulatePurchases(!menu.state.simulate_purchases));
                }),
                ..Default::default()
            }
            .into(),
            MenuItem::Separator,
            Self::choices(
                "Apariencia",
                THEMES
                    .iter()
                    .position(|(_, theme)| *theme == state.theme)
                    .unwrap_or_default(),
                THEMES.map(|(name, theme)| (name, Action::Theme(theme))),
            ),
            Self::choices(
                "Posición",
                POSITIONS
                    .iter()
                    .position(|(_, side)| *side == state.dock)
                    .unwrap_or_default(),
                POSITIONS.map(|(name, side)| (name, Action::Dock(side))),
            ),
            self.item(
                if state.paused {
                    "Reanudar seguimiento"
                } else {
                    "Pausar seguimiento"
                },
                Action::Pause,
            ),
            self.item(
                if state.visible {
                    "Ocultar mascota"
                } else {
                    "Mostrar mascota"
                },
                Action::Visibility,
            ),
            self.item(
                if state.reduced {
                    "Activar animaciones"
                } else {
                    "Reducir movimiento"
                },
                Action::Motion,
            ),
            MenuItem::Separator,
            self.item("Salir de IOL Pet", Action::Quit),
        ]
    }
}
