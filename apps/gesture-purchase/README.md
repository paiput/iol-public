# Compra con gestos

Simulador y widget ES para abrir desde la mascota de IOL. No lee cookies, no usa la sesión de mercado de `apps/api` y no envía órdenes. La aplicación anfitriona aporta la sesión del usuario, el instrumento y la estimación.

## Probar con tu mascota desde el paquete

Descargá `iol-gesture-purchase-0.1.0-beta.1.tgz` de la prerelease privada de GitHub y dejalo en la raíz de tu proyecto web. No hace falta una cuenta de IOL ni configurar un registro de paquetes.

```sh
pnpm add ./iol-gesture-purchase-0.1.0-beta.1.tgz
pnpm exec iol-gestures
pnpm dev
```

El segundo comando copia la demo y el detector en `public/iol-gestures/`. Si usás otra carpeta estática, pasala como argumento: `pnpm exec iol-gestures static`. Volvé a ejecutar el comando cuando actualices el paquete. Abrí `/iol-gestures/index.html` en tu servidor local para probar sin integrar nada.

Para abrir la simulación de AAPL desde tu propia mascota, ejecutá esto cuando el botón ya esté montado:

```js
import { mountGestureDemo } from "@iol/gesture-purchase";

const mascot = document.querySelector("#mascot");
if (!(mascot instanceof HTMLElement)) throw new Error("Missing mascot button");
const unmount = mountGestureDemo(mascot);
```

Reemplazá `#mascot` por tu selector. Llamá a `unmount()` al desmontar el botón. En React, devolvé `mountGestureDemo(button)` desde `useEffect` cuando tengas el elemento. Si el sitio no sirve desde la raíz, pasá `{ visionBaseUrl: "/mi-app/iol-gestures/vision/" }` como segundo argumento. No subas los archivos generados al repo.

## Probar desde el monorepo

[Prepará el repositorio e instalá las dependencias](../../docs/local-development.md#preparar-el-repositorio). Desde la raíz, ejecutá `pnpm --filter @iol/gesture-purchase dev`. Abrí la dirección local que imprime Vite. El primer arranque descarga el modelo de MediaPipe y valida su SHA-256. En el navegador, el modelo y WASM se sirven localmente. La cámara requiere localhost o HTTPS.

1. Elegí AAPL, GGAL o AL30. Los precios, límites y comisiones son ficticios. Sin sesión simulada, el botón queda deshabilitado.
2. Tocá la mascota provisoria. Permití la cámara y mantené las manos visibles, con buena luz. Cuando el detector las ubique, vas a ver el trazado de los dedos, la punta del pulgar resaltada y la cantidad de manos. Si no hay permiso, podés reintentar o usar los botones.
3. Mostrá una palma abierta con los dedos hacia arriba para sumar un lote, dos para sumar cinco o dos con los dedos hacia abajo para restar uno. Retirá las manos entre ajustes. La cantidad inicial es el mínimo del instrumento.
4. Sostené 👍 con una mano o las dos durante un segundo para revisar. Podés pasar directamente de ajustar la cantidad a 👍. Abrí las manos frente a la cámara hasta que desaparezca el aviso y repetí 👍 para confirmar. Si usás dos manos, hacé el mismo gesto con ambas. Perder el seguimiento no habilita el segundo gesto. 👎 cancela en ambos pasos. También podés volver a editar o cerrar con Escape.

## Conectar el contexto de la ficha

Con el paquete instalado y los recursos copiados, reemplazá `mountGestureDemo` por `mountGesturePurchase`. Sin empaquetador, también podés importar desde `/iol-gestures/widget.js`. La página anfitriona debe cargar Barlow y permitir cámara, scripts, estilos del diálogo y WebAssembly. El diálogo usa Shadow DOM y no requiere un framework.

```js
import { mountGesturePurchase } from "@iol/gesture-purchase";

const unmount = mountGesturePurchase(mascotButton, {
  visionBaseUrl: "/iol-gestures/vision/",
  getContext() {
    const session = readCurrentSession();
    const instrument = readCurrentInstrument();
    if (!session?.isAuthenticated || !instrument?.canBuy) return null;

    return {
      sessionKey: session.publicRevision,
      instrumentId: instrument.id,
      symbol: instrument.symbol,
      name: instrument.name,
      currency: instrument.currency,
      minimum: instrument.minimum,
      step: instrument.lotSize,
      maximum: instrument.maximum,
      estimate: (quantity) => instrument.estimatePurchase(quantity),
    };
  },
  onConfirmed: (draft) => showSimulatedPurchase(draft),
  onUnavailable: () => showMessage("Revisá tu sesión y el instrumento."),
});
```

`mascotButton` y las funciones del ejemplo pertenecen al sitio; no hay selectores ni endpoints supuestos. Llamá a `unmount()` al desmontar la pantalla. El paquete exporta los tipos `PurchaseOptions`, `PurchaseContext`, `Estimate` y `PurchaseDraft`.

- `getContext()` lee estado local sincrónico al abrir, cada 500 ms y antes de actuar. Devolvé `null` fuera de una ficha habilitada. `sessionKey` es un identificador no secreto que cambia al cambiar de cuenta o sesión, nunca un token. `instrumentId` debe diferenciar mercado y plazo. Un cambio de sesión, instrumento, moneda o límites cierra el diálogo.
- `minimum`, `step` y `maximum` son cantidades enteras positivas. `estimate(quantity)` devuelve `{ priceMinor, priceBasis, feesMinor, totalMinor }`. Importes enteros en centavos de ARS o USD; `priceBasis` indica la cantidad cotizada (p. ej., 100 nominales). El total incluye las comisiones. Usá la estimación vigente del sitio. Si cambia durante la revisión, se exige otra confirmación.
- `onConfirmed` entrega un borrador de simulación una sola vez, sin credenciales. La cámara se apaga al confirmar, cerrar, ocultar la pestaña o perder contexto. Operar de verdad requiere integrar el flujo autorizado de IOL y revalidar cuenta, permisos, precio, saldo, límites e idempotencia en el servidor. Un gesto no autentica al usuario.
