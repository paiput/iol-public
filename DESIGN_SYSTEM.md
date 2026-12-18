# IOL — Design System para proyectos

> Especificación reutilizable para diseño UI, frontend y asistentes de código. Reconstrucción no oficial basada en el relevamiento del toolkit público de IOL y los tokens exportados previamente. No equivale a la librería interna de IOL ni concede derechos sobre sus activos de marca.

## 1. Instrucciones de implementación

- Usar este archivo como fuente de verdad visual del proyecto. Priorizar tokens sobre valores aislados; reutilizar componentes antes de crear variantes nuevas.
- Tema predeterminado: IOL Inversiones, claro. Usar el tema oscuro cuando el proyecto lo requiera; no mezclar paletas de submarcas sin justificación.
- Mantener Barlow como familia principal, jerarquía tipográfica definida, espaciado en múltiplos de 4 px y diseño responsive.
- Usar violeta eléctrico para acciones principales, azul noche para texto y menta como acento; nunca menta como texto sobre fondo blanco.
- Mantener una interfaz limpia, con agrupaciones funcionales, navegación predecible y pocas sombras. Evitar gradientes, efectos de vidrio y colores arbitrarios salvo que el proyecto los requiera.
- Aplicar estados de interacción, carga, error, vacío, deshabilitado y foco visible. No depender exclusivamente del color para transmitir información.
- Adaptar componentes al stack existente; no introducir dependencias o cambiar la arquitectura del proyecto sin necesidad.
- Para productos en Argentina, usar español rioplatense, formato `es-AR`, importes con moneda explícita y números tabulares.

**Procedencia:** los fundamentos y las paletas se conservan del relevamiento previo, que los atribuye al toolkit público. Los nombres de variables, roles semánticos, sombras, especificaciones de componentes y reglas de implementación son propuestas de reconstrucción. No se revalidó el sitio en esta exportación.

## 2. Tipografía

- Familia principal: **Barlow**, licencia SIL Open Font License 1.1, gratuita para uso comercial.
- Familia complementaria opcional: **Inter**, también gratuita. No sustituir Barlow por defecto.
- Fallback: `"Barlow", sans-serif`.
- Pesos disponibles: 100–900, normal e itálica; cargar sólo los utilizados. Para producción puede alojarse localmente respetando su licencia.
- [Barlow en Google Fonts](https://fonts.google.com/specimen/Barlow) · [Inter](https://fonts.google.com/specimen/Inter).

| Estilo | Tamaño | Peso | Line height |
|---|---:|---:|---:|
| Display | 56 px | 600 | 1.02 |
| Heading 1 | 38 px | 600 | 1.1 |
| Heading 2 | 26 px | 600 | 1.2 |
| Heading 3 | 19 px | 500 | 1.3 |
| Body | 16 px | 400 | 1.6 |
| Body Small | 14 px | 400 | 1.55 |
| Data | 16 px | 600 | 1.4 |
| Legal | 12 px | 400 | 1.5 |

Usar headings semánticos HTML independientemente del estilo visual. Para etiquetas, usar Body Small con peso 500 como variante propuesta. Para cotizaciones y balances, usar `font-variant-numeric: tabular-nums`.

## 3. Paletas primitivas

33 entradas de marca (algunos HEX se repiten entre paletas). Los nombres de tokens son propios de esta reconstrucción.

### IOL Inversiones

| Token CSS | HEX |
|---|---|
| `--color-inv-violeta` | `#1E0069` |
| `--color-inv-noche` | `#070542` |
| `--color-inv-electrico` | `#2309D6` |
| `--color-inv-medio` | `#5D51FC` |
| `--color-inv-lavanda` | `#9696FF` |
| `--color-inv-durazno` | `#FFAF5C` |
| `--color-inv-menta` | `#00FFB3` |
| `--color-inv-hueso` | `#F4F4FF` |
| `--color-inv-gris` | `#606060` |

### IOL invertironline

| Token CSS | HEX |
|---|---|
| `--color-iol-profundo` | `#290C56` |
| `--color-iol-oscuro` | `#3D1B88` |
| `--color-iol-electrico` | `#6439FF` |
| `--color-iol-medio` | `#6D56FE` |
| `--color-iol-purpura` | `#8801FF` |
| `--color-iol-lavanda` | `#9696FF` |
| `--color-iol-menta` | `#00FFB3` |
| `--color-iol-gris` | `#606060` |

### IOL cripto

| Token CSS | HEX |
|---|---|
| `--color-cri-noche` | `#08002A` |
| `--color-cri-profundo` | `#070542` |
| `--color-cri-violeta` | `#6D56FE` |
| `--color-cri-lavanda` | `#9696FF` |
| `--color-cri-menta` | `#00FFB3` |
| `--color-cri-amarillo` | `#FFDD00` |
| `--color-cri-gris` | `#B0B0B0` |
| `--color-cri-claro` | `#EFEFEF` |

### IOL academy

| Token CSS | HEX |
|---|---|
| `--color-aca-violeta` | `#35219F` |
| `--color-aca-profundo` | `#070542` |
| `--color-aca-electrico` | `#6439FF` |
| `--color-aca-lavanda` | `#9696FF` |
| `--color-aca-ambar` | `#FFBB00` |
| `--color-aca-amarillo` | `#FFDD00` |
| `--color-aca-coral` | `#ED504C` |
| `--color-aca-naranja` | `#FA7B4E` |

## 4. Tokens semánticos (propuestos)

Usar estos roles en componentes en lugar de los primitivos.

| Token CSS | Valor resuelto |
|---|---|
| `--action-primary` | `#2309D6` |
| `--action-hover` | `#5D51FC` |
| `--background-brand` | `#1E0069` |
| `--background-dark` | `#070542` |
| `--background-default` | `#FFFFFF` |
| `--background-subtle` | `#F4F4FF` |
| `--text-primary` | `#070542` |
| `--text-secondary` | `#606060` |
| `--text-inverse` | `#FFFFFF` |
| `--accent-primary` | `#00FFB3` |
| `--accent-secondary` | `#FFAF5C` |
| `--icon-on-dark` | `#9696FF` |
| `--success-light` | `#087A55` |
| `--success-dark` | `#00FFB3` |
| `--error-light` | `#C62828` |
| `--error-dark` | `#FF7474` |
| `--warning-light` | `#946000` |
| `--warning-dark` | `#FFAF5C` |
| `--info-light` | `#2309D6` |
| `--info-dark` | `#9696FF` |
| `--neutral-light` | `#606060` |
| `--neutral-dark` | `#B0B0B0` |
| `--disabled-light` | `#E5E5EF` |
| `--disabled-dark` | `#3A365F` |
| `--border-light` | `#DDDDEB` |
| `--border-dark` | `#3A365F` |

### Temas y contraste

| Rol | Claro | Oscuro (propuesto) |
|---|---|---|
| Canvas | `#F4F4FF` | `#070542` |
| Surface | `#FFFFFF` | `#1E0069` |
| Texto principal | `#070542` | `#FFFFFF` |
| Texto secundario | `#606060` | `#B0B0B0` |
| Acción principal | `#2309D6` / texto blanco | `#00FFB3` / texto `#070542` |
| Focus | `#2309D6` | `#9696FF` |
| Borde decorativo | `#DDDDEB` | `#3A365F` |
| Borde de control (propuesto) | `#808090` | `#9696FF` |

Los pares blanco/violeta eléctrico (10.09:1), blanco/violeta medio (5.19:1) y azul noche/menta (14.38:1) cumplen AA para texto normal. Los bordes decorativos claros no alcanzan 3:1 sobre blanco; usar bordes de control de mayor contraste cuando sean necesarios para identificar un input. Validar todos los estados en ambos temas.

## 5. Espaciado, radios y layout

| Token | Valor |
|---|---:|
| `--space-1` | 4 px |
| `--space-2` | 8 px |
| `--space-3` | 12 px |
| `--space-4` | 16 px |
| `--space-5` | 24 px |
| `--space-6` | 32 px |
| `--space-7` | 48 px |
| `--space-8` | 64 px |
| `--space-9` | 96 px |

| Radio | Valor | Uso |
|---|---:|---|
| none | 0 px | Tablas, divisores |
| sm | 6 px | Botones, inputs |
| md | 10 px | Cards |
| lg | 16 px | Modales, contenedores |
| full | 999 px | Chips, avatares |

- Desktop: 12 columnas, gutter 24 px, contenedor máximo de 1200 px.
- Mobile: 4 columnas, margen lateral 16 px.
- Breakpoints: XS 480 px, SM 768 px, MD 1024 px, LG 1280 px. Implementación propuesta mobile-first usando `min-width`.
- En mobile, apilar columnas, permitir desplazamiento horizontal en tablas anchas y evitar truncar datos financieros esenciales. Usar sidebar en desktop y navegación compacta en mobile cuando corresponda.

### Elevación (propuesta)

| Token | CSS | Uso |
|---|---|---|
| sm | `0 2px 4px rgba(7,5,66,.08)` | Superficie leve |
| md | `0 4px 12px rgba(7,5,66,.12)` | Dropdown, popover |
| lg | `0 12px 24px rgba(7,5,66,.20)` | Modal, overlay |

## 6. Iconografía y motion

- Biblioteca gratuita alternativa: [Lucide](https://lucide.dev/). No es la iconografía original de IOL.
- ViewBox 24 × 24 px, área efectiva 20 × 20 px, padding 2 px, `fill="none"`, `stroke="currentColor"`, extremos redondeados.
- Tamaños: 16, 20, 24 y 32 px. Stroke estándar 1.6 px; a 16 px usar 2 px; a 32 px usar 1.4 px.
- Iconos decorativos: `aria-hidden="true"`; botones de icono: nombre accesible.

| Motion | Duración | Easing |
|---|---:|---|
| Exit | 120 ms | `cubic-bezier(.4,0,1,1)` |
| Enter | 200 ms | `cubic-bezier(0,0,.2,1)` |
| Transition | 320 ms | `cubic-bezier(.2,.8,.2,1)` |
| Emphasis | 480 ms | `cubic-bezier(.34,1.3,.64,1)` |

Usar motion para comunicar cambios de estado, no para decorar información crítica. Respetar `prefers-reduced-motion`.

## 7. Componentes (especificaciones propuestas)

| Componente | Alto | Radio | Padding horizontal |
|---|---:|---:|---:|
| Button SM | 32 px | 6 px | 12 px |
| Button MD | 40 px | 6 px | 16 px |
| Button LG | 48 px | 6 px | 24 px |
| Input / Select | 48 px | 6 px | 12 px |
| Checkbox | 20 px visual | 4 px | — |
| Radio | 20 px visual | full | — |
| Chip | 28 px | full | 12 px |
| Table row | 56 px | 0 px | 16 px |
| Card | auto | 10 px | 24 px |
| Modal | auto | 16 px | 24 px |
| Tooltip | auto | 6 px | 8 px |
| Alert | auto | 6 px | 16 px |

En controles pequeños, ampliar el área interactiva sin modificar necesariamente su dimensión visual; objetivo táctil 44 × 44 px.

### Buttons

| Variante | Default | Hover / pressed |
|---|---|---|
| Primary | Fondo `#2309D6`, texto blanco | Hover `#5D51FC`, pressed `#1E0069` |
| Secondary | Fondo transparente, borde y texto `#2309D6` | Fondo `#F4F4FF` |
| Tertiary | Sin borde, texto `#2309D6` | Subrayado o fondo sutil |
| Accent | Fondo `#00FFB3`, texto `#070542` | Mantener contraste, feedback visible |
| Destructive | Fondo `#C62828`, texto blanco | Fondo más oscuro |

Texto 16 px / 500, gap icono-texto 8 px. Usar verbo de acción. Focus ring de 2 px con offset de 2 px; disabled sin acción; loading conserva ancho, spinner y nombre accesible. Una acción primaria dominante por grupo lógico.

### Forms

- Label visible encima del campo (14 px / 500); placeholder no reemplaza el label.
- Input: fondo surface, borde de control, texto principal, radio sm; focus en violeta eléctrico.
- Error: borde y mensaje de error, `aria-invalid`, vínculo al texto de ayuda mediante `aria-describedby`.
- Estados: default, hover, focus, filled, error, disabled, readonly, loading cuando aplique.
- Select, checkbox, radio, switch, slider, password, search, date picker y currency input comparten reglas de espaciado y foco.

### Navigation

- Header, sidebar, bottom navigation, tabs, breadcrumb, pagination.
- Estado activo mediante color más indicador visible y `aria-current` donde corresponda. Tabs con navegación por teclado. No usar etiquetas ambiguas.

### Data display

- Cards: surface, radio md, padding 24 px (16 px en mobile), gap 12–16 px; evitar sombra excesiva.
- Tables: encabezado Body Small / 500, filas de 56 px como referencia; números alineados a derecha y tabulares. Incluir sorting, pagination, loading, empty y error según necesidad.
- Chips y badges: 12–14 px, peso 500, radio full; estados semánticos acompañados por texto o icono.
- Avatar, accordion, list item, divider, tooltip: mantener tokens comunes y jerarquía clara.

### Feedback y overlays

- Alert, toast, snackbar: icono, título o mensaje, variante info/success/warning/error; permitir cierre cuando proceda. No ocultar errores que requieran resolución.
- Skeleton y spinner: evitar saltos de layout, anunciar carga relevante, respetar reducción de movimiento.
- Modal, drawer, bottom sheet, popover: gestionar foco, restaurarlo al cerrar, cierre con Escape cuando aplique; título accesible. Los diálogos modales requieren focus trap.
- Empty state: explicar qué falta y ofrecer una acción útil cuando exista. Error state: describir el problema y recuperación posible.

## 8. Patrones financieros

| Componente | Reglas de diseño |
|---|---|
| Balance Card | Etiqueta, importe dominante, moneda, fecha/variación; opción de ocultar saldo si se necesita |
| Asset Row | Ticker, nombre, mercado/moneda, cotización, variación con signo |
| Price Variation | Positivo `#087A55`, negativo `#C62828` en claro; menta y `#FF7474` en oscuro; siempre signo explícito |
| Portfolio Chart | Línea violeta en claro, alto contraste en oscuro; ejes, periodo, tooltip, estado sin datos |
| Order Summary | Instrumento, cantidad, moneda, precio, comisiones, total y confirmación |
| Currency Selector | Diferenciar ARS/USD explícitamente; nunca inferir moneda sólo del símbolo `$` |
| Market Status | Texto de mercado abierto/cerrado y hora o fecha cuando esté disponible |

Datos de demostración deben estar etiquetados como ficticios. No mostrar precios, balances ni variaciones inventadas como reales. Diferenciar cotizaciones en tiempo real y diferidas. Para dinero real, no usar aritmética binaria de punto flotante como fuente de verdad; conservar precisión decimal o unidades menores según el instrumento.

```ts
const formatARS = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'ARS', currencyDisplay: 'code',
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const formatUSD = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'USD', currencyDisplay: 'code',
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const formatVariation = new Intl.NumberFormat('es-AR', {
  style: 'percent', signDisplay: 'exceptZero',
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
// formatVariation recibe una proporción: 0.0241 equivale a +2,41 %.
```

## 9. Identidad y contenido

- Logotipo: versión de color sobre claro y blanca sobre oscuro; favicon con isotipo. Relevamiento previo: tamaño digital recomendado 26 px, mínimo 16 px e impresión 20 mm de ancho; comprobar las reglas del activo particular antes de publicar.
- Fotografía: personas reales, luz natural; overlay oscuro de referencia 45 %, ajustado según contraste real.
- Ilustración: geometría simple y paleta de marca.
- Voz: directa, clara, rioplatense. Usar verbos como «Ingresá», «Comprá», «Transferí» cuando corresponda.
- No presentar proyectos independientes como aplicaciones oficiales de IOL. Usar logos originales sólo si se cuenta con autorización aplicable.

## 10. CSS base listo para reutilizar

Copiar el bloque a `src/styles/tokens.css` (o equivalente). El CSS incluye las cuatro paletas, fundamentos, semántica propuesta y reducción de movimiento. Las variables `--ui-*` agregan una capa de tema para que los componentes no tengan que conocer los HEX.

```css
/* IOL — reconstrucción no oficial. Fuente: https://iolinversiones.com/toolkit. */
/* Colores, tipografía, spacing, radios, layout y motion: valores publicados. */
@import url('https://fonts.googleapis.com/css2?family=Barlow:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap');
:root {
  --font-brand: "Barlow", sans-serif;

  /* inv */
  --color-inv-violeta: #1E0069;
  --color-inv-noche: #070542;
  --color-inv-electrico: #2309D6;
  --color-inv-medio: #5D51FC;
  --color-inv-lavanda: #9696FF;
  --color-inv-durazno: #FFAF5C;
  --color-inv-menta: #00FFB3;
  --color-inv-hueso: #F4F4FF;
  --color-inv-gris: #606060;

  /* iol */
  --color-iol-profundo: #290C56;
  --color-iol-oscuro: #3D1B88;
  --color-iol-electrico: #6439FF;
  --color-iol-medio: #6D56FE;
  --color-iol-purpura: #8801FF;
  --color-iol-lavanda: #9696FF;
  --color-iol-menta: #00FFB3;
  --color-iol-gris: #606060;

  /* cri */
  --color-cri-noche: #08002A;
  --color-cri-profundo: #070542;
  --color-cri-violeta: #6D56FE;
  --color-cri-lavanda: #9696FF;
  --color-cri-menta: #00FFB3;
  --color-cri-amarillo: #FFDD00;
  --color-cri-gris: #B0B0B0;
  --color-cri-claro: #EFEFEF;

  /* aca */
  --color-aca-violeta: #35219F;
  --color-aca-profundo: #070542;
  --color-aca-electrico: #6439FF;
  --color-aca-lavanda: #9696FF;
  --color-aca-ambar: #FFBB00;
  --color-aca-amarillo: #FFDD00;
  --color-aca-coral: #ED504C;
  --color-aca-naranja: #FA7B4E;
  --type-display-size: 56px;
  --type-display-weight: 600;
  --type-display-line-height: 1.02;
  --type-heading-1-size: 38px;
  --type-heading-1-weight: 600;
  --type-heading-1-line-height: 1.1;
  --type-heading-2-size: 26px;
  --type-heading-2-weight: 600;
  --type-heading-2-line-height: 1.2;
  --type-heading-3-size: 19px;
  --type-heading-3-weight: 500;
  --type-heading-3-line-height: 1.3;
  --type-body-size: 16px;
  --type-body-weight: 400;
  --type-body-line-height: 1.6;
  --type-body-small-size: 14px;
  --type-body-small-weight: 400;
  --type-body-small-line-height: 1.55;
  --type-data-size: 16px;
  --type-data-weight: 600;
  --type-data-line-height: 1.4;
  --type-legal-size: 12px;
  --type-legal-weight: 400;
  --type-legal-line-height: 1.5;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;
  --space-8: 64px;
  --space-9: 96px;
  --radius-none: 0px;
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 16px;
  --radius-full: 999px;
  --layout-max-width: 1200px;
  --layout-gutter: 24px;
  --layout-mobile-margin: 16px;
  --layout-xs: 480px;
  --layout-sm: 768px;
  --layout-md: 1024px;
  --layout-lg: 1280px;
  --layout-desktop-columns: 12;
  --layout-mobile-columns: 4;
  --motion-exit-duration: 120ms;
  --motion-exit-easing: cubic-bezier(.4,0,1,1);
  --motion-enter-duration: 200ms;
  --motion-enter-easing: cubic-bezier(0,0,.2,1);
  --motion-transition-duration: 320ms;
  --motion-transition-easing: cubic-bezier(.2,.8,.2,1);
  --motion-emphasis-duration: 480ms;
  --motion-emphasis-easing: cubic-bezier(.34,1.3,.64,1);

  /* Semántica y sombras propuestas; no son tokens oficiales internos. */
  --action-primary: var(--color-inv-electrico);
  --action-hover: var(--color-inv-medio);
  --background-brand: var(--color-inv-violeta);
  --background-dark: var(--color-inv-noche);
  --background-default: #FFFFFF;
  --background-subtle: var(--color-inv-hueso);
  --text-primary: var(--color-inv-noche);
  --text-secondary: var(--color-inv-gris);
  --text-inverse: #FFFFFF;
  --accent-primary: var(--color-inv-menta);
  --accent-secondary: var(--color-inv-durazno);
  --icon-on-dark: var(--color-inv-lavanda);
  --success-light: #087A55;
  --success-dark: var(--color-inv-menta);
  --error-light: #C62828;
  --error-dark: #FF7474;
  --warning-light: #946000;
  --warning-dark: var(--color-inv-durazno);
  --info-light: var(--color-inv-electrico);
  --info-dark: var(--color-inv-lavanda);
  --neutral-light: var(--color-inv-gris);
  --neutral-dark: var(--color-cri-gris);
  --disabled-light: #E5E5EF;
  --disabled-dark: #3A365F;
  --border-light: #DDDDEB;
  --border-dark: #3A365F;
  --shadow-sm: 0 2px 4px rgba(7, 5, 66, .08);
  --shadow-md: 0 4px 12px rgba(7, 5, 66, .12);
  --shadow-lg: 0 12px 24px rgba(7, 5, 66, .20);
}

.iol-financial-number { font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: reduce) {
  :root { --motion-exit-duration: 0ms; --motion-enter-duration: 0ms; --motion-transition-duration: 0ms; --motion-emphasis-duration: 0ms; }
}

:root {
  color-scheme: light;
  --ui-canvas: var(--background-subtle);
  --ui-surface: var(--background-default);
  --ui-text: var(--text-primary);
  --ui-muted: var(--text-secondary);
  --ui-primary: var(--action-primary);
  --ui-primary-text: var(--text-inverse);
  --ui-primary-hover: var(--action-hover);
  --ui-primary-pressed: var(--background-brand);
  --ui-focus: var(--action-primary);
  --ui-border: var(--border-light);
  --ui-control-border: #808090;
  --ui-success: var(--success-light);
  --ui-error: var(--error-light);
  --ui-warning: var(--warning-light);
  --ui-info: var(--info-light);
  --ui-disabled: var(--disabled-light);
}
[data-theme="dark"] {
  color-scheme: dark;
  --ui-canvas: var(--background-dark);
  --ui-surface: var(--background-brand);
  --ui-text: var(--text-inverse);
  --ui-muted: var(--neutral-dark);
  --ui-primary: var(--accent-primary);
  --ui-primary-text: var(--background-dark);
  --ui-primary-hover: #75FFD4;
  --ui-primary-pressed: #00D99A;
  --ui-focus: var(--icon-on-dark);
  --ui-border: var(--border-dark);
  --ui-control-border: var(--icon-on-dark);
  --ui-success: var(--success-dark);
  --ui-error: var(--error-dark);
  --ui-warning: var(--warning-dark);
  --ui-info: var(--info-dark);
  --ui-disabled: var(--disabled-dark);
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--font-brand);
  font-size: var(--type-body-size);
  line-height: var(--type-body-line-height);
  color: var(--ui-text);
  background: var(--ui-canvas);
}
button, input, select, textarea { font: inherit; }
:focus-visible { outline: 2px solid var(--ui-focus); outline-offset: 2px; }
.iol-container {
  width: min(calc(100% - 2 * var(--layout-mobile-margin)), var(--layout-max-width));
  margin-inline: auto;
}
.iol-card {
  background: var(--ui-surface);
  border: 1px solid var(--ui-border);
  border-radius: var(--radius-md);
  padding: var(--space-5);
}
.iol-button {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: var(--space-2);
  min-height: 48px;
  padding: var(--space-2) var(--space-5);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  font-weight: 500;
  cursor: pointer;
  background: var(--ui-primary);
  color: var(--ui-primary-text);
  transition: background-color var(--motion-enter-duration) var(--motion-enter-easing);
}
.iol-button:hover:not(:disabled) { background: var(--ui-primary-hover); }
.iol-button:active:not(:disabled) { background: var(--ui-primary-pressed); }
.iol-button:disabled { background: var(--ui-disabled); color: var(--ui-muted); cursor: not-allowed; }
.iol-input {
  width: 100%;
  min-height: 48px;
  padding: var(--space-2) var(--space-3);
  background: var(--ui-surface);
  color: var(--ui-text);
  border: 1px solid var(--ui-control-border);
  border-radius: var(--radius-sm);
}
.iol-input[aria-invalid="true"] { border-color: var(--ui-error); }
@media (max-width: 767px) {
  .iol-card { padding: var(--space-4); }
}
```

## 11. Arquitectura y stack

Estructura de referencia, adaptar al framework y repositorio existente:

```text
DESIGN_SYSTEM.md
src/
  styles/
    tokens.css
    globals.css
  components/
    ui/           # Button, Input, Card, Dialog, Tabs...
    financial/    # AssetRow, BalanceCard, PortfolioChart...
    layout/       # Header, Sidebar, BottomNav...
  lib/
    formatters.ts
  features/       # funcionalidades del dominio
```

Recursos gratuitos opcionales: [Lucide](https://lucide.dev/), [Radix UI](https://www.radix-ui.com/), [shadcn/ui](https://ui.shadcn.com/), [Lightweight Charts](https://tradingview.github.io/lightweight-charts/), CSS o [Tailwind CSS](https://tailwindcss.com/). Revisar sus licencias y condiciones de atribución aplicables. No son dependencias obligatorias. En Tailwind, mapear los roles semánticos a utilidades en lugar de repetir HEX.

## 12. Checklist de aceptación

- [ ] Barlow cargada y escala tipográfica consistente.
- [ ] Colores y dimensiones referencian tokens; no hay valores arbitrarios repetidos.
- [ ] Layout responsive, sin scroll horizontal accidental a 320 px.
- [ ] Componentes reutilizables con estados de interacción y feedback completos.
- [ ] Contraste WCAG AA: 4.5:1 para texto normal, 3:1 para texto grande y elementos no textuales relevantes.
- [ ] Navegación por teclado, foco visible, labels y nombres accesibles.
- [ ] Áreas táctiles adecuadas, zoom y reducción de movimiento.
- [ ] Formato financiero y moneda explícita; datos ficticios identificados.
- [ ] Tema claro y oscuro probados si ambos se implementan.
- [ ] Assets con licencias y autorizaciones verificadas.
- [ ] No se atribuyen componentes propuestos al sistema oficial de IOL.

## 13. Prompt de arranque para asistentes de código

> Implementá el proyecto siguiendo `DESIGN_SYSTEM.md` como especificación visual. Respetá el stack y la arquitectura existentes. Creá una capa central de tokens, usá Barlow, componentes reutilizables y estilos semánticos. Aplicá el tema IOL Inversiones claro por defecto y añadí tema oscuro sólo si el alcance lo requiere. Garantizá responsive, accesibilidad, estados de interfaz y formatos es-AR. No inventes colores o estilos sin una necesidad funcional. Separá componentes de dominio y primitivas UI. No uses activos propietarios sin autorización. Antes de finalizar, revisá el checklist del documento e informá desviaciones, supuestos y pruebas no realizadas.

## 14. Referencias y límites

- Toolkit de identidad: https://iolinversiones.com/toolkit
- Sitios de referencia: https://iolinversiones.com/ y https://www.invertironline.com/
- Caso de branding: https://www.holasimple.com/project/iol
- Tipografía: https://fonts.google.com/specimen/Barlow
- Accesibilidad: https://www.w3.org/TR/WCAG22/

Este documento consolida los archivos de tokens y el relevamiento anterior. No incluye capturas ni SVG originales, no tuvo acceso a Figma privado o al producto autenticado, y el CSS de ejemplo no fue probado en un proyecto ejecutable. Las decisiones de tema, estados, layout de aplicación y arquitectura son propuestas para facilitar la creación de proyectos, no especificaciones internas certificadas.
