use super::*;
use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use std::ffi::{c_char, c_void};

unsafe extern "C" {
    fn pet_strands_init(source: *const c_char) -> bool;
    fn pet_strands_hide();
    fn pet_strands_draw(
        view: *mut c_void,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        seconds: f32,
        energy: f32,
        dark: bool,
    );
}

pub(crate) fn init() -> bool {
    const SHADER: &str = concat!(include_str!("../strands.metal"), "\0");
    unsafe { pet_strands_init(SHADER.as_ptr().cast()) }
}

pub(crate) fn hide() {
    unsafe { pet_strands_hide() };
}

fn strands(level: f32, seconds: f32, dark: bool) -> impl IntoElement {
    canvas(
        |_, _, _| (),
        move |bounds, _, window, _| {
            let Ok(handle) = HasWindowHandle::window_handle(window) else {
                return;
            };
            let RawWindowHandle::AppKit(view) = handle.as_raw() else {
                return;
            };
            window.request_animation_frame();
            unsafe {
                pet_strands_draw(
                    view.ns_view.as_ptr(),
                    bounds.origin.x.into(),
                    bounds.origin.y.into(),
                    bounds.size.width.into(),
                    bounds.size.height.into(),
                    seconds,
                    level,
                    dark,
                );
            }
        },
    )
    .flex_1()
    .h(px(54.))
}

impl Pet {
    pub(super) fn voice_bar(&self, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let palette = self.colors;
        let is_dark = palette.paper != PAPER;
        let listening_color = if is_dark { MINT } else { PRIMARY };
        let listening = self.workspace.listening;
        let show_waves = listening && !self.state.reduced && self.voice.has_strands;
        strip(56.)
            .text_size(px(16.))
            .id("voice")
            .aria_label(if listening {
                "Escuchando. Soltá para terminar."
            } else {
                "Mantené para hablar · Control Opción Espacio"
            })
            .block_mouse_except_scroll()
            .cursor_pointer()
            .when(!self.glass, |bar| {
                bar.border_t_1().border_color(rgb(palette.line))
            })
            .hover(move |bar| bar.bg(rgb(palette.ink).opacity(0.045)))
            .active(move |bar| bar.bg(rgb(palette.ink).opacity(0.075)))
            .gap(px(12.))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.voice.listen(true)),
            )
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.voice.listen(false)),
            )
            .on_mouse_up_out(
                MouseButton::Left,
                cx.listener(|this, _, _, _| this.voice.listen(false)),
            )
            .child(microphone(if listening {
                listening_color
            } else {
                palette.ink
            }))
            .when(show_waves, |bar| {
                bar.child(strands(
                    self.voice.level(),
                    self.start.elapsed().as_secs_f32(),
                    is_dark,
                ))
            })
            .when(!show_waves, |bar| {
                bar.child(
                    div()
                        .flex_1()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(if listening {
                            "Escuchando"
                        } else {
                            "Mantené para hablar"
                        }),
                )
            })
            .when(!show_waves, |bar| {
                bar.child(
                    self.small("⌃⌥ Espacio")
                        .flex_shrink_0()
                        .rounded(px(6.))
                        .px(px(8.))
                        .py(px(2.))
                        .bg(rgb(palette.ink).opacity(0.06))
                        .text_size(px(12.))
                        .text_color(rgb(palette.secondary_on_glass)),
                )
            })
    }
}
