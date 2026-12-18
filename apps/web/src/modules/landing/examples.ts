function choices(label: string, names: string[]) {
  return `<div class="choices" role="group" aria-label="${label}">${names.map((name, index) =>
    `<button type="button" aria-pressed="${index === 0}">${name}</button>`).join('')}</div>`;
}

function figure(name: string, className: string) {
  return `<img class="${className}" src="/assets/landing/${name}.webp" alt="" decoding="async" loading="lazy">`;
}

const demo = '<span class="demo-label">Ejemplo</span>';

export const desktop = `
  <div class="desktop-demo floating-demo" data-demo>
    ${figure('happy', 'little-tori')}
    <div class="sheet">
      <div class="sheet-heading"><strong>Tori</strong>${demo}</div>
      ${choices('Panel de Tori', ['Mi lista', 'Alertas', 'Compras'])}
      <div aria-live="polite">
        <ul class="stocks" data-panel>
          <li><b class="stock-icon bitcoin">₿</b><span>Bitcoin<small>BTC</small></span><span>USD 85.620<small class="gain">+2,40 %</small></span></li>
          <li><b class="stock-icon ypf">YPF</b><span>YPF<small>BCBA</small></span><span>ARS 52.300<small class="gain">+1,80 %</small></span></li>
          <li><b class="stock-icon apple">A</b><span>Apple<small>NASDAQ</small></span><span>USD 241,50<small class="loss">−0,36 %</small></span></li>
        </ul>
        <ul class="stocks" data-panel hidden>
          <li><b class="stock-icon bitcoin">₿</b><span>Bitcoin<small>Superó los USD 85.000</small></span></li>
          <li><b class="stock-icon ypf">YPF</b><span>YPF<small>Subió más de 1,50 % en el día</small></span></li>
          <li><b class="stock-icon apple">A</b><span>Apple<small>Se acreditaron tus dividendos</small></span></li>
        </ul>
        <ul class="stocks" data-panel hidden>
          <li><b class="stock-icon ypf">YPF</b><span>Compra con límite<small>YPF · BCBA</small></span></li>
          <li><span>Precio máximo<small>Por acción</small></span><span>ARS 52.300</span></li>
          <li>Revisá el precio y los cargos antes de confirmar la compra en Tori.</li>
        </ul>
      </div>
    </div>
    ${figure('bell', 'alert-bell')}
  </div>`;

export const controls = `
  <div class="controls-demo" data-demo>
    <div class="command" aria-live="polite">
      <div data-panel>
        <div class="sound-wave" aria-hidden="true">${'<i></i>'.repeat(25)}</div>
        ${figure('microphone', 'gesture')}
        <p>“Avisame si Bitcoin baja de USD 80.000”.</p>
      </div>
      <div data-panel hidden>
        <div class="hand-rings" aria-hidden="true"></div>
        ${figure('thumb', 'gesture')}
        <p>Un pulgar arriba confirma el importe en pantalla. El gesto no envía órdenes a IOL.</p>
      </div>
    </div>
    ${choices('Elegí un ejemplo de control', ['Voz', 'Gestos'])}
  </div>`;

export const insights = `
  <div class="insights-demo floating-demo" data-demo>
    <div class="article-preview" aria-hidden="true">
      <div class="browser-bar"><i></i><i></i><i></i></div>
      <div class="headline">Mercados: <mark>YPF</mark> y las acciones argentinas</div>
      <div class="article-lines"></div>
    </div>
    <div class="sheet">
      <div class="sheet-heading"><strong>YPF</strong>${demo}</div>
      ${choices('Información de YPF', ['Cotización', 'Noticias'])}
      <div aria-live="polite">
        <div data-panel class="price-preview">
          <div><b>ARS 52.300</b> <span class="gain">+1,80 %</span></div>
          <svg viewBox="0 0 320 88" preserveAspectRatio="none" role="img" aria-label="Ejemplo de tendencia alcista en seis meses">
            <path d="M0 76 12 65 24 68 35 52 46 58 53 51 65 61 77 58 90 62 102 48 114 45 120 37 135 44 143 34 152 36 164 22 175 28 188 20 202 36 211 32 221 47 231 37 238 39 248 27 260 32 271 22 283 26 294 17 301 19 315 5"/>
            <circle cx="315" cy="5" r="4"/>
          </svg>
          <small>Últimos 6 meses</small>
        </div>
        <div data-panel class="news-preview" hidden>
          <b>Resumen con IA</b>
          <p>YPF presentó su plan de inversión. El foco está en aumentar la producción y el transporte de petróleo.</p>
          <small>Fuentes de ejemplo: Ámbito y La Nación</small>
        </div>
      </div>
    </div>
  </div>`;

export const folders = `
  <div class="folder-demo floating-demo" data-demo>
    <div class="folder-back" aria-hidden="true"></div>
    <div class="sheet">
      <div class="sheet-heading"><strong>Viaje al sur</strong>${demo}</div>
      ${choices('Detalle de la carpeta', ['Meta', 'Aportes', 'Evolución'])}
      <div aria-live="polite">
        <div data-panel class="goal">
          <small>Total de la carpeta</small><b>USD 2.400</b>
          <div class="goal-track"></div><div class="goal-row"><span>80 %</span>Meta: USD 3.000</div>
          <div class="participants"><b>LM</b><b>JP</b><b>VS</b>3 integrantes</div>
        </div>
        <ul class="contributions" data-panel hidden>
          <li><b>LM</b>Lu<span>USD 1.200</span></li>
          <li><b>JP</b>Juli<span>USD 720</span></li>
          <li><b>VS</b>Vale<span>USD 480</span></li>
        </ul>
        <div data-panel class="price-preview" hidden>
          <div><b>USD 2.400</b> <span>Valor actual</span></div>
          <svg viewBox="0 0 320 88" preserveAspectRatio="none" role="img" aria-label="Valor de la carpeta en los últimos 30 días: de USD 2.320 a USD 2.400">
            <path d="M4 68 30 56 52 62 76 39 98 45 128 34 160 51 181 37 204 42 232 24 255 29 280 7 315 14"/>
            <circle cx="315" cy="14" r="4"/>
          </svg>
          <small>Hace 30 días: USD 2.320</small>
        </div>
      </div>
    </div>
    ${figure('star', 'folder-spark')}
  </div>`;

export const crypto = `
  <div class="crypto-demo floating-demo" data-demo>
    <div class="sheet">
      <div class="sheet-heading"><strong>Mi cartera</strong>${demo}</div>
      ${choices('Moneda de la cartera', ['ARS', 'USD'])}
      <div class="allocation" aria-live="polite">
        <div class="donut" aria-hidden="true"></div>
        <b data-panel>ARS 4.800.000</b><b data-panel hidden>USD 4.000</b>
        <div class="allocation-key"><span>Bolsa 75 %</span><span>Cripto 25 %</span></div>
        <small>Dólar MEP de referencia: ARS 1.200</small>
      </div>
    </div>
    ${figure('coin', 'crypto-coin')}${figure('star', 'crypto-spark')}
  </div>`;

export const assistant = `
  <div class="chat-demo floating-demo" data-demo>
    <div class="sheet">
      <div class="sheet-heading"><strong>Asistente IA</strong>${demo}</div>
      <div class="conversation" aria-live="polite">
        <div data-panel>
          <p>¿Cuánto nos falta para el viaje?</p>
          <p>Les faltan <b>USD 600</b>. Ya juntaron el 80 % de la meta de la carpeta «Viaje al sur».</p>
        </div>
        <div data-panel hidden>
          <p>¿Qué rendimiento tiene este bono?</p>
          <p>Con el precio y los pagos que ingresaste, la <b>TIR anual es del 8,2 %</b>.</p>
        </div>
        <div data-panel hidden>
          <p>¿Cómo compro YPF?</p>
          <p>Elegí cantidad y precio. <b>Revisá los costos</b> antes de confirmar la orden en IOL.</p>
        </div>
      </div>
      ${choices('Elegí una consulta de ejemplo', ['Carpetas', 'Bonos', 'Órdenes'])}
    </div>
    ${figure('star', 'chat-spark')}
  </div>`;
