# MCP de inversiones y cripto

El cliente se conecta a un único servidor. Las herramientas propias del bróker comparten una sesión de la [API REST de IOL](https://developers.iolinversiones.com/docs/auth). Podés sumar las herramientas del [MCP oficial](https://mcp.invertironline.com/documentacion-tecnica) con una autorización OAuth independiente. Las consultas públicas de cripto y los cálculos locales de bonos funcionan sin iniciar sesión en IOL.

## Conexión

[Prepará el repositorio e instalá las dependencias](../../docs/local-development.md#preparar-el-repositorio). Desde la raíz, ejecutá `pnpm --filter @iol/crypto-mcp build`. Elegí una de las dos conexiones. Ambas funcionan sin instalar el MCP oficial. Las referencias de CoinGecko y del dólar MEP están disponibles solo por stdio.

### Por la tailnet con Streamable HTTP

Al iniciar, el servidor escucha en loopback y en la dirección IPv4 de `tailscale0`. Desde otro dispositivo de la tailnet, usá la URL `100.x` que aparece al iniciar. Podés consultarla en la máquina que ejecuta el servidor con `printf 'http://%s:8787/mcp\n' "$(tailscale ip -4)"`. Si la interfaz no tiene una IPv4 de Tailscale, solo se habilita el acceso local. Reiniciá el proceso cuando la interfaz esté disponible.

Usá esta opción para conectar varios clientes de confianza de una misma persona. Cada conexión tiene su propia sesión MCP y sus propios pedidos de confirmación. Todas comparten una única cuenta y sesión de IOL. Cada sesión MCP vence después de 30 minutos de inactividad.

Para una instalación nueva, generá una clave local en un archivo privado, separado de las credenciales de IOL. El comando falla si el archivo ya existe para evitar sobrescribir la clave.

```sh
mkdir -p "$HOME/.config/iol/crypto-mcp"
node --input-type=module -e 'import { randomBytes } from "node:crypto"; import { writeFileSync } from "node:fs"; writeFileSync(process.argv[1], "IOL_MCP_HTTP_KEY=" + randomBytes(32).toString("base64url") + "\n", { mode: 0o600, flag: "wx" })' "$HOME/.config/iol/crypto-mcp/http.env"
```

Iniciá el servidor desde la raíz del repo. Omití el argumento de `test.env` si solo querés las herramientas públicas.

```sh
node --env-file="$HOME/.config/iol/crypto-mcp/http.env" \
  --env-file="$HOME/.config/iol/crypto-mcp/test.env" \
  apps/crypto-mcp/dist/index.js --http
```

En tu cliente, elegí Streamable HTTP e indicá la URL de la tailnet. Configurá el encabezado `Authorization` con `Bearer <valor de IOL_MCP_HTTP_KEY>` mediante el gestor de secretos del cliente. Si ya tenés las variables en el entorno, podés iniciar el servidor con `pnpm --filter @iol/crypto-mcp start:http`. Para cambiar de puerto, configurá `IOL_MCP_PORT`.

La clave permite acceder a la cuenta configurada. Usala solo en clientes de confianza que te muestren las confirmaciones. Mantené el puerto dentro de la tailnet. Si lo ejecutás desde la terminal, detené el proceso con Ctrl+C.

Para IOL Pet, definí otra clave aleatoria en `IOL_MCP_ACTIVITY_KEY` y reiniciá el servidor. La mascota recibe solo esa clave. Comparte la sesión REST y puede consultar únicamente `iol_get_activities`, `iol_get_operations` y el resumen de seguimiento `get_iol_watchlist`. Cada sesión HTTP queda ligada al permiso con el que se abrió.

Para que la mascota guarde favoritos en IOL, definí una tercera clave aleatoria en `IOL_MCP_FAVORITES_KEY`, distinta de todas las demás. Requiere usuario y contraseña o token REST, y `IOL_MODE` en `confirm` o `automatic`. De lo contrario, el servidor no inicia. Esa clave publica únicamente `get_iol_favorites`, `prepare_iol_favorites` y `confirm_iol_favorites`. No da acceso a la actividad, a las operaciones ni al resto de las herramientas, y las otras claves no publican estas tres.

Para que la mascota prepare compras, definí una cuarta clave aleatoria en `IOL_MCP_PURCHASES_KEY`, distinta de todas las demás. Requiere usuario y contraseña o token REST, y `IOL_MODE=confirm`. Con `read`, con `automatic` o sin credenciales REST, el servidor no inicia. Esa clave publica únicamente `prepare_iol_purchase` y `confirm_iol_purchase`. No da acceso a saldos, cartera, actividad, favoritos ni al resto de las herramientas, y ninguna otra clave publica estas dos. **Opera con dinero real.** Entregala solo a un cliente que te muestre cada compra y la envíe después de un clic tuyo.

### Por proceso local con stdio

Agregá el servidor en un cliente MCP compatible con `stdio`. Reemplazá `/ruta/al/repo` por la ruta absoluta de tu copia.

```json
{
  "mcpServers": {
    "iol-mcp": {
      "command": "node",
      "args": ["/ruta/al/repo/apps/crypto-mcp/dist/index.js"]
    }
  }
}
```

Para conectar la cuenta por `stdio`, agregá `"--env-file=/ruta/privada/test.env"` como primer elemento de `args`, antes de la ruta del programa.

### Cuenta y permisos

Guardá `test.env` fuera del repositorio, con permisos `600`. Usá una sola de estas opciones.

- `IOL_API_USERNAME` e `IOL_API_PASSWORD` para iniciar sesión y renovar el token automáticamente. El servidor conserva los tokens en memoria durante la sesión.
- `IOL_API_ACCESS_TOKEN` para usar un token de la API REST que ya tengas. Cuando venza, reemplazalo y reiniciá el servidor.

No compartas credenciales en el chat. El archivo local es de texto plano. Solo usalo para pruebas en un equipo de confianza. Una cuenta de prueba contra este dominio puede operar con dinero real.

| Configuración | Herramientas propias por HTTP | Herramientas propias por stdio |
| --- | --- | --- |
| Sin credenciales | 10 consultas y simulaciones | 12 |
| Credenciales REST e `IOL_MODE=read` (predeterminado) | 40 herramientas, incluidas las estimaciones | 42 |
| Credenciales REST e `IOL_MODE=confirm` | 52 herramientas, con confirmación para los 12 cambios de cuenta | 54 |
| Credenciales REST e `IOL_MODE=automatic` | 52 herramientas, con envío directo de órdenes, cauciones, suscripciones y rescates después de validar | 54 |

**El modo automático opera con dinero real.** Cualquier cliente con la clave principal puede iniciar esas operaciones. Las cancelaciones y los cambios en favoritos por REST siguen requiriendo confirmación. Elegí el modo en el entorno del proceso y reinicialo para aplicar el cambio.

Para probar la integración con un solo login, pedile al asistente lo siguiente.

> Consultá mis posiciones argentinas con iol_get_portfolio y valuá por separado 0,01 BTC y 200 USDC con value_crypto_holdings. Si tenés el total de posiciones en ARS, calculá qué porcentaje del conjunto representan las criptos. Indicá el origen y la hora de cada precio.

### Conexión opcional al MCP oficial

1. Desde la raíz del repo, ejecutá `pnpm --filter @iol/crypto-mcp login`. Abrí el enlace temporal `100.x` desde un dispositivo de la tailnet antes de que pasen 15 minutos. OAuth vuelve a esa misma dirección. Si no hay conexión a Tailscale, el proceso solo admite el navegador local.
2. En IOL, verificá la cuenta y elegí los permisos. Si usás también REST, asegurate de vincular la misma cuenta. La integración no puede comprobar por sí sola que coincidan.
3. Agregá `IOL_OFFICIAL=true` al entorno del servidor y reinicialo. Volvé a conectar el cliente. También podés usar solo OAuth con las herramientas públicas y omitir las credenciales REST.

El proceso guarda el registro del cliente y los tokens de IOL en `~/.config/iol/crypto-mcp/official.json` con permisos `600`. No usa el token REST para acceder al MCP oficial. Para desvincularlo, revocá la autorización en IOL, quitá `IOL_OFFICIAL` y reiniciá el servidor.

Al arrancar, el servidor consulta `tools/list` y registra únicamente las herramientas documentadas que IOL habilitó y que admite el modo local. Si falla la conexión, las herramientas propias siguen disponibles con las credenciales REST. Las herramientas remotas conservan sus nombres originales. Por ejemplo, `get_portfolio` consulta el MCP oficial e `iol_get_portfolio` usa REST. Una función puede estar disponible por las dos vías. **No mandes la misma orden por ambas.**

El acceso a eventos corporativos, curvas históricas, flujos oficiales de renta fija, stop loss, take profit y declaraciones juradas depende de esa autorización. En modo local de lectura solo se publican consultas oficiales. En modo confirmación, cada cambio directo requiere el formulario y siguen vigentes los permisos y enlaces de confirmación que determine IOL. El modo automático respeta las restricciones de IOL. Aceptar una DDJJ siempre requiere confirmación local explícita.

### Cálculos locales de renta fija

Con `iol_get_fixed_income_analytics` podés calcular TIR efectiva anual, duration de Macaulay y modificada. Si informás el valor técnico también se calcula la paridad. Para calcular el precio limpio, ingresá el interés corrido. Usá el precio sucio y los pagos futuros en la misma moneda por 100 nominales. El cálculo usa [días reales sobre 365](https://support.microsoft.com/en-us/office/xirr-function-de1242ec-6477-445b-b11b-a303ad9adc9d) y excluye comisiones e impuestos.

`iol_simulate_fixed_income_by_amount` redondea hacia abajo a nominales enteros. `iol_simulate_fixed_income_by_nominals` calcula costo y pagos. `iol_simulate_yield_curve` compara puntos de TIR y duration con precios alternativos. Estas herramientas necesitan flujos verificados que ingreses vos. Para pedirle a IOL sus propios flujos y curvas por instrumento usá la conexión oficial.

### Consultas públicas de cripto

| Herramienta | Alcance |
| --- | --- |
| `list_iol_crypto_assets` | Lee el [catálogo público](https://iolinversiones.com/todas-las-criptomonedas-de-iol-cripto). La presencia en el catálogo no garantiza que puedas operar el activo. |
| `get_iol_crypto_yields` | Lee las TNA de referencia de [IOL cripto](https://iolinversiones.com/iol-cripto). La hora de consulta no indica cuándo cambió cada tasa. |
| `get_mep_reference` | Solo por stdio. Recibe `{}` y devuelve el valor vendedor del dólar MEP en pesos de [DolarAPI](https://dolarapi.com/docs/argentina/operations/get-dolar-bolsa), la hora de actualización y la fuente. Rechaza datos de más de cuatro días. |
| `get_crypto_market_snapshot` | Solo por stdio. Recibe `{}` y devuelve precios de CoinGecko en USD y ARS con variaciones de 24 h, 7 días, 30 días y un año. No requiere credenciales. |
| `get_crypto_watchlist` | Devuelve los símbolos de Ripio con par en pesos o cruce por USDC y las cotizaciones vigentes en una consulta. |
| `get_crypto_reference_quote` | Recibe `symbol` y devuelve compra, venta, último precio (`lastPrice`) y variación porcentual de 24 h (`changePercent24h`) en ARS. Los dos últimos pueden ser `null`. Para un cruce vía USDC, multiplica los factores de variación de ambos pares de [Ripio Trade](https://apidocs.ripio.com/pages/trade/public/get_public___tickers). |
| `simulate_crypto_trade` | Recibe `symbol`, `side` y `amount`. Para `buy` ingresá pesos y para `sell` ingresá unidades de cripto. |
| `value_crypto_holdings` | Valúa una lista `holdings` de objetos con `symbol` y `quantity`. Podés pasar el total de posiciones del bróker en `brokerPositionsARS` para calcular el peso de las criptos. |

Pasá los importes como texto decimal con punto, por ejemplo `"0.015"`. Evitá incluir la misma tenencia en ambos totales. La extensión no guarda tus tenencias ni las envía a Ripio. El asistente que uses sí recibe los argumentos y resultados.

El servidor lee las páginas públicas de IOL y valida las tarjetas del catálogo y las tasas. Los cambios de HTML pueden interrumpir esas consultas. Para precios usa `GET https://api.ripio.com/trade/public/tickers`, con una caché de 15 segundos. Prefiere el par directo en ARS. Si hace falta, multiplica las dos puntas de compra o las dos de venta vía USDC. Descarta mercados congelados, puntas inválidas y datos de más de 15 minutos. Si falta un precio, se cancela la valuación completa. Los valores son orientativos y excluyen comisiones, impuestos y profundidad de mercado.

### Con la API de IOL

Podés consultar saldos, cartera, historial, movimientos, operaciones, instrumentos, paneles, datos de mercado, opciones, cauciones y favoritos. `iol_get_order_status` busca el número exacto de orden dentro del período y país que indiques. `iol_get_caucion_rate` busca un plazo en días e `iol_get_caucion_rates` consulta los tres plazos más cortos informados por el bróker. `iol_get_fci_funds` lee el [catálogo público de fondos de IOL](https://iol.invertironline.com/mercado/cotizaciones/argentina/Fondos).

| Herramienta | Rutas bajo `https://api.iolinversiones.com/broker` |
| --- | --- |
| `list_iol_crypto_panels` | Consulta `/assets/types?country=AR` y `/assets/panels` para las categorías reconocidas como cripto. |
| `get_iol_crypto_panel` | Verifica `assetType` y `panel` contra la lista anterior y consulta `/market-data/screener` con plazo `term` T0 o T1. |
| `value_iol_and_crypto_positions` | Consulta `/accounts/AR/positions?valuation_currency=ARS` y combina el total de posiciones con las cantidades cripto que ingreses en `holdings`. Excluye efectivo. |

IOL [anuncia cripto en su portal](https://developers.iolinversiones.com/). En la [especificación REST publicada](https://developers.iolinversiones.com/api/llms) no encontramos un contrato específico para la billetera de IOL cripto. Si el bróker no informa una categoría reconocida, la lista de paneles queda vacía. Las cantidades cripto las ingresás vos. No hay acceso al saldo de la billetera, transferencias ni operaciones de cripto desde esta integración. Una integración con [Ripio para empresas](https://docs.ripio.com/crypto-as-a-service/overview/introduction) requeriría autorización y vinculación de los usuarios de IOL.

### Operaciones del bróker

Con `IOL_MODE=confirm`, cada cambio requiere que lo confirmes en el formulario del cliente MCP antes de que pasen 60 segundos. El cliente tiene que admitir `elicitation.form`. Si falta el formulario, lo rechazás o vence el plazo, el servidor no envía el cambio. Una confirmación por texto en el chat no reemplaza el formulario.

| Operación | Estimación o validación | Envío | Cancelación |
| --- | --- | --- | --- |
| Compra o venta | `iol_estimate_order` | `iol_place_order` | `iol_cancel_order` |
| Caución | `iol_estimate_repo` | `iol_place_repo` | `iol_cancel_repo` |
| Suscripción a un fondo | `iol_validate_subscription` | `iol_subscribe_fund` | `iol_cancel_fund_transaction` |
| Rescate de un fondo | `iol_validate_redemption` | `iol_redeem_fund` | `iol_cancel_fund_transaction` |

Cada envío pide una estimación o validación nueva y usa los mismos parámetros para operar. Las estimaciones no fijan el precio de ejecución. Los campos numéricos del bróker usan números JSON. Los cuatro envíos llevan una clave de idempotencia única. El servidor no reintenta cambios automáticamente. Si hay una interrupción después del envío, revisá `iol_get_operations` y el estado en IOL antes de iniciar otra operación. Un pedido nuevo genera otra clave.

También podés administrar favoritos con `iol_create_watchlist`, `iol_rename_watchlist`, `iol_delete_watchlist`, `iol_add_watchlist_item` e `iol_remove_watchlist_item`. Estas herramientas también requieren confirmación.

### Listas y actividad de IOL Pet

`get_crypto_market_snapshot` consulta [CoinGecko](https://docs.coingecko.com/reference/coins-markets) con una lista fija de activos de Ripio Trade, sin enviar datos de la cuenta. Devuelve `source` y `quotes`. Cada cotización incluye `symbol`, `currency`, `updatedAt` en formato ISO, `lastPrice` y las variaciones `changePercent24h`, `changePercent7d`, `changePercent30d` y `changePercent1y`. Los números se expresan como texto decimal y las variaciones faltantes como `null`. Se omiten los activos sin identificación segura, como LAC.

El proceso guarda cada lote por moneda en memoria durante 4 minutos. Si falla una consulta, conserva los precios de hasta 15 minutos y reintenta en el próximo pedido una vez transcurrida una espera creciente de 1 a 5 minutos. Si CoinGecko indica una espera mayor con `Retry-After` ante un HTTP 429, la respeta. La lista puede ser parcial o quedar vacía.

`get_crypto_watchlist` reúne los símbolos con par en ARS o con cruce vía USDC. El volumen de 24 horas corresponde al activo base del primer tramo. Las referencias vencidas no aparecen en `quotes`, aunque el símbolo puede seguir en `symbols`.

`get_iol_watchlist` combina favoritos y posiciones de Argentina y EE. UU. en `quotes`. Distingue mercado, símbolo, moneda y tipo de instrumento. Devuelve la variación diaria, el rendimiento no realizado de cada tenencia cuando existe y las fuentes faltantes en `unavailable`. No expone cantidades de la cuenta ni saldos. La estimación diaria de la cartera argentina reconstruye el valor previo de la misma canasta a partir de sus pesos actuales y sus variaciones. Excluye efectivo y flujos, y queda en `null` si falta información para calcularla.

Para seguir instrumentos sin modificar tus favoritos, podés pasar hasta 30 símbolos en `{"symbols":["BCBA:YPFD","NASDAQ:NVDA"]}`. Los mercados admitidos son BCBA, NYSE y NASDAQ. La herramienta también consulta SPY en BCBA y NYSE, AAPL en BCBA y NASDAQ y GGAL en BCBA, aunque tu cuenta esté vacía.

- `marketQuotes` contiene las cotizaciones T1 disponibles con el mismo formato que `quotes`. El rendimiento personal y las puntas de compra y venta quedan en `null`. Las cotizaciones se guardan en caché durante 15 segundos.
- `changePercent` es la variación diaria que informa IOL. Si falta, se calcula con el cierre anterior de esa misma cotización T1. Los campos opcionales `changePercent7d`, `changePercent30d` y `changePercent1y` comparan el último precio con los [cierres históricos de IOL](https://developers.iolinversiones.com/api/llms) del mismo símbolo, mercado y moneda. Se cuentan 7 días, 30 días o un año calendario desde la fecha local de la cotización. Si no hubo rueda, se busca el último cierre anterior hasta cinco días atrás. El valor queda en `null` si falta esa referencia. Si falla la consulta histórica, se omiten los tres campos.
- El servidor guarda los cierres de referencia hasta seis horas por instrumento y fecha, y recalcula las variaciones con cada precio nuevo. Si IOL todavía devuelve precios sin ajustar en pesos de BCBA, el servidor corrige el [cambio de ratio de SPY](https://blog.welfi.com.ar/split-de-spy-por-que-hoy-ves-un-precio-mas-bajo-y-tu-inversion-sigue-intacta/) y el [desdoblamiento de YPFD](https://inversores.ypf.com/faq.html). Las variaciones son de precio y no incluyen dividendos ni ajustes automáticos por otros eventos corporativos.
- `catalog` contiene claves de instrumentos informados por IOL, como `BCBA:SPY:ARS:CEDEAR` y `NYSE:SPY:USD:ETF`. Los paneles se actualizan cada 30 minutos. Si la consulta de mercado supera los 4 segundos, recibís los resultados disponibles. El catálogo puede completarse en la próxima consulta.

Si usás el MCP compartido por la tailnet, podés habilitar la lectura de actividad y seguimiento con `IOL_MCP_HTTP_KEY_FILE`. Apuntá a un archivo privado que contenga la clave exclusiva de actividad como `IOL_MCP_HTTP_KEY` y el enlace `100.x` como `IOL_MCP_HTTP_URL`. Esta opción tiene prioridad sobre el token REST y requiere las herramientas `iol_get_activities`, `iol_get_operations` y `get_iol_watchlist` en el servidor compartido. [Configuración de la mascota](../desktop-pet/README.md)

### Favoritos de IOL con confirmación

Con `IOL_MCP_FAVORITES_KEY_FILE`, el proceso `stdio` publica solo las tres herramientas de favoritos y las reenvía al servidor compartido. Apuntá a otro archivo privado, con permisos `600`, que contenga la clave de favoritos como `IOL_MCP_HTTP_KEY` y el enlace `100.x` como `IOL_MCP_HTTP_URL`. Usá un proceso exclusivo. No se combina con `IOL_MCP_HTTP_KEY_FILE` e ignora las credenciales de IOL del entorno. El proceso mantiene una única sesión con el servidor, porque el código de confirmación solo vale en la sesión que lo preparó.

| Herramienta | Entrada | Resultado |
| --- | --- | --- |
| `get_iol_favorites` | `{}` | `{ lists: [{ id, name, items: [{ symbol, market }] }] }`, sin cotizaciones ni datos de la cuenta. |
| `prepare_iol_favorites` | `{ listId?, name?, add, remove }` | `{ token, listName, add, remove }`. No escribe en IOL. |
| `confirm_iol_favorites` | `{ token, confirm: true }` | `{ ok, applied }`. Es el único paso que modifica la cuenta. |

Con `listId` editás una lista existente por diferencia. Los demás instrumentos y listas no se tocan. Si además enviás `name`, debe coincidir con el nombre actual, porque estas herramientas no renombran. Con `name` solo creás una lista, que puede quedar vacía. El nombre nuevo admite hasta 80 letras, números, espacios, puntos y guiones. Los mercados admitidos son `BCBA`, `NYSE` y `NASDAQ`, según la [especificación de favoritos de IOL](https://developers.iolinversiones.com/api/llms). La preparación rechaza instrumentos repetidos, altas que ya están en la lista, bajas que no están, nombres de lista duplicados y símbolos que IOL no reconoce en ese mercado. Una edición admite hasta 20 cambios y una lista nueva hasta 50 instrumentos.

El código es aleatorio, vale una sola vez durante 60 segundos y un pedido de preparación nuevo reemplaza al anterior. Tu cliente debe mostrar el plan y enviar la confirmación solo después de un clic explícito. Estas herramientas no usan formularios de confirmación MCP. Al confirmar, el servidor vuelve a leer tus listas y cancela sin escribir si cambiaron. Una lista nueva se crea con un único pedido y una edición envía cada alta y cada baja por separado. `applied` cuenta los instrumentos agregados o quitados, y vale `0` para una lista nueva vacía. El servidor no reintenta, no deshace cambios y nunca borra ni renombra listas. Si IOL rechaza un cambio a mitad del plan o la respuesta es incierta, devuelve un error con la cantidad confirmada. Revisá tus favoritos en IOL antes de preparar otro cambio.

### Compras de IOL con confirmación

Con `IOL_MCP_PURCHASES_KEY_FILE`, el proceso `stdio` publica solo las dos herramientas de compra y las reenvía al servidor compartido. Apuntá a otro archivo privado, con permisos `600`, que contenga la clave de compras como `IOL_MCP_HTTP_KEY` y el enlace `100.x` como `IOL_MCP_HTTP_URL`. Usá un proceso exclusivo. No se combina con `IOL_MCP_HTTP_KEY_FILE` ni con `IOL_MCP_FAVORITES_KEY_FILE`, e ignora las credenciales de IOL del entorno. El proceso mantiene una única sesión con el servidor, porque el código de confirmación solo vale en la sesión que lo preparó.

| Herramienta | Entrada | Resultado |
| --- | --- | --- |
| `prepare_iol_purchase` | `{ symbol, market, currency, quantity, limitPrice }` | `{ token, symbol, market, currency, quantity, limitPrice, dueDate, settlementTerm, amount, commission, vat, marketFee }`. Solicita una estimación sin colocar la orden. |
| `confirm_iol_purchase` | `{ token, confirm: true }` | `{ orderId }`. Es el único paso que envía la orden. |

Solo admite compras con precio límite y liquidación T+1 que vencen hoy en Buenos Aires. Los mercados son `BCBA`, `NYSE` y `NASDAQ`, y las monedas `ARS` y `USD`. `quantity` es una cantidad entera y `limitPrice` un precio con punto decimal, ambos como texto. La preparación valida la orden y devuelve el importe y los costos estimados por IOL, con `dueDate` en formato `AAAA-MM-DD`.

El código es aleatorio, vale una sola vez durante 60 segundos y un pedido de preparación nuevo anula al anterior. Tu cliente debe mostrar la compra preparada y enviar la confirmación solo después de un clic explícito para esa compra. Al confirmar, el servidor vuelve a estimar los costos y cancela sin enviar si cambiaron o si cambió el día. Estas herramientas no usan formularios de confirmación MCP. El proceso nunca reintenta una confirmación ni abre otra sesión para enviarla. Si la sesión venció, avisa que no se envió nada y tenés que preparar la compra de nuevo. Si la respuesta se pierde, devuelve un resultado incierto. Revisá tus órdenes en IOL antes de preparar otra compra.

`get_iol_account_activity` devuelve una lista `events` con los últimos siete días calendario, incluido hoy en Buenos Aires. Cada evento incluye `id`, `status`, `title`, `detail` y `occurredAt` en UTC. La fecha corresponde al movimiento o a la ejecución de la orden. Si todavía no se ejecutó, se usa la fecha de ingreso. Las fechas sin hora se toman a medianoche en Argentina. El cliente recibe identificadores, estados, moneda y, cuando está disponible, el símbolo de la operación. Se omiten saldos, cantidades e importes.

Para detectar novedades, usá la primera respuesta como referencia y compará los identificadores y estados en consultas sucesivas. Si una operación y un movimiento comparten un ticket válido, se conserva la operación. Sin un ticket en común pueden figurar por separado. Las rutas no ofrecen paginación y se descarta la consulta si IOL informa más registros de los que envía. El seguimiento depende de cuándo IOL publique los datos y puede omitir cambios intermedios o de órdenes que quedaron fuera del período.
