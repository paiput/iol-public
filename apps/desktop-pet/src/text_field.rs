use std::{cell::Cell, ops::Range, rc::Rc, time::Instant};

pub const BLINK_MS: u64 = 530;
pub const TYPED_LIMIT: usize = 24;
pub const PASTED_LIMIT: usize = 48;
// Mirrors the precision accepted by `book::number`.
const DECIMALS: usize = 8;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Selection {
    pub anchor: usize,
    pub head: usize,
}

impl Selection {
    pub fn caret(at: usize) -> Self {
        Self {
            anchor: at,
            head: at,
        }
    }

    pub fn all(text: &str) -> Self {
        Self {
            anchor: 0,
            head: text.len(),
        }
    }

    pub fn range(self) -> Range<usize> {
        self.anchor.min(self.head)..self.anchor.max(self.head)
    }

    pub fn is_empty(self) -> bool {
        self.anchor == self.head
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Motion {
    Left,
    Right,
    WordLeft,
    WordRight,
    Start,
    End,
}

impl Motion {
    /// `line` is ⌘ on macOS, where keyboards have no Home or End; `word` is ⌥ there and Ctrl elsewhere.
    pub fn for_key(key: &str, line: bool, word: bool) -> Option<Self> {
        let forward = matches!(key, "right" | "delete");
        Some(match key {
            "up" | "home" => Self::Start,
            "down" | "end" => Self::End,
            "left" | "right" | "backspace" | "delete" => match (line, word, forward) {
                (true, _, false) => Self::Start,
                (true, _, true) => Self::End,
                (false, true, false) => Self::WordLeft,
                (false, true, true) => Self::WordRight,
                (false, false, false) => Self::Left,
                (false, false, true) => Self::Right,
            },
            _ => return None,
        })
    }
}

/// Caret and selection of the shared entry. The text stays in `Workspace::entry` because voice,
/// alerts and navigation write it directly; `seen` tells those writes apart from manual edits.
#[derive(Default)]
pub struct Cursor {
    selection: Selection,
    seen: String,
    touched: Option<Instant>,
    #[cfg(any(target_os = "macos", test))]
    last_key_down: u64,
    pub dragging: bool,
    pub blink_scheduled: Rc<Cell<bool>>,
}

#[cfg(target_os = "macos")]
pub fn current_key_down_id() -> u64 {
    unsafe extern "C" {
        fn pet_key_down_id() -> u64;
    }
    // GPUI dispatches the key synchronously on AppKit's main thread.
    unsafe { pet_key_down_id() }
}

impl Cursor {
    #[cfg(any(target_os = "macos", test))]
    pub fn claim_key_down(&mut self, id: u64) -> bool {
        // A synthetic event without an AppKit identity must always get through.
        if id == 0 {
            return true;
        }
        if self.last_key_down == id {
            return false;
        }
        self.last_key_down = id;
        true
    }

    pub fn selection(&self, text: &str, is_all_selected: bool) -> Selection {
        if is_all_selected {
            Selection::all(text)
        } else if text == self.seen {
            self.selection
        } else {
            Selection::caret(text.len())
        }
    }

    pub fn place(&mut self, text: &str, selection: Selection) {
        self.selection = Selection {
            anchor: boundary(text, selection.anchor),
            head: boundary(text, selection.head),
        };
        if self.seen != text {
            self.seen = text.to_owned();
        }
        self.touched = Some(Instant::now());
    }

    /// The caret stays solid right after an edit so it never disappears while typing.
    pub fn is_caret_lit(&self, fallback: Instant) -> bool {
        (self.blink_elapsed(fallback) / BLINK_MS).is_multiple_of(2)
    }

    pub fn until_blink(&self, fallback: Instant) -> u64 {
        BLINK_MS - self.blink_elapsed(fallback) % BLINK_MS
    }

    fn blink_elapsed(&self, fallback: Instant) -> u64 {
        self.touched.unwrap_or(fallback).elapsed().as_millis() as u64
    }
}

fn boundary(text: &str, index: usize) -> usize {
    let mut index = index.min(text.len());
    while !text.is_char_boundary(index) {
        index -= 1;
    }
    index
}

fn step(text: &str, from: usize, motion: Motion) -> usize {
    let is_separator = |c: char| !c.is_alphanumeric();
    match motion {
        Motion::Start => 0,
        Motion::End => text.len(),
        Motion::Left => text[..from]
            .char_indices()
            .next_back()
            .map_or(0, |(index, _)| index),
        Motion::Right => text[from..]
            .chars()
            .next()
            .map_or(from, |c| from + c.len_utf8()),
        Motion::WordLeft => text[..from]
            .trim_end_matches(is_separator)
            .char_indices()
            .rev()
            .find(|(_, c)| is_separator(*c))
            .map_or(0, |(index, c)| index + c.len_utf8()),
        Motion::WordRight => {
            let rest = &text[from..];
            let word = rest.trim_start_matches(is_separator);
            text.len() - word.len() + word.find(is_separator).unwrap_or(word.len())
        }
    }
}

pub fn moved(text: &str, selection: Selection, motion: Motion, extend: bool) -> Selection {
    if extend {
        return Selection {
            head: step(text, selection.head, motion),
            ..selection
        };
    }
    Selection::caret(match motion {
        Motion::Left if !selection.is_empty() => selection.range().start,
        Motion::Right if !selection.is_empty() => selection.range().end,
        _ => step(text, selection.head, motion),
    })
}

pub fn replace(text: &mut String, selection: Selection, insert: &str) -> Selection {
    let range = selection.range();
    let caret = range.start + insert.len();
    text.replace_range(range, insert);
    Selection::caret(caret)
}

pub fn erase(text: &mut String, selection: Selection, motion: Motion) -> Selection {
    let target = if selection.is_empty() {
        moved(text, selection, motion, true)
    } else {
        selection
    };
    replace(text, target, "")
}

/// Whether the text can still become an es-AR amount: `.` groups thousands, one `,` opens the decimals.
pub fn is_amount_prefix(text: &str) -> bool {
    let unsigned = text.strip_prefix('-').unwrap_or(text);
    let (whole, fraction) = unsigned.split_once(',').unwrap_or((unsigned, ""));
    whole.bytes().all(|c| c.is_ascii_digit() || c == b'.')
        && fraction.len() <= DECIMALS
        && fraction.bytes().all(|c| c.is_ascii_digit())
}

/// Copied amounts usually carry their currency or a percent sign, as in `ARS 1.500,50`.
pub fn pasted_amount(pasted: &str) -> &str {
    pasted.trim_matches(|c: char| !c.is_ascii_digit() && c != '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn edited(text: &str, selection: Selection, insert: &str) -> (String, Selection) {
        let mut text = text.to_owned();
        let caret = replace(&mut text, selection, insert);
        (text, caret)
    }

    #[test]
    fn typing_replaces_the_selection_and_leaves_the_caret_after_it() {
        let selection = Selection { anchor: 5, head: 2 };
        assert_eq!(
            edited("1.500,50", selection, "9"),
            ("1.9,50".to_owned(), Selection::caret(3))
        );
        assert_eq!(
            edited("GGAL", Selection::caret(2), "X"),
            ("GGXAL".to_owned(), Selection::caret(3))
        );
    }

    #[test]
    fn repeated_delivery_edits_once_but_two_presses_insert_two_letters() {
        let mut cursor = Cursor::default();
        let mut text = String::from("XXAL");
        cursor.place(&text, Selection { anchor: 2, head: 0 });
        for id in [1, 1, 2, 2] {
            if cursor.claim_key_down(id) {
                let selection = cursor.selection(&text, false);
                let caret = replace(&mut text, selection, "G");
                cursor.place(&text, caret);
            }
        }
        assert_eq!(text, "GGAL");
        assert_eq!(cursor.selection(&text, false), Selection::caret(2));
        assert!(cursor.claim_key_down(0));
        assert!(cursor.claim_key_down(0));
    }

    #[test]
    fn arrows_collapse_a_selection_before_moving() {
        let selection = Selection { anchor: 4, head: 1 };
        assert_eq!(
            moved("GGAL", selection, Motion::Left, false),
            Selection::caret(1)
        );
        assert_eq!(
            moved("GGAL", selection, Motion::Right, false),
            Selection::caret(4)
        );
        assert_eq!(
            moved("GGAL", selection, Motion::Left, true),
            Selection { anchor: 4, head: 0 }
        );
    }

    #[test]
    fn editing_keeps_multibyte_letters_whole() {
        let mut text = "ÑANDÚ".to_owned();
        let end = Selection::caret(text.len());
        assert_eq!(
            moved(&text, end, Motion::Left, false),
            Selection::caret("ÑAND".len())
        );
        assert_eq!(erase(&mut text, end, Motion::Left), Selection::caret(5));
        assert_eq!(text, "ÑAND");
        assert_eq!(
            erase(&mut text, Selection::caret(0), Motion::Right),
            Selection::caret(0)
        );
        assert_eq!(text, "AND");
    }

    #[test]
    fn word_motion_stops_at_amount_groups_and_name_gaps() {
        let amount = "2.712.091,88";
        assert_eq!(step(amount, amount.len(), Motion::WordLeft), 10);
        assert_eq!(step(amount, 10, Motion::WordLeft), 6);
        assert_eq!(step(amount, 0, Motion::WordRight), 1);
        assert_eq!(step("PAMPA  ENERGIA", 5, Motion::WordRight), 14);
        assert_eq!(step("PAMPA  ENERGIA", 7, Motion::WordLeft), 0);
    }

    #[test]
    fn deleting_a_word_or_line_removes_up_to_the_caret() {
        let mut text = "PAMPA ENERGIA".to_owned();
        let caret = erase(&mut text, Selection::caret(13), Motion::WordLeft);
        assert_eq!((text.as_str(), caret), ("PAMPA ", Selection::caret(6)));
        let caret = erase(&mut text, caret, Motion::Start);
        assert_eq!((text.as_str(), caret), ("", Selection::caret(0)));
    }

    #[test]
    fn modifiers_pick_line_and_word_motions() {
        assert_eq!(Motion::for_key("left", true, false), Some(Motion::Start));
        assert_eq!(Motion::for_key("delete", true, false), Some(Motion::End));
        assert_eq!(
            Motion::for_key("backspace", false, true),
            Some(Motion::WordLeft)
        );
        assert_eq!(Motion::for_key("right", false, false), Some(Motion::Right));
        assert_eq!(Motion::for_key("down", false, false), Some(Motion::End));
        assert_eq!(Motion::for_key("a", false, false), None);
    }

    #[test]
    fn external_writes_move_the_caret_to_the_end() {
        let mut cursor = Cursor::default();
        cursor.place("GGAL", Selection::caret(2));
        assert_eq!(cursor.selection("GGAL", false), Selection::caret(2));
        assert_eq!(cursor.selection("BTC", false), Selection::caret(3));
        assert_eq!(
            cursor.selection("GGAL", true),
            Selection { anchor: 0, head: 4 }
        );
    }

    #[test]
    fn placed_selections_land_on_character_boundaries() {
        let mut cursor = Cursor::default();
        cursor.place("ÑU", Selection { anchor: 1, head: 9 });
        assert_eq!(
            cursor.selection("ÑU", false),
            Selection { anchor: 0, head: 3 }
        );
    }

    #[test]
    fn amounts_keep_es_ar_separators_and_eight_decimals() {
        for valid in ["", "-", "1.500", "1.500,", "0,00000001", "-2.712.091,88"] {
            assert!(is_amount_prefix(valid), "{valid}");
        }
        for invalid in ["1,5,0", "0,000000001", "1,5.0", "1-", "--1", "1A"] {
            assert!(!is_amount_prefix(invalid), "{invalid}");
        }
    }

    #[test]
    fn pasted_amounts_drop_currency_and_percent_marks() {
        assert_eq!(pasted_amount("ARS 2.712.091,88"), "2.712.091,88");
        assert_eq!(pasted_amount("-5 %"), "-5");
        assert_eq!(pasted_amount("47.906,00 USD"), "47.906,00");
        assert_eq!(pasted_amount("GGAL"), "");
    }
}
