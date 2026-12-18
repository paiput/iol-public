WebSocket API de IOL: market data en tiempo real | IOL Docs
Volver al inicioIOL DocsDocumentación
WebSocket API: market data en tiempo real
Seguí el mercado argentino y de EE.UU. en tiempo real: puntas, profundidad y operaciones (último precio y variación). Conectá tu bot o tu dashboard.
Descargar Documento para IA
¿Qué es un WebSocket?
Es una conexión que abrís una sola vez y queda abierta. En lugar de preguntar cada vez, te suscribís a los activos que te interesan y el mercado te envía cada novedad apenas ocurre.
REST
Preguntás, te responde, volvés a preguntar.
Una consulta por cada dato. Es lo que usás para operar y consultar tu cuenta.
WebSocket
Te suscribís una vez y los datos te llegan solos.
Es lo que usás para seguir el mercado en vivo.
¿Por qué usarlo?
Para seguir el mercado en vivo es lo más directo: recibís el dato cuando cambia, sin consultar una y otra vez. Sirve para mantener un dashboard actualizado o alimentar tu bot.
¿Qué podés seguir?
Hay tres tipos de datos. Elegís cuáles recibir de cada activo y podés combinarlos en una misma suscripción:
quotesPuntas: mejor compra y venta
order_bookProfundidad: las 5 mejores ofertas de compra y de venta
tradesOperaciones: último precio, variación y volumen del día
Cada conexión puede seguir hasta 50 títulos en quotes y en trades, y 1 título en order_book. Si necesitás más, abrí otra conexión y repartí los activos entre ellas. Ver el detalle de cada canal.
Qué podés recibir
El WebSocket tiene tres canales de datos. Cada uno se pide con una clave distinta en el mensaje subscribe y llega como un tipo de mensaje distinto. Podés pedir uno, dos o los tres a la vez.
quotesllega comosvg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: QPuntas
Qué traeEl mejor precio de compra y el mejor de venta, con la cantidad disponible a cada uno.Cuándo llegaCada vez que cambia alguna de las dos puntas.Para qué sirveSaber a cuánto se puede comprar y vender ahora. Por ejemplo, con compra a 6.025 y venta a 6.030, la diferencia entre ambas (el spread) es 5, es decir 0,08 %.LímiteHasta 50 títulos por conexión.
order_bookllega comosvg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: BProfundidad
Qué traeLas 5 mejores ofertas de compra y las 5 mejores de venta, en un mismo mensaje (hasta 5 de cada lado).Cuándo llegaCada vez que cambia el libro de órdenes.Para qué sirveVer cuánto volumen hay detrás de las puntas. Sirve para estimar a qué precio promedio se ejecutaría una orden grande.Límite1 título por conexión. Para seguir varios, abrí una conexión por título.
tradesllega comosvg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: TOperaciones
Qué traeEl último precio operado, la variación del día y lo operado en el día (cantidad y monto acumulados).Cuándo llegaCada vez que hay una operación. Un título con poca liquidez puede pasar un rato sin mensajes.Para qué sirveSeguir el precio y la variación sin consultar la REST API. El mensaje trae todo lo necesario para armar una fila de un tablero de cotizaciones.LímiteHasta 50 títulos por conexión.
Ciclo de vida
Estos son los pasos de una conexión, de principio a fin. Más abajo vemos cada uno en detalle.
Flujo de conexión
1
Conectar
wss://stream-marketdata.invertironline.com
2
Autenticar
Enviá tus credenciales o tu token inmediatamente después de conectar.
3
Suscribir
Suscribite a los activos que te interesan.
4
Recibir datos
Recibí actualizaciones en tiempo real.
5
Heartbeat
Enviá un ping cada 15 segundos para que el servidor no cierre la conexión.
Autenticación
Antes de suscribirte, tenés que autenticarte. Podés usar tus credenciales de IOL o un token OAuth. La autenticación se hace inmediatamente después de conectar.
Autenticación con credenciales
WS
Enviá tu usuario y contraseña de IOL para autenticarte. Es el método más simple.
ParameterTypeRequiredDescription
actionstringYesDebe ser "auth"
usernamestringYesUsuario de tu cuenta IOL
passwordstringYesContraseña de tu cuenta IOL
RequestResponseErrores
Enviar al WebSocket
Copiar
1{
2 "action": "auth",
3 "username": "tu_usuario",
4 "password": "tu_password"
5}
Autenticación con token
WS(recomendado para producción)
Usá un token OAuth que hayas obtenido antes desde la REST API. Es más seguro para aplicaciones en producción.
ParameterTypeRequiredDescription
actionstringYesDebe ser "auth_token"
tokenstringYesToken de autenticación OAuth
RequestResponse
Enviar al WebSocket
Copiar
1{
2 "action": "auth_token",
3 "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
4}
Cómo pedir los datos
Con la conexión autenticada, pedís los datos con el mensaje subscribe. Las tres claves (trades, quotes y order_book) siempre tienen que estar: las que no uses van vacías ([]).
1. Cómo se identifica un título
SYMBOL|MARKET|TERMGGAL|BCBA|T0(Acción)
AL30|BCBA|T0(Bono)
NU|NYSE|T1(Acción de EE.UU.)
T0 es contado inmediato y T1 es 24 hs. Acciones, CEDEARs, obligaciones negociables, letras y bonos operan en T0 o T1. Las opciones operan solo en T1.
CEDEARs en dólares: se usa el ticker con sufijo D (dólar MEP) o C (dólar cable). Por ejemplo NUD|BCBA|T1 y NUC|BCBA|T1.
Activos de EE.UU.: los mercados son NYSE, NASDAQ y AMEX, y todos operan solo en T1. Por ejemplo NU|NYSE|T1.
2. Un solo título
Puntas de un título
Copiar
1{
2 "action": "subscribe",
3 "trades": [],
4 "quotes": ["GGAL|BCBA|T0"],
5 "order_book": []
6}
3. Varios títulos
Puntas de tres títulos
Copiar
1{
2 "action": "subscribe",
3 "trades": [],
4 "quotes": ["GGAL|BCBA|T0", "AL30|BCBA|T0", "NUD|BCBA|T1"],
5 "order_book": []
6}
4. Varios tipos de datos a la vez
Los canales se pueden combinar en el mismo mensaje. Cada mensaje que llega trae el símbolo, el mercado y el plazo, para que sepas de qué título es.
Puntas y operaciones de los mismos títulos
Copiar
1{
2 "action": "subscribe",
3 "trades": ["GGAL|BCBA|T0", "AL30|BCBA|T0"],
4 "quotes": ["GGAL|BCBA|T0", "AL30|BCBA|T0"],
5 "order_book": []
6}
5. Profundidad (order_book)
Cada conexión acepta un solo título de order_book. Para ver la profundidad de varios títulos, abrí una conexión por título: cada una se autentica y se suscribe por separado y todas pueden estar activas al mismo tiempo.
Profundidad de un título
Copiar
1{
2 "action": "subscribe",
3 "trades": [],
4 "quotes": [],
5 "order_book": ["GGAL|BCBA|T0"]
6}
Suscripción
Con estos mensajes te suscribís y te desuscribís de los datos de mercado.
SUBSCRIBE
WSSuscribirse a datos
Suscribite a uno o más activos para recibir actualizaciones en tiempo real. Las tres claves (trades, quotes y order_book) son obligatorias: las que no uses van como array vacío. Si falta alguna, el servidor responde 400. Podés pedir varios tipos de datos en el mismo mensaje.
ParameterTypeRequiredDescription
actionstringYesDebe ser "subscribe"
tradesstring[]YesArray de activos de los que querés recibir las operaciones (último precio, variación y volumen del día). Si no lo usás, enviá []
quotesstring[]YesArray de activos de los que querés recibir la mejor compra y venta. Si no lo usás, enviá []
order_bookstring[]YesArray de activos de los que querés recibir la profundidad del mercado. Si no lo usás, enviá []
RequestResponseEjemplo múltiple
Suscripción simple
Copiar
1{
2 "action": "subscribe",
3 "trades": [],
4 "quotes": ["ALUA|BCBA|T0", "PAMP|BCBA|T0"],
5 "order_book": []
6}
Límite de suscripciones
50 títulos por conexión en quotes y en trades, y 1 título por conexión en order_book. Si necesitás seguir más, abrí otra conexión y repartí los activos entre ellas. Cada conexión se autentica y se suscribe por separado. Ver Cómo pedir los datos.
UNSUBSCRIBE
WSDesuscribirse de activos específicos
Cancelá la suscripción a activos específicos cuando ya no necesites recibir sus actualizaciones.
ParameterTypeRequiredDescription
actionstringYesDebe ser "unsubscribe"
tradesstring[]NoArray de activos a desuscribir de trades. Si no lo usás, enviá []
quotesstring[]NoArray de activos a desuscribir de quotes. Si no lo usás, enviá []
order_bookstring[]NoArray de activos a desuscribir de order_book. Si no lo usás, enviá []
Igual que en subscribe, enviá siempre las tres claves (trades, quotes y order_book), con [] en las que no uses.
RequestResponse
Desuscripción
Copiar
1{
2 "action": "unsubscribe",
3 "trades": [],
4 "quotes": ["CLDR|BCBA|T0"],
5 "order_book": []
6}
UNSUBSCRIBE_ALL
WSDesuscribirse de todo
Cancelá todas las suscripciones activas de una vez. Útil antes de desconectar o para empezar de cero.
RequestResponse
Desuscribir todo
Copiar
1{
2 "action": "unsubscribe_all"
3}
Datos que recibís
Formatos de los mensajes que recibís del WebSocket.
QUOTE - Quote
svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: Q
Mejor oferta de compra y venta (BBO): llega un nivel por lado.
Estructura del mensaje (objeto msg):
CampoTipoDescripción
SstringSímbolo del activo
MstringMercado (ej: BCBA)
TstringPlazo (ej: T0, T1)
VarrayArray de niveles: una compra (BID) y una venta (OFFER), la mejor de cada lado
DstringFecha y hora ISO 8601, con offset horario (ej: -03:00)
Estructura del objeto V (Values):
CampoTipoDescripción
TstringTipo de quote: "BID" (compra) o "OFFER" (venta)
XnumberCantidad disponible a este precio
PnumberPrecio del bid u offer
NnumberNúmero de nivel dentro de su lado (1 = mejor precio). En quotes siempre vale 1
Ejemplo:
Mensaje recibido
Copiar
1{
2 "type": "Q",
3 "code": 200,
4 "msg": {
5 "S": "GGAL",
6 "M": "BCBA",
7 "T": "T0",
8 "V": [
9 { "T": "BID", "X": 5803, "P": 5950, "N": 1 },
10 { "T": "OFFER", "X": 499, "P": 5955, "N": 1 }
11 ],
12 "D": "2026-10-21T16:27:29.5630681-03:00"
13 }
14}
ORDER BOOK - Order Book
svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: B
Profundidad del mercado: las 5 mejores ofertas de compra y las 5 mejores de venta, en un mismo mensaje.
Estructura del mensaje (objeto msg):
CampoTipoDescripción
SstringSímbolo del activo
MstringMercado (ej: BCBA)
TstringPlazo (ej: T0, T1)
VarrayArray con las ofertas de compra (BID) y de venta (OFFER), hasta 5 de cada lado
DstringFecha y hora ISO 8601, con offset horario (ej: -03:00)
Estructura del objeto V (Values):
CampoTipoDescripción
TstringTipo de quote: "BID" (compra) o "OFFER" (venta)
XnumberCantidad disponible a este precio
PnumberPrecio del bid u offer
NnumberNúmero de nivel dentro de su lado (1 = mejor precio, 5 = el más lejano)
Si pedís más de un título de order_book en la misma conexión, el servidor rechaza la suscripción y responde { "type": "Error", "code": 401, "msg": "Order Book Subscribed Exceded" }.
Ejemplo:
Mensaje recibido
Copiar
1{
2 "type": "B",
3 "code": 200,
4 "msg": {
5 "S": "GGAL",
6 "M": "BCBA",
7 "T": "T0",
8 "V": [
9 { "T": "BID", "X": 25, "P": 6060, "N": 1 },
10 { "T": "BID", "X": 4897, "P": 6055, "N": 2 },
11 { "T": "BID", "X": 6080, "P": 6050, "N": 3 },
12 { "T": "BID", "X": 70, "P": 6030, "N": 4 },
13 { "T": "BID", "X": 9, "P": 6025, "N": 5 },
14 { "T": "OFFER", "X": 1, "P": 6065, "N": 1 },
15 { "T": "OFFER", "X": 200, "P": 6070, "N": 2 },
16 { "T": "OFFER", "X": 100, "P": 6075, "N": 3 },
17 { "T": "OFFER", "X": 23269, "P": 6080, "N": 4 },
18 { "T": "OFFER", "X": 2986, "P": 6085, "N": 5 }
19 ],
20 "D": "2026-10-23T12:57:37.9785348-03:00"
21 }
22}
TRADES - Operaciones
svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90 font-mono">type: T
Último precio operado y estadísticas del día de un título. Llega cada vez que hay una operación, así que un título con poca liquidez puede pasar un rato sin mensajes. TS y TP son acumulados del día: crecen con cada operación.
Estructura del mensaje (objeto msg):
CampoTipoDescripción
SstringSímbolo del activo
MstringMercado (ej: BCBA)
TstringPlazo (ej: T0, T1)
PnumberÚltimo precio operado
VnumberVariación porcentual del día (ej: -0.05 es −0,05 %)
TSnumberCantidad operada en el día (nominales), acumulada
TPnumberMonto operado en el día, acumulado
XnumberValor que acompaña a cada operación. Coincide con el campo volume.shares de la REST API
DstringFecha y hora ISO 8601, con offset horario (ej: -03:00). Llega sin fracciones de segundo
Ejemplo:
Mensaje recibido
Copiar
1{
2 "type": "T",
3 "code": 200,
4 "msg": {
5 "S": "AL30",
6 "M": "BCBA",
7 "T": "T0",
8 "P": 85650,
9 "X": 42972,
10 "TS": 83983741,
11 "TP": 71872519819.3,
12 "V": -0.05,
13 "D": "2026-10-23T13:12:14-03:00"
14 }
15}
Mantener y cerrar la conexión
Con la conexión abierta, mantenela activa con el heartbeat y cerrala de forma ordenada cuando termines.
PING - Heartbeat
WS
Para mantener la conexión activa, el cliente debe enviar un ping de forma periódica (recomendado: cada 15 segundos) y el servidor responde con Pong. El servidor no envía pings.
svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current text-card-foreground mb-4 border-accent/50 bg-accent/10">
Importante: Si no enviás pings, el servidor cierra la conexión.
RequestResponse
Tu ping (lo enviás vos)
Copiar
1{
2 "action": "ping"
3}
DISCONNECT
WSDesconexión
Cerrá la conexión de forma ordenada. El servidor confirma la desconexión y después cierra el socket.
RequestResponse
Desconectar
Copiar
1{
2 "action": "disconnect"
3}
Errores
Códigos de error que podés recibir y cómo manejarlos.
svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current text-card-foreground mb-8 border-destructive/50 bg-destructive/10">
Importante: Si recibís un error 500, es un problema del servidor: esperá unos segundos y volvé a intentar, esperando un poco más en cada intento. Si recibís un error 401 con el mensaje Authentication Error, el token venció o las credenciales no son válidas: no reintentes igual, renová el token primero. Si el mensaje es Order Book Subscribed Exceded, el token está bien: dejá un solo título de order_book por conexión y abrí otra conexión por cada título adicional.
400Argument Error
Falta un campo requerido o el formato es inválido.
Acción:Revisá que el mensaje tenga todos los campos requeridos. En subscribe son obligatorias las tres claves: trades, quotes y order_book.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 400,
4 "msg": "Argument Error"
5}
401Authentication Error
Credenciales inválidas o token vencido.
Acción:Verificá tu usuario y contraseña, o renová el token y volvé a conectar. No reintentes en bucle con los mismos datos.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 401,
4 "msg": "Authentication Error"
5}
401Order Book Subscribed Exceded
Pediste más de un título de order_book en la misma conexión. No es un problema de token.
Acción:No renueves el token. Dejá un solo título de order_book por conexión y abrí otra conexión por cada título adicional.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 401,
4 "msg": "Order Book Subscribed Exceded"
5}
403Forbidden
No tenés permisos para acceder a este recurso.
Acción:Contactá a soporte si creés que es un error.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 403,
4 "msg": "Forbidden"
5}
404Not Found
El activo solicitado no existe.
Acción:Verificá el formato SYMBOL|MARKET|TERM.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 404,
4 "msg": "Not Found"
5}
429Rate Limit
Enviaste demasiados mensajes en poco tiempo.
Acción:Esperá unos segundos antes de reintentar.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 429,
4 "msg": "Too Many Requests"
5}
500Server Error
Error interno del servidor.
Acción:Esperá unos segundos y reintentá, esperando un poco más en cada intento.
Ejemplo
Copiar
1{
2 "type": "Error",
3 "code": 500,
4 "msg": "Internal Server Error"
5}
Mejores prácticas
Manejá los errores de cada mensaje que enviás al WebSocket.
Ante un error 500, esperá unos segundos y reintentá, esperando un poco más en cada intento.
Registrá todos los errores en un log para poder revisarlos después.
No reintentes automáticamente los errores 401 Authentication Error: hay que renovar el token o corregir las credenciales. Con Order Book Subscribed Exceded, renovar el token no sirve.
