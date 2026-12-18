use crate::watcher::{Quote, percentage};
use jiff::{Timestamp, ToSpan};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::{
    cmp::Ordering,
    collections::HashMap,
    env, fs, io,
    os::unix::fs::{OpenOptionsExt, PermissionsExt},
    path::{Path, PathBuf},
};

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;
const RETENTION: i64 = 368 * DAY;
const MAX_ASSETS: usize = 256;
const MAX_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Range {
    #[default]
    Source,
    Day,
    Week,
    Month,
    Year,
}

impl Range {
    pub fn label(self) -> &'static str {
        match self {
            Self::Source => "Fuente",
            Self::Day => "24 h",
            Self::Week => "7 días",
            Self::Month => "30 días",
            Self::Year => "1 año",
        }
    }

    fn baseline(self, at: i64) -> Option<i64> {
        let span = match self {
            Self::Source => return None,
            Self::Day => return at.checked_sub(DAY),
            Self::Week => return at.checked_sub(7 * DAY),
            Self::Month => return at.checked_sub(30 * DAY),
            Self::Year => 1.year(),
        };
        let local = Timestamp::from_second(at)
            .ok()?
            .in_tz("America/Argentina/Buenos_Aires")
            .ok()?;
        Some(local.checked_sub(span).ok()?.timestamp().as_second())
    }
}

#[derive(Serialize, Deserialize)]
struct Sample(i64, #[serde(with = "rust_decimal::serde::str")] Decimal);

#[derive(Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct History(HashMap<String, Vec<Sample>>);

impl History {
    pub fn load() -> Self {
        cache_path("history.json")
            .and_then(|path| Self::read(&path))
            .unwrap_or_default()
    }

    pub fn record(&mut self, quotes: &[Quote]) -> io::Result<()> {
        let now = Timestamp::now().as_second();
        let mut changed = false;
        if self.0.len() >= MAX_ASSETS {
            self.compact(now);
            changed = self.0.len() < MAX_ASSETS;
        }
        for quote in quotes {
            if quote.market == "Cripto"
                && let (Some(price), Some(at)) = (quote.price, quote.sampled_at)
            {
                changed |= self.insert(quote.key(), at.as_second(), price, now);
            }
        }
        if changed {
            self.save(&cache_path("history.json")?)?;
        }
        Ok(())
    }

    pub fn change(&self, quote: &Quote, range: Range) -> Option<(String, Ordering)> {
        if quote.market != "Cripto" {
            return match range {
                Range::Source | Range::Day => quote.change_percent,
                Range::Week => quote.historical.change_percent7d,
                Range::Month => quote.historical.change_percent30d,
                Range::Year => quote.historical.change_percent1y,
            }
            .map(percentage);
        }
        if range == Range::Source || (range == Range::Day && quote.change.is_some()) {
            return quote.change.clone();
        }
        self.relative(
            &quote.key(),
            quote.sampled_at?.as_second(),
            quote.price?,
            range,
        )
        .map(percentage)
    }

    fn relative(&self, key: &str, at: i64, price: Decimal, range: Range) -> Option<Decimal> {
        let target = range.baseline(at)?;
        let samples = self.0.get(key)?;
        let index = samples.partition_point(|sample| sample.0 <= target);
        let Sample(time, previous) = *samples.get(index.checked_sub(1)?)?;
        // A missing baseline must not silently turn a daily change into a weekend return.
        if target.checked_sub(time)? > 2 * spacing(at - target) || previous <= Decimal::ZERO {
            return None;
        }
        price
            .checked_sub(previous)?
            .checked_div(previous)?
            .checked_mul(Decimal::ONE_HUNDRED)
    }

    fn insert(&mut self, key: String, at: i64, price: Decimal, now: i64) -> bool {
        if price <= Decimal::ZERO || at > now + 30 || at < now - RETENTION || key.len() > 256 {
            return false;
        }
        if self.0.len() >= MAX_ASSETS && !self.0.contains_key(&key) {
            return false;
        }
        let samples = self.0.entry(key).or_default();
        if samples
            .last()
            .is_some_and(|last| at - last.0 < spacing(now - at))
        {
            return false;
        }
        samples.push(Sample(at, price));
        true
    }

    fn compact(&mut self, now: i64) {
        self.0.retain(|_, samples| {
            let mut previous = None;
            samples.retain(|sample| {
                if sample.0 < now - RETENTION || sample.0 > now + 30 || sample.1 <= Decimal::ZERO {
                    return false;
                }
                let interval = spacing(now - sample.0);
                if previous.is_some_and(|time| sample.0 - time < interval) {
                    return false;
                }
                previous = Some(sample.0);
                true
            });
            !samples.is_empty()
        });
    }

    fn read(path: &Path) -> io::Result<Self> {
        let mut history: Self = read_cache(path, MAX_BYTES)?;
        if history.0.len() > MAX_ASSETS {
            return Err(io::Error::other("History exceeds asset limit"));
        }
        history.compact(Timestamp::now().as_second());
        Ok(history)
    }

    fn save(&mut self, path: &Path) -> io::Result<()> {
        self.compact(Timestamp::now().as_second());
        let bytes = serde_json::to_vec(self)?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err(io::Error::other("History exceeds cache limit"));
        }
        write_cache(path, &bytes)
    }
}

pub(crate) fn read_cache<T: serde::de::DeserializeOwned>(
    path: &Path,
    max_bytes: u64,
) -> io::Result<T> {
    let file = fs::File::open(path)?;
    let info = file.metadata()?;
    if !info.is_file() || info.len() > max_bytes || info.permissions().mode() & 0o077 != 0 {
        return Err(io::Error::other("Invalid cache file"));
    }
    Ok(serde_json::from_reader(io::BufReader::new(file))?)
}

pub(crate) fn write_cache(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&temporary)?;
    use io::Write;
    let result = file
        .write_all(bytes)
        .and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

// Keep denser observations only while the shorter ranges need them.
fn spacing(age: i64) -> i64 {
    if age < 26 * HOUR {
        HOUR / 2
    } else if age < 8 * DAY {
        HOUR
    } else if age < 33 * DAY {
        4 * HOUR
    } else {
        12 * HOUR
    }
}

pub(crate) fn cache_path(name: &str) -> io::Result<PathBuf> {
    let root = env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".cache")))
        .ok_or_else(|| io::Error::other("Missing cache directory"))?;
    Ok(root.join("iol/desktop-pet").join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn needs_a_baseline_near_and_not_after_the_requested_time() {
        let now = "2028-03-31T14:00:00-03:00"
            .parse::<Timestamp>()
            .unwrap()
            .as_second();
        assert_eq!(Range::Month.baseline(now), Some(now - 30 * DAY));
        assert_eq!(Range::Year.baseline(now), Some(now - 366 * DAY));
        let mut history = History::default();
        for (age, price) in [
            (366 * DAY, 50),
            (30 * DAY, 40),
            (7 * DAY, 125),
            (DAY - 60, 120),
        ] {
            assert!(history.insert("ABC".into(), now - age, Decimal::from(price), now));
        }
        let change = |range| history.relative("ABC", now, Decimal::from(100), range);
        assert_eq!(change(Range::Month), Some(Decimal::from(150)));
        assert_eq!(change(Range::Week), Some(Decimal::from(-20)));
        assert_eq!(change(Range::Year), Some(Decimal::from(100)));
        assert_eq!(change(Range::Day), None);
        assert_eq!(history.relative("XYZ", now, Decimal::ONE, Range::Day), None);
    }

    #[test]
    fn private_cache_survives_restart_and_discards_old_or_repeated_observations() -> io::Result<()>
    {
        let path = env::temp_dir().join(format!("iol-history-{}.json", std::process::id()));
        let now = Timestamp::now().as_second();
        let mut history = History::default();
        for minute in (0..=370 * 1440).rev().step_by(15) {
            history.insert("TEST".into(), now - minute * 60, Decimal::from(80), now);
        }
        history.save(&path)?;
        assert_eq!(fs::metadata(&path)?.permissions().mode() & 0o077, 0);
        let history = History::read(&path)?;
        fs::remove_file(path)?;
        assert!(history.0["TEST"].len() < 1100);
        for range in [Range::Day, Range::Week, Range::Month, Range::Year] {
            assert_eq!(
                history.relative("TEST", now, Decimal::from(100), range),
                Some(Decimal::from(25))
            );
        }
        Ok(())
    }
}
