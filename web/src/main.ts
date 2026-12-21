import './style.css';
import './charts.css';
import { agentAvailable, frozenCoverage, frozenGraph } from './api/client';
import { bindHeader, applyLanguage } from './components/HeaderBar';
import { bindSidebar, setView } from './components/SidebarNav';
import { bindCoverage, renderCountries, renderCoverage } from './components/CoverageView';
import { renderGraph } from './components/ValueChain';
import { renderEdition, renderEvidence, renderGraphSources } from './components/ProvenanceDrawer';
import { bindResearch, refreshReplay, renderMode, renderReport } from './components/ResearchTerminal';
import { s, chosenDefault, staticPreview } from './state/store';

function viewChanged() { renderGraph(); renderGraphSources(); renderEvidence(); }
function switchLocale() {
  applyLanguage();
  renderCountries(); renderCoverage(); renderEdition(); renderGraph(); renderMode();
  refreshReplay(); renderReport();
}

bindHeader(switchLocale, renderGraph);
bindSidebar(viewChanged);
bindCoverage(refreshReplay);
bindResearch();
switchLocale();
setView('coverage', viewChanged);

void frozenCoverage().then(coverage => {
  s.coverage = coverage;
  s.selected = new Set(chosenDefault.filter(code => coverage.countries.some(row => row.country === code)));
  if (!s.selected.size) s.selected.add(coverage.countries[0].country);
}).catch(() => { s.coverageError = true; }).finally(() => {
  renderCountries(); renderCoverage(); renderEdition(); renderMode();
});
void frozenGraph().then(graph => { s.graph = graph; }).catch(() => { s.graphError = true; }).finally(() => renderGraph());

if (!staticPreview) void agentAvailable().then(configured => {
  s.configured = configured;
  s.checkFinished = true;
  renderMode();
});
