use jiff::{
    Timestamp,
    civil::{Date, Weekday, date},
};

const NEW_YORK: &str = "America/New_York";
const BUENOS_AIRES: &str = "America/Argentina/Buenos_Aires";

// NYSE core equity sessions, 2026–2028. Use published observances rather than
// federal holiday rules (for example, Dec 31, 2027 stays open).
// https://www.nyse.com/trade/hours-calendars
const HOLIDAYS: &[Date] = &[
    date(2026, 1, 1),
    date(2026, 1, 19),
    date(2026, 2, 16),
    date(2026, 4, 3),
    date(2026, 5, 25),
    date(2026, 6, 19),
    date(2026, 7, 3),
    date(2026, 9, 7),
    date(2026, 11, 26),
    date(2026, 12, 25),
    date(2027, 1, 1),
    date(2027, 1, 18),
    date(2027, 2, 15),
    date(2027, 3, 26),
    date(2027, 5, 31),
    date(2027, 6, 18),
    date(2027, 7, 5),
    date(2027, 9, 6),
    date(2027, 11, 25),
    date(2027, 12, 24),
    date(2028, 1, 17),
    date(2028, 2, 21),
    date(2028, 4, 14),
    date(2028, 5, 29),
    date(2028, 6, 19),
    date(2028, 7, 4),
    date(2028, 9, 4),
    date(2028, 11, 23),
    date(2028, 12, 25),
];
const EARLY_CLOSES: &[Date] = &[
    date(2026, 11, 27),
    date(2026, 12, 24),
    date(2027, 11, 26),
    date(2028, 7, 3),
    date(2028, 11, 24),
];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Session {
    pub open: bool,
    pub next: Timestamp,
    pub label: String,
}

pub fn session(now: Timestamp) -> Option<Session> {
    let mut day = now.in_tz(NEW_YORK).ok()?.date();
    while (2026..=2028).contains(&day.year()) {
        let weekend = matches!(day.weekday(), Weekday::Saturday | Weekday::Sunday);
        if !weekend && !HOLIDAYS.contains(&day) {
            let closing_hour = if EARLY_CLOSES.contains(&day) { 13 } else { 16 };
            let close = day
                .at(closing_hour, 0, 0, 0)
                .in_tz(NEW_YORK)
                .ok()?
                .timestamp();
            if now < close {
                let start = day.at(9, 30, 0, 0).in_tz(NEW_YORK).ok()?.timestamp();
                let open = now >= start;
                let next = if open { close } else { start };
                return Some(Session {
                    open,
                    next,
                    label: label(now, open, next)?,
                });
            }
        }
        day = day.tomorrow().ok()?;
    }
    None
}

fn label(now: Timestamp, open: bool, next: Timestamp) -> Option<String> {
    let today = now.in_tz(BUENOS_AIRES).ok()?.date();
    let local = next.in_tz(BUENOS_AIRES).ok()?;
    let action = if open {
        "Cierra"
    } else if local.date() == today {
        "Abre hoy"
    } else if local.date() == today.tomorrow().ok()? {
        "Abre mañana"
    } else {
        match local.weekday() {
            Weekday::Monday => "Abre lun",
            Weekday::Tuesday => "Abre mar",
            Weekday::Wednesday => "Abre mié",
            Weekday::Thursday => "Abre jue",
            Weekday::Friday => "Abre vie",
            Weekday::Saturday | Weekday::Sunday => return None,
        }
    };
    Some(format!("{action} {}", local.strftime("%H:%M")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(now: &str, open: bool, next: &str, label: &str) {
        assert_eq!(
            session(now.parse().unwrap()),
            Some(Session {
                open,
                next: next.parse().unwrap(),
                label: label.into(),
            }),
            "{now}"
        );
    }

    #[test]
    fn session_boundaries_and_daylight_saving_use_exchange_time() {
        check(
            "2026-03-06T14:29:59Z",
            false,
            "2026-03-06T14:30Z",
            "Abre hoy 11:30",
        );
        check(
            "2026-03-06T14:30Z",
            true,
            "2026-03-06T21:00Z",
            "Cierra 18:00",
        );
        check(
            "2026-03-06T21:00Z",
            false,
            "2026-03-09T13:30Z",
            "Abre lun 10:30",
        );
        check(
            "2026-03-09T13:30Z",
            true,
            "2026-03-09T20:00Z",
            "Cierra 17:00",
        );
        check(
            "2026-11-01T17:00Z",
            false,
            "2026-11-02T14:30Z",
            "Abre mañana 11:30",
        );
    }

    #[test]
    fn skips_holidays_and_uses_early_closes_in_both_time_offsets() {
        check(
            "2026-11-26T15:00Z",
            false,
            "2026-11-27T14:30Z",
            "Abre mañana 11:30",
        );
        check(
            "2026-11-27T17:59Z",
            true,
            "2026-11-27T18:00Z",
            "Cierra 15:00",
        );
        check(
            "2028-07-03T17:00Z",
            false,
            "2028-07-05T13:30Z",
            "Abre mié 10:30",
        );
        check(
            "2027-12-31T19:00Z",
            true,
            "2027-12-31T21:00Z",
            "Cierra 18:00",
        );
    }

    #[test]
    fn relative_dates_use_buenos_aires_and_stop_at_the_published_calendar() {
        check(
            "2026-12-14T03:30Z",
            false,
            "2026-12-14T14:30Z",
            "Abre hoy 11:30",
        );
        assert_eq!(session("2025-12-31T22:00Z".parse().unwrap()), None);
        assert_eq!(session("2028-12-29T21:00Z".parse().unwrap()), None);
    }
}
