use std::sync::LazyLock;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mood {
    Open,
    Closed,
    Bell,
    Closing,
    Hover,
    Happy,
    Up,
    Down,
    Sleep,
    Loading,
    Error,
    Alert,
}

pub const FRAME_MS: u64 = 16;
const GRID_SIZE: usize = 20;
pub(crate) const BLOCK: usize = 4;
pub const FRAME_SIZE: usize = 84;
type Grid = [[u32; FRAME_SIZE]; FRAME_SIZE];
type HitMask = [u128; FRAME_SIZE];

// Cache the union of the raised and resting silhouettes. Only the drawing
// follows the pointer, so hovering an ear cannot move it out of reach.
fn hit_mask(side: i8) -> HitMask {
    let mut mask = [0; FRAME_SIZE];
    for mood in [Mood::Closed, Mood::Hover] {
        let pose = idle_frame(mood, 0, (0, 0), side, 0);
        for (y, row) in pose.iter().enumerate() {
            let mut bits = 0u128;
            for (x, &pixel) in row.iter().enumerate() {
                if pixel != 0 {
                    bits |= 1 << x;
                }
            }
            // Allow two points of sway and six of lift between the poses.
            let span = bits | bits << 1 | bits >> 1 | bits << 2 | bits >> 2;
            for line in &mut mask[y.saturating_sub(6)..=y] {
                *line |= span;
            }
        }
    }
    mask
}

pub fn hit_test(x: i32, y: i32, side: i8) -> bool {
    static FREE: LazyLock<HitMask> = LazyLock::new(|| hit_mask(0));
    static EDGE: LazyLock<HitMask> = LazyLock::new(|| hit_mask(-1));

    let size = FRAME_SIZE as i32;
    if !(0..size).contains(&x) || !(0..size).contains(&y) {
        return false;
    }
    let x = if side > 0 { size - 1 - x } else { x };
    let mask = if side == 0 { &FREE } else { &EDGE };
    mask[y as usize] & (1 << x) != 0
}

// Leave room for every expression while keeping Frame stack-allocated and Copy.
const RUN_CAPACITY: usize = 160;

#[derive(Clone, Copy, Default, PartialEq)]
pub(crate) struct Run {
    pub(crate) x: f32,
    pub(crate) y: f32,
    pub(crate) width: f32,
    pub(crate) color: u32,
}

#[derive(Clone, Copy, PartialEq)]
pub struct Frame {
    pixels: Grid,
    offsets: [(f32, f32); 6],
    runs: [Run; RUN_CAPACITY],
    run_count: usize,
}

impl Frame {
    pub fn iter(&self) -> std::slice::Iter<'_, [u32; FRAME_SIZE]> {
        self.pixels.iter()
    }

    pub(crate) fn into_runs(self) -> impl Iterator<Item = Run> {
        self.runs.into_iter().take(self.run_count)
    }

    pub fn offset(&self, pixel: u32) -> (f32, f32) {
        self.offsets[(pixel >> 24) as usize]
    }

    fn layer(&mut self, part: usize, sprite: &Sprite, dx: f32, dy: f32, side: i8) {
        let padding = ((FRAME_SIZE - GRID_SIZE * BLOCK) / 2) as i32;
        let x = dx.round() as i32;
        let y = dy.round() as i32;
        self.offsets[part] = (dx - x as f32, dy - y as f32);
        let tag = (part as u32) << 24;
        let (fraction_x, fraction_y) = self.offset(tag);
        // Each band ends on a block boundary. Keep each eye level and step
        // the muzzle by one point at a time so the tilt leaves no seams.
        let bands: &[(usize, i32)] = if side == 0 {
            &[(GRID_SIZE, 0)]
        } else {
            &[
                (4, -4),
                (8, -2),
                (9, -1),
                (11, 0),
                (12, 1),
                (16, 2),
                (20, 4),
            ]
        };
        for (row, line) in sprite.0.iter().enumerate() {
            if *line == [0; GRID_SIZE] {
                continue;
            }
            let mut column = 0;
            for &(end, offset) in bands {
                let tilt = -i32::from(side) * offset;
                let top = padding + (row * BLOCK) as i32 + y + tilt;
                for cells in line[column..end].chunk_by(|a, b| a == b) {
                    let left = padding + (column * BLOCK) as i32 + x;
                    column += cells.len();
                    let color = cells[0];
                    if color == 0 {
                        continue;
                    }
                    let width = cells.len() * BLOCK;
                    // Preserve covered runs so fractional joint motion reveals the layer underneath.
                    self.runs[self.run_count] = Run {
                        x: left as f32 + fraction_x,
                        y: top as f32 + fraction_y,
                        width: width as f32,
                        color,
                    };
                    self.run_count += 1;
                    let (left, top) = (left as usize, top as usize);
                    for strip in &mut self.pixels[top..top + BLOCK] {
                        strip[left..left + width].fill(color | tag);
                    }
                }
            }
        }
    }
}

const LAVENDER: u32 = 0x9696ff;
const PEACH: u32 = 0xffaf5c;
const CORAL: u32 = 0xff7474;
const INK: u32 = 0x070542;
const MINT: u32 = 0x00ffb3;
const VIOLET: u32 = 0x5d51fc;
const WHITE: u32 = 0xf4f4ff;

#[derive(Default)]
struct Sprite([[u32; GRID_SIZE]; GRID_SIZE]);

impl Sprite {
    fn line(&mut self, x: i32, y: i32, width: i32, color: u32) {
        self.0[y as usize][x as usize..(x + width) as usize].fill(color);
    }

    fn pattern(&mut self, x: i32, y: i32, rows: &[&str], color: u32) {
        for (dy, row) in rows.iter().enumerate() {
            for (dx, pixel) in row.bytes().enumerate() {
                if pixel == b'#' {
                    self.line(x + dx as i32, y + dy as i32, 1, color);
                }
            }
        }
    }

    fn pair(&mut self, x: i32, y: i32, rows: &[&str], color: u32) {
        self.pattern(x, y, rows, color);
        for (dy, row) in rows.iter().enumerate() {
            for (dx, pixel) in row.bytes().enumerate() {
                if pixel == b'#' {
                    self.line(
                        GRID_SIZE as i32 - 1 - x - dx as i32,
                        y + dy as i32,
                        1,
                        color,
                    );
                }
            }
        }
    }

    fn centered(&mut self, top: i32, insets: &[i32], color: u32) {
        for (y, &inset) in insets.iter().enumerate() {
            self.line(inset, top + y as i32, GRID_SIZE as i32 - 2 * inset, color);
        }
    }

    fn mirror(&mut self) {
        for row in &mut self.0 {
            row.reverse();
        }
    }

    fn head(&mut self, y: i32) {
        self.pair(2, y - 3, &["#", "#", "##", "####", ".###"], LAVENDER);
        self.pair(1, y + 3, &["###", ".###", "..##"], VIOLET);
        self.centered(y, &[6, 4, 4, 3, 3, 3, 3, 3, 4, 6], VIOLET);
        self.pattern(7, y - 1, &["..##.#", ".####", "###"], MINT);
        self.centered(y + 6, &[7, 6, 7], WHITE);
        self.pair(8, y + 7, &["#"], INK);
    }

    fn eyes(&mut self, mood: Mood, top: i32, tick: u64) {
        let color = INK;
        let blink = matches!(tick % 43, 18 | 40);
        let y = top + 3;
        match mood {
            Mood::Sleep | Mood::Closed | Mood::Closing => {
                self.pair(5, y + 1, &["#.#", ".#."], color)
            }
            Mood::Happy | Mood::Bell | Mood::Up => self.pair(5, y, &[".#.", "#.#"], color),
            Mood::Down | Mood::Error => self.pair(5, y, &["#.#", ".#."], color),
            _ if blink => self.pair(5, y + 1, &["###"], color),
            Mood::Alert => self.pair(5, y - 1, &["##"; 3], color),
            _ => self.pair(5, y, &["##", "##"], color),
        }
        if mood == Mood::Hover {
            self.pair(4, y + 2, &["##"], CORAL);
        }
        if mood == Mood::Closing {
            self.centered(top + 9, &[9], color);
        }
    }

    fn draw_signal(&mut self, mood: Mood, tick: u64, watching: bool) {
        match mood {
            Mood::Bell => self.pattern(7, 0, &["..#", ".###", "#####", "..#"], PEACH),
            Mood::Happy => self.pattern(7, 0, &["##..##", "######", ".####", "..##"], CORAL),
            Mood::Alert => self.pattern(9, 0, &["##", "##", "..", "##"], PEACH),
            Mood::Error => self.pattern(8, 0, &["#..#", ".##", ".##", "#..#"], CORAL),
            Mood::Sleep => self.pattern(8, 0, &["####", "..#", ".#", "####"], MINT),
            Mood::Loading => {
                for i in 0..3 {
                    let y = if i as u64 == tick / 2 % 3 { 1 } else { 2 };
                    self.line(5 + i * 4, y, 2, MINT);
                }
            }
            _ if watching => {
                self.pattern(8, 0, &[".###.", "#####", ".###."], MINT);
                let pupil = match tick % 43 {
                    7..=11 => 9,
                    25..=29 => 11,
                    _ => 10,
                };
                self.line(pupil, 1, 1, INK);
            }
            _ => {}
        }
    }
}

pub fn frame(mood: Mood, elapsed_ms: u64, gaze: (i8, i8)) -> Frame {
    idle_frame(mood, elapsed_ms, gaze, 0, 0)
}

fn pulse(time: u64, start: u64, duration: u64) -> f32 {
    if !(start..start + duration).contains(&time) {
        return 0.;
    }
    let progress = (time - start) as f32 / duration as f32;
    (std::f32::consts::PI * progress).sin().powi(2)
}

pub fn idle_frame(mood: Mood, time: u64, gaze: (i8, i8), side: i8, alert: u8) -> Frame {
    use std::f32::consts::TAU;
    let phase = |period: u64| (time % period) as f32 / period as f32 * TAU;
    let mood = if alert == 2 && mood != Mood::Sleep {
        Mood::Alert
    } else {
        mood
    };
    let side = side.signum();
    let peeking = side != 0;
    let inward = -f32::from(side);
    let watching = alert == 1 && matches!(mood, Mood::Open | Mood::Closed | Mood::Hover);
    let tick = time / 125;
    let attention = if mood == Mood::Alert {
        let beat = time % 4200;
        pulse(beat, 0, 320) + 0.6 * pulse(beat, 400, 320)
    } else {
        0.
    };
    // Eyes lead the lean. The shoulders follow while the back hoof stays planted.
    let peek = |delay: u64| {
        if peeking && mood != Mood::Sleep {
            pulse(time % 5800, 780 + delay, 2400)
        } else {
            0.
        }
    };
    let lean = peek(125);
    let sleeping = matches!(mood, Mood::Closed | Mood::Sleep);
    let excited = matches!(mood, Mood::Happy | Mood::Up | Mood::Bell);
    let breath = 1. - phase(if sleeping { 3800 } else { 2900 }).cos();
    let lift = if excited {
        phase(1100).sin().max(0.).powi(2)
    } else {
        0.
    };
    let bounce = -5. * lift;
    let step = match mood {
        Mood::Hover | Mood::Happy | Mood::Bell | Mood::Up => phase(780).sin(),
        Mood::Open | Mood::Alert => phase(2400).sin() * 0.55,
        _ => 0.,
    };
    let mut frame = Frame {
        pixels: [[0; FRAME_SIZE]; FRAME_SIZE],
        offsets: [(0., 0.); 6],
        runs: [Run::default(); RUN_CAPACITY],
        run_count: 0,
    };
    let body = VIOLET;
    let mut base = Sprite::default();
    base.centered(13, &[6, 5, 5, 5, 6], body);
    frame.layer(
        0,
        &base,
        inward * peek(200),
        bounce - breath * 0.5 - 2. * attention,
        side,
    );
    for (index, x) in [5, 12].into_iter().enumerate() {
        let sign = if index == 0 { -1. } else { 1. };
        let mut leg = Sprite::default();
        leg.pattern(x, 16, &["###"; 3], body);
        leg.line(x, 19, 3, INK);
        let stride = if peeking {
            if sign == inward { lean + attention } else { 0. }
        } else {
            (step * sign).max(0.) + attention
        };
        frame.layer(
            1 + index,
            &leg,
            sign * (lift + stride) - 2. * inward,
            bounce - 2. - 3. * stride,
            side,
        );
    }
    let mut head = Sprite::default();
    let top = 6;
    let pose = match mood {
        Mood::Sleep | Mood::Closed => 6.,
        Mood::Hover => -4.,
        Mood::Open | Mood::Closing => 0.,
        _ => 2.,
    };
    let mut signal = Sprite::default();
    signal.draw_signal(mood, tick, watching);
    head.head(top);
    let mut face = Sprite::default();
    face.eyes(mood, top, tick);
    if side > 0 {
        head.mirror();
        face.mirror();
    }
    let nod = if excited {
        -0.4 * breath
    } else if sleeping {
        -2. * breath
    } else {
        -1.6 * breath
    };
    let head_x = if mood == Mood::Sleep {
        2. * inward
    } else if peeking {
        inward * (2. + 1.4 * lean + 0.15 * breath) + gaze.0 as f32 * 0.002
    } else if sleeping {
        0.
    } else {
        phase(4200).sin() * 1.35 + gaze.0 as f32 * 0.006
    };
    let head_y = pose + bounce + nod - 2. * lean - 2. * attention;
    frame.layer(3, &head, head_x, head_y, side);
    let follow = matches!(mood, Mood::Open | Mood::Hover | Mood::Loading | Mood::Alert)
        || (peeking && mood == Mood::Closed);
    let (dx, dy) = if follow {
        let dx = if peeking {
            inward * (1.5 + peek(0)) + gaze.0 as f32 * 0.012
        } else {
            gaze.0 as f32 * 0.022
        };
        (dx, gaze.1 as f32 * 0.017)
    } else {
        (0., 0.)
    };
    frame.layer(5, &face, head_x + dx, head_y + dy, side);

    let swing = if mood == Mood::Bell {
        2. + 2. * phase(480).sin()
    } else {
        0.
    };
    let rise = if watching {
        -1.
    } else if mood == Mood::Alert {
        -2. * attention
    } else if excited {
        -lift
    } else {
        1. - phase(1100).cos()
    };
    let center = if watching { -2. } else { 0. };
    frame.layer(4, &signal, inward * 16. + center + swing, rise, 0);
    frame
}

#[cfg(target_os = "linux")]
pub fn icon(mood: Mood) -> [[u32; 40]; 40] {
    let image = frame(mood, 0, (0, 0));
    std::array::from_fn(|y| std::array::from_fn(|x| image.pixels[y * 2 + 2][x * 2 + 2] & 0xffffff))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hover_covers_both_resting_and_raised_silhouettes_without_catching_the_corners() {
        for side in [-1, 0, 1] {
            for (x, y) in [(-1, 42), (84, 42), (0, 0), (83, 0), (0, 83), (83, 83)] {
                assert!(!hit_test(x, y, side));
            }
            for (mood, time, gaze) in [
                (Mood::Closed, 0, (0, 0)),
                (Mood::Open, 1050, (100, 100)),
                (Mood::Hover, 1750, (-100, -100)),
                (Mood::Hover, 2100, (100, -100)),
            ] {
                let pose = idle_frame(mood, time, gaze, side, 0);
                for (y, row) in pose.iter().enumerate() {
                    for (x, &pixel) in row.iter().enumerate() {
                        assert!(pixel == 0 || hit_test(x as i32, y as i32, side));
                    }
                }
            }
        }
    }

    #[test]
    fn docked_gaze_and_mask_reflect_across_the_screen_edges() {
        for time in [0, 160, 2100, 2300] {
            let left = idle_frame(Mood::Open, time, (100, -100), -1, 0);
            let right = idle_frame(Mood::Open, time, (-100, -100), 1, 0);
            for (a, b) in left.iter().zip(right.iter()) {
                assert!(
                    a.iter()
                        .zip(b.iter().rev())
                        .all(|(a, b)| a & 0xffffff == b & 0xffffff)
                );
            }
            assert!(left.into_runs().chain(right.into_runs()).all(|run| {
                run.x >= 0.
                    && run.x + run.width <= FRAME_SIZE as f32
                    && run.y >= 0.
                    && run.y + BLOCK as f32 <= FRAME_SIZE as f32
            }));
        }
    }

    #[test]
    fn watching_and_triggered_signals_survive_clipping_and_reduced_motion() {
        for side in [-1, 0, 1] {
            let visible = match side {
                -1 => FRAME_SIZE / 2..FRAME_SIZE,
                1 => 0..FRAME_SIZE / 2,
                _ => 0..FRAME_SIZE,
            };
            let count = |alert, color| {
                let image = idle_frame(Mood::Closed, 0, (0, 0), side, alert);
                image
                    .iter()
                    .take(4 * BLOCK)
                    .flat_map(|row| &row[visible.clone()])
                    .filter(|&&pixel| pixel & 0xffffff == color)
                    .count()
            };
            assert_eq!(count(0, MINT), 0);
            assert!(count(1, MINT) > 0);
            assert_eq!(count(1, PEACH), 0);
            assert!(count(2, PEACH) > 0);
        }
    }

    #[test]
    fn moving_joints_keep_the_underlying_surface() {
        let image = frame(Mood::Hover, 160, (100, 100));
        let layers_at = |x: f32, y: f32| {
            image
                .into_runs()
                .filter(|run| {
                    (run.x..run.x + run.width).contains(&x)
                        && (run.y..run.y + BLOCK as f32).contains(&y)
                })
                .map(|run| run.color)
                .collect::<Vec<_>>()
        };
        assert_eq!(layers_at(27., 37.), [VIOLET, INK]);
        assert_eq!(layers_at(40., 59.), [VIOLET, VIOLET]);
        assert_eq!(layers_at(55., 68.), [VIOLET, VIOLET]);
    }
}
