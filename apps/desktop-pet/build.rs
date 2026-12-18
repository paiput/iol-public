use std::{env, fs, path::PathBuf, process::Command};

fn main() -> std::io::Result<()> {
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        for source in ["macos", "voice", "gestures", "strands", "metal_effect"] {
            let object = out.join(format!("{source}.o"));
            let status = Command::new("xcrun")
                .args([
                    "clang",
                    "-fobjc-arc",
                    "-mmacosx-version-min=14.0",
                    "-Wall",
                    "-Werror",
                    "-c",
                    &format!("src/{source}.m"),
                    "-o",
                ])
                .arg(&object)
                .status()?;
            assert!(
                status.success(),
                "Native integration failed to compile: {source}"
            );
            println!("cargo::rerun-if-changed=src/{source}.m");
            println!("cargo::rustc-link-arg={}", object.display());
        }
        for source in [
            "src/voice.h",
            "src/metal_effect.h",
            "src/prepare-gestures.mjs",
            "src/gestures.js",
            "node_modules/@iol/gesture-purchase/src/modules/purchase/services/gestures.ts",
            "node_modules/@iol/gesture-purchase/src/modules/purchase/services/purchase.ts",
        ] {
            println!("cargo::rerun-if-changed={source}");
        }
        let status = Command::new("node")
            .arg("src/prepare-gestures.mjs")
            .arg(out.join("gestures.js"))
            .status()?;
        assert!(status.success(), "Could not bundle gesture logic");
        for framework in [
            "AppKit",
            "Metal",
            "QuartzCore",
            "Carbon",
            "Speech",
            "AVFoundation",
            "AVFAudio",
            "CoreMedia",
            "CoreVideo",
            "Vision",
            "ImageIO",
            "JavaScriptCore",
            "CoreML",
        ] {
            println!("cargo::rustc-link-lib=framework={framework}");
        }
        return Ok(());
    }
    // X11 desktops may ship the runtime libraries without the linker aliases.
    for library in ["libxkbcommon", "libxkbcommon-x11"] {
        fs::write(
            out.join(format!("{library}.so")),
            format!("INPUT({library}.so.0)"),
        )?;
    }
    println!("cargo::rustc-link-search=native={}", out.display());
    Ok(())
}
