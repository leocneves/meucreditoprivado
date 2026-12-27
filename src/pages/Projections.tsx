import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell
} from 'recharts';
import {
  ArrowUpRight,
  ArrowDownRight,
  SlidersHorizontal,
  RotateCcw,
  Search
} from 'lucide-react';

type Horizon = '30D' | '90D' | '12M';

interface BookHorizon {
  spread_projetado_bps: number;
  delta_bps: number;
  delta_pct: number;
  ic80_min_bps: number;
  ic80_max_bps: number;
  banda_erro_bps: number;
  banda_erro_pct: number;
  mae_backtest_bps: number | null;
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
  id: string;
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
  crowding: CrowdingItem[];
}

const FACTOR_LABELS: Record<string, string> = {
  fluxo_fundos: 'Fluxo Fundos',
  saldo_tecnico: 'Saldo Técnico',
  pressao_pf: 'Pressão PF',
  macro_curva: 'Curva Juros',
  reversao_media: 'Reversão à Média'
};

const fmtDate = (d?: string) => {
  if (!d) return '-';
  const p = d.split('-');
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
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
  const [horizon, setHorizon] = useState<Horizon>('30D');

  // Stress simulator sliders
  const [shockCapPct, setShockCapPct] = useState<number>(0); // -100% a +100%
  const [shockPrimPct, setShockPrimPct] = useState<number>(0); // -50% a +100%
  const [shockRatesBps, setShockRatesBps] = useState<number>(0); // -100 a +150 bps

  // Crowding filters
  const [crowdFilter, setCrowdFilter] = useState<'all' | 'Resgate' | 'Captação'>('all');
  const [crowdQuery, setCrowdQuery] = useState<string>('');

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

  const adjustedBalance = useMemo(() => {
    if (!payload) return null;
    const base = payload.balanco_tecnico.por_horizonte[horizon];
    const capAdj = base.captacao_fundos_bi * (1 + shockCapPct / 100);
    const primAdj = base.oferta_primaria_bi * (1 + shockPrimPct / 100);
    const demAdj = capAdj + base.excesso_caixa_bi + base.reinvest_fundos_bi + base.reinvest_pf_bi;
    const saldoAdj = demAdj - primAdj;
    const est = payload.balanco_tecnico.estoque_ativo_bi || 1300;
    return {
      ...base,
      captacao_fundos_bi: capAdj,
      oferta_primaria_bi: primAdj,
      demanda_total_bi: demAdj,
      saldo_tecnico_bi: saldoAdj,
      saldo_pct_estoque: (saldoAdj / est) * 100
    };
  }, [payload, horizon, shockCapPct, shockPrimPct, shockRatesBps]);

  const waterfallData = useMemo(() => {
    if (!adjustedBalance) return [];
    return [
      { name: 'Captação Fundos', val: Number(adjustedBalance.captacao_fundos_bi.toFixed(2)), fill: adjustedBalance.captacao_fundos_bi >= 0 ? '#2563eb' : '#dc2626' },
      { name: 'Excesso Caixa', val: Number(adjustedBalance.excesso_caixa_bi.toFixed(2)), fill: '#0ea5e9' },
      { name: 'Cupons/Amort. Fundos', val: Number(adjustedBalance.reinvest_fundos_bi.toFixed(2)), fill: '#10b981' },
      { name: 'Cupons/Amort. PF', val: Number(adjustedBalance.reinvest_pf_bi.toFixed(2)), fill: '#14b8a6' },
      { name: 'Oferta Primária (-)', val: Number((-adjustedBalance.oferta_primaria_bi).toFixed(2)), fill: '#f59e0b' },
      { name: 'Saldo Técnico', val: Number(adjustedBalance.saldo_tecnico_bi.toFixed(2)), fill: adjustedBalance.saldo_tecnico_bi >= 0 ? '#059669' : '#b91c1c' }
    ];
  }, [adjustedBalance]);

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

  if (error || !payload || !adjustedBalance) {
    return (
      <div className="max-w-7xl mx-auto py-12 bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
        Dados de projeções ainda não disponíveis ({error || 'sem snapshot'}).
      </div>
    );
  }

  const books = Object.values(payload.spreads_books);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* HEADER */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Projeções
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Fundos CVM até <strong className="text-slate-700">{fmtDate(payload.metadata.data_ref_fundos)}</strong> ·
            CDA base <strong className="text-slate-700">{payload.metadata.competencia_cda}</strong> ·
            Spreads até <strong className="text-slate-700">{fmtDate(payload.metadata.data_ref_spreads)}</strong>
          </p>
        </div>

        <div className="p-1 bg-slate-100 rounded-xl flex items-center gap-1 text-xs font-bold self-start md:self-auto">
          {(['30D', '90D', '12M'] as const).map(hz => (
            <button
              key={hz}
              type="button"
              onClick={() => setHorizon(hz)}
              className={`px-4 py-2 rounded-lg transition cursor-pointer ${
                horizon === hz ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {hz}
            </button>
          ))}
        </div>
      </div>

      {/* SEÇÃO 1: PROJEÇÃO DE SPREADS POR BOOK */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 tabular-nums">
        {books.map(book => {
          const h = book.horizontes[horizon];
          const stressDelta =
            h.sensibilidades.beta_captacao_100pct * (shockCapPct / 100) +
            h.sensibilidades.beta_primario_100pct * (shockPrimPct / 100) +
            h.sensibilidades.beta_juros_100bps * (shockRatesBps / 100);
          const delta = h.delta_bps + stressDelta;
          const proj = book.spread_atual_bps + delta;
          const denom = Math.max(Math.abs(book.spread_atual_bps), 25);
          const deltaPct = (delta / denom) * 100;
          const minIc = proj - h.banda_erro_bps;
          const maxIc = proj + h.banda_erro_bps;
          const isTightening = delta <= 0;

          return (
            <div key={book.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-extrabold text-slate-900 leading-snug">{book.label}</h2>
                    <span className="text-[11px] text-slate-400 font-semibold">{book.benchmark}</span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                      isTightening ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {isTightening ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
                    {fmtSigned(delta)} bps
                  </span>
                </div>

                <div className="mt-3 flex items-baseline justify-between border-b border-slate-100 pb-3">
                  <div>
                    <span className="text-[11px] text-slate-400 uppercase font-bold block">Projetado ({horizon})</span>
                    <strong className="text-2xl font-extrabold text-slate-900">
                      {proj.toFixed(1).replace('.', ',')} bps
                    </strong>
                    <span className="text-xs text-slate-500 font-semibold ml-1.5">
                      ({fmtSigned(deltaPct)}%)
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 uppercase font-bold block">Atual</span>
                    <span className="text-sm font-bold text-slate-700">
                      {book.spread_atual_bps.toFixed(1).replace('.', ',')} bps
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 text-xs text-slate-600 flex items-center justify-between">
                  <span>Faixa IC 80%:</span>
                  <span className="font-mono font-bold text-slate-800">
                    [{minIc.toFixed(0)} ; {maxIc.toFixed(0)}] bps (±{h.banda_erro_pct.toFixed(0)}%)
                  </span>
                </div>

                {/* Decomposição por fator */}
                <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-1">
                  {Object.entries(h.contribuicoes_bps).map(([k, val]) => (
                    <div key={k} className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">{FACTOR_LABELS[k] || k}</span>
                      <span className={`font-mono font-semibold ${val <= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {fmtSigned(val)} bps
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                <span>{h.metodo}</span>
                {h.mae_backtest_bps !== null ? (
                  <span className="font-semibold text-slate-600">
                    MAE {h.mae_backtest_bps.toFixed(1)} bps · {h.acerto_direcional_pct?.toFixed(0)}% dir.
                  </span>
                ) : (
                  <span className="font-semibold text-slate-500">Reversão OU</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* SEÇÃO 2: BALANÇO TÉCNICO DE DINHEIRO NOVO */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
            Fundos CP ({payload.fundos.n_fundos.toLocaleString('pt-BR')} não-FIC)
          </span>
          <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
            {fmtBi(payload.fundos.pl_total_bi)}
          </strong>
          <span className="text-xs text-slate-500 mt-1 block">
            Captação 30D: <strong className={payload.fundos.captacao_30d_bi >= 0 ? 'text-emerald-700' : 'text-red-600'}>{fmtBi(payload.fundos.captacao_30d_bi, true)}</strong>
          </span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
            Caixa Estimado vs. Estrutural
          </span>
          <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
            {payload.fundos.pct_caixa_atual.toFixed(1).replace('.', ',')}%
          </strong>
          <span className="text-xs text-slate-500 mt-1 block">
            Excesso: <strong className="text-slate-800">{fmtBi(payload.fundos.excesso_caixa_bi, true)}</strong> (base {payload.fundos.pct_caixa_estrutural.toFixed(1)}%)
          </span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
            Dinheiro Novo ({horizon})
          </span>
          <strong className={`text-2xl font-extrabold mt-1 block ${adjustedBalance.saldo_tecnico_bi >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {fmtBi(adjustedBalance.saldo_tecnico_bi, true)}
          </strong>
          <span className="text-xs text-slate-500 mt-1 block">
            {adjustedBalance.saldo_pct_estoque >= 0 ? '+' : ''}{adjustedBalance.saldo_pct_estoque.toFixed(2).replace('.', ',')}% do estoque ativo
          </span>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
            Fluxo Varejo B3 (&lt; R$ 100k, 21D)
          </span>
          <strong className="text-2xl font-extrabold text-slate-900 mt-1 block">
            R$ {payload.balanco_tecnico.pf_proxy.vol_varejo_21d_mi.toFixed(0)} Mi
          </strong>
          <span className="text-xs text-slate-500 mt-1 block">
            {payload.balanco_tecnico.pf_proxy.variacao_vs_media_pct >= 0 ? '+' : ''}
            {payload.balanco_tecnico.pf_proxy.variacao_vs_media_pct.toFixed(1)}% vs. média ({payload.balanco_tecnico.pf_proxy.share_varejo_pct.toFixed(1)}% vol.)
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* WATERFALL */}
        <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-base font-extrabold text-slate-900">
              Composição do Balanço Técnico ({horizon})
            </h3>
            <p className="text-xs text-slate-500">
              Entradas estimadas (Fundos + PF) vs. Oferta Primária em R$ Bi.
            </p>
          </div>
          <div style={{ height: '290px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={waterfallData} layout="vertical" margin={{ top: 5, right: 24, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                <XAxis type="number" stroke="#64748b" fontSize={11} tickFormatter={v => `${v}B`} />
                <YAxis type="category" dataKey="name" width={132} stroke="#475569" fontSize={11} tickLine={false} />
                <ReferenceLine x={0} stroke="#94a3b8" />
                <Tooltip
                  formatter={(v: any) => [`R$ ${Number(v).toFixed(2)} Bi`, 'Fluxo']}
                  contentStyle={{ backgroundColor: '#0f172a', border: 'none', borderRadius: '10px', color: '#fff', fontSize: '12px' }}
                />
                <Bar dataKey="val" radius={[0, 6, 6, 0]}>
                  {waterfallData.map((entry, idx) => (
                    <Cell key={idx} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* SÉRIE MENSAL 12M */}
        <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Projeção Mensal — Próximos 12 Meses (R$ Bi)
              </h3>
              <p className="text-xs text-slate-500">
                Cupons/Amortizações (Fundos + PF) + Captação Estimada vs. Oferta Primária.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-emerald-500"></span>Reinv. Fundos</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-teal-400"></span>Reinv. PF</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-blue-600"></span>Captação</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-xs bg-amber-500"></span>Primário</span>
            </div>
          </div>
          <div style={{ height: '290px' }}>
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
                <Bar dataKey="reinvest_fundos_bi" name="Reinv. Fundos" stackId="dem" fill="#10b981" />
                <Bar dataKey="reinvest_pf_bi" name="Reinv. PF" stackId="dem" fill="#2dd4bf" />
                <Bar dataKey="captacao_est_bi" name="Captação Est." stackId="dem" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="oferta_primaria_bi" name="Oferta Primária" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Line type="monotone" dataKey="saldo_bi" name="Saldo Líquido" stroke="#0f172a" strokeWidth={2.2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* SEÇÃO 3: SIMULADOR DE ESTRESSE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={18} className="text-slate-700" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">Simulador de Estresse (What-If)</h3>
              <p className="text-xs text-slate-500">
                Ajuste captação dos fundos, ritmo de emissões primárias e choque na curva de juros para recalcular os cards acima.
              </p>
            </div>
          </div>
          {isStressed && (
            <button
              type="button"
              onClick={() => {
                setShockCapPct(0);
                setShockPrimPct(0);
                setShockRatesBps(0);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <RotateCcw size={13} />
              Resetar Base
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 tabular-nums">
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-slate-700">Choque Captação Fundos</span>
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
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>-100%</span><span>Base (0%)</span><span>+100%</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-slate-700">Choque Oferta Primária</span>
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
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>-50%</span><span>Base (0%)</span><span>+100%</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-slate-700">Choque Curva NTN-B / DI</span>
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
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>-100 bps</span><span>Base (0)</span><span>+150 bps</span>
            </div>
          </div>
        </div>
      </div>

      {/* SEÇÃO 4: CROWDING & PRESSÃO DE RESGATE */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Crowding &amp; Pressão de Fluxo por Ativo (CDA × Informe Diário)
            </h3>
            <p className="text-xs text-slate-500">
              Maiores posições em fundos CP não-FIC e fluxo 30D ponderado dos fundos detentores.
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
                  {f === 'all' ? 'Todos' : f === 'Resgate' ? 'Sob Resgate' : 'Sob Captação'}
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
                <th className="py-3 px-3 text-right">Posição Fundos</th>
                <th className="py-3 px-3 text-right">% Estoque</th>
                <th className="py-3 px-3 text-right">Fundos</th>
                <th className="py-3 px-3 text-right">Fluxo 30D Detentores</th>
                <th className="py-3 px-3 text-center">Pressão</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCrowding.map(row => (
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
              {filteredCrowding.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-400">
                    Nenhum ativo encontrado para o filtro selecionado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* SEÇÃO 5: NOTA METODOLÓGICA */}
      <details className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 text-xs text-slate-600 space-y-2">
        <summary className="font-bold text-slate-800 cursor-pointer select-none">
          Nota Metodológica &amp; Referências Teóricas
        </summary>
        <div className="pt-3 space-y-2 leading-relaxed border-t border-slate-100 mt-3">
          <p>
            <strong>1. Deduplicação FIC → Master e Nowcasting (CVM):</strong> Fundos com ≥60% do PL em cotas (BLC_2) são classificados como FIC e excluídos da soma para evitar dupla contagem. Para fundos sob sigilo de 90 dias no CDA mais recente, utiliza-se a última carteira aberta ajustada pelos fluxos diários do Informe Diário (<code>inf_diario_fi</code>) até D-2.
          </p>
          <p>
            <strong>2. Balanço Técnico e Reinvestimento:</strong> Eventos futuros de juros, amortizações e vencimentos (<code>tb_fluxos_futuros_consolidado</code>) são particionados entre Fundos (proporção observada no CDA) e Pessoa Física / Não-Fundos, somados à captação projetada e ao excesso de caixa sobre o nível estrutural, deduzindo o pipeline aberto CVM 160 e o ritmo histórico de emissões.
          </p>
          <p>
            <strong>3. Modelo Econométrico de Spreads:</strong> Fundamentado na decomposição estrutural de <em>Merton (1974)</em> e <em>Fabozzi</em>, no fator técnico local de <em>Collin-Dufresne, Goldstein &amp; Martin (2001)</em>, na relação entre <em>funding liquidity</em> e liquidez de mercado de <em>Brunnermeier &amp; Pedersen (2009)</em> e na reversão à média de <em>Ornstein–Uhlenbeck</em>. Os horizontes de 30D e 90D são estimados via regressão Ridge regularizada com erros-padrão HAC de <em>Newey–West</em> (IC 80%); o horizonte de 12M combina reversão à média estrutural e saldo técnico anualizado.
          </p>
        </div>
      </details>
    </div>
  );
};

export default Projections;
