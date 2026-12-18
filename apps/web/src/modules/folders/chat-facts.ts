import { Decimal } from 'decimal.js';
import { type Folder, type Portfolio, type Summary } from './model.js';
import type { calculateGrowth, GrowthSeries } from './growth.js';
import { memberLabel } from './presentation.js';

export type Topic = 'account' | 'balance' | 'withdraw' | 'holdings' | 'gain' | 'folders';
export type Context = { topic: Topic; folderId?: string; showedPersonalGrowth?: boolean; currency?: 'ARS' | 'USD' };
export type Fact = { key: string; text: string };

export const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

function decimal(value: string | number, places = 2) {
  // Intl accepts decimal strings at runtime; formatting the exact integer avoids Number precision loss.
  const [integer, fraction] = new Decimal(value).toFixed(places).split('.');
  const whole = BigInt(integer).toLocaleString('es-AR');
  const sign = integer === '-0' ? '-' : '';
  return sign + whole + (fraction && /[1-9]/.test(fraction) ? ',' + fraction.replace(/0+$/,'') : '');
}
function money(value: string | number, currency: string) { return currency + ' ' + decimal(value); }

export function topicFor(question: string, previous?: Context): Topic {
  if (/\b(carpetas?|grupos?|metas?|compartid[oa]s?|integrantes?|mi parte|mi aporte|me corresponde|cuanto falta)\b/.test(question)) return 'folders';
  if (/\b(retir\w*|extraer|transferir)\b/.test(question)) return 'withdraw';
  if (/\b(gan\w*|rendimiento|perdi\w*|variacion)\b/.test(question)) return 'gain';
  if (/\b(saldos?|efectivo|disponibles?|liquidez|cash)\b/.test(question)) return 'balance';
  if (/\b(posici\w*|tenencias?|instrumentos?|accion(?:es)?|activos?|invertid[oa]s?)\b/.test(question)) return 'holdings';
  if (/\b(cuenta|cartera|resum\w*|patrimonio|valuacion)\b/.test(question)) return 'account';
  if (/\b(pesos?|dolares?|usd|ars)\b/.test(question)) return previous?.topic === 'holdings' || previous?.topic === 'withdraw' ? previous.topic : 'balance';
  return previous?.topic ?? 'account';
}

export function accountFacts(portfolio: Portfolio, context: Context, question: string): Fact[] {
  const facts: Fact[] = [];
  const add = (key: string, label: string, value: string | number | undefined | null, unit: string) => {
    if (value != null) facts.push({key,text: label + ': ' + money(value,unit) + '.'});
  };
  const broad = context.topic === 'account';
  const local = /\bargentin[ao]s?\b/.test(question);
  const usa = /\b(ee\.?\s*uu|estados unidos|usa)\b/.test(question);
  const market = local === usa ? undefined : usa ? 'US' : 'AR';
  const markets = { AR:'Argentina', US:'Estados Unidos' };
  const unavailable = portfolio.unavailableMarkets?.filter(country => !market || country === market) ?? [];
  const all = portfolio.positions.filter(position => !market || (position.country ?? 'AR') === market);
  const balances = portfolio.accountSummary?.balances;
  const usSummary = portfolio.usAccount?.accountSummary;
  const hasUsActivity = portfolio.positions.some(position => position.country === 'US') ||
    [usSummary?.total_valuation,usSummary?.available_balance,portfolio.usAccount?.total,balances?.eeuu_usd?.available?.t0]
      .some(value => value != null && !new Decimal(value).isZero());
  const labelMarkets = Boolean(market || hasUsActivity || unavailable.length);
  const wantsHoldingsValue = broad || (context.topic === 'holdings' && /cuanto|valor|total/.test(question));
  const term = question.match(/\bt\s*\+?\s*([0-3])\b/)?.[1];
  for (const country of ['AR','US'] as const) {
    if (market && market !== country) continue;
    if (country === 'US' && !hasUsActivity && !market) continue;
    const account = country === 'US' ? portfolio.usAccount : portfolio;
    const summary = account?.accountSummary;
    const currency = country === 'US' ? 'USD' : portfolio.currency ?? 'ARS';
    if (context.currency && context.currency !== currency) continue;
    const suffix = labelMarkets ? ' en '+markets[country] : '';
    const accountTotal = summary?.total_valuation;
    if (broad) add(country+'_total','Total según IOL'+suffix,accountTotal,currency);
    const hasPositions = all.some(position => (position.country ?? 'AR') === country);
    if (wantsHoldingsValue && hasPositions && (!broad || accountTotal == null || !new Decimal(accountTotal).eq(account?.total ?? 0))) {
      add(country+'_holdings','En instrumentos'+suffix,account?.total,currency);
    }
    const available = summary?.available_balance;
    const detail = (country === 'US' ? balances?.eeuu_usd : balances?.arg_ars)?.available?.t0;
    if ((broad || context.topic === 'balance') && !term && available != null) {
      const sameTotal = broad && accountTotal != null && new Decimal(available).eq(accountTotal);
      const useDetail = detail != null && (context.currency || new Decimal(available).eq(detail));
      if (!sameTotal && !useDetail) {
        add(country+'_available',detail != null ? 'Efectivo equivalente'+suffix : 'Saldo disponible'+suffix,available,currency);
      }
    }
    if (context.topic === 'gain') {
      add(country+'_gain','Resultado de las inversiones'+suffix,summary?.portfolio_gain_amount,currency);
      if (summary?.portfolio_gain_pct != null) facts.push({key:country+'_gain_percent',text:'Variación'+suffix+': ' + decimal(summary.portfolio_gain_pct) + ' %.'});
    }
  }
  if (unavailable.length && (broad || context.topic === 'holdings' || context.topic === 'gain')) {
    facts.push({key:'partial',text:'No pudimos consultar todas las posiciones de '+unavailable.map(country => markets[country]).join(' y ')+'.'});
  }
  if (context.topic === 'gain' && !facts.length) {
    facts.push({key:'missing_gain',text:'IOL no informó un resultado ni un porcentaje de ganancia para esta cartera.'});
  }
  if (broad || context.topic === 'balance' || context.topic === 'withdraw') {
    for (const [id, label, unit] of [['arg_ars','Argentina','ARS'],['arg_usd','Argentina','USD'],['eeuu_usd','Estados Unidos','USD']] as const) {
      const row = balances?.[id];
      if (!row || (context.currency && unit !== context.currency)) continue;
      if (market && label !== markets[market]) continue;
      if (context.topic !== 'withdraw') {
        if (!term && !market && id === 'eeuu_usd' && !hasUsActivity) continue;
        const periods = ['t0','t1','t2','t3'] as const;
        for (const period of periods) {
          if (term ? period !== 't'+term : period !== 't0') continue;
          add(id+period,'Disponible en '+label+' a T+'+period[1],row.available?.[period],unit);
        }
      }
      if (context.topic === 'withdraw') add(id+'withdraw','Disponible para retirar en '+label,row.available_for_withdrawal,unit);
    }
    if (!facts.length) facts.push({key:'missing_balance',text:'La consulta no incluye el saldo solicitado en esa moneda o plazo.'});
  }
  if (broad || context.topic === 'holdings') {
    if (!all.length && !unavailable.length) {
      const cash = [portfolio.accountSummary?.available_balance,usSummary?.available_balance,balances?.arg_ars?.available?.t0,
        balances?.arg_usd?.available?.t0,balances?.eeuu_usd?.available?.t0].some(value => value != null && new Decimal(value).gt(0));
      const hasValuation = [market !== 'US' ? portfolio.total : null,market !== 'AR' ? portfolio.usAccount?.total : null]
        .some(value => value != null && !new Decimal(value).isZero());
      const empty = market ? 'No tenés posiciones en '+markets[market]+'.'
        : cash ? 'Tenés efectivo y todavía no tenés instrumentos.' : 'No tenés posiciones en IOL.';
      const text = hasValuation ? 'IOL todavía no informó el detalle de tus instrumentos.' : empty;
      facts.push({key:'empty',text});
    } else if (all.length) {
      const words = new Set(question.split(/[^a-z0-9._-]+/));
      const matches = all.filter(p => words.has(normalize(p.symbol)));
      const holdings = (matches.length ? matches : all).filter(p => !context.currency || p.currency === context.currency);
      if (!holdings.length) facts.push({key:'no_matches',text:'No hay posiciones en la moneda consultada.'});
      for (const [i,p] of holdings.slice(0,24).entries()) {
        const name = p.name && p.name !== p.symbol ? ' · '+p.name : '';
        const label = labelMarkets ? ' · '+markets[p.country ?? 'AR'] : '';
        const quantity = new Decimal(p.quantity).eq(1) ? '1 unidad' : decimal(p.quantity,8)+' unidades';
        let text = p.symbol + name + label + ': ' + quantity;
        text += p.value == null ? ' · Valuación pendiente' : ' · ' + money(p.value,p.valuation_currency ?? p.currency);
        if (p.price != null && /precio|cotiza/.test(question)) text += ' · ' + money(p.price,p.currency) + ' por unidad';
        facts.push({key:'holding'+i,text:text+'.'});
      }
      if (holdings.length > 24) facts.push({key:'limit',text:'Se muestran 24 de las '+holdings.length+' posiciones. Podés preguntar por un símbolo específico.'});
    }
  }
  return facts;
}

export function growthFacts(folder: Folder, growth: ReturnType<typeof calculateGrowth>, viewer: string, question: string,
  scope: 'general' | 'folder' | 'personalBasis' = 'general'): Fact[] {
  function result(label: string, series?: GrowthSeries) {
    const point = series?.points.at(-1);
    if (!point) return label+' · Sin participación registrada.';
    if (point.gain === null || point.basis === null || point.value === null) {
      return label+' · Falta una cotización o una conversión para calcular el resultado.';
    }
    const gain = new Decimal(point.gain);
    const change = gain.isZero() ? 'Sin cambios' : (gain.isNegative() ? 'Pérdida de ' : 'Ganancia de ')+money(gain.abs().toFixed(),folder.currency);
    const percent = point.percent === null || gain.isZero() ? '' : ' ('+decimal(point.percent)+' %)';
    return label+' · '+change+percent+'. Base de '+money(point.basis,folder.currency)+' y valor actual de '+money(point.value,folder.currency)+'.';
  }
  const words = new Set(question.split(/[^a-z0-9._-]+/));
  const matches = folder.investments.filter(item => words.has(normalize(item.symbol)));
  const people = /\b(cada uno|cada integrante|integrantes|cada persona|todos|cada miembro)\b/.test(question);
  const lots = /\b(inversiones|cada inversion|activos|cada activo|compras)\b/.test(question);
  const facts: Fact[] = [];
  if (!folder.investments.length) return [{key:'empty',text:'Todavía no hay inversiones en esta carpeta.'}];
  const personal = growth.members.get(viewer);
  const basis = {key:'basis',text:'La base suma tus aportes en cada compra conjunta y el primer valor registrado de cada posición propia.'};
  if (scope === 'personalBasis') {
    const amount = personal?.points.at(-1)?.basis;
    const text = amount == null ? 'Tu base está pendiente.' : 'Tu base es '+money(amount,folder.currency)+'.';
    return [{key:'personal_basis',text},basis];
  }
  const showBasis = /como|explica|base|por que/.test(question);
  if (people) {
    folder.members.forEach((member,index) => facts.push({key:'member'+index,
      text:result(memberLabel(folder,member.id,viewer),growth.members.get(member.id))}));
  }
  if (lots || matches.length) {
    folder.investments.forEach((lot,index) => {
      if (matches.length && !matches.includes(lot)) return;
      facts.push({key:'lot'+index,text:result(lot.symbol+' #'+(index+1),growth.investments.get(lot.id))});
    });
  }
  if (!facts.length) {
    const mine = /\b(mi|mis|yo|gane|perdi|me)\b/.test(question);
    const point = personal?.points.at(-1);
    if (mine && scope === 'folder' && !showBasis && point && point.gain !== null && point.value !== null && point.basis !== null) {
      const gain = new Decimal(point.gain);
      const current = money(point.value,folder.currency);
      const percent = point.percent === null ? '' : ' ('+decimal(point.percent)+' %)';
      const text = gain.isZero() ? 'Tu parte sigue valiendo '+current+'.'
        : 'Tu parte '+(gain.isNegative() ? 'bajó ' : 'creció ')+money(gain.abs().toFixed(),folder.currency)+percent+'. Ahora vale '+current+'.';
      return [{key:'personal_growth',text}];
    }
    facts.push({key:'growth',text:mine ? result('Tu capital',personal) : result('Toda la carpeta',growth.total)});
  }
  if (showBasis) facts.push(basis);
  return facts;
}

export function folderFacts(summary: Summary, question: string): Fact[] {
  const currency = summary.currency;
  const facts = [
    {key:'folder_total',text: 'Total: ' + money(summary.total,currency) + '.'},
    {key:'my_share',text:'Tu parte es ' + money(summary.mine,currency) + '.'},
    {key:'goal',text:summary.goal ? 'La meta es ' + money(summary.goal,currency) + '.' : 'Esta carpeta todavía no tiene meta.'},
  ];
  if (summary.remaining !== null) facts.push({key:'remaining',text:new Decimal(summary.remaining).isZero() ? 'Alcanzaron la meta.' : 'Faltan ' + money(summary.remaining,currency) + ' para la meta.'});
  if (summary.incomplete) facts.push({key:'partial',text:'Hay inversiones pendientes de valuar.'});
  for (const [i,m] of summary.members.entries()) {
    if (m.value !== undefined) facts.push({key:'member'+i,text:m.name+': '+money(m.value,currency)+' de la carpeta.'});
  }
  for (const [i,item] of summary.investments.slice(0,24).entries()) {
    facts.push({key:'lot'+i,text:item.symbol+' · '+decimal(item.quantity,8)+' unidades en la cuenta de '+item.holder+
      (item.value !== null ? ', valuadas en '+money(item.value,currency) : ', valuación pendiente')+'.'});
  }
  const goals = /\b(metas?|objetivos?|falta\w*)\b/.test(question);
  const mine = /\b(mi parte|mi aporte|me corresponde|cuanto tengo)\b/.test(question);
  const total = /\b(total(?:es)?|tenemos|vale\w*|juntamos)\b/.test(question);
  const members = /\b(repart\w*|particip\w*|integrantes?|cada uno|aportes?)\b/.test(question);
  const lots = /\b(inversion\w*|compr\w*|activo\w*|posici\w*)\b/.test(question);
  const overview = !goals && !mine && !total && !members && !lots;
  return facts.filter(fact => {
    if (fact.key === 'folder_total') return total || overview;
    if (fact.key === 'my_share') return mine || overview;
    if (fact.key === 'goal') return (goals || overview) && (summary.remaining === null || !/cuanto falta|falta para/.test(question));
    if (fact.key === 'remaining') return goals || overview;
    if (fact.key.startsWith('member')) return members;
    if (fact.key.startsWith('lot')) return lots;
    return true;
  });
}
