import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea
} from 'recharts';
import {
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  RotateCcw,
  Search,
  Info,
  X
} from 'lucide-react';

type Horizon = '30D' | '90D' | '12M';
type BookId = 'deb_incentivada_ipca' | 'deb_corp_di' | 'cricra_ipca' | 'cricra_cdi';

interface BookHorizon {
  spread_projetado_bps: number;
  delta_bps: number;
  delta_pct: number;
  ic80_min_bps: number;
  ic80_max_bps: number;
  banda_erro_bps: number;
  banda_erro_pct: number;
  mae_backtest_bps: number | null;
  mae_rw_bps?: number | null;
  skill_vs_rw_pct?: number | null;
  n_testes_backtest?: number;
  acerto_direcional_pct: number | null;
  metodo: string;
  contribuicoes_bps: Record<string, number>;
  sensibilidades: {
    beta_captacao_100pct: number;
    beta_primario_100pct: number;
    beta_juros_100bps: number;
  };
}

interface BookData {
  id: BookId;
  label: string;
  benchmark: string;
  spread_atual_bps: number;
  media_historica_bps: number;
  horizontes: Record<Horizon, BookHorizon>;
}

interface HorizonBalance {
  captacao_fundos_bi: number;
  excesso_caixa_bi: number;
  reinvest_fundos_bi: number;
  reinvest_pf_bi: number;
  demanda_total_bi: number;
  oferta_primaria_bi: number;
  saldo_tecnico_bi: number;
  saldo_pct_estoque: number;
}

interface MonthlyPoint {
  mes: string;
  captacao_est_bi: number;
  reinvest_fundos_bi: number;
  reinvest_pf_bi: number;
  oferta_primaria_bi: number;
  saldo_bi: number;
}

interface FundHistPoint {
  date: string;
  pl_bi: number;
  captacao_dia_bi: number;
  captacao_21d_bi: number;
  n_fundos: number;
}

interface CrowdingItem {
  ticker: string;
  devedor: string;
  tipo: string;
  indexador: string;
  vl_fundos_mi: number;
  pct_estoque: number;
  n_fundos: number;
  fluxo_30d_detentores_pct: number;
  regime: 'Resgate' | 'Captação' | 'Neutro';
}

interface ProjectionsPayload {
  metadata: {
    atualizado_em: string;
    data_ref_spreads: string;
    data_ref_fundos: string;
    competencia_cda: string;
    n_pregoes_modelo: number;
    n_fundos_cp_dedup: number;
  };
  fundos: {
    n_fundos: number;
    pl_total_bi: number;
    captacao_30d_bi: number;
    captacao_90d_bi: number;
    captacao_ewma_30d_bi: number;
    caixa_atual_bi: number;
    caixa_estrutural_bi: number;
    excesso_caixa_bi: number;
    pct_caixa_atual: number;
    pct_caixa_estrutural: number;
  };
  balanco_tecnico: {
    estoque_ativo_bi: number;
    pipeline_aberto_bi: number;
    ritmo_mensal_primario_bi: number;
    por_horizonte: Record<Horizon, HorizonBalance>;
    mensal_12m: MonthlyPoint[];
    pf_proxy: {
      vol_varejo_21d_mi: number;
      share_varejo_pct: number;
      variacao_vs_media_pct: number;
    };
  };
  spreads_books: Record<string, BookData>;
  historico_spreads: Array<{
    date: string;
    deb_incentivada_ipca: number;
    deb_corp_di: number;
    cricra_ipca: number;
    cricra_cdi: number;
  }>;
  historico_fundos?: FundHistPoint[];
  crowding: CrowdingItem[];
}

const BOOK_ORDER: BookId[] = [
  'deb_incentivada_ipca',
  'deb_corp_di',
  'cricra_ipca',
  'cricra_cdi'
];

const FACTOR_LABELS: Record<string, string> = {
  fluxo_fundos: 'Captação Fundos (CVM)',
  amplitude_resgates: 'Amplitude de Resgates (CVM)',
  dispersao_anbima: 'Dispersão ANBIMA',
  basis_b3_anbima: 'Basis B3 × ANBIMA',
  macro_curva: 'Curva de Juros (NTN-B / Pré)',
  cambio_risco: 'Dólar PTAX (BCB)',
  saldo_tecnico: 'Saldo Oferta × Demanda',
  pressao_pf: 'Fluxo Pessoa Física',
  reversao_media: 'Reversão à Média (OU)'
};

const fmtDate = (d?: string) => {
  if (!d) return '-';
  const p = d.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
};

const fmtShortDate = (d?: string) => {
  if (!d) return '-';
  const p = d.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}` : d;
};

const fmtBi = (v: number, showSign = false) => {
  const s = Math.abs(v).toFixed(2).replace('.', ',');
  if (showSign) return `${v >= 0 ? '+' : '-'}R$ ${s} Bi`;
  return `R$ ${v < 0 ? '-' : ''}${s} Bi`;
};

const fmtSigned = (v: number, dec = 1) => {
  const s = Math.abs(v).toFixed(dec).replace('.', ',');
  return `${v >= 0 ? '+' : '-'}${s}`;
};

const Projections: React.FC = () => {
  const [payload, setPayload] = useState<ProjectionsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedBookId, setSelectedBookId] = useState<BookId>('deb_incentivada_ipca');
  const [factorHorizon, setFactorHorizon] = useState<Horizon>('30D');
  const [chartView, setChartView] = useState<'12M' | '90D'>('12M');
  const [showSim, setShowSim] = useState(false);
  const [showMethodInfo, setShowMethodInfo] = useState(false);
  const methodInfoRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showMethodInfo) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (methodInfoRef.current && !methodInfoRef.current.contains(e.target as Node)) {
        setShowMethodInfo(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMethodInfo(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showMethodInfo]);

  // Sliders do simulador
  const [shockCapPct, setShockCapPct] = useState<number>(0);
  const [shockPrimPct, setShockPrimPct] = useState<number>(0);
  const [shockRatesBps, setShockRatesBps] = useState<number>(0);

  // Crowding
  const [crowdFilter, setCrowdFilter] = useState<'all' | 'Resgate' | 'Captação'>('all');
  const [crowdQuery, setCrowdQuery] = useState<string>('');
  const [showAllCrowd, setShowAllCrowd] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    fetch('/data/projecoes_mercado.json')
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (mounted) {
          setPayload(data);
          setLoading(false);
        }
      })
      .catch(err => {
        if (mounted) {
          setError(err?.message || 'Erro ao carregar projeções');
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const isStressed = shockCapPct !== 0 || shockPrimPct !== 0 || shockRatesBps !== 0;

  const selectedBook: BookData | null = useMemo(() => {
    if (!payload) return null;
    return payload.spreads_books[selectedBookId] || Object.values(payload.spreads_books)[0] || null;
  }, [payload, selectedBookId]);

  const computeStressedHorizon = (book: BookData, hz: Horizon) => {
    const h = book.horizontes[hz];
    const stressDelta =
      h.sensibilidades.beta_captacao_100pct * (shockCapPct / 100) +
      h.sensibilidades.beta_primario_100pct * (shockPrimPct / 100) +
      h.sensibilidades.beta_juros_100bps * (shockRatesBps / 100);
    const delta = h.delta_bps + stressDelta;
    const proj = book.spread_atual_bps + delta;
    const denom = Math.max(Math.abs(book.spread_atual_bps), 25);
    const deltaPct = (delta / denom) * 100;
    return {
      ...h,
      spread_projetado_bps: proj,
      delta_bps: delta,
      delta_pct: deltaPct,
      ic80_min_bps: proj - h.banda_erro_bps,
      ic80_max_bps: proj + h.banda_erro_bps
    };
  };

  // Série contínua balanceada (~55% histórico amostrado + ~45% projeção)
  const fanChartData = useMemo(() => {
    if (!payload || !selectedBook) return [];
    const allHist = payload.historico_spreads || [];
    const rawHist = chartView === '12M' ? allHist.slice(-125) : allHist.slice(-65);
    const step = chartView === '12M' ? 7 : 5;
    const sampledHist = rawHist.filter((_, idx) => idx % step === 0 || idx === rawHist.length - 1);

    const baseSpread = Number(selectedBook.spread_atual_bps.toFixed(1));
    const pts: Array<{
      label: string;
      fullDate: string;
      spreadReal: number | null;
      spreadProj: number | null;
      icRange: [number, number] | null;
      icMin?: number;
      icMax?: number;
      deltaVsAtual: number | null;
      deltaPctVsAtual: number | null;
      isAnchor?: boolean;
    }> = [];

    sampledHist.forEach((row, idx) => {
      const val = Number((row as any)[selectedBook.id]);
      if (isNaN(val)) return;
      const isLast = idx === sampledHist.length - 1;
      pts.push({
        label: isLast ? 'Hoje' : fmtShortDate(row.date),
        fullDate: isLast ? `Hoje (${fmtDate(row.date)})` : fmtDate(row.date),
        spreadReal: Number(val.toFixed(1)),
        spreadProj: isLast ? baseSpread : null,
        icRange: isLast ? [baseSpread, baseSpread] : null,
        icMin: isLast ? baseSpread : undefined,
        icMax: isLast ? baseSpread : undefined,
        deltaVsAtual: null,
        deltaPctVsAtual: null,
        isAnchor: isLast
      });
    });

    const st30 = computeStressedHorizon(selectedBook, '30D');
    const st90 = computeStressedHorizon(selectedBook, '90D');
    const st12 = computeStressedHorizon(selectedBook, '12M');

    const hw30 = Math.max(1, (st30.ic80_max_bps - st30.ic80_min_bps) / 2);
    const hw90 = Math.max(1, (st90.ic80_max_bps - st90.ic80_min_bps) / 2);
    const hw12 = Math.max(1, (st12.ic80_max_bps - st12.ic80_min_bps) / 2);

    const ouEase = (t: number) => (1 - Math.exp(-1.4 * t)) / (1 - Math.exp(-1.4));

    const pushProjPoint = (
      label: string,
      fullDate: string,
      projVal: number,
      minVal: number,
      maxVal: number,
      isAnchor: boolean
    ) => {
      const proj = Number(projVal.toFixed(1));
      const delta = Number((proj - baseSpread).toFixed(1));
      const deltaPct = baseSpread !== 0 ? Number(((delta / baseSpread) * 100).toFixed(1)) : 0;
      pts.push({
        label,
        fullDate,
        spreadReal: null,
        spreadProj: proj,
        icRange: [Number(minVal.toFixed(1)), Number(maxVal.toFixed(1))],
        icMin: Number(minVal.toFixed(1)),
        icMax: Number(maxVal.toFixed(1)),
        deltaVsAtual: delta,
        deltaPctVsAtual: deltaPct,
        isAnchor
      });
    };

    if (chartView === '12M') {
      for (let m = 1; m <= 12; m++) {
        if (m === 1) {
          pushProjPoint('+1M', 'Projeção +1 mês (30d)', st30.spread_projetado_bps, st30.ic80_min_bps, st30.ic80_max_bps, true);
        } else if (m === 2) {
          const midProj = st30.spread_projetado_bps + (st90.spread_projetado_bps - st30.spread_projetado_bps) * 0.5;
          const midHw = hw30 + (hw90 - hw30) * Math.sqrt(0.5);
          pushProjPoint('+2M', 'Projeção +2 meses (60d)', midProj, midProj - midHw, midProj + midHw, false);
        } else if (m === 3) {
          pushProjPoint('+3M', 'Projeção +3 meses (90d)', st90.spread_projetado_bps, st90.ic80_min_bps, st90.ic80_max_bps, true);
        } else if (m === 12) {
          pushProjPoint('+12M', 'Projeção +12 meses (1A)', st12.spread_projetado_bps, st12.ic80_min_bps, st12.ic80_max_bps, true);
        } else {
          const t = (m - 3) / 9;
          const w = ouEase(t);
          const proj = st90.spread_projetado_bps + (st12.spread_projetado_bps - st90.spread_projetado_bps) * w;
          const hw = hw90 + (hw12 - hw90) * Math.sqrt(t);
          pushProjPoint(`+${m}M`, `Projeção +${m} meses`, proj, proj - hw, proj + hw, false);
        }
      }
    } else {
      const steps = [15, 30, 45, 60, 75, 90];
      steps.forEach(d => {
        if (d === 15) {
          const t = 0.5;
          const proj = baseSpread + (st30.spread_projetado_bps - baseSpread) * t;
          const hw = hw30 * Math.sqrt(t);
          pushProjPoint('+15d', 'Projeção +15 dias', proj, proj - hw, proj + hw, false);
        } else if (d === 30) {
          pushProjPoint('+30d', 'Projeção +30 dias', st30.spread_projetado_bps, st30.ic80_min_bps, st30.ic80_max_bps, true);
        } else if (d === 90) {
          pushProjPoint('+90d', 'Projeção +90 dias', st90.spread_projetado_bps, st90.ic80_min_bps, st90.ic80_max_bps, true);
        } else {
          const t = (d - 30) / 60;
          const w = ouEase(t);
          const proj = st30.spread_projetado_bps + (st90.spread_projetado_bps - st30.spread_projetado_bps) * w;
          const hw = hw30 + (hw90 - hw30) * Math.sqrt(t);
          pushProjPoint(`+${d}d`, `Projeção +${d} dias`, proj, proj - hw, proj + hw, false);
        }
      });
    }

    return pts;
  }, [payload, selectedBook, chartView, shockCapPct, shockPrimPct, shockRatesBps]);

  const lastProjLabel = chartView === '12M' ? '+12M' : '+90d';

  const adjustedBalances = useMemo(() => {
    if (!payload) return null;
    const est = payload.balanco_tecnico.estoque_ativo_bi || 1300;
    const calc = (hz: Horizon) => {
      const b = payload.balanco_tecnico.por_horizonte[hz];
      const cap = b.captacao_fundos_bi * (1 + shockCapPct / 100);
      const prim = b.oferta_primaria_bi * (1 + shockPrimPct / 100);
      const dem = cap + b.excesso_caixa_bi + b.reinvest_fundos_bi + b.reinvest_pf_bi;
      const saldo = dem - prim;
      return {
        ...b,
        captacao_fundos_bi: cap,
        oferta_primaria_bi: prim,
        demanda_total_bi: dem,
        saldo_tecnico_bi: saldo,
        saldo_pct_estoque: (saldo / est) * 100
      };
    };
    return {
      '30D': calc('30D'),
      '90D': calc('90D'),
      '12M': calc('12M')
    };
  }, [payload, shockCapPct, shockPrimPct]);

  const fundFlowChart = useMemo(() => {
    if (!payload?.historico_fundos) return [];
    return payload.historico_fundos.slice(-120).map(pt => ({
      ...pt,
      label: fmtShortDate(pt.date)
    }));
  }, [payload]);

  const filteredCrowding = useMemo(() => {
    if (!payload) return [];
    const q = crowdQuery.trim().toLowerCase();
    return payload.crowding.filter(item => {
      if (crowdFilter !== 'all' && item.regime !== crowdFilter) return false;
      if (q && !item.ticker.toLowerCase().includes(q) && !item.devedor.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [payload, crowdFilter, crowdQuery]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-16 text-center text-sm text-slate-500">
        Carregando projeções de fluxo e spreads...
      </div>
    );
  }

  if (error || !payload || !selectedBook || !adjustedBalances) {
    return (
      <div className="max-w-7xl mx-auto py-12 bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
        Dados de projeções ainda não disponíveis ({error || 'sem snapshot'}).
      </div>
    );
  }

  const visibleCrowding = showAllCrowd ? filteredCrowding : filteredCrowding.slice(0, 15);
  const factorHorizonObj = computeStressedHorizon(selectedBook, factorHorizon);
  const factorEntries = Object.entries(factorHorizonObj.contribuicoes_bps);
  const maxAbsFactor = Math.max(5, ...factorEntries.map(([, v]) => Math.abs(v)));

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12">
      {/* HEADER */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-2">
        <div className="flex items-center gap-2 relative" ref={methodInfoRef}>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Projeções de Spreads e Fluxo
          </h1>
          <button
            type="button"
            aria-label="Como funciona a metodologia"
            aria-expanded={showMethodInfo}
            onClick={() => setShowMethodInfo(v => !v)}
            className={`p-1.5 rounded-full transition cursor-pointer ${
              showMethodInfo
                ? 'text-blue-600 bg-blue-50'
                : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
            }`}
          >
            <Info size={18} />
          </button>

          {showMethodInfo && (
            <div className="absolute left-0 top-full mt-2 z-40 w-[min(92vw,460px)] bg-white border border-slate-200 rounded-2xl shadow-xl p-4 text-xs text-slate-600 space-y-2.5 leading-relaxed">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <span className="font-bold text-slate-900 text-sm">Como funciona a projeção</span>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setShowMethodInfo(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
              <ul className="space-y-2 list-disc pl-4">
                <li>
                  <strong className="text-slate-800">Demanda de recursos:</strong> consolida a captação líquida diária dos fundos de crédito (CVM, sem dupla contagem de FICs), o caixa excedente acima do nível histórico e o reinvestimento esperado de juros e vencimentos futuros.
                </li>
                <li>
                  <strong className="text-slate-800">Oferta primária:</strong> subtrai o pipeline aberto (CVM 160) e o ritmo recente de emissões para apurar o saldo líquido de dinheiro entrando ou saindo do mercado.
                </li>
                <li>
                  <strong className="text-slate-800">Modelo de spreads:</strong> em 30D e 90D usa regressão Ridge com validação temporal purgada (sem <em>look-ahead</em>) sobre 6 fatores: captação e amplitude de resgates dos fundos (CVM), dispersão ANBIMA, basis B3 × ANBIMA, curva de juros unificada (NTN-B + ETTJ) e Dólar PTAX (BCB). Em 12M combina reversão à média (Ornstein–Uhlenbeck) e saldo técnico.
                </li>
                <li>
                  <strong className="text-slate-800">Faixa IC 80%:</strong> calibrada pelo erro médio quadrático (RMSE) fora da amostra no backtest <em>purged walk-forward</em>, comparado ao baseline Random Walk.
                </li>
              </ul>
              <p className="text-[11px] text-slate-400 pt-1 border-t border-slate-100">
                Os parâmetros completos e referências acadêmicas estão na Nota Metodológica ao final da página.
              </p>
            </div>
          )}
        </div>
        <p className="text-sm text-slate-600 max-w-3xl">
          Projeção de spreads baseada na captação diária dos fundos de crédito (CVM), agenda de pagamentos futuros, ofertas primárias e histórico da ANBIMA.
        </p>
        <p className="text-xs text-slate-400 pt-1">
          Fundos CVM: <strong className="text-slate-600">{fmtDate(payload.metadata.data_ref_fundos)}</strong> ·
          Carteiras CDA: <strong className="text-slate-600">{payload.metadata.competencia_cda}</strong> ·
          Spreads ANBIMA: <strong className="text-slate-600">{fmtDate(payload.metadata.data_ref_spreads)}</strong>
        </p>
      </div>

      {/* SEÇÃO 1: GRÁFICO DE LINHA (HISTÓRICO + PROJEÇÃO DE SPREADS) */}
      <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-6">
        {/* Seletor de Book */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          {BOOK_ORDER.map(bid => {
            const b = payload.spreads_books[bid];
            if (!b) return null;
            const st30 = computeStressedHorizon(b, '30D');
            const active = b.id === selectedBook.id;
            const isTight = st30.delta_bps <= 0;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBookId(b.id as BookId)}
                className={`text-left p-3.5 rounded-xl border transition cursor-pointer ${
                  active
                    ? 'border-blue-600 bg-blue-50/50 ring-1 ring-blue-600/20'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-bold text-slate-800 truncate">{b.label}</div>
                <div className="flex items-baseline justify-between mt-1.5 gap-2">
                  <span className="text-lg font-extrabold text-slate-900">
                    {b.spread_atual_bps.toFixed(0)} <span className="text-xs font-semibold text-slate-500">bps</span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 text-xs font-bold ${
                      isTight ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {isTight ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
                    {fmtSigned(st30.delta_bps)} bps (30D)
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Título do gráfico + seletor de horizonte e botão Simular */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              {selectedBook.label} — Histórico e Projeção (bps)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Curva observada na ANBIMA à esquerda e trajetória projetada à direita (~45% da largura), com marcos de ancoragem em +1M, +3M e +12M.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setChartView('90D')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  chartView === '90D' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Foco 90D
              </button>
              <button
                type="button"
                onClick={() => setChartView('12M')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  chartView === '12M' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Horizonte 12M
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowSim(s => !s)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                showSim || isStressed
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal size={14} />
              <span>{isStressed ? 'Cenário Simulado Ativo' : 'Simular Cenário'}</span>
            </button>
          </div>
        </div>

        {/* Sliders de cenário (quando aberto) */}
        {showSim && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4 tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Ajuste os parâmetros para recalcular a linha projetada e o saldo técnico em tempo real
              </span>
              {isStressed && (
                <button
                  type="button"
                  onClick={() => {
                    setShockCapPct(0);
                    setShockPrimPct(0);
                    setShockRatesBps(0);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                >
                  <RotateCcw size={12} />
                  Resetar
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-600">Captação Fundos</span>
                  <span className="text-blue-700">{shockCapPct >= 0 ? `+${shockCapPct}` : shockCapPct}%</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={10}
                  value={shockCapPct}
                  onChange={e => setShockCapPct(Number(e.target.value))}
                  className="w-full accent-slate-900 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-600">Oferta Primária</span>
                  <span className="text-amber-700">{shockPrimPct >= 0 ? `+${shockPrimPct}` : shockPrimPct}%</span>
                </div>
                <input
                  type="range"
                  min={-50}
                  max={100}
                  step={10}
                  value={shockPrimPct}
                  onChange={e => setShockPrimPct(Number(e.target.value))}
                  className="w-full accent-slate-900 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-bold mb-1">
                  <span className="text-slate-600">Curva NTN-B / DI</span>
                  <span className="text-slate-900">{shockRatesBps >= 0 ? `+${shockRatesBps}` : shockRatesBps} bps</span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={150}
                  step={25}
                  value={shockRatesBps}
                  onChange={e => setShockRatesBps(Number(e.target.value))}
                  className="w-full accent-slate-900 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* Legenda explícita + Fan Chart */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 px-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-blue-600 inline-block rounded" />
              Realizado ANBIMA
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-slate-900 inline-block" />
              Projeção central
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3.5 h-2.5 bg-blue-300/60 border border-blue-400/60 rounded-sm inline-block" />
              Faixa de erro IC 80%
            </span>
          </div>

          <div className="w-full" style={{ height: '360px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={fanChartData} margin={{ top: 16, right: 24, left: 4, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <ReferenceArea x1="Hoje" x2={lastProjLabel} fill="#eff6ff" fillOpacity={0.55} />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} minTickGap={16} />
                <YAxis
                  domain={['auto', 'auto']}
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={v => `${Number(v).toFixed(0)} bps`}
                />
                <ReferenceLine
                  y={selectedBook.media_historica_bps}
                  stroke="#94a3b8"
                  strokeDasharray="3 3"
                  label={{
                    value: `Média (${selectedBook.media_historica_bps.toFixed(0)} bps)`,
                    position: 'insideTopLeft',
                    fill: '#64748b',
                    fontSize: 11
                  }}
                />
                <ReferenceLine
                  x="Hoje"
                  stroke="#64748b"
                  strokeDasharray="4 4"
                  label={{
                    value: 'Hoje',
                    position: 'top',
                    fill: '#475569',
                    fontSize: 11,
                    fontWeight: 700
                  }}
                />
                <Tooltip
                  content={({ active, payload: tp }) => {
                    if (!active || !tp || !tp.length) return null;
                    const pt = tp[0].payload;
                    return (
                      <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                        <p className="font-bold border-b border-slate-700 pb-1">{pt.fullDate}</p>
                        {pt.spreadReal !== null && (
                          <p className="text-blue-300 font-bold">Spread observado: {pt.spreadReal} bps</p>
                        )}
                        {pt.spreadProj !== null && (
                          <p className="text-emerald-300 font-bold">Spread projetado: {pt.spreadProj} bps</p>
                        )}
                        {pt.deltaVsAtual !== null && pt.deltaPctVsAtual !== null && (
                          <p className="text-slate-200">
                            Variação vs Hoje:{' '}
                            <span className="font-bold">
                              {pt.deltaVsAtual >= 0 ? `+${pt.deltaVsAtual}` : pt.deltaVsAtual} bps (
                              {pt.deltaPctVsAtual >= 0 ? `+${pt.deltaPctVsAtual}` : pt.deltaPctVsAtual}%)
                            </span>
                          </p>
                        )}
                        {pt.icMin !== undefined && pt.icMax !== undefined && (
                          <p className="text-slate-300">
                            Faixa IC 80%: [{pt.icMin} ; {pt.icMax}] bps
                          </p>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="icRange"
                  fill="#93c5fd"
                  fillOpacity={0.35}
                  stroke="none"
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="icMax"
                  stroke="#60a5fa"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  dot={false}
                  activeDot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="icMin"
                  stroke="#60a5fa"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  dot={false}
                  activeDot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="spreadReal"
                  name="Histórico"
                  stroke="#2563eb"
                  strokeWidth={2.4}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="spreadProj"
                  name="Projeção"
                  stroke="#0f172a"
                  strokeWidth={2.4}
                  strokeDasharray="6 4"
                  dot={(dotProps: any) => {
                    const { cx, cy, payload: p, index } = dotProps;
                    if (cx == null || cy == null || p?.spreadProj === null) return <g key={index} />;
                    const r = p?.isAnchor ? 4.5 : 2;
                    return (
                      <circle
                        key={index}
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill="#0f172a"
                        stroke="#ffffff"
                        strokeWidth={p?.isAnchor ? 1.5 : 0}
                      />
                    );
                  }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Tabela Resumo + Decomposição lado a lado */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-100">
          {/* Tabela 30D / 90D / 12M */}
          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900">
              Resumo da Projeção — {selectedBook.label}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm tabular-nums">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Prazo</th>
                    <th className="py-2.5 px-3 text-right">Projetado</th>
                    <th className="py-2.5 px-3 text-right">Variação</th>
                    <th className="py-2.5 px-3 text-right">Faixa IC 80%</th>
                    <th className="py-2.5 px-3 text-right">Backtest</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(['30D', '90D', '12M'] as const).map(hz => {
                    const st = computeStressedHorizon(selectedBook, hz);
                    const isTight = st.delta_bps <= 0;
                    return (
                      <tr key={hz} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          {hz === '30D' ? '30 dias' : hz === '90D' ? '90 dias' : '12 meses'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-slate-900">
                          {st.spread_projetado_bps.toFixed(1).replace('.', ',')} bps
                        </td>
                        <td className={`py-2.5 px-3 text-right font-bold ${isTight ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {fmtSigned(st.delta_bps)} bps ({fmtSigned(st.delta_pct)}%)
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                          [{st.ic80_min_bps.toFixed(0)} ; {st.ic80_max_bps.toFixed(0)}]
                        </td>
                        <td className="py-2.5 px-3 text-right text-xs text-slate-500">
                          {st.mae_backtest_bps !== null ? (
                            <div>
                              <span>MAE {st.mae_backtest_bps.toFixed(1).replace('.', ',')} bps</span>
                              {st.mae_rw_bps != null && (
                                <div className="text-[11px] text-slate-400">
                                  RW {st.mae_rw_bps.toFixed(1).replace('.', ',')} bps
                                </div>
                              )}
                            </div>
                          ) : (
                            'Estrutural OU'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Decomposição por fator */}
          <div className="lg:col-span-5 space-y-3 tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">O que explica a projeção</h3>
              <div className="p-0.5 bg-slate-100 rounded-lg flex items-center text-xs font-bold">
                {(['30D', '90D', '12M'] as const).map(hz => (
                  <button
                    key={hz}
                    type="button"
                    onClick={() => setFactorHorizon(hz)}
                    className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                      factorHorizon === hz ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {hz}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 bg-slate-50/70 p-4 rounded-xl border border-slate-100">
              {factorEntries.map(([k, val]) => {
                const widthPct = Math.min(100, Math.round((Math.abs(val) / maxAbsFactor) * 100));
                const neg = val <= 0;
                return (
                  <div key={k} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-700">{FACTOR_LABELS[k] || k}</span>
                      <span className={`font-mono font-bold ${neg ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {fmtSigned(val)} bps
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-200/70 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${neg ? 'bg-emerald-500' : 'bg-amber-500'}`}
                        style={{ width: `${Math.max(4, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* SEÇÃO 2: DE ONDE VÊM OS DADOS */}
      <section className="space-y-5">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">
            Dados Capturados que Alimentam a Projeção
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Séries reais da CVM (fundos e ofertas), B3 (negócios) e agenda de pagamentos futuros.
          </p>
        </div>

        {/* 4 KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
              Fundos de Crédito (CVM)
            </span>
            <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
              {fmtBi(payload.fundos.pl_total_bi)}
            </strong>
            <span className="text-xs text-slate-500 mt-1 block">
              {payload.fundos.n_fundos.toLocaleString('pt-BR')} fundos (sem FICs)
            </span>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
              Captação Líquida (30D)
            </span>
            <strong className={`text-2xl font-extrabold mt-1 block ${payload.fundos.captacao_30d_bi >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
              {fmtBi(payload.fundos.captacao_30d_bi, true)}
            </strong>
            <span className="text-xs text-slate-500 mt-1 block">
              90D: {fmtBi(payload.fundos.captacao_90d_bi, true)}
            </span>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
              Caixa Estimado (CDA)
            </span>
            <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
              {payload.fundos.pct_caixa_atual.toFixed(1).replace('.', ',')}%
            </strong>
            <span className="text-xs text-slate-500 mt-1 block">
              Base {payload.fundos.pct_caixa_estrutural.toFixed(1)}% ({fmtBi(payload.fundos.excesso_caixa_bi, true)})
            </span>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
              Varejo B3 (&lt; R$ 100k, 21D)
            </span>
            <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
              R$ {(payload.balanco_tecnico.pf_proxy.vol_varejo_21d_mi / 1000).toFixed(2).replace('.', ',')} Bi
            </strong>
            <span className="text-xs text-slate-500 mt-1 block">
              {payload.balanco_tecnico.pf_proxy.variacao_vs_media_pct >= 0 ? '+' : ''}
              {payload.balanco_tecnico.pf_proxy.variacao_vs_media_pct.toFixed(1)}% vs. média ({payload.balanco_tecnico.pf_proxy.share_varejo_pct.toFixed(1)}% B3)
            </span>
          </div>
        </div>

        {/* 2 Gráficos lado a lado */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Gráfico A: Captação acumulada 21D */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                Captação Líquida Acumulada 21D — Fundos CVM
              </h3>
              <p className="text-xs text-slate-500">
                Soma móvel de 21 pregões (captações menos resgates) em R$ Bi.
              </p>
            </div>
            <div style={{ height: '270px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={fundFlowChart} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} minTickGap={22} />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} tickFormatter={v => `${v}B`} />
                  <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="3 3" />
                  <Tooltip
                    content={({ active, payload: tp }) => {
                      if (!active || !tp || !tp.length) return null;
                      const pt = tp[0].payload;
                      return (
                        <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                          <p className="font-bold border-b border-slate-700 pb-1">{fmtDate(pt.date)}</p>
                          <p className="text-blue-300 font-bold">Acum. 21D: {fmtBi(pt.captacao_21d_bi, true)}</p>
                          <p className="text-slate-300">No dia: {fmtBi(pt.captacao_dia_bi, true)}</p>
                          <p className="text-slate-400">PL: {fmtBi(pt.pl_bi)} ({pt.n_fundos} fundos)</p>
                        </div>
                      );
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="captacao_21d_bi"
                    stroke="#2563eb"
                    strokeWidth={2}
                    fill="#93c5fd"
                    fillOpacity={0.28}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Gráfico B: 12M Pagamentos vs Emissões */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Pagamentos Futuros vs. Novas Emissões (12M)
                </h3>
                <p className="text-xs text-slate-500">
                  Agenda de cupons/amortizações + captação vs. oferta primária (R$ Bi/mês).
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500"></span>Pagamentos</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-blue-600"></span>Captação</span>
                <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500"></span>Emissões</span>
              </div>
            </div>
            <div style={{ height: '270px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={payload.balanco_tecnico.mensal_12m} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="mes" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} tickFormatter={v => `${v}B`} />
                  <ReferenceLine y={0} stroke="#cbd5e1" />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: '10px', color: '#fff', fontSize: '12px' }}
                    formatter={(v: any, name: string) => [`R$ ${Number(v).toFixed(2)} Bi`, name]}
                  />
                  <Bar dataKey="reinvest_fundos_bi" name="Cupons/Amort. Fundos" stackId="dem" fill="#10b981" />
                  <Bar dataKey="reinvest_pf_bi" name="Cupons/Amort. PF" stackId="dem" fill="#2dd4bf" />
                  <Bar dataKey="captacao_est_bi" name="Captação Est." stackId="dem" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="oferta_primaria_bi" name="Novas Emissões" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  <Line type="monotone" dataKey="saldo_bi" name="Saldo Líquido" stroke="#0f172a" strokeWidth={2.2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Tabela Unificada do Balanço Técnico */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <h3 className="text-base font-extrabold text-slate-900">
            Balanço Técnico — Dinheiro Novo Projetado (R$ Bi)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm tabular-nums">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Componente</th>
                  <th className="py-3 px-4 text-right">30 dias</th>
                  <th className="py-3 px-4 text-right">90 dias</th>
                  <th className="py-3 px-4 text-right">12 meses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-slate-700">Captação líquida projetada (Fundos CVM)</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['30D'].captacao_fundos_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['90D'].captacao_fundos_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['12M'].captacao_fundos_bi, true)}</td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-slate-700">Excesso de caixa dos fundos (CDA)</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['30D'].excesso_caixa_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['90D'].excesso_caixa_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">{fmtBi(adjustedBalances['12M'].excesso_caixa_bi, true)}</td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-slate-700">Cupons, amortizações e vencimentos — Fundos</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['30D'].reinvest_fundos_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['90D'].reinvest_fundos_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['12M'].reinvest_fundos_bi, true)}</td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-slate-700">Cupons, amortizações e vencimentos — PF / Outros</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['30D'].reinvest_pf_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['90D'].reinvest_pf_bi, true)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-emerald-700">{fmtBi(adjustedBalances['12M'].reinvest_pf_bi, true)}</td>
                </tr>
                <tr className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-slate-700">(-) Novas emissões primárias (CVM 160)</td>
                  <td className="py-2.5 px-4 text-right font-mono text-amber-700">-{fmtBi(adjustedBalances['30D'].oferta_primaria_bi)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-amber-700">-{fmtBi(adjustedBalances['90D'].oferta_primaria_bi)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-amber-700">-{fmtBi(adjustedBalances['12M'].oferta_primaria_bi)}</td>
                </tr>
                <tr className="bg-slate-50 font-extrabold">
                  <td className="py-3 px-4 text-slate-900">(=) Saldo líquido estimado (Dinheiro Novo)</td>
                  {(['30D', '90D', '12M'] as const).map(hz => {
                    const b = adjustedBalances[hz];
                    return (
                      <td key={hz} className={`py-3 px-4 text-right font-mono ${b.saldo_tecnico_bi >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                        {fmtBi(b.saldo_tecnico_bi, true)}
                        <span className="block text-[11px] font-semibold text-slate-500">
                          ({b.saldo_pct_estoque >= 0 ? '+' : ''}{b.saldo_pct_estoque.toFixed(2).replace('.', ',')}% estoque)
                        </span>
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SEÇÃO 3: CONCENTRAÇÃO EM FUNDOS */}
      <section className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Concentração em Fundos (CDA × Informe Diário)
            </h2>
            <p className="text-xs text-slate-500">
              Ativos vivos com maior volume nas carteiras abertas da CVM cruzados com o fluxo de 30 dias dos fundos detentores.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={crowdQuery}
                onChange={e => setCrowdQuery(e.target.value)}
                placeholder="Filtrar ticker ou emissor..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="p-1 bg-slate-100 rounded-xl flex items-center text-xs font-bold">
              {(['all', 'Resgate', 'Captação'] as const).map(f => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setCrowdFilter(f)}
                  className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                    crowdFilter === f ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f === 'all' ? 'Todos' : f === 'Resgate' ? 'Fundos em Resgate' : 'Fundos em Captação'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
              <tr>
                <th className="py-3 px-3">Ativo</th>
                <th className="py-3 px-3">Emissor / Devedor</th>
                <th className="py-3 px-3">Tipo / Ind.</th>
                <th className="py-3 px-3 text-right">Em Fundos</th>
                <th className="py-3 px-3 text-right">% Estoque</th>
                <th className="py-3 px-3 text-right">Nº Fundos</th>
                <th className="py-3 px-3 text-right">Fluxo 30D Detentores</th>
                <th className="py-3 px-3 text-center">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleCrowding.map(row => (
                <tr key={row.ticker} className="hover:bg-slate-50 transition">
                  <td className="py-2.5 px-3 font-bold">
                    <Link to={`/asset/${row.ticker.toLowerCase()}/`} className="text-blue-600 hover:underline">
                      {row.ticker}
                    </Link>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 max-w-[260px] truncate" title={row.devedor}>
                    {row.devedor}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-slate-500">
                    {row.tipo} · {row.indexador}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                    R$ {row.vl_fundos_mi.toFixed(1).replace('.', ',')} Mi
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-700">
                    {row.pct_estoque.toFixed(1).replace('.', ',')}%
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-600">{row.n_fundos}</td>
                  <td className={`py-2.5 px-3 text-right font-mono font-bold ${row.fluxo_30d_detentores_pct >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {row.fluxo_30d_detentores_pct >= 0 ? '+' : ''}
                    {row.fluxo_30d_detentores_pct.toFixed(2).replace('.', ',')}%
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${
                        row.regime === 'Resgate'
                          ? 'bg-red-50 text-red-700'
                          : row.regime === 'Captação'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {row.regime}
                    </span>
                  </td>
                </tr>
              ))}
              {visibleCrowding.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    Nenhum ativo encontrado para o filtro selecionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredCrowding.length > 15 && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setShowAllCrowd(v => !v)}
              className="px-4 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
            >
              {showAllCrowd ? 'Mostrar menos' : `Mostrar todos (${filteredCrowding.length})`}
            </button>
          </div>
        )}
      </section>

      {/* NOTA METODOLÓGICA */}
      <details className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 text-xs text-slate-600 space-y-2">
        <summary className="font-bold text-slate-800 cursor-pointer select-none">
          Nota Metodológica &amp; Referências
        </summary>
        <div className="pt-3 space-y-2 leading-relaxed border-t border-slate-100 mt-3">
          <p>
            <strong>1. Fundos CVM e Deduplicação:</strong> Fundos com ≥60% do patrimônio em cotas (BLC_2 do CDA) são classificados como FIC e excluídos da soma para evitar dupla contagem. Para fundos sob sigilo de 90 dias no CDA mais recente, utiliza-se a última carteira aberta ajustada pelo fluxo diário de captação e resgates (<code>inf_diario_fi</code>).
          </p>
          <p>
            <strong>2. Balanço Técnico:</strong> Eventos futuros de juros, amortizações e vencimentos são divididos entre Fundos (participação observada no CDA) e Pessoa Física / Outros, somados à captação projetada e ao excesso de caixa sobre o nível histórico de cada fundo, subtraindo as ofertas primárias CVM 160.
          </p>
          <p>
            <strong>3. Modelo de Spreads:</strong> Baseado na decomposição estrutural de <em>Merton (1974)</em> e <em>Fabozzi</em>, no fator técnico de oferta e demanda de <em>Collin-Dufresne, Goldstein &amp; Martin (2001)</em>, na liquidez de funding dos fundos de <em>Brunnermeier &amp; Pedersen (2009)</em> e na reversão à média de <em>Ornstein–Uhlenbeck</em>. Horizontes de 30D e 90D são estimados por regressão Ridge sem intercepto sobre 6 fatores (captação e amplitude de resgates CVM, dispersão ANBIMA, basis B3 × ANBIMA, curva unificada NTN-B/ETTJ e Dólar PTAX BCB) com seleção de regularização via validação cruzada temporal purgada (<em>purged walk-forward</em>, erro L1) e IC 80% calibrado pelo RMSE fora da amostra; 12M combina reversão à média e saldo técnico anualizado.
          </p>
        </div>
      </details>
    </div>
  );
};

export default Projections;
