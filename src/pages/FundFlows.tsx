import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchCSV, Asset } from '../utils/csv';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine
} from 'recharts';
import { Search, ArrowUpRight, ArrowDownRight, Building2 } from 'lucide-react';

interface MarketMonthPoint {
  comp: string;
  n_fundos_abertos: number;
  pl_bi: number;
  cp_bi: number;
  cp_b4_bi: number;
  pct_cp_ponderado: number;
  compras_bi: number;
  vendas_bi: number;
  saldo_bi: number;
}

interface FundHistPoint {
  comp: string;
  pl_bi: number;
  cp_bi: number;
  pct_cp: number;
  compras_mi: number;
  vendas_mi: number;
  saldo_mi: number;
}

interface FundHoldingItem {
  ticker: string;
  has_page: boolean;
  devedor: string;
  tipo: string;
  vl_mi: number;
  pct_pl: number;
  compras_mi: number;
  vendas_mi: number;
}

interface FundMoveItem {
  ticker: string;
  has_page: boolean;
  devedor: string;
  tipo: string;
  compras_mi: number;
  vendas_mi: number;
  saldo_mi: number;
  zerou: boolean;
}

interface FundItem {
  cnpj: string;
  cnpj_fmt: string;
  nome: string;
  nome_curto: string;
  categoria: 'Infra' | 'CP Puro' | 'RF / Multi';
  publico_alvo: string;
  ultima_comp: string;
  pl_bi: number;
  cp_bi: number;
  cp_b4_bi: number;
  pct_cp: number;
  compras_mes_mi: number;
  vendas_mes_mi: number;
  saldo_mes_mi: number;
  n_papeis: number;
  historico: FundHistPoint[];
  carteira: FundHoldingItem[];
  movimentos_mes: FundMoveItem[];
}

interface AssetRankItem {
  ticker: string;
  has_page: boolean;
  devedor: string;
  tipo: string;
  indexador: string;
  compras_mi: number;
  vendas_mi: number;
  saldo_liq_mi: number;
  pos_total_mi: number;
  n_fundos_compradores: number;
  n_fundos_vendedores: number;
}

interface AssetRankingWindow {
  comps: string[];
  mais_comprados: AssetRankItem[];
  mais_vendidos: AssetRankItem[];
}

interface FundFlowsPayload {
  metadata: {
    atualizado_em: string;
    ultima_competencia: string;
    competencias_disponiveis: string[];
    n_fundos_cp_mapeados: number;
    n_fundos_abertos_ultima: number;
    cp_aberto_ultima_bi: number;
    pct_cp_ponderado_ultima: number;
    saldo_ultima_bi: number;
    compras_ultima_bi: number;
    vendas_ultima_bi: number;
  };
  mercado_serie_mensal: MarketMonthPoint[];
  fundos: FundItem[];
  rankings_ativos: {
    ultima: AssetRankingWindow;
    trimestre: AssetRankingWindow;
  };
}

const MESES_PT: Record<string, string> = {
  '01': 'Jan',
  '02': 'Fev',
  '03': 'Mar',
  '04': 'Abr',
  '05': 'Mai',
  '06': 'Jun',
  '07': 'Jul',
  '08': 'Ago',
  '09': 'Set',
  '10': 'Out',
  '11': 'Nov',
  '12': 'Dez'
};

const fmtComp = (comp?: string) => {
  if (!comp) return '-';
  const p = comp.split('-');
  if (p.length !== 2) return comp;
  return `${MESES_PT[p[1]] || p[1]}/${p[0].slice(2)}`;
};

const fmtCompFull = (comp?: string) => {
  if (!comp) return '-';
  const p = comp.split('-');
  if (p.length !== 2) return comp;
  return `${MESES_PT[p[1]] || p[1]}/${p[0]}`;
};

const fmtBi = (v: number, showSign = false) => {
  const s = Math.abs(v).toFixed(2).replace('.', ',');
  if (showSign) return `${v >= 0 ? '+' : '-'}R$ ${s} Bi`;
  return `R$ ${v < 0 ? '-' : ''}${s} Bi`;
};

const fmtMi = (v: number, showSign = false) => {
  const s = Math.abs(v).toFixed(1).replace('.', ',');
  if (showSign) return `${v >= 0 ? '+' : '-'}R$ ${s} Mi`;
  return `R$ ${v < 0 ? '-' : ''}${s} Mi`;
};

const getTipoBadgeClass = (tipo?: string) => {
  const t = String(tipo || '').toUpperCase();
  if (t === 'CRI') return 'bg-purple-50 border-purple-200 text-purple-700';
  if (t === 'CRA') return 'bg-amber-50 border-amber-200 text-amber-700';
  if (t === 'DEB') return 'bg-blue-50 border-blue-200 text-blue-700';
  return 'bg-slate-100 border-slate-200 text-slate-700';
};

const FundFlows: React.FC = () => {
  const [payload, setPayload] = useState<FundFlowsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [catFilter, setCatFilter] = useState<'all' | 'CP Puro' | 'Infra'>('all');
  const [fundQuery, setFundQuery] = useState('');
  const [selectedCnpj, setSelectedCnpj] = useState<string>('');
  const [raioxTab, setRaioxTab] = useState<'carteira' | 'movimentos'>('carteira');
  const [holdingsViewMode, setHoldingsViewMode] = useState<'papel' | 'grupo'>('papel');
  const [holdingQuery, setHoldingQuery] = useState('');
  const [assetGroupByTicker, setAssetGroupByTicker] = useState<Map<string, { grupo: string; slug: string }>>(new Map());

  const [rankWindow, setRankWindow] = useState<'ultima' | 'trimestre'>('ultima');
  const [rankTipo, setRankTipo] = useState<'all' | 'DEB' | 'CRI' | 'CRA'>('all');
  const [rankEntityMode, setRankEntityMode] = useState<'papel' | 'grupo'>('papel');

  useEffect(() => {
    document.title = 'Movimento dos Fundos de Crédito Privado — Carteiras CVM, Compras e Vendas | FIXDATA';
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetch('/data/movimento_fundos.json').then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }),
      fetchCSV<Asset>('/data/assets_master.csv').catch(() => [] as Asset[]),
    ])
      .then(([data, assetsList]: [FundFlowsPayload, Asset[]]) => {
        if (mounted) {
          const gMap = new Map<string, { grupo: string; slug: string }>();
          for (const a of assetsList || []) {
            const tk = (a.ticker || '').trim().toUpperCase();
            const g = (a.grupo_economico || '').trim();
            const s = (a.grupo_slug || '').trim();
            if (tk && g && g.toUpperCase() !== 'PULVERIZADO') {
              gMap.set(tk, { grupo: g, slug: s });
            }
          }
          setAssetGroupByTicker(gMap);
          setPayload(data);
          if (data.fundos && data.fundos.length > 0) {
            setSelectedCnpj(data.fundos[0].cnpj);
          }
          setLoading(false);
        }
      })
      .catch(err => {
        if (mounted) {
          setError(err?.message || 'Erro ao carregar dados dos fundos');
          setLoading(false);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const filteredFunds = useMemo(() => {
    if (!payload) return [];
    const q = fundQuery.trim().toLowerCase();
    return payload.fundos.filter(f => {
      if (catFilter !== 'all' && f.categoria !== catFilter) return false;
      if (q && !f.nome.toLowerCase().includes(q) && !f.nome_curto.toLowerCase().includes(q) && !f.cnpj.includes(q) && !f.cnpj_fmt.includes(q)) {
        return false;
      }
      return true;
    });
  }, [payload, catFilter, fundQuery]);

  const topChartFunds = useMemo(() => filteredFunds.slice(0, 15), [filteredFunds]);

  const selectedFund = useMemo(() => {
    if (!payload || payload.fundos.length === 0) return null;
    return (
      filteredFunds.find(f => f.cnpj === selectedCnpj) ||
      payload.fundos.find(f => f.cnpj === selectedCnpj) ||
      filteredFunds[0] ||
      payload.fundos[0]
    );
  }, [payload, filteredFunds, selectedCnpj]);

  const marketSeries = useMemo(() => {
    if (!payload) return [];
    return payload.mercado_serie_mensal.map(pt => ({
      ...pt,
      label: fmtComp(pt.comp)
    }));
  }, [payload]);

  const selectedFundSeries = useMemo(() => {
    if (!selectedFund) return [];
    return selectedFund.historico.map(pt => ({
      ...pt,
      label: fmtComp(pt.comp)
    }));
  }, [selectedFund]);

  const visibleHoldings = useMemo(() => {
    if (!selectedFund) return [];
    const q = holdingQuery.trim().toLowerCase();
    if (!q) return selectedFund.carteira;
    return selectedFund.carteira.filter(h => {
      const grp = assetGroupByTicker.get((h.ticker || '').trim().toUpperCase())?.grupo || '';
      return (
        h.ticker.toLowerCase().includes(q) ||
        h.devedor.toLowerCase().includes(q) ||
        h.tipo.toLowerCase().includes(q) ||
        grp.toLowerCase().includes(q)
      );
    });
  }, [selectedFund, holdingQuery, assetGroupByTicker]);

  const groupedHoldings = useMemo(() => {
    if (!selectedFund) return [];
    const map = new Map<string, { grupo: string; slug: string; vl_mi: number; pct_pl: number; compras_mi: number; vendas_mi: number; qtd_papeis: number }>();
    for (const h of visibleHoldings) {
      const tk = (h.ticker || '').trim().toUpperCase();
      const hit = assetGroupByTicker.get(tk);
      const grupo = hit?.grupo || (h.devedor || 'Outros').trim();
      const slug = hit?.slug || '';
      const key = slug || `raw:${grupo.toLowerCase()}`;
      const cur = map.get(key) || { grupo, slug, vl_mi: 0, pct_pl: 0, compras_mi: 0, vendas_mi: 0, qtd_papeis: 0 };
      cur.vl_mi += h.vl_mi || 0;
      cur.pct_pl += h.pct_pl || 0;
      cur.compras_mi += h.compras_mi || 0;
      cur.vendas_mi += h.vendas_mi || 0;
      cur.qtd_papeis += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.pct_pl - a.pct_pl);
  }, [selectedFund, visibleHoldings, assetGroupByTicker]);

  const { topBought, topSold } = useMemo(() => {
    if (!payload) return { topBought: [], topSold: [] };
    const win = payload.rankings_ativos[rankWindow];
    const filterFn = (item: AssetRankItem) => rankTipo === 'all' || item.tipo === rankTipo;
    return {
      topBought: win.mais_comprados.filter(filterFn).slice(0, 15),
      topSold: win.mais_vendidos.filter(filterFn).slice(0, 15)
    };
  }, [payload, rankWindow, rankTipo]);

  const { topBoughtGroups, topSoldGroups } = useMemo(() => {
    if (!payload) return { topBoughtGroups: [], topSoldGroups: [] };
    const win = payload.rankings_ativos[rankWindow];
    const filterFn = (item: AssetRankItem) => rankTipo === 'all' || item.tipo === rankTipo;
    const agg = (items: AssetRankItem[], isSold: boolean) => {
      const m = new Map<string, { grupo: string; slug: string; saldo_liq_mi: number; compras_mi: number; vendas_mi: number; n_papeis: number; max_fundos: number }>();
      for (const it of items.filter(filterFn)) {
        const tk = (it.ticker || '').trim().toUpperCase();
        const hit = assetGroupByTicker.get(tk);
        const grupo = hit?.grupo || (it.devedor || 'Outros').trim();
        const slug = hit?.slug || '';
        const key = slug || `raw:${grupo.toLowerCase()}`;
        const cur = m.get(key) || { grupo, slug, saldo_liq_mi: 0, compras_mi: 0, vendas_mi: 0, n_papeis: 0, max_fundos: 0 };
        cur.saldo_liq_mi += it.saldo_liq_mi || 0;
        cur.compras_mi += it.compras_mi || 0;
        cur.vendas_mi += it.vendas_mi || 0;
        cur.n_papeis += 1;
        cur.max_fundos = Math.max(cur.max_fundos, isSold ? it.n_fundos_vendedores : it.n_fundos_compradores);
        m.set(key, cur);
      }
      return Array.from(m.values())
        .sort((a, b) => (isSold ? a.saldo_liq_mi - b.saldo_liq_mi : b.saldo_liq_mi - a.saldo_liq_mi))
        .slice(0, 15);
    };
    return {
      topBoughtGroups: agg(win.mais_comprados, false),
      topSoldGroups: agg(win.mais_vendidos, true),
    };
  }, [payload, rankWindow, rankTipo, assetGroupByTicker]);

  const maxBuyMi = useMemo(
    () => Math.max(1, ...(rankEntityMode === 'grupo' ? topBoughtGroups.map(x => x.saldo_liq_mi) : topBought.map(x => x.saldo_liq_mi))),
    [rankEntityMode, topBought, topBoughtGroups]
  );
  const maxSellMi = useMemo(
    () => Math.max(1, ...(rankEntityMode === 'grupo' ? topSoldGroups.map(x => Math.abs(x.saldo_liq_mi)) : topSold.map(x => Math.abs(x.saldo_liq_mi)))),
    [rankEntityMode, topSold, topSoldGroups]
  );

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-16 text-center text-sm text-slate-500">
        Carregando movimento dos fundos...
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="max-w-7xl mx-auto py-12 bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
        Dados de fundos ainda não disponíveis ({error || 'sem snapshot'}).
      </div>
    );
  }

  const meta = payload.metadata;
  const isSaldoPos = meta.saldo_ultima_bi >= 0;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 px-2 sm:px-0">
      {/* HEADER + 4 KPIs */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Movimento dos Fundos
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Carteira aberta, exposição em crédito privado e compras e vendas dos fundos CVM (CDA).
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-lg">
            Último CDA fechado: <strong className="text-slate-800">{fmtCompFull(meta.ultima_competencia)}</strong>
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-xs font-semibold text-slate-500">Fundos CP mapeados</div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">
              {meta.n_fundos_cp_mapeados.toLocaleString('pt-BR')}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {meta.n_fundos_abertos_ultima.toLocaleString('pt-BR')} abertos em {fmtComp(meta.ultima_competencia)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-xs font-semibold text-slate-500">CP em carteira aberta</div>
            <div className="text-xl font-extrabold text-slate-900 mt-1">
              {fmtBi(meta.cp_aberto_ultima_bi)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Excluindo FICs (sem dupla contagem)
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-xs font-semibold text-slate-500">Exposição média em CP</div>
            <div className="text-xl font-extrabold text-blue-700 mt-1">
              {meta.pct_cp_ponderado_ultima.toFixed(1).replace('.', ',')}%
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Ponderada pelo PL em {fmtComp(meta.ultima_competencia)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
            <div className="text-xs font-semibold text-slate-500">Saldo Compras − Vendas</div>
            <div className={`text-xl font-extrabold mt-1 ${isSaldoPos ? 'text-emerald-700' : 'text-red-600'}`}>
              {fmtBi(meta.saldo_ultima_bi, true)}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {fmtBi(meta.compras_ultima_bi)} C · {fmtBi(meta.vendas_ultima_bi)} V
            </div>
          </div>
        </div>
      </div>

      {/* SEÇÃO 1: MERCADO COMO UM TODO */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              Exposição em % de CP no Tempo (Mercado)
            </h2>
            <p className="text-xs text-slate-500">
              Percentual do patrimônio alocado em crédito privado nos fundos não-FIC com carteira aberta no mês.
            </p>
          </div>
          <div className="w-full" style={{ height: '250px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={marketSeries} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
                <YAxis
                  domain={['auto', 'auto']}
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={v => `${Number(v).toFixed(0)}%`}
                />
                <Tooltip
                  content={({ active, payload: tp }) => {
                    if (!active || !tp || !tp.length) return null;
                    const pt = tp[0].payload as MarketMonthPoint & { label: string };
                    return (
                      <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                        <p className="font-bold border-b border-slate-700 pb-1">{fmtCompFull(pt.comp)}</p>
                        <p className="text-blue-300 font-bold">
                          Exposição CP: {pt.pct_cp_ponderado.toFixed(2).replace('.', ',')}%
                        </p>
                        <p className="text-slate-200">CP aberto: {fmtBi(pt.cp_bi)} (PL {fmtBi(pt.pl_bi)})</p>
                        <p className="text-slate-400">{pt.n_fundos_abertos.toLocaleString('pt-BR')} fundos abertos</p>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="pct_cp_ponderado"
                  stroke="#2563eb"
                  strokeWidth={2.4}
                  fill="#93c5fd"
                  fillOpacity={0.35}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              Compras × Vendas de CP no Mês (R$ Bi)
            </h2>
            <p className="text-xs text-slate-500">
              Compras e vendas estimadas pela variação de quantidade nas carteiras abertas (exclui vencimentos).
            </p>
          </div>
          <div className="w-full" style={{ height: '250px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={marketSeries} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
                <YAxis
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  tickFormatter={v => `${Number(v).toFixed(0)} Bi`}
                />
                <ReferenceLine y={0} stroke="#cbd5e1" />
                <Tooltip
                  content={({ active, payload: tp }) => {
                    if (!active || !tp || !tp.length) return null;
                    const pt = tp[0].payload as MarketMonthPoint & { label: string };
                    return (
                      <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                        <p className="font-bold border-b border-slate-700 pb-1">{fmtCompFull(pt.comp)}</p>
                        <p className="text-emerald-300 font-bold">Compras: {fmtBi(pt.compras_bi)}</p>
                        <p className="text-red-300 font-bold">Vendas: {fmtBi(pt.vendas_bi)}</p>
                        <p className="text-white font-bold pt-0.5">Saldo líquido: {fmtBi(pt.saldo_bi, true)}</p>
                      </div>
                    );
                  }}
                />
                <Bar dataKey="compras_bi" name="Compras" fill="#10b981" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="vendas_bi" name="Vendas" fill="#ef4444" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Line
                  type="monotone"
                  dataKey="saldo_bi"
                  name="Saldo"
                  stroke="#0f172a"
                  strokeWidth={2.2}
                  dot={{ r: 3.5, fill: '#0f172a' }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* SEÇÃO 2: MAIORES FUNDOS + RAIO-X DO FUNDO */}
      <section className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Maiores Fundos em Crédito Privado
            </h2>
            <p className="text-xs text-slate-500">
              Clique em um fundo para abrir o Raio-X da carteira, evolução de % de CP e compras/vendas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(['all', 'CP Puro', 'Infra'] as const).map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCatFilter(cat)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    catFilter === cat ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat === 'all' ? 'Todos' : cat === 'CP Puro' ? 'CP Puro (≥50%)' : 'Infra'}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={fundQuery}
                onChange={e => setFundQuery(e.target.value)}
                placeholder="Buscar fundo ou CNPJ..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 w-48 sm:w-56"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Esquerda: Ranking gráfico Top 15 */}
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              Top {topChartFunds.length} por volume em CP (R$ Bi)
            </div>
            <div className="w-full" style={{ height: `${Math.max(280, topChartFunds.length * 32)}px` }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topChartFunds}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" stroke="#64748b" fontSize={11} tickFormatter={v => `${Number(v).toFixed(0)} Bi`} />
                  <YAxis
                    type="category"
                    dataKey="nome_curto"
                    width={145}
                    stroke="#334155"
                    fontSize={10.5}
                    tickLine={false}
                  />
                  <Tooltip
                    content={({ active, payload: tp }) => {
                      if (!active || !tp || !tp.length) return null;
                      const f = tp[0].payload as FundItem;
                      return (
                        <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 max-w-xs tabular-nums">
                          <p className="font-bold border-b border-slate-700 pb-1">{f.nome}</p>
                          <p className="text-blue-300 font-bold">
                            CP: {fmtBi(f.cp_b4_bi)} ({f.pct_cp.toFixed(1).replace('.', ',')}% do PL)
                          </p>
                          <p className="text-slate-300">
                            PL: {fmtBi(f.pl_bi)} · {f.n_papeis} papéis ({fmtComp(f.ultima_comp)})
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="cp_b4_bi"
                    radius={[0, 4, 4, 0]}
                    isAnimationActive={false}
                    className="cursor-pointer"
                    onClick={(entry: any) => {
                      if (entry?.cnpj) setSelectedCnpj(entry.cnpj);
                    }}
                  >
                    {topChartFunds.map(f => (
                      <Cell
                        key={f.cnpj}
                        fill={selectedFund?.cnpj === f.cnpj ? '#2563eb' : '#94a3b8'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Lista rápida para selecionar qualquer um dos Top 100 filtrados */}
            <div className="border-t border-slate-100 pt-2">
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                Selecionar entre os {filteredFunds.length} fundos filtrados:
              </label>
              <select
                value={selectedFund?.cnpj || ''}
                onChange={e => setSelectedCnpj(e.target.value)}
                className="w-full text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 text-slate-800 font-semibold focus:outline-none focus:border-blue-500"
              >
                {filteredFunds.map((f, idx) => (
                  <option key={f.cnpj} value={f.cnpj}>
                    {idx + 1}. {f.nome_curto} — {fmtBi(f.cp_b4_bi)} ({f.pct_cp.toFixed(0)}% CP)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Direita: Box de Raio-X do Fundo */}
          <div className="lg:col-span-7 bg-slate-50/70 rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-5">
            {selectedFund ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[11px] font-bold">
                        <Building2 size={12} />
                        {selectedFund.categoria}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500">
                        CDA {fmtCompFull(selectedFund.ultima_comp)} · CNPJ {selectedFund.cnpj_fmt}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                      {selectedFund.nome}
                    </h3>
                  </div>
                </div>

                {/* 4 números do fundo */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                  <div className="bg-white p-3 rounded-xl border border-slate-200/70">
                    <div className="text-[11px] font-semibold text-slate-500">Patrimônio Líquido</div>
                    <div className="text-sm font-extrabold text-slate-900 mt-0.5">{fmtBi(selectedFund.pl_bi)}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/70">
                    <div className="text-[11px] font-semibold text-slate-500">Crédito Privado</div>
                    <div className="text-sm font-extrabold text-slate-900 mt-0.5">{fmtBi(selectedFund.cp_b4_bi)}</div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/70">
                    <div className="text-[11px] font-semibold text-slate-500">% CP na carteira</div>
                    <div className="text-sm font-extrabold text-blue-700 mt-0.5">
                      {selectedFund.pct_cp.toFixed(1).replace('.', ',')}%
                    </div>
                  </div>
                  <div className="bg-white p-3 rounded-xl border border-slate-200/70">
                    <div className="text-[11px] font-semibold text-slate-500">Saldo no mês</div>
                    <div className={`text-sm font-extrabold mt-0.5 ${selectedFund.saldo_mes_mi >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                      {fmtMi(selectedFund.saldo_mes_mi, true)}
                    </div>
                  </div>
                </div>

                {/* 2 mini-gráficos do fundo */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200/70 space-y-2">
                    <div className="text-xs font-bold text-slate-800">Exposição % de CP no tempo</div>
                    <div className="w-full" style={{ height: '145px' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={selectedFundSeries} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis dataKey="label" stroke="#64748b" fontSize={10} tickLine={false} />
                          <YAxis
                            domain={['auto', 'auto']}
                            stroke="#64748b"
                            fontSize={10}
                            tickLine={false}
                            tickFormatter={v => `${Number(v).toFixed(0)}%`}
                          />
                          <Tooltip
                            content={({ active, payload: tp }) => {
                              if (!active || !tp || !tp.length) return null;
                              const pt = tp[0].payload as FundHistPoint;
                              return (
                                <div className="bg-slate-900 text-white p-2.5 rounded-lg text-[11px] space-y-0.5 tabular-nums">
                                  <p className="font-bold">{fmtCompFull(pt.comp)}</p>
                                  <p className="text-blue-300">% CP: {pt.pct_cp.toFixed(1).replace('.', ',')}%</p>
                                  <p className="text-slate-300">CP: {fmtBi(pt.cp_bi)} / PL {fmtBi(pt.pl_bi)}</p>
                                </div>
                              );
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="pct_cp"
                            stroke="#2563eb"
                            strokeWidth={2}
                            fill="#93c5fd"
                            fillOpacity={0.35}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-white p-3.5 rounded-xl border border-slate-200/70 space-y-2">
                    <div className="text-xs font-bold text-slate-800">Compras × Vendas no mês (R$ Mi)</div>
                    <div className="w-full" style={{ height: '145px' }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={selectedFundSeries} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis dataKey="label" stroke="#64748b" fontSize={10} tickLine={false} />
                          <YAxis stroke="#64748b" fontSize={10} tickLine={false} tickFormatter={v => `${Number(v).toFixed(0)}`} />
                          <Tooltip
                            content={({ active, payload: tp }) => {
                              if (!active || !tp || !tp.length) return null;
                              const pt = tp[0].payload as FundHistPoint;
                              return (
                                <div className="bg-slate-900 text-white p-2.5 rounded-lg text-[11px] space-y-0.5 tabular-nums">
                                  <p className="font-bold">{fmtCompFull(pt.comp)}</p>
                                  <p className="text-emerald-300">Compras: {fmtMi(pt.compras_mi)}</p>
                                  <p className="text-red-300">Vendas: {fmtMi(pt.vendas_mi)}</p>
                                  <p className="text-white font-bold">Saldo: {fmtMi(pt.saldo_mi, true)}</p>
                                </div>
                              );
                            }}
                          />
                          <Bar dataKey="compras_mi" fill="#10b981" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                          <Bar dataKey="vendas_mi" fill="#ef4444" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>

                {/* Abas Carteira Aberta | Movimentações no Mês */}
                <div className="bg-white rounded-xl border border-slate-200/70 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setRaioxTab('carteira')}
                        className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                          raioxTab === 'carteira' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Carteira Aberta ({selectedFund.carteira.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setRaioxTab('movimentos')}
                        className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                          raioxTab === 'movimentos' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        Movimentações no Mês ({selectedFund.movimentos_mes.length})
                      </button>
                    </div>

                    {raioxTab === 'carteira' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                          <button
                            type="button"
                            onClick={() => setHoldingsViewMode('papel')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                              holdingsViewMode === 'papel' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            Por Papel
                          </button>
                          <button
                            type="button"
                            onClick={() => setHoldingsViewMode('grupo')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                              holdingsViewMode === 'grupo' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                            }`}
                          >
                            Por Grupo (% PL)
                          </button>
                        </div>
                        <div className="relative">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={holdingQuery}
                            onChange={e => setHoldingQuery(e.target.value)}
                            placeholder="Filtrar papel, devedor ou grupo..."
                            className="pl-7 pr-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none w-48"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {raioxTab === 'carteira' ? (
                    holdingsViewMode === 'grupo' ? (
                      <div className="overflow-x-auto max-h-72 overflow-y-auto">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead className="bg-slate-50 text-slate-500 font-bold sticky top-0 border-b border-slate-200">
                            <tr>
                              <th className="py-2 px-2.5">Grupo Econômico</th>
                              <th className="py-2 px-2.5 text-center">Papéis</th>
                              <th className="py-2 px-2.5 text-right">Posição</th>
                              <th className="py-2 px-2.5 text-right">% PL (CVM 175)</th>
                              <th className="py-2 px-2.5 text-right">Fluxo mês</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {groupedHoldings.map((g, i) => {
                              const net = g.compras_mi - g.vendas_mi;
                              return (
                                <tr key={`${g.grupo}-${i}`} className="hover:bg-slate-50">
                                  <td className="py-2 px-2.5 font-bold">
                                    {g.slug ? (
                                      <Link to={`/grupo/${g.slug}/`} className="text-blue-600 hover:underline">
                                        {g.grupo}
                                      </Link>
                                    ) : (
                                      <span className="text-slate-800">{g.grupo}</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-2.5 text-center text-slate-600">{g.qtd_papeis}</td>
                                  <td className="py-2 px-2.5 text-right font-semibold text-slate-800">
                                    {fmtMi(g.vl_mi)}
                                  </td>
                                  <td className="py-2 px-2.5 text-right font-bold">
                                    <span
                                      className={`inline-flex items-center px-1.5 py-0.5 rounded ${
                                        g.pct_pl >= 20
                                          ? 'bg-red-50 text-red-700'
                                          : g.pct_pl >= 10
                                          ? 'bg-amber-50 text-amber-700'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {g.pct_pl.toFixed(2)}%
                                    </span>
                                  </td>
                                  <td className={`py-2 px-2.5 text-right font-semibold ${net > 0 ? 'text-emerald-700' : net < 0 ? 'text-red-600' : 'text-slate-400'}`}>
                                    {Math.abs(net) >= 0.05 ? fmtMi(net, true) : '-'}
                                  </td>
                                </tr>
                              );
                            })}
                            {groupedHoldings.length === 0 && (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400">
                                  Nenhum grupo encontrado.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                    <div className="overflow-x-auto max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="bg-slate-50 text-slate-500 font-bold sticky top-0 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-2.5">Papel</th>
                            <th className="py-2 px-2.5">Devedor</th>
                            <th className="py-2 px-2.5">Tipo</th>
                            <th className="py-2 px-2.5 text-right">Posição</th>
                            <th className="py-2 px-2.5 text-right">% PL</th>
                            <th className="py-2 px-2.5 text-right">Fluxo mês</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {visibleHoldings.map((h, i) => {
                            const net = h.compras_mi - h.vendas_mi;
                            return (
                              <tr key={`${h.ticker}-${i}`} className="hover:bg-slate-50">
                                <td className="py-2 px-2.5 font-bold">
                                  {h.has_page ? (
                                    <Link
                                      to={`/asset/${h.ticker.toLowerCase()}/`}
                                      className="text-blue-600 hover:underline"
                                    >
                                      {h.ticker}
                                    </Link>
                                  ) : (
                                    <span className="text-slate-800">{h.ticker}</span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 text-slate-600 max-w-[160px] truncate">{h.devedor}</td>
                                <td className="py-2 px-2.5">
                                  <span className={`px-1.5 py-0.5 rounded border font-semibold text-[10px] ${getTipoBadgeClass(h.tipo)}`}>
                                    {h.tipo}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5 text-right font-semibold text-slate-800">
                                  {fmtMi(h.vl_mi)}
                                </td>
                                <td className="py-2 px-2.5 text-right text-slate-600">
                                  {h.pct_pl.toFixed(2).replace('.', ',')}%
                                </td>
                                <td className={`py-2 px-2.5 text-right font-semibold ${net > 0 ? 'text-emerald-700' : net < 0 ? 'text-red-600' : 'text-slate-400'}`}>
                                  {Math.abs(net) >= 0.05 ? fmtMi(net, true) : '-'}
                                </td>
                              </tr>
                            );
                          })}
                          {visibleHoldings.length === 0 && (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-400">
                                Nenhum ativo encontrado.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                    )
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto tabular-nums">
                      {selectedFund.movimentos_mes.map((mv, i) => {
                        const isBuy = mv.saldo_mi >= 0;
                        return (
                          <div key={`${mv.ticker}-${i}`} className="py-2 px-1 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                {mv.has_page ? (
                                  <Link
                                    to={`/asset/${mv.ticker.toLowerCase()}/`}
                                    className="font-bold text-blue-600 hover:underline"
                                  >
                                    {mv.ticker}
                                  </Link>
                                ) : (
                                  <span className="font-bold text-slate-800">{mv.ticker}</span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                                  {mv.tipo}
                                </span>
                                {mv.zerou && (
                                  <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">
                                    Zerou
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">{mv.devedor}</div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className={`font-bold ${isBuy ? 'text-emerald-700' : 'text-red-600'}`}>
                                {fmtMi(mv.saldo_mi, true)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                C {fmtMi(mv.compras_mi)} · V {fmtMi(mv.vendas_mi)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {selectedFund.movimentos_mes.length === 0 && (
                        <div className="py-6 text-center text-xs text-slate-400">
                          Sem movimentações de compra/venda reportadas no mês.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="py-12 text-center text-xs text-slate-400">
                Selecione um fundo ao lado para ver o Raio-X.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SEÇÃO 3: PAPÉIS MAIS COMPRADOS × MAIS VENDIDOS */}
      <section className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Papéis Mais Comprados × Mais Vendidos pelos Fundos
            </h2>
            <p className="text-xs text-slate-500">
              Saldo líquido estimado (Compras − Vendas) pela variação mensal de quantidade nas carteiras abertas (Debêntures, CRIs e CRAs).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setRankWindow('ultima')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankWindow === 'ultima' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Último mês ({fmtComp(meta.ultima_competencia)})
              </button>
              <button
                type="button"
                onClick={() => setRankWindow('trimestre')}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankWindow === 'trimestre' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Últimos 3 meses
              </button>
            </div>

            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              {(['all', 'DEB', 'CRI', 'CRA'] as const).map(tp => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setRankTipo(tp)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    rankTipo === tp ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {tp === 'all' ? 'Todos' : tp}
                </button>
              ))}
            </div>

            <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setRankEntityMode('papel')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankEntityMode === 'papel' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Por Papel
              </button>
              <button
                type="button"
                onClick={() => setRankEntityMode('grupo')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  rankEntityMode === 'grupo' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                }`}
              >
                Por Grupo
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 tabular-nums">
          {/* Mais Comprados */}
          <div className="border border-emerald-100 rounded-2xl p-4 bg-emerald-50/20 space-y-3">
            <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
              <h3 className="text-sm font-extrabold text-emerald-800 flex items-center gap-1.5">
                <ArrowUpRight size={16} />
                Mais Comprados (Saldo Líquido)
              </h3>
              <span className="text-[11px] font-semibold text-emerald-700">
                Top {rankEntityMode === 'grupo' ? topBoughtGroups.length : topBought.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {rankEntityMode === 'grupo' ? (
                <>
                  {topBoughtGroups.map((g, idx) => {
                    const wPct = Math.max(6, Math.round((g.saldo_liq_mi / maxBuyMi) * 100));
                    return (
                      <div key={`${g.grupo}-${idx}`} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-slate-400 font-bold w-4 text-right">{idx + 1}.</span>
                            {g.slug ? (
                              <Link to={`/grupo/${g.slug}/`} className="font-extrabold text-blue-600 hover:underline truncate">
                                {g.grupo}
                              </Link>
                            ) : (
                              <span className="font-extrabold text-slate-800 truncate">{g.grupo}</span>
                            )}
                            <span className="text-[10px] text-slate-500 shrink-0">({g.n_papeis} {g.n_papeis === 1 ? 'papel' : 'papéis'})</span>
                          </div>
                          <div className="text-right shrink-0 font-bold text-emerald-700">
                            {fmtMi(g.saldo_liq_mi, true)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 pl-6">
                          <div className="h-1.5 flex-1 bg-emerald-100 rounded-full overflow-hidden">
                            <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${wPct}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            C {fmtMi(g.compras_mi)} / V {fmtMi(g.vendas_mi)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {topBoughtGroups.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-400">Sem compras líquidas para o filtro.</div>
                  )}
                </>
              ) : (
                <>
                  {topBought.map((item, idx) => {
                const wPct = Math.max(6, Math.round((item.saldo_liq_mi / maxBuyMi) * 100));
                return (
                  <div key={`${item.ticker}-${idx}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-400 font-bold w-4 text-right">{idx + 1}.</span>
                        {item.has_page ? (
                          <Link
                            to={`/asset/${item.ticker.toLowerCase()}/`}
                            className="font-extrabold text-blue-600 hover:underline shrink-0"
                          >
                            {item.ticker}
                          </Link>
                        ) : (
                          <span className="font-extrabold text-slate-800 shrink-0">{item.ticker}</span>
                        )}
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${getTipoBadgeClass(item.tipo)}`}>
                          {item.tipo}
                        </span>
                        <span className="text-slate-600 truncate">{item.devedor}</span>
                      </div>
                      <div className="text-right shrink-0 font-bold text-emerald-700">
                        {fmtMi(item.saldo_liq_mi, true)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pl-6">
                      <div className="h-1.5 flex-1 bg-emerald-100 rounded-full overflow-hidden">
                        <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${wPct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {item.n_fundos_compradores} fundos · C {fmtMi(item.compras_mi)} / V {fmtMi(item.vendas_mi)}
                      </span>
                    </div>
                  </div>
                );
              })}
              {topBought.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-400">Sem compras líquidas para o filtro.</div>
              )}
                </>
              )}
            </div>
          </div>

          {/* Mais Vendidos */}
          <div className="border border-red-100 rounded-2xl p-4 bg-red-50/20 space-y-3">
            <div className="flex items-center justify-between border-b border-red-100 pb-2">
              <h3 className="text-sm font-extrabold text-red-700 flex items-center gap-1.5">
                <ArrowDownRight size={16} />
                Mais Vendidos (Saldo Líquido)
              </h3>
              <span className="text-[11px] font-semibold text-red-600">
                Top {rankEntityMode === 'grupo' ? topSoldGroups.length : topSold.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {rankEntityMode === 'grupo' ? (
                <>
                  {topSoldGroups.map((g, idx) => {
                    const wPct = Math.max(6, Math.round((Math.abs(g.saldo_liq_mi) / maxSellMi) * 100));
                    return (
                      <div key={`${g.grupo}-${idx}`} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-slate-400 font-bold w-4 text-right">{idx + 1}.</span>
                            {g.slug ? (
                              <Link to={`/grupo/${g.slug}/`} className="font-extrabold text-blue-600 hover:underline truncate">
                                {g.grupo}
                              </Link>
                            ) : (
                              <span className="font-extrabold text-slate-800 truncate">{g.grupo}</span>
                            )}
                            <span className="text-[10px] text-slate-500 shrink-0">({g.n_papeis} {g.n_papeis === 1 ? 'papel' : 'papéis'})</span>
                          </div>
                          <div className="text-right shrink-0 font-bold text-red-600">
                            {fmtMi(g.saldo_liq_mi, true)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 pl-6">
                          <div className="h-1.5 flex-1 bg-red-100 rounded-full overflow-hidden">
                            <div className="h-full bg-red-500 rounded-full" style={{ width: `${wPct}%` }} />
                          </div>
                          <span className="text-[10px] text-slate-500 shrink-0">
                            C {fmtMi(g.compras_mi)} / V {fmtMi(g.vendas_mi)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {topSoldGroups.length === 0 && (
                    <div className="py-6 text-center text-xs text-slate-400">Sem vendas líquidas para o filtro.</div>
                  )}
                </>
              ) : (
                <>
                  {topSold.map((item, idx) => {
                const wPct = Math.max(6, Math.round((Math.abs(item.saldo_liq_mi) / maxSellMi) * 100));
                return (
                  <div key={`${item.ticker}-${idx}`} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-400 font-bold w-4 text-right">{idx + 1}.</span>
                        {item.has_page ? (
                          <Link
                            to={`/asset/${item.ticker.toLowerCase()}/`}
                            className="font-extrabold text-blue-600 hover:underline shrink-0"
                          >
                            {item.ticker}
                          </Link>
                        ) : (
                          <span className="font-extrabold text-slate-800 shrink-0">{item.ticker}</span>
                        )}
                        <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold shrink-0 ${getTipoBadgeClass(item.tipo)}`}>
                          {item.tipo}
                        </span>
                        <span className="text-slate-600 truncate">{item.devedor}</span>
                      </div>
                      <div className="text-right shrink-0 font-bold text-red-600">
                        {fmtMi(item.saldo_liq_mi, true)}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 pl-6">
                      <div className="h-1.5 flex-1 bg-red-100 rounded-full overflow-hidden">
                        <div className="h-full bg-red-500 rounded-full" style={{ width: `${wPct}%` }} />
                      </div>
                      <span className="text-[10px] text-slate-500 shrink-0">
                        {item.n_fundos_vendedores} fundos · C {fmtMi(item.compras_mi)} / V {fmtMi(item.vendas_mi)}
                      </span>
                    </div>
                  </div>
                );
              })}
              {topSold.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-400">Sem vendas líquidas para o filtro.</div>
              )}
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* RODAPÉ CURTO */}
      <p className="text-xs text-slate-400 px-1 leading-relaxed">
        Fonte: CVM Dados Abertos (CDA mensal — BLC_4 Debêntures, BLC_6 CRAs e BLC_8 CRIs). Fundos de cotas (FICs) são excluídos para evitar dupla contagem.
        CRIs e CRAs sem código CETIP/ISIN no CDA são cruzados com a base do FIXDATA via securitizadora, data de vencimento, emissão e taxa; compras e vendas são estimadas pela variação mensal de quantidade entre carteiras abertas consecutivas (excluindo vencimentos).
      </p>
    </div>
  );
};

export default FundFlows;
