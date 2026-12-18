use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Clicks {
    pending: Option<Instant>,
    second: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Click {
    Panel,
    Menu,
}

impl Clicks {
    pub fn press(&mut self, count: usize) {
        // Use the platform's distance and time thresholds. Cancel the first action
        // on the second press, even if the user holds the second button down.
        self.pending = None;
        self.second = count == 2;
    }

    pub fn release(&mut self, clicked: bool, now: Instant, interval: Duration) -> Option<Click> {
        if !clicked {
            self.second = false;
            return None;
        }
        if std::mem::take(&mut self.second) {
            return Some(Click::Menu);
        }
        self.pending = Some(now + interval);
        None
    }

    pub fn due(&mut self, now: Instant) -> Option<Click> {
        if self.pending.is_some_and(|deadline| now >= deadline) {
            self.pending = None;
            return Some(Click::Panel);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn double_click_never_flashes_the_panel_and_drag_cancels_both() {
        let now = Instant::now();
        let interval = Duration::from_millis(300);
        let mut clicks = Clicks::default();
        clicks.press(1);
        assert_eq!(clicks.release(true, now, interval), None);
        assert_eq!(clicks.due(now + interval), Some(Click::Panel));
        assert_eq!(clicks.due(now + interval), None);
        for dragged in [false, true] {
            clicks.press(1);
            assert_eq!(clicks.release(true, now, interval), None);
            assert_eq!(clicks.due(now), None);
            clicks.press(2);
            assert_eq!(clicks.due(now + interval), None);
            let result = clicks.release(!dragged, now + interval, interval);
            assert_eq!(result, (!dragged).then_some(Click::Menu));
            assert_eq!(clicks.due(now + 2 * interval), None);
        }
    }
}
