Tu primera cotización | IOL Docs
Volver al inicioIOL DocsDocumentación
Tutoriales/Primera cotización
3 minutos
Inicial
Tu primera cotización
Autenticación + consulta de precio de GGAL. Código listo para copiar y ejecutar.
Antes de empezar
Cuenta comitente activa en IOL (creá tu cuenta gratis)
Tu usuario y contraseña (los mismos de la app/web de IOL)
Python 3, Node.js 18 o superior, o cURL (con jq para el ejemplo completo)
Si usás Python, instalá la librería una sola vez:
Terminal
Copiar
python3 -m pip install requests
1Obtener el token de acceso
Primero necesitás autenticarte para obtener un access_token. Este token lo usarás en todas las requests siguientes.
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
Vas a recibir un JSON con access_token y refresh_token. El token dura varias horas.
2Consultar cotización de GGAL
Con el token, ya podés consultar cualquier activo. Probemos con GGAL (Grupo Galicia):
PythonJavaScriptcURLC#
quote.py
Copiar
Consultar cotización
import requests
API_URL = "https://api.iolinversiones.com"
TOKEN = "tu_access_token"
headers = {"Authorization": f"Bearer {TOKEN}"}
# Consultar cotización de GGAL
response = requests.get(
f"{API_URL}/broker/market-data/GGAL/quote",
params={"market": "BCBA", "term": "T0"},
headers=headers
)
data = response.json()["data"]
print(f"GGAL: ${data['prices']['current']} ({data['change']['percent']:+.2f}%)")
const API_URL = "https://api.iolinversiones.com";
const TOKEN = "tu_access_token";
// Consultar cotización de GGAL
const response = await fetch(
`${API_URL}/broker/market-data/GGAL/quote?market=BCBA&term=T0`,
{ headers: { Authorization: `Bearer ${TOKEN}` } }
);
const { data } = await response.json();
console.log(`GGAL: $${data.prices.current} (${data.change.percent.toFixed(2)}%)`);
# Usa la variable TOKEN del paso anterior
curl "https://api.iolinversiones.com/broker/market-data/GGAL/quote?market=BCBA&term=T0" \
-H "Authorization: Bearer $TOKEN"
using System.Net.Http.Json;
using System.Text.Json;
var client = new HttpClient();
client.DefaultRequestHeaders.Add("Authorization", $"Bearer {token}");
var response = await client.GetAsync(
"https://api.iolinversiones.com/broker/market-data/GGAL/quote?market=BCBA&term=T0"
);
var result = await response.Content.ReadFromJsonAsync();
var data = result.GetProperty("data");
var price = data.GetProperty("prices").GetProperty("current");
var percent = data.GetProperty("change").GetProperty("percent").GetDouble();
Console.WriteLine($"GGAL: ${price} ({percent:+0.00}%)");
Output esperado:
GGAL: $5990 (+4.08%)
3Código completo
Acá tenés todo junto, listo para copiar y ejecutar:
PythonJavaScriptcURL
quickstart.py
Copiar
quickstart.py / quickstart.js
import requests
API_URL = "https://api.iolinversiones.com"
# 1. Autenticación
print("🔐 Autenticando...")
auth = requests.post(f"{API_URL}/auth/token", json={
"grant_type": "password",
"username": "TU_USUARIO",
"password": "TU_PASSWORD"
})
token = auth.json()["data"]["access_token"]
print("✅ Autenticado!")
# 2. Headers para requests autenticadas
headers = {"Authorization": f"Bearer {token}"}
# 3. Consultar cotización de GGAL
print("\n📈 Consultando GGAL...")
quote = requests.get(
f"{API_URL}/broker/market-data/GGAL/quote",
params={"market": "BCBA", "term": "T0"},
headers=headers
)
data = quote.json()["data"]
print(f" Precio: ${data['prices']['current']}")
print(f" Cambio: {data['change']['percent']:+.2f}%")
print(f" Volumen: {data['volume']['shares']:,} acciones")
# 4. Bonus: Consultar YPF también
print("\n📈 Consultando YPF...")
ypf = requests.get(
f"{API_URL}/broker/market-data/YPF/quote",
params={"market": "BCBA", "term": "T0"},
headers=headers
)
data = ypf.json()["data"]
print(f" Precio: ${data['prices']['current']}")
print(f" Cambio: {data['change']['percent']:+.2f}%")
print("\n🎉 ¡Listo! Ya estás conectado a la API de IOL.")
const API_URL = "https://api.iolinversiones.com";
async function main() {
// 1. Autenticación
console.log("🔐 Autenticando...");
const authRes = await fetch(`${API_URL}/auth/token`, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
grant_type: "password",
username: "TU_USUARIO",
password: "TU_PASSWORD"
})
});
const { data: authData } = await authRes.json();
const token = authData.access_token;
console.log("✅ Autenticado!");
// 2. Headers para requests autenticadas
const headers = { Authorization: `Bearer ${token}` };
// 3. Consultar cotización de GGAL
console.log("\n📈 Consultando GGAL...");
const ggalRes = await fetch(
`${API_URL}/broker/market-data/GGAL/quote?market=BCBA&term=T0`,
{ headers }
);
const { data: ggal } = await ggalRes.json();
console.log(` Precio: $${ggal.prices.current}`);
console.log(` Cambio: ${ggal.change.percent.toFixed(2)}%`);
console.log(` Volumen: ${ggal.volume.shares.toLocaleString()} acciones`);
console.log("\n🎉 ¡Listo! Ya estás conectado a la API de IOL.");
}
main();
#!/bin/bash
# 1. Autenticación
echo "🔐 Autenticando..."
TOKEN=$(curl -s -X POST https://api.iolinversiones.com/auth/token \
-H "Content-Type: application/json" \
-d '{"grant_type":"password","username":"TU_USUARIO","password":"TU_PASSWORD"}' \
| jq -r '.data.access_token')
echo "✅ Autenticado!"
# 2. Consultar cotización de GGAL
echo ""
echo "📈 Consultando GGAL..."
curl -s "https://api.iolinversiones.com/broker/market-data/GGAL/quote?market=BCBA&term=T0" \
-H "Authorization: Bearer $TOKEN" \
| jq '.data | {precio: .prices.current, cambio: .change.percent, volumen: .volume.shares}'
echo ""
echo "🎉 ¡Listo!"
Solución de problemas
Error 401: Authentication Error
Usuario o contraseña incorrectos. Verificá que estés usando las mismas credenciales de la app de IOL.
Error 404: Not Found
El símbolo no existe o los parámetros son incorrectos. Revisá el símbolo en la URL (ej: GGAL) y los parámetros market (ej: BCBA) y term (ej: T0).
Próximos pasos
Streaming en tiempo real
WebSocket + cotizaciones en vivo
Tu primera orden
Comprar/vender programáticamente
Volver a TutorialesStreaming en tiempo real
