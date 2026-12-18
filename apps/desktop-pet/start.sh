#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ -z "${VK_DRIVER_FILES:-}" ] && [ -r /usr/share/vulkan/icd.d/nvidia_icd.json ] && [ -e /dev/nvidia0 ]; then
  export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/nvidia_icd.json
fi
if [ -z "${IOL_API_ACCESS_TOKEN:-}${IOL_API_ACCESS_TOKEN_FILE:-}${IOL_MCP_HTTP_KEY_FILE:-}" ]; then
  key_file="${XDG_CONFIG_HOME:-$HOME/.config}/iol/crypto-mcp/http.env"
  if [ -f "$(dirname "$key_file")/pet.env" ]; then
    key_file="$(dirname "$key_file")/pet.env"
  fi
  if [ -f "$key_file" ]; then
    export IOL_MCP_HTTP_KEY_FILE="$key_file"
  fi
fi
exec cargo run
