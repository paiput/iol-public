use crate::book::{Metric, number};
use rust_decimal::Decimal;

#[derive(Debug, PartialEq, Eq)]
pub enum Intent {
    Market,
    Account,
    Alerts,
    Edit,
    Search(String),
    Add(String),
    Remove(String),
    Refresh,
    Pause(bool),
    NewAlert,
    AlertFor(String),
    Alert {
        symbol: String,
        metric: Metric,
        above: bool,
        auto_direction: bool,
        currency: Option<String>,
        amount: String,
    },
    Trade {
        symbol: String,
        buy: bool,
        quantity: String,
    },
    LimitTrade {
        symbol: String,
        buy: bool,
        quantity: Option<Decimal>,
        price: Decimal,
        currency: String,
    },
    Cancel,
    Review,
    Confirm,
}

fn normalize(text: &str) -> String {
    text.to_lowercase()
        .replace('á', "a")
        .replace('é', "e")
        .replace('í', "i")
        .replace('ó', "o")
        .replace(['ú', 'ü'], "u")
        .replace('−', "-")
        .replace("u$s", " usd ")
        .replace("us$", " usd ")
        .replace('$', " $ ")
        .replace('%', " % ")
}

fn tokenize(text: &str) -> Vec<&str> {
    let punctuation = [
        '¿', '?', '¡', '!', '.', ',', ':', ';', '…', '«', '»', '"', '“', '”',
    ];
    text.trim()
        .trim_end_matches(punctuation)
        .split_whitespace()
        .map(|word| {
            if word.bytes().any(|byte| byte.is_ascii_digit()) {
                word
            } else {
                word.trim_matches(punctuation)
            }
        })
        .filter(|word| !word.is_empty())
        .collect()
}

fn command<'a>(mut words: &'a [&'a str]) -> &'a [&'a str] {
    loop {
        words = match words {
            ["hola" | "che" | "hey" | "ok", "tori" | "tory", rest @ ..]
            | ["tori" | "tory", rest @ ..]
            | ["por", "favor", rest @ ..]
            | [rest @ .., "por", "favor"]
            | [rest @ .., "tori" | "tory"] => rest,
            _ => return words,
        };
    }
}

enum Confirmation {
    Current,
    Simulation,
    Alert,
}

fn confirmation(words: &[&str]) -> Option<Confirmation> {
    match words {
        ["confirmar" | "confirma" | "confirmo"] => Some(Confirmation::Current),
        ["confirmar" | "confirma" | "confirmo", "simulacion"]
        | ["confirmar" | "confirma" | "confirmo", "la", "simulacion"] => {
            Some(Confirmation::Simulation)
        }
        ["guardar" | "guarda" | "guardala"]
        | [
            "guardar" | "guarda" | "confirmar" | "confirma" | "confirmo",
            "alerta",
        ]
        | [
            "guardar" | "guarda" | "confirmar" | "confirma" | "confirmo",
            "la",
            "alerta",
        ] => Some(Confirmation::Alert),
        _ => None,
    }
}

// A request to save an alert must never authorize a pending simulation.
pub fn confirmation_matches(text: &str, is_alert: bool) -> bool {
    match confirmation(command(&tokenize(&normalize(text)))) {
        Some(Confirmation::Current) => true,
        Some(Confirmation::Alert) => is_alert,
        Some(Confirmation::Simulation) => !is_alert,
        None => false,
    }
}

pub fn requests_simulation(text: &str) -> bool {
    let text = normalize(text);
    let words = tokenize(&text);
    matches!(command(&words), ["simula" | "simular", ..])
}

pub fn parse(text: &str) -> Option<Intent> {
    let clean = normalize(text);
    let words = tokenize(&clean);
    let words = command(&words);
    if confirmation(words).is_some() {
        return Some(Intent::Confirm);
    }
    if let Some(request) = alert_request(words) {
        return if request.is_empty() {
            Some(Intent::NewAlert)
        } else {
            alert(request).or_else(|| match request {
                ["para" | "de" | "del" | "sobre" | "en", name @ ..] => {
                    dictated_instrument(name).map(Intent::AlertFor)
                }
                _ => None,
            })
        };
    }
    if let Some(order) = limit_trade(words) {
        return Some(order);
    }
    let page = match words {
        [
            "ver" | "mostra" | "mostrar" | "mostrame" | "abri",
            rest @ ..,
        ] => rest,
        _ => words,
    };
    match page {
        ["mercado" | "mercados" | "cotizaciones"] | ["mi" | "la", "lista"] => {
            return Some(Intent::Market);
        }
        ["cuenta" | "movimientos" | "operaciones" | "cartera"]
        | ["mi" | "la", "cuenta" | "cartera"] => {
            return Some(Intent::Account);
        }
        ["alertas" | "avisos"] | ["mis", "alertas"] => return Some(Intent::Alerts),
        _ => {}
    }
    match words {
        ["editar" | "edita", "lista"] | ["edita" | "editar", "mi" | "la", "lista"] => {
            Some(Intent::Edit)
        }
        ["actualiza" | "actualizar" | "refresca" | "refrescar"] => Some(Intent::Refresh),
        ["pausa" | "pausar" | "dormi"] => Some(Intent::Pause(true)),
        ["reanuda" | "reanudar" | "desperta"] => Some(Intent::Pause(false)),
        ["cancelar" | "cancela" | "atras"] => Some(Intent::Cancel),
        ["revisar" | "revisa"] | ["revisar" | "revisa", "simulacion"] => Some(Intent::Review),
        [
            "ver" | "mostra" | "mostrar" | "mostrame" | "busca" | "buscar" | "cotizacion",
            rest @ ..,
        ] => {
            let name = match rest {
                ["el", "precio", "de", name @ ..] | ["precio", "de", name @ ..] => name,
                _ => rest,
            };
            Some(Intent::Search(asset(name)?))
        }
        ["agrega" | "agregar" | "suma" | "añadi", rest @ ..] => Some(Intent::Add(asset(rest)?)),
        ["saca" | "quita" | "elimina" | "borra", rest @ ..] => Some(Intent::Remove(asset(rest)?)),
        ["simula" | "simular", rest @ ..] => trade(rest),
        ["compra" | "comprar" | "vende" | "vender", ..] => trade(words),
        _ => None,
    }
}

fn alert_request<'a>(words: &'a [&'a str]) -> Option<&'a [&'a str]> {
    let words = match words {
        ["si" | "cuando", .., "avisame" | "alertame" | "notificame"] => {
            return Some(&words[..words.len() - 1]);
        }
        ["me", "podes" | "podrias", rest @ ..]
        | ["podes" | "podrias" | "quiero" | "necesito", rest @ ..] => rest,
        _ => words,
    };
    let words = match words {
        [
            "avisame" | "avisarme" | "avisar" | "alertame" | "notificame",
            rest @ ..,
        ]
        | ["avisa", "me", rest @ ..]
        | ["me", "avisas" | "alertas" | "notificas", rest @ ..]
        | ["que", "me", "avises" | "alertes" | "notifiques", rest @ ..]
            if !rest.is_empty() =>
        {
            return Some(rest);
        }
        [
            "crea" | "crear" | "creame" | "crearme" | "pone" | "poneme" | "poner" | "arma"
            | "armame" | "armar" | "ponerme" | "haceme" | "mandame" | "configura" | "configurar"
            | "agrega" | "agregar" | "activa",
            rest @ ..,
        ] => rest,
        _ => words,
    };
    match words {
        ["alerta", rest @ ..]
        | ["una" | "nueva", "alerta", rest @ ..]
        | ["un", "aviso", rest @ ..]
        | ["una", "nueva", "alerta", rest @ ..] => Some(rest),
        _ => None,
    }
}

fn asset(words: &[&str]) -> Option<String> {
    let words = match words {
        [asset @ .., "a" | "de", "mi" | "la", "lista"] => asset,
        _ => words,
    };
    let words = match words {
        ["accion" | "acciones" | "unidades", "de", rest @ ..] | ["de", rest @ ..] => rest,
        _ => words,
    };
    if words.len() > 1
        && words
            .iter()
            .all(|word| word.len() == 1 && word.as_bytes()[0].is_ascii_alphabetic())
    {
        return Some(words.concat().to_ascii_uppercase());
    }
    if words.is_empty()
        || words.iter().any(|word| {
            matches!(
                *word,
                "o" | "y" | "no" | "ni" | "menos" | "mas" | "coma" | "mil" | "millon" | "millones"
            ) || !word.chars().any(char::is_alphabetic)
                || small_number(word).is_some()
        })
    {
        return None;
    }
    Some(crate::catalog::spoken_symbol(&words.join(" ")))
}

fn trade(words: &[&str]) -> Option<Intent> {
    let (buy, rest) = match words {
        ["compra" | "comprar", rest @ ..] => (true, rest),
        ["venta" | "vende" | "vender", rest @ ..] => (false, rest),
        _ => return None,
    };
    let rest = rest.strip_prefix(&["de"]).unwrap_or(rest);
    for split in (1..rest.len()).rev() {
        let Some(quantity) = amount(&rest[..split]) else {
            continue;
        };
        let value = number(&quantity)?;
        if value.is_zero() || value.is_sign_negative() {
            return None;
        }
        return Some(Intent::Trade {
            symbol: single_instrument(&rest[split..])?,
            buy,
            quantity,
        });
    }
    None
}

fn limit_request<'a>(words: &'a [&'a str]) -> Option<(bool, &'a [&'a str])> {
    let words = match words {
        ["me", "podes" | "podrias", rest @ ..]
        | ["podes" | "podrias" | "quiero" | "necesito", rest @ ..] => rest,
        _ => words,
    };
    let words = match words {
        [
            "simula" | "simular" | "crea" | "crear" | "creame" | "crearme" | "pone" | "poneme"
            | "poner" | "ponerme" | "arma" | "armame" | "armar" | "armarme" | "hace" | "haceme"
            | "carga" | "cargame" | "cargar" | "genera" | "generame" | "generar",
            rest @ ..,
        ] => rest,
        _ => words,
    };
    let words = words.strip_prefix(&["una"]).unwrap_or(words);
    let words = match words {
        ["orden", "limite" | "limitada", "de" | "para", rest @ ..]
        | ["orden", "de" | "para", rest @ ..] => rest,
        _ => words,
    };
    let (buy, rest) = match words {
        ["compra" | "comprar" | "comprame", rest @ ..] => (true, rest),
        ["venta" | "vende" | "vender" | "vendeme", rest @ ..] => (false, rest),
        _ => return None,
    };
    let rest = match rest {
        ["limite" | "limitada", rest @ ..] => rest,
        _ => rest,
    };
    let rest = match rest {
        ["en" | "de" | "por" | "para", rest @ ..] => rest,
        _ => rest,
    };
    Some((buy, rest))
}

fn limit_price(words: &[&str]) -> Option<(Decimal, &'static str)> {
    let target = match words {
        ["a" | "con", "un", "precio" | "limite", rest @ ..]
        | ["a" | "con", "precio" | "limite", rest @ ..]
        | ["precio" | "limite", rest @ ..] => {
            let rest = rest.strip_prefix(&["limite"]).unwrap_or(rest);
            match rest {
                ["de" | "en" | "a", rest @ ..] => rest,
                _ => rest,
            }
        }
        ["a" | "en", rest @ ..] => rest,
        _ => return None,
    };
    let target = target.strip_prefix(&["los"]).unwrap_or(target);
    let target = match target {
        [rest @ .., "por", "unidad" | "accion"] | [rest @ .., "cada", "uno" | "una"] => rest,
        _ => target,
    };
    let (target, currency) = price_unit(target);
    let currency = currency?;
    let price = limit_amount(target)?;
    (price > Decimal::ZERO).then_some((price, currency))
}

fn limit_amount(words: &[&str]) -> Option<Decimal> {
    if let Some(index) = words.iter().position(|word| *word == "coma")
        && words[..index].contains(&"mil")
    {
        let whole = dictated_amount(&words[..index])?;
        let decimal = [&[whole.as_str()], &words[index..]].concat();
        return number(&dictated_amount(&decimal)?);
    }
    number(&dictated_amount(words)?)
}

fn limit_trade(words: &[&str]) -> Option<Intent> {
    let (buy, rest) = limit_request(words)?;
    // An "a" can also be part of a spelled ticker. Require a complete price after it.
    let (subject, price, currency) = (1..rest.len()).find_map(|index| {
        let (subject, target) = rest.split_at(index);
        let (price, currency) = limit_price(target)?;
        Some((subject, price, currency))
    })?;
    let (quantity, instrument) = (1..subject.len())
        .rev()
        .find_map(|index| {
            let (amount, instrument) = subject.split_at(index);
            let quantity = limit_amount(amount)?;
            Some((Some(quantity), instrument))
        })
        .unwrap_or((None, subject));
    if quantity.is_some_and(|value| value <= Decimal::ZERO) || spoken_group(instrument).is_some() {
        return None;
    }
    let symbol = dictated_instrument(instrument)?;
    if currency_code(&symbol.to_ascii_lowercase()).is_some() {
        return None;
    }
    Some(Intent::LimitTrade {
        symbol,
        buy,
        quantity,
        price,
        currency: currency.into(),
    })
}

fn single_instrument(words: &[&str]) -> Option<String> {
    let symbol = asset(words)?;
    if symbol.contains([' ', '/', ','])
        || matches!(symbol.as_str(), "SI" | "CUANDO" | "PARA" | "DE")
    {
        return None;
    }
    Some(symbol)
}

// Only alerts and limit simulations accept these dictation repairs.
fn spelled_ticker(words: &[&str]) -> Option<String> {
    let mut ticker = String::new();
    let mut parts = words
        .iter()
        .flat_map(|word| word.split(['.', '-']))
        .peekable();
    while let Some(part) = parts.next() {
        let letter = match part {
            "i" if parts.next_if_eq(&"griega").is_some() => 'Y',
            "doble" if parts.next_if_eq(&"ve").is_some() => 'W',
            "be" => 'B',
            "ce" => 'C',
            "de" => 'D',
            "efe" => 'F',
            "ge" => 'G',
            "hache" => 'H',
            "jota" => 'J',
            "ka" => 'K',
            "ele" => 'L',
            "eme" => 'M',
            "ene" => 'N',
            "pe" => 'P',
            "cu" => 'Q',
            "erre" => 'R',
            "ese" => 'S',
            "te" => 'T',
            "uve" | "ve" => 'V',
            "equis" => 'X',
            "ye" | "igriega" => 'Y',
            "zeta" => 'Z',
            _ if part.len() == 1 && part.as_bytes()[0].is_ascii_alphabetic() => {
                part.as_bytes()[0].to_ascii_uppercase() as char
            }
            _ => return None,
        };
        ticker.push(letter);
    }
    (ticker.len() >= 2).then_some(ticker)
}

fn dictated_instrument(words: &[&str]) -> Option<String> {
    let words = match words {
        ["para" | "de" | "en", "el" | "la" | "las", rest @ ..]
        | [
            "para" | "de" | "del" | "en" | "el" | "la" | "las",
            rest @ ..,
        ] => rest,
        _ => words,
    };
    let words = match words {
        [
            "accion" | "acciones" | "etf" | "e.t.f" | "cedear" | "cripto" | "criptomoneda",
            rest @ ..,
        ]
        | ["e", "te" | "t", "efe" | "f", rest @ ..] => rest.strip_prefix(&["de"]).unwrap_or(rest),
        _ => words,
    };
    // In long spellings a conjunction can separate two different symbols.
    if words.len() > 5
        && words[2..words.len() - 2]
            .iter()
            .any(|word| matches!(*word, "o" | "y"))
    {
        return None;
    }
    match words {
        ["espai" | "spai"]
        | ["es", "pai"]
        | ["es", "pi", "uai" | "why"]
        | ["sp" | "s.p", "y" | "ye"] => Some("SPY".into()),
        ["en" | "sobre" | "del" | "el" | "la" | "las" | "precio" | "cotizacion"] => None,
        _ => spelled_ticker(words).or_else(|| single_instrument(words)),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Direction {
    Above,
    Below,
    Reach,
}

fn comparison(words: &[&str]) -> Option<(usize, Direction)> {
    for (index, word) in words.iter().enumerate() {
        let direction = match *word {
            "suba" | "sube" | "suban" | "suben" | "supere" | "supera" | "superen" | "superan"
            | "mayor" | "encima" | "arriba" | "gane" | "gana" | "pase" | "pasa" | "sobrepase"
            | "sobrepasa" | "rompa" | "rompe" | "exceda" | "excede" => Direction::Above,
            "baje" | "baja" | "bajen" | "bajan" | "caiga" | "cae" | "caigan" | "caen" | "menor"
            | "debajo" | "abajo" | "pierda" | "pierde" => Direction::Below,
            "mas" | "menos" if matches!(words.get(index + 1), Some(&"de" | &"que")) => {
                if *word == "mas" {
                    Direction::Above
                } else {
                    Direction::Below
                }
            }
            "llegue" | "llega" | "lleguen" | "llegan" | "toque" | "toca" | "alcance"
            | "alcanza" | "valga" | "vale" | "cotice" | "cotiza" | "cueste" | "cuesta"
            | "cruce" | "cruza" => {
                if matches!(
                    &words[index + 1..],
                    ["por", "arriba" | "encima" | "debajo" | "abajo", ..]
                        | ["mas" | "menos", "de" | "que", ..]
                ) {
                    continue;
                }
                Direction::Reach
            }
            _ => continue,
        };
        return Some((index, direction));
    }
    // Look for shorthand last so the A in a spelled-out ticker is not a verb.
    let shorthand = match words {
        [rest @ .., "en", unit] if currency_code(unit).is_some() => rest,
        _ => words,
    };
    let index = shorthand
        .iter()
        .rposition(|word| matches!(*word, "a" | "en"))?;
    Some((index, Direction::Reach))
}

fn alert_subject(words: &[&str], percent: bool) -> Option<(Metric, String)> {
    let words = match words {
        ["para", "cuando" | "si", rest @ ..] => rest,
        [
            "cuando" | "si" | "de" | "del" | "para" | "sobre" | "en",
            rest @ ..,
        ] => rest,
        _ => words,
    };
    let words = match words {
        ["mi" | "el" | "la" | "las", rest @ ..] => rest,
        _ => words,
    };
    let words = match words {
        [rest @ .., "esta" | "este" | "cotiza" | "cotice", "por"]
        | [
            rest @ ..,
            "sea" | "es" | "por" | "esta" | "este" | "cotiza" | "cotice" | "cueste" | "cuesta"
            | "valga" | "vale",
        ] => rest,
        _ => words,
    };
    let words = match words {
        [rest @ .., "cuando" | "si"] => rest,
        _ => words,
    };
    let (metric, name) = match words {
        ["cartera" | "portafolio"] | ["rendimiento", "de", "mi" | "la", "cartera"] => {
            return Some((Metric::Portfolio, String::new()));
        }
        ["precio" | "cotizacion", rest @ ..] if !percent => (Metric::Price, rest),
        ["volumen", rest @ ..] if !percent => (Metric::Volume, rest),
        ["precio" | "cotizacion" | "volumen", ..] => return None,
        ["variacion" | "cambio", rest @ ..] => (Metric::Change, rest),
        ["rendimiento" | "retorno", rest @ ..] => (Metric::Return, rest),
        _ if percent => (Metric::Change, words),
        _ => (Metric::Price, words),
    };
    Some((metric, dictated_instrument(name)?))
}

fn currency_code(word: &str) -> Option<&'static str> {
    match word {
        "peso" | "pesos" | "ars" => Some("ARS"),
        "dolar" | "dolares" | "usd" | "u.s.d" | "verdes" => Some("USD"),
        _ => None,
    }
}

fn price_unit<'a>(words: &'a [&'a str]) -> (&'a [&'a str], Option<&'static str>) {
    let words = words.strip_prefix(&["$"]).unwrap_or(words);
    let (rest, currency) = match words {
        [prefix, rest @ ..] if currency_code(prefix).is_some() => {
            return (rest, currency_code(prefix));
        }
        [rest @ .., "pesos", "argentinos"] | [rest @ .., "a", "r", "s"] => (rest, "ARS"),
        [rest @ .., "dolares", "estadounidenses" | "americanos"] | [rest @ .., "u", "s", "d"] => {
            (rest, "USD")
        }
        [rest @ .., suffix] => match currency_code(suffix) {
            Some(code) => (rest, code),
            None => return (words, None),
        },
        [] => return (words, None),
    };
    let rest = match rest {
        [rest @ .., "de" | "en"] => rest,
        _ => rest,
    };
    (rest, Some(currency))
}

fn spoken_group(words: &[&str]) -> Option<u16> {
    let (first, rest) = words.split_first()?;
    let hundreds = match *first {
        "ciento" if !rest.is_empty() => 100,
        "doscientos" => 200,
        "trescientos" => 300,
        "cuatrocientos" => 400,
        "quinientos" => 500,
        "seiscientos" => 600,
        "setecientos" => 700,
        "ochocientos" => 800,
        "novecientos" => 900,
        _ => {
            let value = digits(words)?.parse::<u16>().ok()?;
            return (1..=999).contains(&value).then_some(value);
        }
    };
    if rest.is_empty() {
        return Some(hundreds);
    }
    let units = digits(rest)?.parse::<u16>().ok()?;
    (1..100).contains(&units).then_some(hundreds + units)
}

fn dictated_amount(words: &[&str]) -> Option<String> {
    if let [whole @ .., scale @ ("millon" | "millones")] = words
        && let Some(value) = spoken_group(whole)
    {
        return amount(&[&value.to_string(), scale]);
    }
    if let Some(index) = words.iter().position(|word| *word == "coma") {
        let whole = &words[..index];
        let Some(whole) = spoken_group(whole)
            .map(|value| value.to_string())
            .or_else(|| digits(whole))
        else {
            return amount(words);
        };
        let fraction = &words[index + 1..];
        if let Some(digits) = digits(fraction) {
            return amount(&[&whole, "coma", &digits]);
        }
        return amount(&[&[whole.as_str(), "coma"], fraction].concat());
    }
    if let Some(index) = words.iter().position(|word| *word == "mil") {
        let thousands = if index == 0 {
            Some(1)
        } else {
            spoken_group(&words[..index])
        };
        if let Some(thousands) = thousands {
            let units = match &words[index + 1..] {
                [] => 0,
                rest => spoken_group(rest)?,
            };
            return Some((u32::from(thousands) * 1000 + u32::from(units)).to_string());
        }
    }
    // Whisper can separate groups with spaces or repeated commas. A single comma stays decimal.
    match words {
        [raw] if raw.contains(',') => {
            let raw = raw.strip_suffix(',').unwrap_or(raw);
            if raw.matches(',').count() > 1 && !raw.contains('.') {
                return amount(&[&raw.replace(',', ".")]);
            }
            amount(&[raw])
        }
        [first, _, ..]
            if first.bytes().all(|byte| byte.is_ascii_digit())
                && words[1..].iter().all(|group| {
                    group.len() == 3 && group.bytes().all(|byte| byte.is_ascii_digit())
                }) =>
        {
            amount(&[&words.join(".")])
        }
        _ => amount(words).or_else(|| spoken_group(words).map(|value| value.to_string())),
    }
}

fn alert(words: &[&str]) -> Option<Intent> {
    let (index, direction) = comparison(words)?;
    let target = &words[index + 1..];
    let (target, percent) = match target {
        [rest @ .., "%"] | [rest @ .., "por", "ciento"] => (rest, true),
        _ => (target, false),
    };
    let (metric, symbol) = alert_subject(&words[..index], percent)?;
    let (target, threshold) = match target {
        ["por", "debajo" | "abajo", "de" | "del", rest @ ..] if direction == Direction::Below => {
            (rest, true)
        }
        ["por", "encima" | "arriba", "de" | "del", rest @ ..] if direction == Direction::Above => {
            (rest, true)
        }
        ["de" | "a" | "al" | "del" | "que" | "en", rest @ ..] => (rest, true),
        ["un", rest @ ..] if percent && !rest.is_empty() => (rest, false),
        _ => (target, false),
    };
    let target = match target {
        ["los" | "las" | "el", rest @ ..] => rest,
        _ => target,
    };
    let (target, currency) = if metric == Metric::Price {
        price_unit(target)
    } else {
        (target, None)
    };
    let mut amount = dictated_amount(target)?;
    let value = number(&amount)?;
    if matches!(metric, Metric::Price | Metric::Volume)
        && (value.is_zero() || value.is_sign_negative())
    {
        return None;
    }
    // “Baje un 5 %” describes a loss, while “baje de 5 %” sets a positive threshold.
    let loss = matches!(
        words[index],
        "baje"
            | "baja"
            | "bajen"
            | "bajan"
            | "caiga"
            | "cae"
            | "caigan"
            | "caen"
            | "pierda"
            | "pierde"
    );
    if percent && !threshold && loss && !value.is_sign_negative() && !value.is_zero() {
        amount.insert(0, '-');
    }
    Some(Intent::Alert {
        symbol,
        metric,
        above: direction != Direction::Below,
        auto_direction: direction == Direction::Reach,
        currency: currency.map(str::to_owned),
        amount,
    })
}

fn small_number(word: &str) -> Option<u8> {
    let names = [
        "cero",
        "uno",
        "dos",
        "tres",
        "cuatro",
        "cinco",
        "seis",
        "siete",
        "ocho",
        "nueve",
        "diez",
        "once",
        "doce",
        "trece",
        "catorce",
        "quince",
        "dieciseis",
        "diecisiete",
        "dieciocho",
        "diecinueve",
        "veinte",
        "veintiuno",
        "veintidos",
        "veintitres",
        "veinticuatro",
        "veinticinco",
        "veintiseis",
        "veintisiete",
        "veintiocho",
        "veintinueve",
    ];
    match word {
        "un" | "una" => Some(1),
        "treinta" => Some(30),
        "cuarenta" => Some(40),
        "cincuenta" => Some(50),
        "sesenta" => Some(60),
        "setenta" => Some(70),
        "ochenta" => Some(80),
        "noventa" => Some(90),
        "cien" => Some(100),
        _ => names
            .iter()
            .position(|name| *name == word)
            .and_then(|index| index.try_into().ok()),
    }
}

fn digits(words: &[&str]) -> Option<String> {
    match words {
        [raw] if raw.as_bytes().iter().any(u8::is_ascii_digit) => Some((*raw).into()),
        [word] => Some(small_number(word)?.to_string()),
        [tens, "y", units] => {
            let tens = small_number(tens)?;
            let units = small_number(units)?;
            if !(30..=90).contains(&tens) || !tens.is_multiple_of(10) || !(1..=9).contains(&units) {
                return None;
            }
            Some((tens + units).to_string())
        }
        _ => None,
    }
}

fn amount(words: &[&str]) -> Option<String> {
    let (negative, words) = match words {
        ["menos", rest @ ..] => (true, rest),
        _ => (false, words),
    };
    let (words, multiplier) = match words {
        ["mil"] => return Some(if negative { "-1000" } else { "1000" }.into()),
        [rest @ .., "mil"] => (rest, "1000"),
        [rest @ .., "millon" | "millones"] => (rest, "1000000"),
        _ => (words, "1"),
    };
    let raw = if let Some(index) = words.iter().position(|word| *word == "coma") {
        let whole = digits(&words[..index])?;
        let fraction: String = words[index + 1..]
            .iter()
            .map(|digit| digits(&[digit]))
            .collect::<Option<_>>()?;
        if fraction.is_empty() {
            return None;
        }
        format!("{whole},{fraction}")
    } else {
        digits(words)?
    };
    if raw.ends_with(',') || (negative && raw.starts_with(['-', '+'])) {
        return None;
    }
    let value = number(&raw)?.checked_mul(number(multiplier)?)?;
    let signed = if negative { -value } else { value };
    Some(signed.normalize().to_string().replace('.', ","))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_explicit_simulation_cannot_become_a_live_order() {
        assert!(requests_simulation("Tori, simulá comprar dos ETH"));
        assert!(!requests_simulation("Comprar dos GGAL"));
    }

    #[test]
    fn recognizes_limit_prices_without_inventing_a_quantity() {
        for request in [
            "Creame una orden de compra en BTC a 50 mil dolares.",
            "Tori, poneme una orden de compra de bit coin a los cincuenta mil dólares.",
            "¿Me podés crear una orden límite de compra para B. T. C. a USD 50.000?",
            "Armame una compra de be te ce con un precio límite de 50 000 dólares estadounidenses.",
            "Quiero comprar bitcoin a U$S50.000",
            "Simulá comprar B T C con límite en cincuenta mil U S D, por favor.",
        ] {
            assert_eq!(
                parse(request),
                Some(Intent::LimitTrade {
                    symbol: "BTC".into(),
                    buy: true,
                    quantity: None,
                    price: Decimal::from(50_000),
                    currency: "USD".into(),
                }),
                "{request}"
            );
            assert!(!confirmation_matches(request, false));
        }
    }

    #[test]
    fn distinguishes_limit_quantity_from_unit_price_and_side() {
        for (request, symbol, buy, quantity, price, currency) in [
            (
                "Creá una orden de compra por 0,005 BTC a 90 millones de pesos argentinos",
                "BTC",
                true,
                Some(Decimal::new(5, 3)),
                Decimal::from(90_000_000),
                "ARS",
            ),
            (
                "Simulá vender cero coma cero cinco Ethereum a US$ 3.500,75 por unidad",
                "ETH",
                false,
                Some(Decimal::new(5, 2)),
                Decimal::new(350075, 2),
                "USD",
            ),
            (
                "Comprá dos acciones de A A pe ele a un precio de doscientos diez dólares",
                "AAPL",
                true,
                Some(Decimal::TWO),
                Decimal::from(210),
                "USD",
            ),
            (
                "Orden de venta limitada de GGAL a $7.250,50 ARS",
                "GGAL",
                false,
                None,
                Decimal::new(725050, 2),
                "ARS",
            ),
            (
                "Vendeme tres acciones de Galicia a siete mil doscientos cincuenta coma cincuenta pesos cada una",
                "GGAL",
                false,
                Some(Decimal::from(3)),
                Decimal::new(725050, 2),
                "ARS",
            ),
        ] {
            assert_eq!(
                parse(request),
                Some(Intent::LimitTrade {
                    symbol: symbol.into(),
                    buy,
                    quantity,
                    price,
                    currency: currency.into(),
                }),
                "{request}"
            );
        }
        assert_eq!(
            parse("Comprá dos BTC"),
            Some(Intent::Trade {
                symbol: "BTC".into(),
                buy: true,
                quantity: "2".into(),
            })
        );
    }

    #[test]
    fn rejects_incomplete_or_ambiguous_limit_orders() {
        for request in [
            "Creame una orden de compra en BTC a 50 mil",
            "Comprá 2 BTC a $50.000",
            "Vendé BTC a USD 50 mil pesos",
            "Comprá 2 BTC a 50 mil euros",
            "Comprá BTC a cero dólares",
            "Comprá menos dos BTC a 50 mil dólares",
            "Comprá 0 BTC a 50 mil dólares",
            "Comprá BTC a -50.000 USD",
            "Comprá dos o tres BTC a 50 mil dólares",
            "Comprá BTC o ETH a 50 mil dólares",
            "Comprá BTC a 50 mil o 60 mil dólares",
            "Creame una orden de venta a 50 mil dólares",
            "Comprá 50 mil dólares a 1200 pesos",
            "Comprá dos mil quinientos a 50 dólares",
            "No compres BTC a 50 mil dólares",
            "Comprá BTC a 50 mil dólares y confirmá",
        ] {
            assert_eq!(parse(request), None, "{request}");
        }
    }

    #[test]
    fn accepts_argentine_aliases_and_preserves_unknown_names() {
        assert_eq!(parse("¡Agregá ETH!"), Some(Intent::Add("ETH".into())));
        assert_eq!(parse("Ver mi lista"), Some(Intent::Market));
        assert_eq!(
            parse("Agregá B T C a mi lista"),
            Some(Intent::Add("BTC".into()))
        );
        assert_eq!(parse("Ver Apple."), Some(Intent::Search("AAPL".into())));
        assert_eq!(
            parse("Sacá Banco Patagonia"),
            Some(Intent::Remove("BANCO PATAGONIA".into()))
        );
        assert_eq!(
            parse("Simulá comprar dos NVIDIA"),
            Some(Intent::Trade {
                symbol: "NVDA".into(),
                buy: true,
                quantity: "2".into()
            })
        );
        assert_eq!(
            parse("Simulá vender cero coma cero cinco bitcoin"),
            Some(Intent::Trade {
                symbol: "BTC".into(),
                buy: false,
                quantity: "0,05".into()
            })
        );
    }

    #[test]
    fn keeps_spelled_symbols_and_index_names_distinct() {
        for name in ["S P Y", "S-P-Y", "ese pe ye", "ese pe y", "espái", "es pai"] {
            let request = format!("Avisame si el ETF {name} toca los 700 dólares");
            assert_eq!(
                parse(&request),
                parse("Avisame si SPY toca los 700 dólares"),
                "{request}"
            );
            assert!(!confirmation_matches(&request, false));
        }
        for name in ["SP500", "SP 500", "S&P 500", "S&P500", "ese pe quinientos"] {
            let request = format!("Avisame si el {name} supera los 7000");
            assert!(
                !matches!(parse(&request), Some(Intent::Alert { symbol, .. }) if symbol == "SPY"),
                "{request}"
            );
        }
    }

    #[test]
    fn resolves_dictated_prices_without_guessing_currency_or_direction() {
        for (words, symbol, amount, currency, direction) in [
            (
                "Avisame si el SPY llega a 700 dólares",
                "SPY",
                "700",
                Some("USD"),
                Direction::Reach,
            ),
            (
                "Poneme una alerta en SPY a 650",
                "SPY",
                "650",
                None,
                Direction::Reach,
            ),
            (
                "Tori, avisame cuando el ese pe i griega supere los seiscientos cincuenta dólares",
                "SPY",
                "650",
                Some("USD"),
                Direction::Above,
            ),
            (
                "Avisame si bitcoin pasa los 100 mil dólares",
                "BTC",
                "100000",
                Some("USD"),
                Direction::Above,
            ),
            (
                "Si Apple baja de 200 dólares, avisame.",
                "AAPL",
                "200",
                Some("USD"),
                Direction::Below,
            ),
            (
                "¿Me avisás si el ETF S.P.Y. cotiza por debajo de los 650,25 dólares?",
                "SPY",
                "650,25",
                Some("USD"),
                Direction::Below,
            ),
            (
                "Cuando la acción de A A pe ele valga más de 210, avisame",
                "AAPL",
                "210",
                None,
                Direction::Above,
            ),
            (
                "Avisame si el precio del cedear de Mercado Libre está en $25.500 pesos",
                "MELI",
                "25500",
                Some("ARS"),
                Direction::Reach,
            ),
            (
                "Mandame una alerta cuando la cripto e te hache cruce los 3.500 dólares",
                "ETH",
                "3500",
                Some("USD"),
                Direction::Reach,
            ),
            (
                "Alerta SPY a seiscientos cincuenta coma setenta y cinco en dólares",
                "SPY",
                "650,75",
                Some("USD"),
                Direction::Reach,
            ),
            (
                "Avisame si bit coin supera ciento veinte millones de pesos",
                "BTC",
                "120000000",
                Some("ARS"),
                Direction::Above,
            ),
            (
                "Tori, armame una alerta para cuando el precio del bitcoin llegue a ciento veinte mil dólares",
                "BTC",
                "120000",
                Some("USD"),
                Direction::Reach,
            ),
            (
                "Avisame cuando Ripio Coin esté por arriba de tres mil quinientos veinte pesos",
                "RPC",
                "3520",
                Some("ARS"),
                Direction::Above,
            ),
            (
                "Tori, creame una alerta para bitcoin cuando llegue a 90 millones de pesos",
                "BTC",
                "90000000",
                Some("ARS"),
                Direction::Reach,
            ),
            (
                "Creá una alerta si ETH supera los 3.000 dólares.",
                "ETH",
                "3000",
                Some("USD"),
                Direction::Above,
            ),
            (
                "Avisame cuando BTC llegue a 50 mil USD",
                "BTC",
                "50000",
                Some("USD"),
                Direction::Reach,
            ),
            (
                "Alerta de BTC a 85.000.000",
                "BTC",
                "85000000",
                None,
                Direction::Reach,
            ),
            (
                "¡Che, Tori! ¿Me podés crear una alerta de precio para Bit Coin si toca los $85.000.000?",
                "BTC",
                "85000000",
                None,
                Direction::Reach,
            ),
            (
                "Tory: avisame si el precio de Ethereum está por debajo de los US$ 2.950,75, por favor.",
                "ETH",
                "2950,75",
                Some("USD"),
                Direction::Below,
            ),
            (
                "Poneme una alerta cuando B. T. C. alcance los noventa millones de pesos argentinos.",
                "BTC",
                "90000000",
                Some("ARS"),
                Direction::Reach,
            ),
            (
                "Avisame si Mercado Libre sube a U$S2.500,50",
                "MELI",
                "2500,5",
                Some("USD"),
                Direction::Above,
            ),
            (
                "Alertame si be te ce baja a 85 000 000 ARS",
                "BTC",
                "85000000",
                Some("ARS"),
                Direction::Below,
            ),
            (
                "Avisame cuando bitcoin llegue a 90,000,000 de pesos",
                "BTC",
                "90000000",
                Some("ARS"),
                Direction::Reach,
            ),
            (
                "Creame una alerta de B.T.C. cuando llegue a noventa coma cinco millones de pesos",
                "BTC",
                "90500000",
                Some("ARS"),
                Direction::Reach,
            ),
        ] {
            assert_eq!(
                parse(words),
                Some(Intent::Alert {
                    symbol: symbol.into(),
                    metric: Metric::Price,
                    amount: amount.into(),
                    currency: currency.map(str::to_owned),
                    above: direction != Direction::Below,
                    auto_direction: direction == Direction::Reach,
                }),
                "{words}"
            );
        }
    }

    #[test]
    fn separates_alert_creation_from_saving_and_simulation_confirmation() {
        assert_eq!(
            parse("Creame una alerta para Ethereum."),
            Some(Intent::AlertFor("ETH".into()))
        );
        assert_eq!(
            parse("Poneme una alerta en el ETF ese pe ye"),
            Some(Intent::AlertFor("SPY".into()))
        );
        for request in [
            "Crear una alerta",
            "Tori, creá una alerta.",
            "Nueva alerta",
            "Quiero una alerta",
        ] {
            assert_eq!(parse(request), Some(Intent::NewAlert), "{request}");
        }
        assert_eq!(parse("Mostrame mis alertas"), Some(Intent::Alerts));
        for request in [
            "Guardá la alerta",
            "Tori, guardala",
            "Confirmar alerta",
            "Guardar",
        ] {
            assert_eq!(parse(request), Some(Intent::Confirm), "{request}");
            assert!(confirmation_matches(request, true));
            assert!(!confirmation_matches(request, false));
        }
        let simulation = "Confirmá la simulación";
        assert_eq!(parse(simulation), Some(Intent::Confirm));
        assert!(confirmation_matches(simulation, false));
        assert!(!confirmation_matches(simulation, true));
        assert!(confirmation_matches("Confirmar", true));
        assert!(confirmation_matches("Confirmar", false));
    }

    #[test]
    fn distinguishes_absolute_thresholds_from_percentage_losses() {
        let cases = [
            (
                "Avisame si bitcoin cae un 5%",
                "BTC",
                Metric::Change,
                false,
                "-5",
            ),
            (
                "Avisame cuando bitcoin caiga un dos coma cinco por ciento",
                "BTC",
                Metric::Change,
                false,
                "-2,5",
            ),
            (
                "Avisame cuando bitcoin baje de 85 millones",
                "BTC",
                Metric::Price,
                false,
                "85000000",
            ),
            (
                "Avisame si bitcoin baja de ochenta y cinco millones",
                "BTC",
                Metric::Price,
                false,
                "85000000",
            ),
            (
                "Avisame si el volumen de Tesla supera 1.500,75",
                "TSLA",
                Metric::Volume,
                true,
                "1500,75",
            ),
            (
                "Avisame si mi cartera pierde un 5%",
                "",
                Metric::Portfolio,
                false,
                "-5",
            ),
            (
                "Avisame cuando Apple baje de 5 por ciento",
                "AAPL",
                Metric::Change,
                false,
                "5",
            ),
            (
                "Avisame si el rendimiento de ETH supera el 2,5 %",
                "ETH",
                Metric::Return,
                true,
                "2,5",
            ),
        ];
        for (words, symbol, metric, above, amount) in cases {
            assert_eq!(
                parse(words),
                Some(Intent::Alert {
                    symbol: symbol.into(),
                    metric,
                    above,
                    auto_direction: false,
                    currency: None,
                    amount: amount.into()
                }),
                "{words}"
            );
        }
    }

    #[test]
    fn rejects_ambiguous_or_incomplete_instructions() {
        for words in [
            "Avisame si el ETF pasa los 700",
            "Poneme una alerta en SPY a",
            "Avisame si SPY baja o sube a 700",
            "Avisame si SPY y Apple superan los 700 dólares",
            "Avisame si be te ce o e te hache baja de 100 dólares",
            "Si Apple no baja de 200 dólares avisame",
            "Si Apple baja de 200 dólares avisame y confirmá",
            "Poneme una alerta en SPY a 650 o 700 dólares",
            "Avisame si el SPY llega a USD 650 pesos",
            "comprar Apple",
            "simulá compra de cero ETH",
            "no confirmes",
            "confirmar y comprar",
            "comprá dos o tres BTC",
            "avisame si baja BTC",
            "avisame si ETH sube 1.5%",
            "avisame cuando ETH suba de",
            "comprá 2 ETH y 3 BTC",
            "simulá comprar 2 BTC, confirmá",
            "simulá comprar 2,5.0 ETH",
            "Tori, no guardes la alerta",
            "Tori, confirmá la alerta y comprá dos ETH",
            "confirmá o cancelá",
            "sí",
            "creá una alerta si",
            "creá una alerta para bitcoin cuando llegue a",
            "avisame si BTC no llega a 90 millones",
            "avisame si BTC o ETH sube un 5%",
            "avisame si BTC, ETH supera los 3000",
            "alerta de BTC a 85.00.000",
            "alerta de BTC a 90,00,000",
            "alerta de BTC a 85 00 000",
            "alerta de BTC a 90 millones o 100 millones",
            "alerta de BTC a USD 85.000 pesos",
            "avisame cuando BTC baje por encima de 50 mil",
            "avisame si ETH cae un 5% en pesos",
            "avisame si el volumen de BTC supera 10 dólares",
            "avisame si BTC supera −100 pesos",
            "avisame si BTC supera cero pesos",
            "avisame si BTC llega a tres mil mil",
        ] {
            assert_eq!(parse(words), None, "{words}");
        }
    }
}
