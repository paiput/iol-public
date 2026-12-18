use std::{
    ffi::{CStr, CString, c_char},
    sync::mpsc::Sender,
};

#[derive(Debug)]
pub enum Input {
    Listening(bool),
    Transcript(String),
    Error(String),
    Gesture { symbol: String, millionths: u32 },
    GestureCancelled,
}

const GESTURES: &str = concat!(include_str!(concat!(env!("OUT_DIR"), "/gestures.js")), "\0");
const HAND_SHADER: &str = concat!(include_str!("hand.metal"), "\0");

unsafe extern "C" {
    fn pet_alert_camera(show: bool, script: *const c_char, shader: *const c_char, reduced: bool);
    fn pet_take_alert_thumb() -> bool;
    fn pet_voice_start();
    fn pet_voice_stop();
    fn pet_voice_listen(active: bool);
    fn pet_voice_level() -> f32;
    fn pet_voice_next(text: *mut *const c_char, millionths: *mut u32) -> i32;
    fn pet_discard_gesture();
    fn pet_gesture(
        symbol: *const c_char,
        market: *const c_char,
        price: *const c_char,
        millionths: u32,
        currency: *const c_char,
        script: *const c_char,
        shader: *const c_char,
        buy: bool,
        reduced: bool,
        rate: *const c_char,
    );
}

// GPUI drives this handle on AppKit's main thread, including polling and teardown.
pub struct Handle {
    send: Sender<Input>,
    button_pressed: bool,
    pub has_strands: bool,
}

pub fn start(send: Sender<Input>) -> Handle {
    unsafe { pet_voice_start() };
    Handle {
        send,
        button_pressed: false,
        has_strands: crate::panel::voice_bar::init(),
    }
}

impl Handle {
    pub fn level(&self) -> f32 {
        unsafe { pet_voice_level() }
    }

    pub fn listen(&mut self, active: bool) {
        // GPUI also sends mouse_up_out for unrelated clicks during keyboard dictation.
        if self.button_pressed == active {
            return;
        }
        self.button_pressed = active;
        unsafe { pet_voice_listen(active) };
    }

    pub fn alert_camera(&self, show: bool, reduced: bool) {
        unsafe {
            pet_alert_camera(
                show,
                GESTURES.as_ptr().cast(),
                HAND_SHADER.as_ptr().cast(),
                reduced,
            )
        };
    }

    pub fn take_alert_thumb(&self) -> bool {
        unsafe { pet_take_alert_thumb() }
    }

    pub fn close_gesture(&self) {
        unsafe { pet_discard_gesture() };
    }

    pub fn gesture(
        &self,
        quote: &crate::watcher::Quote,
        price: rust_decimal::Decimal,
        millionths: u32,
        buy: bool,
        reduced: bool,
        rate: Option<rust_decimal::Decimal>,
    ) -> Result<(), &'static str> {
        let rate = CString::new(rate.map(|rate| rate.to_string()).unwrap_or_default())
            .expect("decimal rate contains a NUL");
        let code = match quote.currency.as_str() {
            "ARS" => c"ARS",
            "USD" => c"USD",
            _ => return Err("Moneda no disponible."),
        };
        let symbol = CString::new(quote.symbol.as_str()).map_err(|_| "Símbolo inválido.")?;
        let market = CString::new(quote.market.as_str()).map_err(|_| "Mercado inválido.")?;
        let price =
            CString::new(price.normalize().to_string()).expect("decimal text contains a NUL");
        unsafe {
            pet_gesture(
                symbol.as_ptr(),
                market.as_ptr(),
                price.as_ptr(),
                millionths,
                code.as_ptr(),
                GESTURES.as_ptr().cast(),
                HAND_SHADER.as_ptr().cast(),
                buy,
                reduced,
                rate.as_ptr(),
            )
        };
        Ok(())
    }

    pub fn dispatch(&self) {
        loop {
            let mut text = std::ptr::null();
            let mut millionths = 0;
            let kind = unsafe { pet_voice_next(&mut text, &mut millionths) };
            // AppKit retains this UTF-8 buffer until the next poll.
            let value = || {
                unsafe { CStr::from_ptr(text) }
                    .to_string_lossy()
                    .into_owned()
            };
            let input = match kind {
                1 => Input::Listening(true),
                2 => Input::Listening(false),
                3 => Input::Transcript(value()),
                4 => Input::Error(value()),
                5 => Input::Gesture {
                    symbol: value(),
                    millionths,
                },
                6 => Input::GestureCancelled,
                _ => break,
            };
            let _ = self.send.send(input);
        }
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { pet_voice_stop() };
    }
}
