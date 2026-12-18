use gpui::{Image, ImageFormat, Img, Styled, img};
use std::sync::{Arc, LazyLock};

// GPUI's svg() uses an alpha mask. Share a full-color image per asset across rows and sizes.
macro_rules! instrument_svg {
    ($name:literal) => {{
        static IMAGE: LazyLock<Arc<Image>> = LazyLock::new(|| {
            let bytes = include_bytes!(concat!("../../assets/marks/", $name, ".svg"));
            Arc::new(Image::from_bytes(ImageFormat::Svg, bytes.to_vec()))
        });
        Arc::clone(&IMAGE)
    }};
}

pub(super) fn instrument(symbol: &str) -> Option<Img> {
    let image = match symbol {
        "AAPL" => instrument_svg!("aapl"),
        "AMD" => instrument_svg!("amd"),
        "AMZN" => instrument_svg!("amzn"),
        "BMA" => instrument_svg!("bma"),
        "GGAL" => instrument_svg!("ggal"),
        "GOOG" | "GOOGL" => instrument_svg!("googl"),
        "KO" => instrument_svg!("ko"),
        "MELI" => instrument_svg!("meli"),
        "META" => instrument_svg!("meta"),
        "MSFT" => instrument_svg!("msft"),
        "NFLX" => instrument_svg!("nflx"),
        "NVDA" => instrument_svg!("nvda"),
        "PAM" | "PAMP" => instrument_svg!("pamp"),
        "QQQ" => instrument_svg!("qqq"),
        "SPY" => instrument_svg!("spy"),
        "TSLA" => instrument_svg!("tsla"),
        "VIST" => instrument_svg!("vist"),
        "YPF" | "YPFD" => instrument_svg!("ypfd"),
        _ => return None,
    };
    Some(img(image).size_full())
}
