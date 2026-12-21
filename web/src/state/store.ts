import type { Coverage, Evidence, Graph, Metric, Report } from '../contracts';
import type { Language, Term } from '../i18n';
import { saved } from '../ui/dom';

export type View = 'coverage' | 'chain' | 'research';
export type Mode = Report['mode'];
export type Replay = 'compare' | 'method' | 'source';
export const staticPreview = import.meta.env.VITE_STATIC_PREVIEW === '1';
export const chosenDefault = ['CA', 'AU', 'CN', 'GB'];

interface State {
  language: Language;
  theme: 'light' | 'dark';
  view: View;
  mode: Mode;
  metric: Metric;
  coverage?: Coverage;
  graph?: Graph;
  coverageError: boolean;
  graphError: boolean;
  selectedNode: string;
  selectedEdge?: Graph['edges'][number];
  chainView: 'relationship' | 'scenario';
  partialAgentText: string;
  partialEvidence: Evidence[];
  configured?: boolean;
  checkFinished: boolean;
  selected: Set<string>;
  active?: AbortController;
  replayPreset?: Replay;
  progress: Term[];
  statusText?: Term;
  errorText?: Term;
  optional: Record<Mode, Report | undefined>;
}
export const s: State = {
  language: saved('icerx.aviation.lang') === 'zh-CN' ? 'zh-CN' : 'en',
  theme: saved('icerx.aviation.theme') === 'light' ? 'light' : 'dark',
  view: 'coverage', mode: 'replay', metric: 'listed_sites', selectedNode: 'carriers',
  chainView: 'relationship', partialAgentText: '', partialEvidence: [],
  coverageError: false, graphError: false, configured: staticPreview ? false : undefined,
  checkFinished: staticPreview, selected: new Set(chosenDefault), progress: [],
  optional: {replay: undefined, agent: undefined},
};
