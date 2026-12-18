use crate::mascot::{FRAME_SIZE, Frame};
use anyhow::Result;
use gpui::{Bounds, Window, canvas, fill, point, prelude::*, px, rgb, size};

#[cfg_attr(target_os = "linux", path = "x11.rs")]
#[cfg_attr(target_os = "macos", path = "appkit.rs")]
mod platform;
#[path = "position.rs"]
mod position;

use platform::Native;
#[cfg(target_os = "macos")]
pub use platform::system_reduces_motion;
pub use position::{Corner, Side};
use position::{Drag, Grab, Home, Layout, PanelSize, Screen, Slide};

pub const WIDTH: i32 = 352;
pub const PANEL: i32 = if cfg!(target_os = "macos") { 390 } else { 376 };
pub const RADIUS: i32 = 12;
pub const PET: i32 = FRAME_SIZE as i32;
const GAP: i32 = 12;
pub const HEIGHT: i32 = PANEL + GAP + PET;
type Position = (i32, i32);

pub fn double_click_interval() -> std::time::Duration {
    #[cfg(target_os = "macos")]
    {
        platform::double_click_interval()
    }
    #[cfg(target_os = "linux")]
    {
        std::time::Duration::from_millis(400)
    }
}

pub struct Pointer {
    pub clicked: bool,
    pub hover: bool,
    pub gaze: (i8, i8),
    pub layout_changed: bool,
}

pub struct Desktop {
    native: Native,
    screen: Screen,
    home: Home,
    layout: Layout,
    drag: Option<Grab>,
    panel_moved: bool,
    slide: Option<Slide>,
    reduced: bool,
    popup_height: Option<i32>,
    panel: bool,
}

impl Desktop {
    pub fn new(window: &Window) -> Result<Self> {
        let native = Native::new(window)?;
        let saved = Home::load();
        let screen = native.screen(saved.map(Home::screen_point));
        let mut home = saved.unwrap_or(Home {
            position: screen.initial(),
            dock: None,
            panel_anchor: None,
            panel_size: PanelSize::default(),
        });
        home.position = screen.clamp(home.position);
        let mut position = home.position;
        if let Some(side) = home.dock {
            position.0 = screen.dock_x(side, false);
        }
        let layout = screen.closed(position);
        native.place(layout.origin, layout.size)?;
        Ok(Self {
            native,
            screen,
            home,
            layout,
            drag: None,
            panel_moved: false,
            slide: None,
            reduced: false,
            popup_height: None,
            panel: false,
        })
    }

    pub fn docked(&self) -> Option<Side> {
        self.home.dock
    }

    pub fn side(&self) -> i8 {
        match self.docked() {
            Some(Side::Left) => -1,
            Some(Side::Right) => 1,
            None => 0,
        }
    }

    pub fn dock(&mut self, side: Option<Side>) -> Result<()> {
        self.panel = false;
        self.drag = None;
        self.home.dock = side;
        self.home.panel_anchor = None;
        self.restore()?;
        self.home.save()
    }

    pub fn set_reduced(&mut self, reduced: bool) {
        self.reduced = reduced;
    }

    fn restore(&mut self) -> Result<()> {
        self.slide = None;
        let (x, y) = self.home.position;
        let x = self
            .home
            .dock
            .map_or(x, |side| self.screen.dock_x(side, self.panel));
        self.place((x, y))
    }

    pub fn pet(&self) -> Position {
        self.layout.pet
    }

    fn place(&mut self, position: Position) -> Result<()> {
        let layout = if let Some(height) = self.popup_height {
            self.screen.popup(position, height)
        } else if self.panel {
            self.screen
                .layout(position, self.home.panel_size, self.home.panel_anchor)
        } else {
            self.screen.closed(position)
        };
        self.apply(layout)
    }

    fn apply(&mut self, layout: Layout) -> Result<()> {
        if layout.origin != self.layout.origin || layout.size != self.layout.size {
            self.native.place(layout.origin, layout.size)?;
        }
        self.layout = layout;
        Ok(())
    }

    pub fn panel_width(&self) -> i32 {
        self.layout.size.width
    }

    pub fn panel_height(&self) -> i32 {
        self.layout.size.height
    }

    pub fn panel_y(&self) -> i32 {
        if self.pet().1 == 0 { PET + GAP } else { 0 }
    }

    pub fn resize_corner(&self) -> Corner {
        self.layout.corner(self.screen)
    }

    pub fn raise(&self) -> Result<()> {
        self.native.raise()
    }

    pub fn glass(&self, dark: bool) -> bool {
        #[cfg(target_os = "macos")]
        {
            self.native
                .glass(self.panel.then(|| self.panel_y()), self.layout.size, dark)
        }
        #[cfg(target_os = "linux")]
        {
            let _ = dark;
            false
        }
    }

    pub fn panel_focus(&mut self, open: bool) -> Result<()> {
        self.native.panel_focus(open)
    }

    fn begin_drag(&mut self, x: f32, y: f32) -> Position {
        self.slide = None;
        self.panel_moved = false;
        (
            self.layout.origin.0 + x.round() as i32,
            self.layout.origin.1 + y.round() as i32,
        )
    }

    pub fn press_resize(&mut self, x: f32, y: f32) {
        if self.panel {
            let cursor = self.begin_drag(x, y);
            self.drag = Some(Grab::Resize(Drag::new(cursor, (0, 0)), self.layout));
        }
    }

    pub fn press(&mut self, x: f32, y: f32, on_panel: bool) {
        let cursor = self.begin_drag(x, y);
        self.drag = Some(if on_panel {
            Grab::Panel(Drag::new(cursor, self.layout.origin), self.layout)
        } else {
            Grab::Pet(Drag::new(cursor, self.layout.position()))
        });
    }

    pub fn moving_panel(&self) -> bool {
        self.panel_moved && matches!(self.drag, Some(Grab::Panel(..)))
    }

    pub fn dragged_panel(&self, click: &gpui::ClickEvent) -> bool {
        if let gpui::ClickEvent::Mouse(event) = click {
            // A quick flick can finish before the next native pointer sample.
            let delta = event.up.position - event.down.position;
            return self.panel_moved
                || delta.x.abs().max(delta.y.abs()) >= px(position::DRAG_THRESHOLD as f32);
        }
        false
    }

    pub fn dragging(&self) -> bool {
        self.drag.is_some()
    }

    pub fn tracking(&self) -> bool {
        self.dragging() || self.slide.is_some()
    }

    fn track_press(&mut self, cursor: Position, pressed: bool) -> Result<bool> {
        let Some(mut grab) = self.drag.take() else {
            return Ok(false);
        };
        let target = match &mut grab {
            Grab::Pet(drag) | Grab::Panel(drag, _) | Grab::Resize(drag, _) => drag.target(cursor),
        };
        if pressed {
            self.drag = Some(grab);
        }
        let Some(target) = target else {
            return Ok(!pressed && matches!(grab, Grab::Pet(_)));
        };

        if let Grab::Resize(_, initial) = grab {
            // Keep the source display and the pet fixed, even beyond its edges.
            self.apply(initial.resized(self.screen, target))?;
            if !pressed && self.layout != initial {
                self.home.panel_size = self.layout.size;
                self.home.panel_anchor = Some(self.pet());
                self.save_home();
            }
            return Ok(false);
        }
        if !pressed || !self.screen.contains(cursor) {
            self.screen = self.native.screen(Some(cursor));
        }
        if let Grab::Panel(_, initial) = grab {
            // Keep the panel and sprite in one rigid frame, including near the screen edges.
            self.apply(initial.moved(self.screen, target))?;
            self.panel_moved = true;
            if !pressed {
                let position = self.layout.position();
                self.home = Home {
                    position,
                    dock: self.screen.snap(position.0),
                    panel_anchor: Some(self.pet()),
                    panel_size: self.layout.size,
                };
                self.save_home();
            }
            return Ok(false);
        }
        self.home.panel_anchor = None;
        let (x, y) = self.screen.clamp(target);
        let left = self.screen.dock_x(Side::Left, false);
        let right = self.screen.dock_x(Side::Right, false);
        self.place((target.0.clamp(left, right), y))?;
        if !pressed {
            self.home = Home {
                position: (x, y),
                dock: self.screen.snap(x),
                panel_anchor: None,
                ..self.home
            };
            if let Some(side) = self.home.dock {
                self.peek(side, cursor)?;
            }
            self.save_home();
        }
        Ok(false)
    }

    fn save_home(&self) {
        if let Err(error) = self.home.save() {
            eprintln!("Failed to save pet position: {error}");
        }
    }

    fn peek(&mut self, side: Side, cursor: Position) -> Result<()> {
        let (x, y) = self.layout.position();
        let edge = self.screen.dock_x(side, true);
        let revealed = self.panel
            || ((edge..edge + PET).contains(&cursor.0) && (y..y + PET).contains(&cursor.1));
        let target = self.screen.dock_x(side, revealed);
        if x == target {
            self.slide = None;
            return Ok(());
        }
        if self.reduced {
            self.slide = None;
            return self.place((target, y));
        }
        if self
            .slide
            .as_ref()
            .is_none_or(|slide| slide.target != target)
        {
            self.slide = Some(Slide::new(x, target));
        }
        if let Some(slide) = &self.slide {
            let next = slide.current();
            if next == target {
                self.slide = None;
            }
            self.place((next, y))?;
        }
        Ok(())
    }

    pub fn pointer(&mut self) -> Result<Pointer> {
        let previous = self.layout;
        let (cursor, pressed) = self.native.pointer()?;
        let clicked = if self.dragging() {
            self.track_press(cursor, pressed)?
        } else {
            if let Some(side) = self.home.dock {
                self.peek(side, cursor)?;
            }
            false
        };
        let (x, y) = self.layout.position();
        let (dx, dy) = (cursor.0 - x, cursor.1 - y);
        let hover = crate::mascot::hit_test(dx, dy, self.side());
        #[cfg(target_os = "macos")]
        {
            let over_panel = self.panel
                && (0..self.panel_width()).contains(&(cursor.0 - self.layout.origin.0))
                && (0..self.panel_height())
                    .contains(&(cursor.1 - self.layout.origin.1 - self.panel_y()));
            self.native.input(hover || over_panel || self.dragging());
        }
        let look = |distance: i32| ((distance - PET / 2) * 2).clamp(-100, 100) as i8;
        Ok(Pointer {
            clicked,
            hover,
            gaze: (look(dx), look(dy)),
            layout_changed: previous != self.layout,
        })
    }

    pub fn shape(
        &mut self,
        frame: &Frame,
        visible: bool,
        panel: bool,
        popup_height: Option<i32>,
    ) -> Result<()> {
        if !visible {
            self.drag = None;
            self.slide = None;
        }
        if panel != self.panel || self.popup_height != popup_height {
            self.popup_height = popup_height;
            if matches!(self.drag, Some(Grab::Panel(..) | Grab::Resize(..))) {
                self.drag = None;
            }
            self.panel = panel;
            if panel {
                self.screen = self.native.screen(Some(self.home.screen_point()));
                self.home.position = self.screen.clamp(self.home.position);
                self.restore()?;
            } else {
                self.place((self.layout.position().0, self.home.position.1))?;
            }
        }
        self.native.shape(
            frame,
            visible,
            self.layout,
            panel.then(|| self.panel_y()),
            self.side(),
        )
    }
}

pub fn sprite(frame: Frame) -> impl IntoElement {
    let runs = frame.into_runs();
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            for run in runs {
                let origin = bounds.origin + point(px(run.x), px(run.y));
                window.paint_quad(fill(
                    Bounds::new(origin, size(px(run.width), px(crate::mascot::BLOCK as f32))),
                    rgb(run.color),
                ));
            }
        },
    )
    .size(px(PET as f32))
}
