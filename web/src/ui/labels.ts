import { translate } from '../i18n';
import type { Term } from '../i18n';
import type { Mode } from '../state/store';
import { s } from '../state/store';

const zhStages: Record<string, string> = {
  manufacturing:'制造与供应', finance:'资产与金融', carriers:'航空承运',
  infrastructure:'基础设施与服务', maintenance:'全生命周期保障', distribution:'分销与渠道', demand:'终端需求',
};
export const t = (key: Term) => translate(s.language, key);
export const num = (n: number, digits = 0) => new Intl.NumberFormat(s.language, {maximumFractionDigits: digits}).format(n);
export const countryName = (code: string) => {
  try { return new Intl.DisplayNames([s.language], {type: 'region'}).of(code) || code; }
  catch { return code; }
};
export const graphName = (id: string) => {
  const item = s.graph?.nodes.find(n => n.id === id);
  return (s.language === 'zh-CN' ? zhStages[id] : undefined) || item?.label || id;
};
export function modeLabel(which: Mode) { return t(which === 'replay' ? 'replayBadge' : 'agentBadge'); }
