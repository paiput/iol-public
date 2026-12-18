# Tori · IOL Pet

Mascota de escritorio independiente para macOS con Metal y Linux con X11 y Vulkan, hecha en GPUI. Tori, el torito violeta, duerme fuera de la rueda de Nueva York. Al abrir el mercado salta con una campanita y al cierre bosteza. Los avisos de cuenta siguen activos aunque el mercado esté cerrado.

## Estado de Tori · 12 de diciembre de 2026

La revisión de comandos incluyó 37 pedidos de ejemplo además de las pruebas del monorepo. La app instalada en Rex coincide con la compilación arm64 y usa Metal. Linux usa GPUI con X11 y Vulkan. Se verificaron por separado los permisos de lectura, favoritos y compras del MCP. Las pruebas de integración usaron datos de mercado reales, movimientos de ejemplo y una configuración local aislada. No se guardaron favoritos ni se enviaron órdenes reales.

| Área | Disponible | Pendiente o límite comprobado |
| --- | --- | --- |
| Mascota y menú | Toro violeta sin borde, bloques de 4 puntos, cabeza, mirada y patas independientes. Reacciona a Wall Street y a las alertas. En los bordes se inclina y mira hacia adentro. La zona sensible al puntero queda fija mientras se mueve. Un clic abre el panel. El clic con dos dedos y el doble clic abren el menú **iol** en Mac. | El arrastre mueve el conjunto desde el encabezado, pestañas, cotizaciones y zonas libres. Los controles, campos y filas reordenables conservan su función. |
| Panel | Barlow, temas claro, oscuro y del sistema, selección discreta y movimiento reducido. Liquid Glass en el fondo compatible. El tamaño del panel se guarda entre sesiones. El pie de Mac está dedicado a hablar. El estado de cuenta y **Actualizar** están en el menú. | La prueba de teclado reprodujo eventos duplicados y letras repetidas a propósito. Falta validar con el teclado físico de Rex. |
| Mi lista y favoritos | Búsqueda, altas, bajas, orden y guardado local. SPY en BCBA y NYSE, acciones y cripto. Se pueden revisar cambios de favoritos antes de **Guardar en IOL**. | El orden y las cripto son locales. La consulta adicional admite 30 símbolos de mercado y prioriza alertas. No hay advertencia al superar ese cupo. |
| Precios y variación | Moneda de origen y USD, con estimaciones al MEP identificadas. Variación del día (24 h en cripto), 7 días, 30 días y 1 año. | El período de 30 días difiere de un mes calendario. Para los instrumentos de IOL se usan cierres históricos del mercado de origen. La variación del día corresponde a la fuente y puede cambiar fuera de rueda. El selector de la tabla no cambia el período de las alertas. |
| Movimientos | Avisos de nuevas operaciones, cambios de estado y movimientos, con opción para dividendos. Consulta cada minuto los últimos siete días. | Solo cuenta argentina. Se establece una nueva referencia al reiniciar. La primera lectura no avisa sobre eventos anteriores. |
| Alertas y comandos | Precio, variación, volumen, rendimiento de posiciones y cartera argentina. Formulario, texto con **⌘K** y voz con **⌃⌥Espacio** en Mac. Whisper local con visualización reactiva en Metal. | La interpretación de comandos tiene los casos pendientes que se detallan abajo. El dictado funciona en Rex. La prueba del efecto visual usa niveles sintéticos. |
| Compras y gestos | **Comprar** inicia en simulación. Hay un modo de cuenta con permiso propio, revisión y confirmación por clic para cada orden. La cámara permite ajustar la cantidad y confirmar compras y ventas simuladas. Los pedidos con precio límite abren una simulación y piden la cantidad si falta. | Pinza vertical, pulgar arriba y pulgar abajo. Probado con fotos y trayectorias de prueba, sin abrir la cámara física. Ventas reales y operaciones reales de cripto quedan fuera del alcance acordado. |

### Casos pendientes de alertas y voz

| Pedido o situación | Resultado observado | Qué revisar |
| --- | --- | --- |
| «Avisame cuando el CEDEAR de SPY llegue a 50 dólares» | El intérprete elige el ETF en NYSE. «El ETF de BTC» puede elegir la cripto. | Conservar el tipo de instrumento antes de resolver la moneda. Hasta corregirlo, elegí el instrumento y el mercado manualmente en el formulario. |
| «Eliminá la alerta de SPY» o «Activá avisos de dividendos» | El primero interpreta «LA ALERTA DE SPY» como un símbolo para quitar de Mi lista. El segundo no se reconoce. | Usá **Quitar** o el interruptor en **Alertas**. La voz todavía no cubre todas las acciones de la interfaz. |
| «Mostrame los movimientos» o «Mostrame SPY en dólares» | Se interpretan como búsquedas de «LOS MOVIMIENTOS» y «SPY EN DOLARES». | Usá «Mostrame movimientos» o elegí SPY y la moneda en **Mi lista**. |
| Objetivo sin precio disponible | El formulario deja guardar una regla aunque falte el valor de referencia. Si llega después, la dirección sugerida puede ser incorrecta. | Verificá **Sube a** o **Baja a** antes de guardar. |
| Dictado no reconocido | Se ofrece corregirlo desde Mi lista, Alertas y Movimientos. En un formulario se conserva el borrador y aparece un aviso. | Falta ofrecer la corrección del dictado en los formularios sin perder el borrador. |

## Inicio

La [beta para Apple Silicon](https://iolx.tech/descargas/tori-mac) incluye Node y el MCP sin credenciales. Requiere macOS 14 o posterior y todavía no está notarizada. Para generar el ZIP en Mac, compilá primero el MCP con `pnpm --filter @iol/crypto-mcp build`. Usá la distribución autónoma arm64 de Node, con su archivo de licencia, y ejecutá `./apps/desktop-pet/install-macos.sh --package /tmp/Tori-macOS-arm64.zip`. La instalación local sin ese parámetro sigue usando el cliente del monorepo.

Necesitás rustup, un compilador de C y una GPU. En macOS 14 o posterior usá Xcode con las herramientas de línea de comandos y una GPU con Metal. En Linux usá una GPU con Vulkan, X11 con la extensión Shape, Fontconfig, libxkbcommon, libxkbcommon-x11 y D-Bus de sesión. La bandeja requiere un anfitrión de StatusNotifierItem y los avisos usan las notificaciones del escritorio. En Awesome podés usar snixembed.

[Prepará el repositorio e instalá las dependencias](../../docs/local-development.md#preparar-el-repositorio). Desde la raíz del monorepo, ejecutá:

```sh
pnpm --filter @iol/desktop-pet dev
```

En la Mac, para instalarla como aplicación de la barra de menús, ejecutá `pnpm --filter @iol/crypto-mcp build` y después `./apps/desktop-pet/install-macos.sh`. Abrí **IOL Pet** desde Aplicaciones de tu usuario. Si la abrís otra vez, Tori conserva la instancia que ya está activa. La instalación usa el Node y el MCP del workspace, así que conservá ambos en su ubicación y repetí la instalación si los movés. La app usa firma local y no se abre automáticamente al iniciar sesión.

El primer inicio compila el MCP de este workspace y GPUI. Si ya ejecutaste `pnpm build`, podés abrir la mascota con `./apps/desktop-pet/start.sh`. El lanzador prefiere el controlador Vulkan de NVIDIA cuando está instalado. GPUI informa la GPU al iniciar y la aplicación rechaza el renderizado por software.

## Uso

- Hacé clic en el toro para abrir el panel. Con clic secundario (dos dedos en el trackpad), Control + clic en Mac o doble clic se abre el mismo menú de **iol** junto al puntero. Tori queda fijo en violeta. Cerrá con Escape o con otro clic en el toro.
- Con el panel abierto, arrastrá el encabezado, una pestaña, una cotización o un espacio libre para mover el panel y a Tori juntos. Al soltar se guarda la posición. En **Editar lista**, arrastrar una fila cambia su orden.
- Para agrandar o achicar **Mi lista**, arrastrá los tres puntos de la esquina exterior del panel. La esquina cambia según dónde esté Tori. El panel conserva el tamaño cuando lo volvés a abrir y se ajusta al espacio de la pantalla.
- Arrastralo hasta un borde o elegí **Posición** en el menú. Podés dejarlo asomado a la izquierda o la derecha. Acercá el puntero para que salga y arrastralo hacia adentro para despegarlo. **Libre** también lo despega.
- En **Mi lista**, usá **+** para buscar por nombre o símbolo. También podés abrir el buscador con **⌘F** en Mac o **Ctrl+F** en Linux. **Editar** te permite quitar y reordenar símbolos. **Editar mi lista** está disponible desde la bandeja y con doble clic en Tori.
- **Guardar acá** o **⌘S** (Ctrl+S en Linux) guarda los cambios en este equipo. **Cancelar** descarta el borrador. La lista, la selección, las alertas y la posición quedan en `~/.config/iol/desktop-pet/` o en el directorio equivalente de `XDG_CONFIG_HOME`. Para guardar también en tu cuenta, elegí **Favoritos IOL** desde el editor.
- En listas iniciales de cripto se agregan una sola vez SPY (NYSE), GGAL (BCBA) y AAPL (NASDAQ) cuando hay precios disponibles. Esto solo cambia la lista local. Podés buscar SPY para elegir entre el ETF en dólares y el CEDEAR en pesos. Se consultan hasta 30 símbolos de mercado por vez, priorizando las alertas. El catálogo incluye cripto de Ripio Trade y referencias vigentes de CoinGecko, además de paneles de mercado, favoritos y tenencias de IOL en Argentina y Estados Unidos. La variación de cripto es de 24 h y combina los tramos del cruce. La hora es la del tramo más antiguo. Para los demás instrumentos se usa la variación informada por IOL. Las listas mixtas muestran el mercado y la moneda por fila. El guion indica datos faltantes.
- Elegí **Origen** (**ARS** en listas de cripto) para ver los precios en la moneda de origen o **USD** para consultar las referencias cripto de [CoinGecko](https://docs.coingecko.com/reference/coins-markets) en dólares. En USD, los instrumentos de IOL en pesos muestran una estimación marcada con **≈** al MEP vendedor de [DolarAPI](https://dolarapi.com/docs/argentina/operations/get-dolar-bolsa). Su variación se calcula en pesos. Los demás instrumentos conservan su moneda. La moneda de la vista queda preseleccionada al crear alertas de precio. Las puntas y simulaciones a precio de mercado mantienen la moneda original.
- En **Var.** elegí **24 h**, **7 días**, **30 días** o **1 año**. En listas mixtas, **Día** usa la variación informada por cada fuente. En cripto, los períodos largos de la vista en pesos usan la variación de CoinGecko en ARS junto al último de Ripio. La vista en dólares usa CoinGecko para todos los períodos. Si falta un dato, vas a ver un guion en esa fila. Las alertas de variación siguen el cambio original de la fuente.
- En acciones, CEDEAR y ETF de IOL, los períodos largos usan el cierre del mercado correspondiente en la fecha de referencia o el último anterior disponible dentro de los cinco días. Cuando falta una variación histórica en cripto en la moneda original, Tori puede comparar el último precio con una observación cercana, anterior o igual a la fecha de referencia. Guarda hasta 368 días de muestras en `~/.cache/iol/desktop-pet/history.json` con permisos privados. Las referencias de CoinGecko vencen a los 15 minutos.
- En **iol → Apariencia** podés elegir **Sistema**, **Claro** u **Oscuro**. El panel usa Liquid Glass nativo desde macOS 26 con un SDK compatible. El encabezado y el pie dejan ver el fondo, mientras que la tabla mantiene una superficie de lectura uniforme. Si activás **Reducir transparencia**, el fondo pasa a ser opaco.
- En la Mac, el menú **iol** indica el estado de la cuenta e incluye **Actualizar**. En **Movimientos** podés recorrer la actividad de los últimos siete días. Desde la barra de menús o la bandeja podés reducir el movimiento, pausar el seguimiento o salir. Ocultar la mascota mantiene los avisos. Pausar detiene las consultas hasta que las reanudes.
- El horario corresponde a la sesión regular de acciones del [calendario de NYSE](https://www.nyse.com/trade/hours-calendars) de 2026 a 2028, convertido a la hora de Buenos Aires. Incluye feriados y cierres anticipados programados. No detecta suspensiones imprevistas. Fuera de la cobertura muestra que el horario no está disponible.

## Favoritos de IOL

1. Abrí **Mi lista → Editar → Favoritos IOL** o **Favoritos de IOL** en el menú. Elegí una lista existente o poné nombre a la primera. Tori propone los cambios del borrador para la lista elegida.
2. Si un símbolo no aparece en el buscador de Tori, usá **Agregar en Favoritos IOL**. Podés sumar un ticker por mercado (BCBA, NASDAQ o NYSE) y elegir qué quitar. Las cripto y el orden de las filas se guardan solo en Tori.
3. Revisá el nombre de la lista, los símbolos y los mercados. Únicamente un clic en **Guardar en IOL** aplica el cambio a tu cuenta. Volver, cerrar el panel, apretar Enter o decir «confirmar» no lo envía.
4. Si la revisión vence o cambia la lista en IOL, volvé a leerla antes de preparar otro cambio. Cada alta o baja de una lista existente es independiente. Si la respuesta es incierta, verificá qué se guardó. Tori no vuelve a enviar cambios automáticamente.

## Alertas

- Entrá en **Alertas → Crear alerta** o seleccioná una fila de **Mi lista** y elegí **Crear alerta**. Podés cambiar de instrumento en el formulario sin tocar tu lista. Probá **−5 %** o **+5 %** para calcular un precio objetivo a partir del actual. También podés escribir el objetivo con coma decimal. Tori sugiere la dirección si hay una cotización. Revisala y elegí **Crear alerta** o apretá Enter.
- Las alertas de precio guardan su propia moneda. En cripto se usa Ripio en pesos y CoinGecko en USD. Si falta la cotización de Ripio al crear una alerta en pesos y hay una referencia pública, se indica CoinGecko y se conserva esa fuente para la alerta. Para los instrumentos en pesos, la opción USD usa el precio estimado al MEP. La referencia se controla cada minuto, aunque el proveedor puede actualizarla con menor frecuencia. Las alertas anteriores mantienen su moneda original.
- Podés seguir precio, variación, volumen y, cuando está disponible, rendimiento no realizado de una posición. **Cartera AR** estima la variación diaria de las posiciones argentinas sin efectivo ni flujos. En cripto el volumen es del primer tramo en 24 h.
- **Alertas** permite quitar reglas y activar o desactivar los avisos de dividendos. La primera lectura que cumpla la condición genera un aviso. La regla vuelve a quedar lista cuando se observa un valor del otro lado del umbral. Los datos faltantes no la reactivan. El control es cada minuto mientras la app está abierta y el seguimiento activo. Puede perder cruces entre consultas. Habilitá las notificaciones del sistema para recibir avisos fuera del panel.

## Compras

- **Comprar** abre el formulario en el modo marcado en el menú **iol** o al hacer doble clic en Tori. Cambiar de modo descarta la revisión pendiente. Al iniciar, Tori siempre vuelve a **Simular compras**.
- Con **Enviar órdenes a IOL** desmarcado, Tori usa una punta de compra o venta disponible. Para instrumentos de IOL sin puntas toma el último precio informado. Ingresá la cantidad, revisá el total y confirmá con un clic. Si cambió el precio recibido, hay que revisar de nuevo. Las referencias excluyen comisiones e impuestos. En simulación no se envían órdenes ni se modifican saldos.
- Para simular con precio límite, decí o escribí «Creame una orden de compra en BTC a 50 mil dólares». Tori completa USD 50.000 por BTC y pide la cantidad. Si ingresás 0,05, el total a ese precio es USD 2.500 sin comisiones. Es un cálculo local, no queda una orden pendiente en el mercado.
- Activar **Enviar órdenes a IOL** permite compras limitadas de instrumentos de BCBA, NASDAQ y NYSE. Elegí la cantidad entera y revisá el precio máximo por unidad en la moneda del instrumento, incluso si la lista está en USD. La orden vence hoy (hora de Buenos Aires) y usa liquidación T+1. Las cripto y las ventas quedan en simulación.
- **Revisar en IOL** solicita la estimación al bróker. Verificá símbolo, mercado, moneda, cantidad, límite, importe y cargos. Solo un clic en **Enviar orden a IOL** envía la orden. Enter, la voz y los gestos no pueden enviarla. Si vence la revisión o cambia la estimación se requiere otra revisión.
- Una orden enviada puede seguir pendiente. Si no se puede verificar el resultado, consultá el estado en IOL antes de iniciar otra compra. Tori no reintenta envíos.

### Probar alertas de compra y venta

Elegí **Demo** en el menú de Tori o **Probar** en Alertas. Para la venta, elegí **Probar alerta de venta** en macOS. Desde la terminal, usá `--demo-alert=buy` o `--demo-alert=sell`. El aviso usa valores ficticios de SPY. Podés consultar la conversión, ajustar la cantidad en pasos de 0,01 y elegir **Comprar** o **Vender**. Todo ocurre en memoria, sin crear alertas persistentes, modificar la cuenta ni enviar una orden al bróker.

En Mac, el ejemplo de compra abre una vista de cámara en la esquina. Un pulgar arriba durante un segundo completa la compra de ejemplo por la cantidad que figura en el aviso. La cámara se apaga al perder foco, cerrar el aviso, elegir vender o completar la compra. Si no hay cámara o permiso, usá los botones. Las alertas automáticas de precio no abren la cámara.

Fuera de la demo, las equivalencias en ARS y USD marcadas con **≈** se calculan al MEP de referencia disponible. El importe de la operación conserva su moneda. Los avisos de movimientos solo incluyen la moneda informada por el MCP, que omite los importes.

## Voz y gestos en la Mac

Mantené **Control + Opción + Espacio** o la barra inferior **Mantené para hablar**, esperá a que se active el micrófono y soltá al terminar. La primera vez, habilitá el micrófono y volvé a mantener apretado el botón. El dictado dura hasta 20 segundos y muestra un aura violeta y menta que se ensancha al hablar y vuelve a una línea fina durante las pausas. La barra se adapta al ruido de fondo. El efecto se dibuja en Metal solo mientras Tori te escucha. Con movimiento reducido aparece **Escuchando**. Probá «ver mi lista», «agregá Ethereum», «avisame cuando bitcoin baje de 85 millones», «simulá comprar dos ETH», «revisar», «confirmar» o «cancelar». Revisá el instrumento, el sentido y la cantidad antes de confirmar.

Para armar una alerta, probá «Creame una alerta para Ethereum», «Avisame cuando bitcoin baje de 40 mil dólares» o «Avisame si Ethereum sube un cinco por ciento». Tori te muestra el formulario para revisar. Decí «guardá la alerta» o hacé clic en **Crear alerta**. Si el símbolo coincide con varios instrumentos, elegí el mercado. Se conserva el objetivo al elegir el mercado.

También podés usar **Alertas → Escribir** o **⌘K** (**Ctrl+K** en Linux) con el panel abierto. Probá «Avisame si SPY llega a 700 dólares». Si Tori no interpreta un dictado desde una de las tres pestañas principales, podés corregir el texto y volver a intentarlo.

En Rex la app usa Whisper local con Metal. Necesita `/opt/homebrew/bin/whisper-cli` y el modelo [ggml-large-v3-turbo-q5_0.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-large-v3-turbo-q5_0.bin) en `~/.cache/iol-pet/`. También admite `ggml-small-q5_1.bin` como respaldo en la misma carpeta. La grabación se procesa en un directorio temporal privado que se elimina al finalizar o cancelar. El audio y la transcripción no se envían al MCP. Si no están instalados Whisper y su modelo, se usa el reconocimiento de Apple solo si tiene español disponible en el dispositivo. En ese caso macOS también pide permiso de reconocimiento de voz.

### Simular con cámara

Con **Enviar órdenes a IOL** desmarcado y el seguimiento activo, seleccioná el instrumento en **Mi lista**. Hacé doble clic en Tori o abrí el menú **iol** y elegí **Cámara y gestos → Comprar** o **Vender**. También podés elegir el lado y una cantidad inicial en el formulario de simulación y tocar **Cámara y gestos** junto a **Revisar**.

La cámara se abre directamente en el panel, sin tutorial. Si el borrador no tiene cantidad, la simulación empieza con una unidad. La cámara muestra la imagen espejada completa entre el resumen y los botones. Tori desactiva Encuadre centrado para mantener la imagen quieta y prioriza 1280 × 720 si la cámara lo permite. Para abrir más el encuadre en una Mac compatible, elegí **0,5×** en el [menú Video de macOS](https://support.apple.com/es-lamr/guide/mac-help/mchlp2980/mac). Si el panel pierde el foco, la cámara se apaga y se cancela la simulación.

Tori estima qué mano está más cerca por el tamaño visible de la palma. Solo marca esa mano y escucha sus gestos. Para evitar saltos, cambia de mano cuando otra palma se ve más de un 12 % más grande o cuando la anterior desaparece. Si se superponen y no las puede distinguir, pausa los gestos. Al cambiar de mano conserva la cantidad y reinicia el gesto en curso.

1. Al abrir la cámara, macOS puede pedirte permiso. Juntá el pulgar y el índice de una mano frente a la cámara.
2. Con los dedos juntos, subí la mano para sumar unidades o bajala para restar. Un movimiento corto cambia un paso. Tocá **Paso** para cambiar el incremento, que empieza en 0,01 si el precio y la cantidad lo permiten. Cuanto más te alejás del punto donde hiciste la pinza, más rápido cambia la cantidad. Para volver al ajuste fino, separá los dedos y hacé otra pinza a cualquier altura. Al soltar se conserva la cantidad. Se admiten hasta seis decimales y 1.000 unidades. El total tiene que llegar al menos a un centavo al redondear.
3. Mantené el pulgar hacia arriba un segundo para confirmar la simulación por la cantidad mostrada. La confirmación se cierra sola a los cuatro segundos. El pulgar hacia abajo cancela. También podés usar los botones.

Apple Vision procesa las manos localmente en la GPU. Tori usa la lógica compartida con [gesture-purchase](../gesture-purchase) para revisar y confirmar. La imagen de la cámara no se guarda ni se transmite. Si falta permiso o GPU, quedan los botones. Si cambia el instrumento, el lado o el precio al confirmar, hay que revisar la simulación otra vez. Los gestos no envían órdenes a IOL.

## Cuenta y avisos

La mascota abre el [MCP del monorepo](../crypto-mcp/README.md) por stdio y consulta `get_iol_account_activity`, `get_iol_watchlist`, `get_crypto_watchlist`, `get_crypto_market_snapshot` y `get_mep_reference`. Sin credenciales funcionan el calendario y las referencias de cripto.

Para conectar una cuenta desde la tailnet, configurá una clave de lectura para actividad y lista en el servidor con `IOL_MCP_ACTIVITY_KEY`. Creá `~/.config/iol/crypto-mcp/pet.env` con permisos 600 antes de instalar la app. Guardá ahí esa clave como `IOL_MCP_HTTP_KEY` y la URL del servidor como `IOL_MCP_HTTP_URL` (por ejemplo, `http://100.95.108.125:8787/mcp`). La mascota consulta actividad, favoritos y tenencias sin recibir la contraseña ni la clave operativa. Si omitís la URL se usa el puerto local 8787. El lanzador de desarrollo también admite el archivo local `http.env` cuando no hay un `pet.env`. El servidor compartido tiene que seguir en ejecución.

Para habilitar la edición usá el [acceso de favoritos del MCP](../crypto-mcp/README.md) y un segundo archivo privado `~/.config/iol/crypto-mcp/favorites.env` con permisos 600. Guardá ahí la URL en `IOL_MCP_HTTP_URL` y la clave limitada de favoritos en `IOL_MCP_HTTP_KEY`. Mantené la clave principal en el servidor. Tori abre este proceso solo al entrar en favoritos. Si falta el archivo, el editor local sigue disponible. Podés indicar otra ruta absoluta con `IOL_MCP_FAVORITES_KEY_FILE`.

Para compras, configurá el servidor con `IOL_MODE=confirm` y una clave exclusiva `IOL_MCP_PURCHASES_KEY`. En el equipo de Tori, guardá solo esa clave como `IOL_MCP_HTTP_KEY` y la URL del servidor como `IOL_MCP_HTTP_URL` en `~/.config/iol/crypto-mcp/purchases.env` con permisos 600. La ruta se puede cambiar con `IOL_MCP_PURCHASES_KEY_FILE`. Tratá ese archivo como una credencial operativa. El permiso es independiente del acceso a actividad y favoritos.

Para elegir otra configuración de lectura, definí una de estas variables antes del arranque. Tienen prioridad sobre la detección automática en este orden.

| Variable | Uso |
| --- | --- |
| `IOL_MCP_HTTP_KEY_FILE` | Ruta al archivo de la clave del MCP compartido. |
| `IOL_API_ACCESS_TOKEN_FILE` | Ruta a un archivo de texto con el token REST de IOL sin el prefijo Bearer. Reemplazá el contenido al renovarlo. La mascota vuelve a leerlo en cada consulta. |
| `IOL_API_ACCESS_TOKEN` | Token REST de IOL inyectado en el proceso. Reiniciá la mascota cuando lo cambies. |

Guardá los archivos fuera del repositorio con permisos 600 o 400. Reiniciá la mascota al cambiar de cuenta.

El seguimiento consulta los últimos siete días de la cuenta argentina cada minuto. La primera lectura sirve como referencia. Después, cada movimiento nuevo o cambio de estado genera un aviso con tipo, símbolo si corresponde, estado y moneda. El escritorio puede conservar esas notificaciones. La mascota mantiene la comparación en memoria y omite los importes. Al reiniciar toma otra referencia. Pueden quedar fuera los cambios intermedios entre consultas y las órdenes anteriores a la ventana de siete días.

El arte es original, inspirado en las reacciones de [Clawd on Desk](https://github.com/rullerzhou-afk/clawd-on-desk). La interfaz sigue el [sistema visual del proyecto](../../DESIGN_SYSTEM.md) y usa Barlow con su [licencia OFL](assets/OFL.txt).
