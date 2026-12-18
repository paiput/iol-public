use super::{Frame, Layout, PET, PanelSize, Position, RADIUS, Screen};
use anyhow::{Result, bail};
use gpui::Window;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use x11rb::{
    connection::Connection,
    protocol::{
        randr::ConnectionExt as _,
        shape::{ConnectionExt as _, SK, SO},
        xproto::{
            ClipOrdering, ConfigureWindowAux, ConnectionExt as _, InputFocus, KeyButMask,
            Rectangle, StackMode,
        },
    },
    rust_connection::RustConnection,
};

pub struct Native {
    connection: RustConnection,
    window: u32,
    root: u32,
    scale: f32,
    area: Screen,
    previous_focus: Option<u32>,
    composited: bool,
    input: Option<InputRegion>,
    bounds: Vec<Rectangle>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct InputRegion {
    pet: Position,
    side: i8,
    panel: Option<i32>,
    size: PanelSize,
}

impl Native {
    pub fn new(window: &Window) -> Result<Self> {
        let RawWindowHandle::Xcb(handle) = HasWindowHandle::window_handle(window)?.as_raw() else {
            bail!("IOL Pet requires X11");
        };
        let (connection, index) = x11rb::connect(None)?;
        connection.shape_query_version()?.reply()?;
        let screen = &connection.setup().roots[index];
        let selection = format!("_NET_WM_CM_S{index}");
        let atom = connection
            .intern_atom(false, selection.as_bytes())?
            .reply()?
            .atom;
        let composited = connection.get_selection_owner(atom)?.reply()?.owner != x11rb::NONE;
        let scale = window.scale_factor();
        let width = (screen.width_in_pixels as f32 / scale) as i32;
        let height = (screen.height_in_pixels as f32 / scale) as i32;
        Ok(Self {
            window: handle.window.get(),
            root: screen.root,
            connection,
            scale,
            area: Screen {
                left: 0,
                top: 0,
                width,
                height,
            },
            previous_focus: None,
            composited,
            input: None,
            bounds: vec![],
        })
    }

    pub fn screen(&self, position: Option<Position>) -> Screen {
        let monitors = self
            .connection
            .randr_get_monitors(self.root, true)
            .ok()
            .and_then(|request| request.reply().ok());
        let Some(reply) = monitors else {
            return self.area;
        };
        let mut fallback = None;
        for monitor in reply.monitors {
            let screen = Screen {
                left: (monitor.x as f32 / self.scale).round() as i32,
                top: (monitor.y as f32 / self.scale).round() as i32,
                width: (monitor.width as f32 / self.scale) as i32,
                height: (monitor.height as f32 / self.scale) as i32,
            };
            if position.is_some_and(|point| screen.contains(point)) {
                return screen;
            }
            if fallback.is_none() || monitor.primary {
                fallback = Some(screen);
            }
        }
        fallback.unwrap_or(self.area)
    }

    fn physical(&self, value: i32) -> i32 {
        (value as f32 * self.scale).round() as i32
    }

    pub fn place(&self, (left, top): Position, size: PanelSize) -> Result<()> {
        self.connection.configure_window(
            self.window,
            &ConfigureWindowAux::new()
                .x(self.physical(left))
                .y(self.physical(top))
                .width(self.physical(size.width) as u32)
                .height(self.physical(size.window_height()) as u32)
                .stack_mode(StackMode::ABOVE),
        )?;
        self.connection.flush()?;
        Ok(())
    }

    pub fn raise(&self) -> Result<()> {
        self.connection.configure_window(
            self.window,
            &ConfigureWindowAux::new().stack_mode(StackMode::ABOVE),
        )?;
        self.connection.flush()?;
        Ok(())
    }

    pub fn panel_focus(&mut self, open: bool) -> Result<()> {
        let current = self.connection.get_input_focus()?.reply()?.focus;
        if open && current != self.window {
            self.previous_focus = Some(current);
            self.connection.set_input_focus(
                InputFocus::POINTER_ROOT,
                self.window,
                x11rb::CURRENT_TIME,
            )?;
        } else if !open
            && let Some(previous) = self.previous_focus.take()
            && current == self.window
        {
            self.connection.set_input_focus(
                InputFocus::POINTER_ROOT,
                previous,
                x11rb::CURRENT_TIME,
            )?;
        }
        self.connection.flush()?;
        Ok(())
    }

    pub fn pointer(&self) -> Result<(Position, bool)> {
        let mouse = self.connection.query_pointer(self.window)?.reply()?;
        let x = (mouse.root_x as f32 / self.scale).round() as i32;
        let y = (mouse.root_y as f32 / self.scale).round() as i32;
        Ok(((x, y), mouse.mask.contains(KeyButMask::BUTTON1)))
    }

    fn rectangle(&self, x: i32, y: i32, w: i32, h: i32) -> Rectangle {
        Rectangle {
            x: self.physical(x) as i16,
            y: self.physical(y) as i16,
            width: (self.physical(x + w) - self.physical(x)) as u16,
            height: (self.physical(y + h) - self.physical(y)) as u16,
        }
    }

    fn set_shape(&self, kind: SK, rectangles: &[Rectangle]) -> Result<()> {
        self.connection.shape_rectangles(
            SO::SET,
            kind,
            ClipOrdering::UNSORTED,
            self.window,
            0,
            0,
            rectangles,
        )?;
        Ok(())
    }

    fn panel_shape(&self, top: i32, size: PanelSize) -> Vec<Rectangle> {
        let mut mask = vec![self.rectangle(0, top + RADIUS, size.width, size.height - 2 * RADIUS)];
        let radius = RADIUS as f32;
        for y in 0..RADIUS {
            let inset = (radius - (radius.powi(2) - (radius - 0.5 - y as f32).powi(2)).sqrt())
                .round() as i32;
            for line in [top + y, top + size.height - 1 - y] {
                mask.push(self.rectangle(inset, line, size.width - 2 * inset, 1));
            }
        }
        mask
    }

    pub fn shape(
        &mut self,
        frame: &Frame,
        visible: bool,
        layout: Layout,
        panel: Option<i32>,
        side: i8,
    ) -> Result<()> {
        let Layout { pet, size, .. } = layout;
        let region = visible.then_some(InputRegion {
            pet,
            side,
            panel,
            size,
        });
        if self.composited && self.input == region {
            return Ok(());
        }
        let mut bounds = match (visible, panel) {
            (true, Some(top)) => self.panel_shape(top, size),
            _ => vec![],
        };
        if self.input != region {
            let mut input = bounds.clone();
            if visible {
                for y in 0..PET {
                    let mut start = None;
                    for x in 0..=PET {
                        if crate::mascot::hit_test(x, y, side) {
                            start.get_or_insert(x);
                        } else if let Some(left) = start.take() {
                            input.push(self.rectangle(pet.0 + left, pet.1 + y, x - left, 1));
                        }
                    }
                }
            }
            self.set_shape(SK::INPUT, &input)?;
            self.input = region;
        }
        // Compositors preserve alpha, so animated pixels can move outside the
        // stable input silhouette. Plain X11 still needs a per-frame cutout.
        if visible && self.composited {
            bounds.push(self.rectangle(pet.0, pet.1, PET, PET));
        } else if visible {
            bounds.extend(frame.into_runs().map(|run| {
                self.rectangle(
                    pet.0 + run.x.round() as i32,
                    pet.1 + run.y.round() as i32,
                    run.width as i32,
                    crate::mascot::BLOCK as i32,
                )
            }));
        }
        if bounds != self.bounds {
            self.set_shape(SK::BOUNDING, &bounds)?;
            self.bounds = bounds;
        }
        self.connection.flush()?;
        Ok(())
    }
}
