use super::{Frame, Layout, PanelSize, Position, Screen};
use anyhow::{Result, bail};
use gpui::Window;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ffi::c_void;

// GPUI owns the NSView and calls the entire desktop adapter on the AppKit thread.
unsafe extern "C" {
    fn pet_glass(
        view: *mut c_void,
        top: i32,
        width: i32,
        height: i32,
        radius: i32,
        dark: bool,
    ) -> bool;
    fn pet_double_click_interval() -> f64;
    fn pet_reduces_motion() -> bool;
    fn pet_configure(view: *mut c_void) -> bool;
    fn pet_screen(use_point: bool, x: i32, y: i32) -> Screen;
    fn pet_place(view: *mut c_void, x: i32, y: i32, width: i32, height: i32);
    fn pet_pointer(x: &mut i32, y: &mut i32) -> bool;
    fn pet_input(view: *mut c_void, enabled: bool);
    fn pet_show(view: *mut c_void, visible: bool);
    fn pet_focus(view: *mut c_void, open: bool);
}

pub fn system_reduces_motion() -> bool {
    unsafe { pet_reduces_motion() }
}

pub(super) fn double_click_interval() -> std::time::Duration {
    std::time::Duration::from_secs_f64(unsafe { pet_double_click_interval() })
}

pub struct Native {
    view: *mut c_void,
    visible: bool,
}

impl Native {
    pub fn new(window: &Window) -> Result<Self> {
        let RawWindowHandle::AppKit(handle) = HasWindowHandle::window_handle(window)?.as_raw()
        else {
            bail!("IOL Pet requires AppKit");
        };
        let view = handle.ns_view.as_ptr();
        if !unsafe { pet_configure(view) } {
            bail!("GPUI Metal layer unavailable");
        }
        Ok(Self {
            view,
            visible: true,
        })
    }

    pub fn glass(&self, panel: Option<i32>, size: PanelSize, dark: bool) -> bool {
        unsafe {
            pet_glass(
                self.view,
                panel.unwrap_or(-1),
                size.width,
                size.height,
                super::RADIUS,
                dark,
            )
        }
    }

    pub fn screen(&self, point: Option<Position>) -> Screen {
        let (x, y) = point.unwrap_or_default();
        unsafe { pet_screen(point.is_some(), x, y) }
    }

    pub fn place(&self, (x, y): Position, size: PanelSize) -> Result<()> {
        unsafe { pet_place(self.view, x, y, size.width, size.window_height()) };
        Ok(())
    }

    pub fn raise(&self) -> Result<()> {
        unsafe { pet_show(self.view, true) };
        Ok(())
    }

    pub fn panel_focus(&mut self, open: bool) -> Result<()> {
        unsafe { pet_focus(self.view, open) };
        Ok(())
    }

    pub fn pointer(&self) -> Result<(Position, bool)> {
        let (mut x, mut y) = (0, 0);
        let pressed = unsafe { pet_pointer(&mut x, &mut y) };
        Ok(((x, y), pressed))
    }

    pub fn input(&self, enabled: bool) {
        unsafe { pet_input(self.view, enabled) };
    }

    pub fn shape(
        &mut self,
        _: &Frame,
        visible: bool,
        _: Layout,
        _: Option<i32>,
        _: i8,
    ) -> Result<()> {
        if self.visible != visible {
            self.visible = visible;
            unsafe { pet_show(self.view, visible) };
        }
        Ok(())
    }
}
