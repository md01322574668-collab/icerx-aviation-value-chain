import { readAggregateJson } from './research.mjs';

export const COMMERCIAL_METHOD_URL = 'https://github.com/md01322574668-collab/icerx-aviation-value-chain/blob/main/docs/commercial-scenarios.md';
export const COMMERCIAL_TOOLS = Object.freeze(['unit_economics', 'fuel_cost_sensitivity']);
const COST_IDS = Object.freeze(['fuel','aircraft_finance','infrastructure','maintenance','distribution','carrier_ops']);
const ALL_IDS = [...COST_IDS, 'residual_margin'];
const LIMIT = 10_000;
const KEYS = ['currency','unit_revenue','fuel_shock_bp', ...COST_IDS.map((id) => id + '_bp')];
const IS_OBJECT = (x) => x && typeof x === 'object' && !Array.isArray(x);
const METHODOLOGY = 'Hypothetical aggregate unit revenue, less user-supplied costs. The scenario shocks the fuel line only; revenue and other costs stay fixed.';
const LIMITATIONS = 'Operator assumptions, not observed financials or route data. The residual is not reported profit. No exchange rates, fuel hedging, demand, pass-through, geography, or operations are modeled.';

function integer(value, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new TypeError('Input is outside the integer bounds');
  return value;
}

function minor(amount, min = -3_000_000, max = 3_000_000) {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < min || amount > max ||
      Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    throw new TypeError('Amounts require at most two decimals within the monetary bounds');
  }
  return Math.round(amount * 100);
}

export function normalizeCommercialAssumptions(input) {
  if (!IS_OBJECT(input) || Object.keys(input).length !== KEYS.length ||
      !KEYS.every((key) => Object.hasOwn(input, key)) || !['USD','EUR','CNY'].includes(input.currency)) {
    throw new TypeError('Specify currency, unit revenue, fuel shock and all six cost shares');
  }
  const values = {currency:input.currency, unit_revenue:minor(input.unit_revenue, .01, 1_000_000)/100,
    fuel_shock_bp:integer(input.fuel_shock_bp, -LIMIT, 2*LIMIT)};
  let total = 0;
  for (const id of COST_IDS) {
    const key = id + '_bp';
    total += (values[key] = integer(input[key], 0, LIMIT));
  }
  if (total > LIMIT) throw new TypeError('Cost shares must total no more than 10,000 basis points');
  return Object.freeze(values);
}

function expectedAmounts(assumptions) {
  const revenue = minor(assumptions.unit_revenue);
  const shares = COST_IDS.map((id) => assumptions[id + '_bp']);
  shares.push(LIMIT-shares.reduce((sum, n) => sum+n, 0));
  const allocated = shares.map((n) => Math.floor(revenue*n/LIMIT));
  const priority = shares.map((n,i) => [i, revenue*n % LIMIT]).sort((a,b) => b[1]-a[1] || a[0]-b[0]);
  const undistributed = revenue - allocated.reduce((sum,n) => sum+n,0);
  for (const [i] of priority.slice(0, undistributed)) allocated[i]++;
  const product = allocated[0]*assumptions.fuel_shock_bp;
  const delta = Math.sign(product)*Math.floor((Math.abs(product)+LIMIT/2)/LIMIT);
  return {shares, allocated, delta};
}

export function validateScenario(raw, assumptions) {
  const check = expectedAmounts(assumptions);
  if (raw?.schema_version !== '1' || raw.scenario !== 'aggregate_cost_sensitivity' ||
      raw.currency !== assumptions.currency || minor(raw.unit_revenue) !== minor(assumptions.unit_revenue) ||
      raw.provenance?.source_mode !== 'operator_assumptions' || raw.provenance.observed !== false ||
      !Array.isArray(raw.allocation) || raw.allocation.length !== ALL_IDS.length ||
      raw.sensitivity?.fuel_shock_bp !== assumptions.fuel_shock_bp ||
      minor(raw.sensitivity.additional_cost) !== check.delta ||
      minor(raw.sensitivity.baseline_margin) !== check.allocated.at(-1) ||
      minor(raw.sensitivity.stressed_margin) !== check.allocated.at(-1) - check.delta) {
    throw new TypeError('Scenario calculation has invalid provenance or balances');
  }
  const allocation = ALL_IDS.map((id, i) => {
    const item = raw.allocation.find((x) => x?.id === id);
    const stressed = check.allocated[i] + (i === 0 ? check.delta : i === ALL_IDS.length - 1 ? -check.delta : 0);
    if (!item || item.share_bp !== check.shares[i] || minor(item.baseline_value) !== check.allocated[i] ||
        minor(item.stressed_value) !== stressed) throw new TypeError('Invalid calculated allocation');
    return {id, share_bp:item.share_bp, baseline_value:item.baseline_value, stressed_value:item.stressed_value};
  });
  return {
    status:'ok', mode:'operator_assumptions', observed:false, currency:assumptions.currency,
    unit_revenue:assumptions.unit_revenue, allocation,
    sensitivity:{fuel_shock_bp:assumptions.fuel_shock_bp, additional_cost:raw.sensitivity.additional_cost,
      baseline_margin:raw.sensitivity.baseline_margin, stressed_margin:raw.sensitivity.stressed_margin},
    methodology:METHODOLOGY, limitations:LIMITATIONS,
  };
}

export function makeCommercialTools({dataBase, assumptions, signal, evidence, scenarios, fetchImpl = globalThis.fetch}) {
  const vetted = normalizeCommercialAssumptions(assumptions);
  const base = new URL(dataBase);
  if (!['http:','https:'].includes(base.protocol) || base.username || base.password ||
      base.pathname !== '/' || base.search || base.hash) throw new TypeError('Invalid aggregate data origin');
  const endpoint = new URL('/v1/scenarios/economics',base);
  for (const key of KEYS) endpoint.searchParams.set(key, String(vetted[key]));
  let pending;
  const labels = ['Unit-economics assumption scenario','Generic fuel-cost sensitivity'];
  return COMMERCIAL_TOOLS.map((name,i) => ({
    name, label:labels[i],
    description: labels[i] + '. Uses only the caller-supplied commercial assumptions already attached to this request. No actual route or site data.',
    parameters:{type:'object', properties:{}, additionalProperties:false},
    executionMode:'sequential', replay:'safe',
    async execute(_id, args, callSignal) {
      if (!IS_OBJECT(args) || Object.keys(args).length) throw new TypeError('This tool takes no arguments');
      const deadline = AbortSignal.any([signal,callSignal,AbortSignal.timeout(6000)].filter(Boolean));
      try {
        deadline.throwIfAborted();
        pending ??= (async () => {
          const response = await fetchImpl(new URL(endpoint),{method:'GET',redirect:'error',
            headers:{Accept:'application/json'},signal:deadline});
          return validateScenario(await readAggregateJson(response), vetted);
        })();
        const data = await pending;
        deadline.throwIfAborted();
        scenarios.set(name,data);
        if (!evidence.some((item) => item.url === COMMERCIAL_METHOD_URL)) evidence.push({
          url:COMMERCIAL_METHOD_URL, title:'Operator-supplied commercial assumptions (not observations)',
          details:METHODOLOGY + ' ' + LIMITATIONS,
        });
        return {details:data, content:[{type:'text',text:JSON.stringify(data)}]};
      } catch {
        return {isError:true,details:{status:'unavailable'},content:[
          {type:'text',text:'The commercial scenario could not be verified. Do not infer numbers or fall back to defaults.'}]};
      }
    },
  }));
}

export function formatVerifiedScenario(question, scenarios) {
  const data = scenarios.get('fuel_cost_sensitivity') || scenarios.get('unit_economics');
  if (!data) return null;
  const z = /\p{Script=Han}/u.test(question);
  const amount = new Intl.NumberFormat(z ? 'zh-CN' : 'en-US', {
    style:'currency',currency:data.currency,currencyDisplay:'code',
  });
  const value = (x) => amount.format(x);
  const {fuel_shock_bp,additional_cost,baseline_margin,stressed_margin} = data.sensitivity;
  const baselineFuel = data.allocation[0].baseline_value;
  if (!scenarios.has('fuel_cost_sensitivity')) {
    const labels = z ? ['燃油','飞机与融资','基础设施','全生命周期维护','分销','其他承运成本','未分配余额']
      : ['Fuel','Aircraft and financing','Infrastructure','Lifecycle maintenance','Distribution','Other carrier costs','Unallocated residual'];
    const opening = z
      ? `按每个收入单位 ${value(data.unit_revenue)} 的输入假设，基准分配如下（不是实测数据）：`
      : `Baseline allocation per ${value(data.unit_revenue)} of assumed revenue (not observed results):`;
    const rows = data.allocation.map((item,i) =>
      `- ${labels[i]}: ${value(item.baseline_value)} (${item.share_bp / 100}%)`);
    const footnote = z ? '未分配余额不是实际航司的已报告利润。'
      : 'The unallocated residual is not an airline’s reported profit.';
    return [opening, '', ...rows, '', footnote].join('\n');
  }
  return z
    ? `这是假设情景，不是实测航司财务。每个收入单位 ${value(data.unit_revenue)}，基准燃油成本 ${value(baselineFuel)}，基准未分配余额 ${value(baseline_margin)}。燃油成本变动 ${fuel_shock_bp/100}% 后，成本变动 ${value(additional_cost)}，未分配余额为 ${value(stressed_margin)}。收入和其他成本保持不变；该余额不是已报告的利润，也不代表任何实际航线或机场。`
    : `This is an operator-assumption scenario, not observed airline financials. Per ${value(data.unit_revenue)} of assumed revenue, baseline fuel cost is ${value(baselineFuel)} and the baseline unallocated residual is ${value(baseline_margin)}. A ${fuel_shock_bp/100}% fuel-cost change moves cost by ${value(additional_cost)} and leaves an unallocated residual of ${value(stressed_margin)}. Revenue and other costs are held fixed; the residual is not reported profit and does not describe any actual route or airport.`;
}
