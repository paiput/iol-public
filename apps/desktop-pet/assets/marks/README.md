# Íconos de instrumentos de Tori

Los SVG son dibujos propios para identificar instrumentos junto al ticker. No son
archivos oficiales ni contienen trazados, tipografías o imágenes descargadas.
Los nombres y las marcas pertenecen a sus titulares. La licencia general de
[Simple Icons](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md)
no garantiza permisos para cada marca, por lo que no se incorporó esa colección.

## Referencias

- [Catálogo de Tori](../../src/catalog.rs) y [alias del proyecto](../../../../packages/tickers/src/aliases.ts)
  para los nombres de las empresas y sus símbolos.
- [State Street](https://www.ssga.com/us/en/individual/etfs/state-street-spdr-sp-500-etf-trust-spy)
  para el 500 de SPY e [Invesco](https://www.invesco.com/us/en/financial-products/etfs/invesco-qqq-trust-series-1.html)
  para QQQ. Los gráficos son motivos propios de cada fondo.
- [BYMA](https://www.byma.com.ar/productos/productos-financieros/futuros-de-renta-variable),
  [Galicia](https://www.galicia.ar/content/dam/galicia/banco-galicia/legales-compliance/web/Disciplina%2012-2024.pdf)
  y [Mercado Libre](https://news.mercadolibre.com/mercado-libre-sponsor-alpine-formula-1-2026)
  para la cruz blanca sobre naranja de GGAL y el apretón de manos de MELI.
- [YPF](https://inversores.ypf.com/faq.html), [Pampa Energía](https://ri.pampa.com/servicios-para-inversores/preguntas-frecuentes/)
  y [Alphabet](https://abc.xyz/investor/faqs-and-general-information/default.aspx)
  para los pares YPF/YPFD, PAM/PAMP y GOOG/GOOGL.

Para agregar un ícono, usá un lienzo de 24 × 24 con fondo circular, sin texto ni
referencias externas. Registrá el ticker en [marks.rs](../../src/panel/marks.rs)
y revisalo a 20 y 28 px sobre fondos claro y oscuro. GPUI comparte la imagen
embebida entre filas. Los símbolos sin ícono conservan el tratamiento del panel.
