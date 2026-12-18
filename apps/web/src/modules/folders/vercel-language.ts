import { z } from 'zod';
import { normalize, type Fact } from './chat-facts.js';

// Only these labels cross the network, never the matched words, keys or values.
const cues = {
  overview: /\b(resumen|panorama|cuenta|cartera)\b/,
  worth: /\b(total|patrimonio|valor|vale|valuacion)\b/,
  cash: /\b(efectivo|saldos?|disponibles?|liquidez)\b/,
  transfer: /\b(retirar|retiro|transferir|extraer)\b/,
  invested: /\b(invertid[oa]s?|inversiones|activos?)\b/,
  details: /\b(detalle|unidades|precio|posiciones|tenencias|compras)\b/,
  variation: /\b(gane|perdi|resultado|rendimiento|variacion|ganancia)\b/,
  personal: /\b(mi parte|mi aporte|me corresponde)\b/,
  distribution: /\b(integrantes|reparto|cada uno|aportes)\b/,
  target: /\b(objetivo|meta)\b/,
  missing: /\b(falta|faltan|queda|resta)\b/,
};
const categories = {
  total: /^(?:AR|US|folder)_total$/,
  balance: /^(?:(?:AR|US)_available|(?:arg_ars|arg_usd|eeuu_usd)t[0-3])$/,
  withdrawal: /^(?:arg_ars|arg_usd|eeuu_usd)withdraw$/,
  investedValue: /^(?:AR|US)_holdings$/,
  positions: /^(?:(?:holding|lot)\d+|limit)$/,
  performance: /^(?:AR|US)_gain(?:_percent)?$/,
  ownShare: /^my_share$/,
  participants: /^member\d+$/,
  goal: /^goal$/,
  remaining: /^remaining$/,
};
const selection = z.strictObject({ categories:z.array(z.enum(Object.keys(categories))).min(1).max(4) });
const envelope = z.object({choices:z.array(z.object({message:z.object({content:z.string().max(256)})})).length(1)});

async function classify(model: string, apiKey: string, signals: string[]) {
  const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(1800),
    headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},
    body:JSON.stringify({
      model, temperature:0, max_tokens:60, response_format:{type:'json_object'},
      messages:[
        {role:'system',content:'Classify intent cues. Return JSON with a categories array of up to four relevant labels from: '+Object.keys(categories).join(', ')+'. For an overview include total, balance and investedValue.'},
        {role:'user',content:JSON.stringify(signals)},
      ],
    }),
  });
  if (!response.ok) return [];
  const { choices } = envelope.parse(await response.json());
  return selection.parse(JSON.parse(choices[0].message.content)).categories;
}

export async function composeWithGateway(question: string, facts: Fact[], fallback: string) {
  const { IOLX_GATEWAY_MODEL:model, AI_GATEWAY_API_KEY:apiKey } = process.env;
  if (!apiKey?.trim() || (model !== 'openai/gpt-4.1-nano' && model !== 'google/gemini-2.5-flash-lite')) return fallback;
  const text = normalize(question);
  const signals = Object.entries(cues).filter(([,pattern]) => pattern.test(text)).map(([label]) => label);
  if (!signals.length) return fallback;

  const options = Object.entries(categories);
  const rows = facts.map(({key,text}) => {
    const id = key.replace(/^\d+_/,'');
    return {text, category:id === 'partial' ? 'partial' : options.find(([,pattern]) => pattern.test(id))?.[0]};
  });
  if (rows.some(row => !row.category) || new Set(rows.map(row => row.category)).size < 2) return fallback;
  const chosen = await classify(model,apiKey,signals);
  if (!chosen.length || chosen.some(label => !rows.some(row => row.category === label))) return fallback;
  return rows.filter(row => row.category === 'partial' || (row.category && chosen.includes(row.category)))
    .map(row => row.text).join('\n');
}
