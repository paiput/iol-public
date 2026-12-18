Autenticación OAuth 2.0 | IOL Docs
Volver al inicioIOL DocsDocumentación
Autenticación OAuth 2.0: obtener y renovar tokens
Flujo completo de autenticación para REST API y WebSocket. Usá las mismas credenciales de tu cuenta IOL.
Flujo de autenticación
El mismo token sirve para REST API y WebSocket. Obtenerlo una vez, usarlo en ambos.
1
REST API
POST /auth/token
2
Token JWT
access_token
3
Usar en
REST + WebSocket
Paso 1: Obtener token
Enviá tus credenciales de IOL (las mismas que usás en la app) para obtener un access_token.
POST/auth/token
PythonJavaScriptcURLC#
auth.py
Copiar
Autenticación
import requests
API_URL = "https://api.iolinversiones.com"
# Autenticación
response = requests.post(f"{API_URL}/auth/token", json={
"grant_type": "password",
"username": "TU_USUARIO", # 👈 Mismo de la app IOL
"password": "TU_PASSWORD"
})
data = response.json()
token = data["data"]["access_token"]
print(f"Token obtenido: {token[:20]}...")
const API_URL = "https://api.iolinversiones.com";
// Autenticación
const response = await fetch(`${API_URL}/auth/token`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
grant_type: "password",
username: "TU_USUARIO", // 👈 Mismo de la app IOL
password: "TU_PASSWORD"
})
});
const { data } = await response.json();
const token = data.access_token;
console.log(`Token obtenido: ${token.slice(0, 20)}...`);
# Requiere jq. El token queda guardado en la variable TOKEN
TOKEN=$(curl -s -X POST https://api.iolinversiones.com/auth/token \
-H "Content-Type: application/json" \
-d '{
"grant_type": "password",
"username": "TU_USUARIO",
"password": "TU_PASSWORD"
}' | jq -r '.data.access_token')
echo "Token obtenido: ${TOKEN:0:20}..."
using System.Net.Http.Json;
using System.Text.Json;
var client = new HttpClient();
var response = await client.PostAsJsonAsync(
"https://api.iolinversiones.com/auth/token",
new {
grant_type = "password",
username = "TU_USUARIO", // 👈 Mismo de la app IOL
password = "TU_PASSWORD"
}
);
var result = await response.Content.ReadFromJsonAsync();
var token = result.GetProperty("data").GetProperty("access_token").GetString();
Console.WriteLine($"Token obtenido: {token[..20]}...");
Respuesta exitosa
JSON
Copiar
{
"meta": {
"timestamp": "2026-10-21T20:59:55.000Z",
"path": "/auth/token",
"method": "POST",
"status_code": 200,
"trace_id": "6bd8b44a-7efd-4dea-801b-42b6f536c314"
},
"data": {
"access_token": "eyJhbGciOiJSUzI1NiIsInR5cCI6ImF0K2p3dCJ9...",
"refresh_token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...",
"expires_in": 900,
"expires_at": "2026-10-21T21:14:55Z",
"token_type": "bearer"
},
"error": null
}
Paso 2: Usar en REST API
Incluí el token en el header Authorization de cada request.
Header de autorización
Copiar
GET /broker/accounts HTTP/1.1
Host: api.iolinversiones.com
Authorization: Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9...
Paso 3: Usar en WebSocket
El mismo token funciona para autenticarte en el WebSocket de market data. Enviá el mensaje de autenticación inmediatamente después de conectar.
Mensaje de autenticación:
JSON
Copiar
{
"action": "auth_token",
"token": "eyJhbGciOiJSUzI1NiIs..."
}
Respuesta exitosa:
JSON
Copiar
{
"type": "Success",
"code": 200,
"msg": "Connected"
}
Ver ejemplo completo de WebSocket
Renovar token (Refresh)
El access_token expira a los 15 minutos. Usá el refresh_tokenpara obtener uno nuevo sin pedir credenciales de nuevo.
Refresh token request
Copiar
POST /auth/token HTTP/1.1
Host: api.iolinversiones.com
Content-Type: application/json
{
"grant_type": "refresh_token",
"refresh_token": "def50200b9c7f8e..."
}
Tiempo de vida de tokens
access_token: 15 minutos
refresh_token: 30 días
Errores comunes
401Credenciales inválidas
Usuario o contraseña incorrectos. Verificá que estés usando las mismas credenciales de tu cuenta IOL.
401Token expirado
El access_token ya no es válido. Usá el refresh_token para obtener uno nuevo, o volvé a autenticar con credenciales.
400grant_type inválido
El campo grant_type debe ser "password" para autenticación inicial o "refresh_token" para renovar.
Buenas prácticas
Guardá el refresh_token de forma segura - No lo expongas en código cliente o logs.
Renová antes de que expire - Implementá lógica para renovar el token antes de los 15 minutos.
Usá variables de entorno - Nunca hardcodees credenciales en el código fuente.
Manejá errores de auth - Capturá 401 y volvé a pedir el token automáticamente cuando sea posible.
Siguientes pasos
Tu primera cotización
Consultar precios con REST
Streaming en tiempo real
Conectar al WebSocket
