use super::{GAP, PANEL, PET, Position, WIDTH};
use serde::{Deserialize, Serialize};
use std::{env, fs, path::PathBuf, time::Instant};

pub(super) const DRAG_THRESHOLD: i32 = 3;
const SNAP: i32 = 12;
const TUCK: i32 = PET / 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Side {
    Left,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct PanelSize {
    pub width: i32,
    pub height: i32,
}

impl Default for PanelSize {
    fn default() -> Self {
        Self {
            width: WIDTH,
            height: PANEL,
        }
    }
}

impl PanelSize {
    pub fn window_height(self) -> i32 {
        self.height + GAP + PET
    }

    fn fit(self, screen: Screen) -> Self {
        Self {
            width: self.width.clamp(WIDTH, screen.width.max(WIDTH)),
            height: self
                .height
                .clamp(PANEL, (screen.height - PET - GAP).max(PANEL)),
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Home {
    pub position: Position,
    pub dock: Option<Side>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub panel_anchor: Option<Position>,
    #[serde(default)]
    pub panel_size: PanelSize,
}

impl Home {
    // The tucked sprite can straddle a monitor boundary. The saved position
    // refers to the fully visible pet, including when docked.
    pub fn screen_point(self) -> Position {
        (
            self.position.0.saturating_add(PET / 2),
            self.position.1.saturating_add(PET / 2),
        )
    }

    fn path() -> Option<PathBuf> {
        let config = env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
            .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))?;
        Some(config.join("iol/desktop-pet/position.json"))
    }

    pub fn load() -> Option<Self> {
        serde_json::from_slice(&fs::read(Self::path()?).ok()?).ok()
    }

    pub fn save(&self) -> anyhow::Result<()> {
        if let Some(path) = Self::path()
            && let Some(parent) = path.parent()
        {
            fs::create_dir_all(parent)?;
            let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
            fs::write(&temporary, serde_json::to_vec(self)?)?;
            fs::rename(temporary, path)?;
        }
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(C)]
pub struct Screen {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

impl Screen {
    pub fn initial(self) -> Position {
        (
            self.left + self.width - PET - 32,
            self.top + self.height - PET - 48,
        )
    }

    pub fn contains(self, (x, y): Position) -> bool {
        (self.left..self.left + self.width).contains(&x)
            && (self.top..self.top + self.height).contains(&y)
    }

    pub fn clamp(self, (x, y): Position) -> Position {
        (
            x.clamp(self.left, self.left + (self.width - PET).max(0)),
            y.clamp(self.top, self.top + (self.height - PET).max(0)),
        )
    }

    fn clamp_panel(self, (x, y): Position, size: PanelSize) -> Position {
        (
            x.clamp(self.left, self.left + (self.width - size.width).max(0)),
            y.clamp(
                self.top,
                self.top + (self.height - size.window_height()).max(0),
            ),
        )
    }

    pub fn layout(
        self,
        (x, y): Position,
        preferred: PanelSize,
        anchor: Option<Position>,
    ) -> Layout {
        self.place_panel((x, y), preferred.fit(self), anchor)
    }

    pub fn popup(self, position: Position, height: i32) -> Layout {
        self.place_panel(
            position,
            PanelSize {
                width: WIDTH,
                height,
            },
            None,
        )
    }

    fn place_panel(
        self,
        (x, y): Position,
        mut size: PanelSize,
        anchor: Option<Position>,
    ) -> Layout {
        let above = y - self.top - GAP;
        let below = self.top + self.height - y - PET - GAP;
        let anchor = anchor.filter(|&(left, top)| {
            (0..=size.width - PET).contains(&left)
                && ((top == 0 && below >= size.height)
                    || (top == size.height + GAP && above >= size.height))
        });
        let open_up = anchor.map_or(above >= below, |(_, top)| top != 0);
        // Keep the saved preference when a smaller monitor or the pet's current
        // location temporarily leaves less room. Only shift the pet at the minimum.
        let available = if open_up { above } else { below };
        size.height = size.height.min(available.max(PANEL));
        let pet_y = if open_up { size.height + GAP } else { 0 };
        let pet_x = anchor.map_or((size.width - PET) / 2, |(left, _)| left);
        let origin = self.clamp_panel((x - pet_x, y - pet_y), size);
        Layout {
            origin,
            pet: (x - origin.0, pet_y),
            size,
        }
    }

    pub fn snap(self, x: i32) -> Option<Side> {
        if x <= self.left + SNAP {
            Some(Side::Left)
        } else if x + PET >= self.left + self.width - SNAP {
            Some(Side::Right)
        } else {
            None
        }
    }

    pub fn dock_x(self, side: Side, revealed: bool) -> i32 {
        let inset = if revealed { 0 } else { TUCK };
        match side {
            Side::Left => self.left - inset,
            Side::Right => self.left + self.width - PET + inset,
        }
    }

    pub fn closed(self, (x, y): Position) -> Layout {
        // Clip the tucked half at the seam even with another monitor alongside.
        let size = PanelSize::default();
        let left = self.clamp_panel((x - (size.width - PET) / 2, y), size).0;
        Layout {
            origin: (left, y),
            pet: (x - left, 0),
            size,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Layout {
    pub origin: Position,
    pub pet: Position,
    pub size: PanelSize,
}

impl Layout {
    pub fn position(self) -> Position {
        (self.origin.0 + self.pet.0, self.origin.1 + self.pet.1)
    }

    pub fn moved(self, screen: Screen, target: Position) -> Self {
        let size = self.size.fit(screen);
        Self {
            origin: screen.clamp_panel(target, size),
            pet: (
                self.pet.0.min(size.width - PET),
                self.pet.1.min(size.height + GAP),
            ),
            size,
        }
    }

    pub fn corner(self, screen: Screen) -> Corner {
        Corner {
            left: self.position().0 - screen.left > (screen.width - PET) / 2,
            top: self.pet.1 != 0,
        }
    }

    pub fn resized(self, screen: Screen, (dx, dy): Position) -> Self {
        let corner = self.corner(screen);
        let (x, y) = self.position();
        let right = self.origin.0 + self.size.width;
        let (width, max_width) = if corner.left {
            (self.size.width - dx, right - screen.left)
        } else {
            (
                self.size.width + dx,
                screen.left + screen.width - self.origin.0,
            )
        };
        let (height, max_height) = if corner.top {
            (self.size.height - dy, y - screen.top - GAP)
        } else {
            (
                self.size.height + dy,
                screen.top + screen.height - y - PET - GAP,
            )
        };
        let width = width.clamp(WIDTH, max_width.max(WIDTH));
        let height = height.clamp(PANEL, max_height.max(PANEL));
        // Keep the opposite edge still unless shrinking would exclude the pet.
        let left = if corner.left {
            right - width
        } else {
            self.origin.0
        };
        let left = left.clamp(x + PET - width, x);
        let pet_y = if corner.top { height + GAP } else { 0 };
        Self {
            origin: (left, y - pet_y),
            pet: (x - left, pet_y),
            size: PanelSize { width, height },
        }
    }
}

#[derive(Clone, Copy)]
pub struct Corner {
    pub left: bool,
    pub top: bool,
}

#[derive(Clone, Copy)]
pub enum Grab {
    Pet(Drag),
    Panel(Drag, Layout),
    Resize(Drag, Layout),
}

#[derive(Clone, Copy)]
pub struct Drag {
    start: Position,
    position: Position,
    moved: bool,
}

impl Drag {
    pub fn new(start: Position, position: Position) -> Self {
        Self {
            start,
            position,
            moved: false,
        }
    }

    // Always use the original press. A clamped frame or a change of monitor
    // must not shift the point held under the cursor.
    pub fn target(&mut self, cursor: Position) -> Option<Position> {
        let dx = cursor.0 - self.start.0;
        let dy = cursor.1 - self.start.1;
        self.moved |= dx.abs().max(dy.abs()) >= DRAG_THRESHOLD;
        self.moved
            .then_some((self.position.0 + dx, self.position.1 + dy))
    }
}

pub struct Slide {
    pub target: i32,
    start: i32,
    since: Instant,
}

impl Slide {
    pub fn new(start: i32, target: i32) -> Self {
        Self {
            target,
            start,
            since: Instant::now(),
        }
    }

    pub fn current(&self) -> i32 {
        let fraction = (self.since.elapsed().as_secs_f32() / 0.16).min(1.);
        self.target + ((self.start - self.target) as f32 * (1. - fraction).powi(3)).round() as i32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_on_screen(screen: Screen, layout: Layout) {
        assert!(screen.contains(layout.origin));
        assert!(screen.contains((
            layout.origin.0 + layout.size.width - 1,
            layout.origin.1 + layout.size.window_height() - 1,
        )));
        assert!((0..=layout.size.width - PET).contains(&layout.pet.0));
        assert!(layout.pet.1 == 0 || layout.pet.1 == layout.size.height + GAP);
    }

    #[test]
    fn drag_stays_anchored_and_returning_to_start_is_not_a_click() {
        let mut drag = Drag::new((51, 91), (22, 60));
        assert_eq!(drag.target((53, 92)), None);
        assert_eq!(drag.target((54, 92)), Some((25, 61)));
        assert_eq!(drag.target((-31, 99)), Some((-60, 68)));
        assert_eq!(drag.target((51, 91)), Some((22, 60)));
    }

    #[test]
    fn panel_drag_preserves_both_anchors_across_the_flip_point_and_reopen() {
        let screen = Screen {
            left: -1280,
            top: -80,
            width: 1280,
            height: 900,
        };
        let size = PanelSize {
            width: 530,
            height: 440,
        };
        for pet in [(0, 0), (size.width - PET, size.height + GAP)] {
            let start = Layout {
                origin: (-1180, 0),
                size,
                pet,
            };
            let mut drag = Drag::new((-1100, 50), start.origin);
            assert_eq!(drag.target((-1101, 51)), None);
            for cursor in [
                (-610, 340),
                (-880, 220),
                (-1230, -80),
                (-5, 810),
                (-1100, 50),
            ] {
                let moved = start.moved(screen, drag.target(cursor).unwrap());
                assert_eq!(moved.pet, pet);
                assert_eq!(screen.layout(moved.position(), size, Some(pet)), moved);
                assert_on_screen(screen, moved);
            }
        }
    }

    #[test]
    fn old_positions_and_monitor_changes_fall_back_to_the_current_screen() {
        let old: Home = serde_json::from_str(r#"{"position":[200,40],"dock":null}"#).unwrap();
        let screen = Screen {
            left: 0,
            top: 0,
            width: 1280,
            height: 900,
        };
        assert_eq!(old.panel_anchor, None);
        assert_eq!(old.panel_size, PanelSize::default());
        assert_eq!(
            screen.layout(old.position, old.panel_size, Some((0, PANEL + GAP))),
            screen.layout(old.position, old.panel_size, None)
        );
    }

    #[test]
    fn each_corner_resizes_both_axes_without_moving_the_pet_or_crossing_the_display() {
        let screen = Screen {
            left: -1280,
            top: -980,
            width: 1280,
            height: 900,
        };
        for (side, dx) in [(Side::Left, 1), (Side::Right, -1)] {
            for (y, dy) in [(-960, 1), (-200, -1)] {
                let position = (screen.dock_x(side, true), y);
                let start = screen.layout(position, PanelSize::default(), None);
                let wider = start.resized(screen, (dx * 113, 0));
                assert_eq!(
                    wider.size,
                    PanelSize {
                        width: WIDTH + 113,
                        height: PANEL
                    }
                );
                let enlarged = wider.resized(screen, (0, dy * 62));
                assert_eq!(
                    enlarged.size,
                    PanelSize {
                        width: WIDTH + 113,
                        height: PANEL + 62
                    }
                );
                let max = start.resized(screen, (dx * 3000, dy * 3000));
                assert_eq!(max.size.width, screen.width);
                assert_eq!(max.resized(screen, (-dx * 3000, -dy * 3000)), start);
                for layout in [wider, enlarged, max] {
                    assert_on_screen(screen, layout);
                    assert_eq!(layout.position(), position);
                    let saved = Home {
                        position,
                        dock: Some(side),
                        panel_anchor: Some(layout.pet),
                        panel_size: layout.size,
                    };
                    let restored: Home =
                        serde_json::from_slice(&serde_json::to_vec(&saved).unwrap()).unwrap();
                    assert_eq!(
                        screen.layout(
                            restored.position,
                            restored.panel_size,
                            restored.panel_anchor
                        ),
                        layout
                    );
                }
            }
        }
    }

    #[test]
    fn large_saved_panels_fit_shorter_displays_and_respect_the_minimum_near_the_middle() {
        let screen = Screen {
            left: 100,
            top: 30,
            width: 900,
            height: 720,
        };
        let preferred = PanelSize {
            width: i32::MAX,
            height: i32::MAX,
        };
        for y in [30, 122, 333, 350, 364, 520, 666] {
            let layout = screen.layout((430, y), preferred, Some((i32::MAX, i32::MAX)));
            assert_on_screen(screen, layout);
            assert_eq!(layout.size.width, screen.width);
            assert!(layout.size.height >= PANEL);
            assert_eq!(layout.position().0, 430);
            if layout.size.height > PANEL {
                assert_eq!(layout.position().1, y);
            }
            let reduced = layout.resized(screen, (-2000, 0));
            assert_eq!(reduced.size.width, WIDTH);
            assert_eq!(reduced.position(), layout.position());
            assert_on_screen(screen, reduced);
        }
    }

    #[test]
    fn dock_clips_at_the_seam_of_a_secondary_screen() {
        let screen = Screen {
            left: -1600,
            top: -900,
            width: 1600,
            height: 900,
        };
        let left = screen.dock_x(Side::Left, false);
        let right = screen.dock_x(Side::Right, false);
        assert!(screen.contains((-1, -100)));
        assert!(!screen.contains((0, -100)));
        assert_eq!(screen.closed((left, -350)).origin.0, screen.left);
        assert_eq!(screen.closed((right, -350)).origin.0 + WIDTH, 0);
        for side in [Side::Left, Side::Right] {
            let home = Home {
                position: (screen.dock_x(side, true), -350),
                dock: Some(side),
                panel_anchor: None,
                panel_size: PanelSize::default(),
            };
            assert!(screen.contains(home.screen_point()));
            let reopened = screen.layout(home.position, home.panel_size, home.panel_anchor);
            assert_on_screen(screen, reopened);
        }
        assert_eq!(screen.snap(left), Some(Side::Left));
        assert_eq!(screen.snap(right), Some(Side::Right));
        assert_eq!(screen.snap(right - PET), None);
        assert_eq!(screen.dock_x(Side::Right, true), -PET);
        assert_eq!(screen.clamp((100, 60)), (-PET, -PET));
    }
}
