use rmcp::{
    RoleClient, ServiceExt, model::CallToolRequestParams, service::RunningService,
    transport::TokioChildProcess,
};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::{
    env,
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::time::timeout;
pub type Client = RunningService<RoleClient, ()>;
const UNAVAILABLE: &str = "No pude conectar con IOL.";

pub fn server_path() -> PathBuf {
    if option_env!("TORI_PORTABLE").is_some() {
        return env::current_exe()
            .expect("Cannot locate Tori")
            .with_file_name("../Resources/market.mjs");
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("node_modules/@iol/crypto-mcp/dist/index.js")
}

pub fn command(server: &Path) -> tokio::process::Command {
    let mut command = if option_env!("TORI_PORTABLE").is_some() {
        tokio::process::Command::new(server.with_file_name("../MacOS/node"))
    } else {
        tokio::process::Command::new("node")
    };
    command.arg(server).env_clear().env(
        "PATH",
        env::var_os("PATH").unwrap_or_else(|| "/usr/bin:/bin".into()),
    );
    command
}

pub enum Scope {
    Favorites,
    Purchases,
}

impl Scope {
    fn config(&self) -> (&'static str, &'static str, &'static str) {
        match self {
            Self::Favorites => (
                "IOL_MCP_FAVORITES_KEY_FILE",
                "favorites.env",
                "Falta configurar el acceso a favoritos de IOL.",
            ),
            Self::Purchases => (
                "IOL_MCP_PURCHASES_KEY_FILE",
                "purchases.env",
                "Falta el permiso de compras de IOL.",
            ),
        }
    }
}

pub async fn connect(server: &Path, scope: Scope) -> Result<Client, &'static str> {
    let (variable, filename, missing) = scope.config();
    let path = env::var_os(variable)
        .map(PathBuf::from)
        .or_else(|| {
            env::var_os("IOL_MCP_HTTP_KEY_FILE")
                .map(|path| PathBuf::from(path).with_file_name(filename))
        })
        .or_else(|| {
            env::var_os("HOME").map(|path| {
                PathBuf::from(path)
                    .join(".config/iol/crypto-mcp")
                    .join(filename)
            })
        })
        .filter(|file| file.is_absolute() && file.is_file())
        .ok_or(missing)?;
    let mut command = command(server);
    command.env(variable, path);
    let transport = TokioChildProcess::new(command).map_err(|_| UNAVAILABLE)?;
    timeout(Duration::from_secs(10), ().serve(transport))
        .await
        .map_err(|_| UNAVAILABLE)?
        .map_err(|_| UNAVAILABLE)
}

pub async fn request<T: DeserializeOwned>(
    client: &Client,
    name: &'static str,
    args: Value,
    failure: &'static str,
) -> Result<T, &'static str> {
    let params =
        CallToolRequestParams::new(name).with_arguments(args.as_object().ok_or(failure)?.clone());
    let reply = timeout(Duration::from_secs(58), client.call_tool(params))
        .await
        .map_err(|_| failure)?
        .map_err(|_| failure)?;
    if reply.is_error == Some(true) {
        return Err(failure);
    }
    reply.into_typed().map_err(|_| failure)
}
