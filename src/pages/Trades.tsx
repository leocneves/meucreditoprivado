import React, { useEffect, useState, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { assetPath } from '../utils/urls';
import { captureEvent } from '../utils/posthog';
import { useAuth } from '../contexts/AuthContext';
import { CsvLoginModal } from '../components/CsvLoginModal';
import {
  ArrowLeftRight,
  Search,
  TrendingUp,
  TrendingDown,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  RefreshCw,
  LineChart,
  Eye,
  Filter,
  Info,
  X
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip
} from 'recharts';
import { fetchCSV, Asset } from '../utils/csv';
import { normalizeSector, CANONICAL_SECTORS } from '../utils/sectors';
import SectorOriginTooltip from '../components/SectorOriginTooltip';

/* ================= TIPOS ================= */

export interface B3TradeRow {
  data_negocio: string;
  ticker: string;
  isin: string;
  tipo: string;
  devedor: string;
  indexador: string;
  taxa_emissao?: string;
  qtd_negocios: string | number;
  quantidade_negociada: string | number;
  volume_financeiro: string | number;
  preco_medio_ponderado: string | number;
  preco_minimo: string | number;
  preco_maximo: string | number;
  taxa_media_ponderada: string | number;
  taxa_minima?: string | number;
  taxa_maxima?: string | number;
  prazo_medio_liquidacao_du?: string | number;
  anomesdia?: string | number;
  // Campos cruzados do cadastro:
  rating?: string;
  vencimento?: string;
  duration?: string;
  setor?: string;
  incentivada?: string;
  grupo_economico?: string;
  grupo_slug?: string;
}

export interface B3TopAsset {
  ticker: string;
  tipo: string;
  devedor: string;
  indexador?: string;
  volume_financeiro?: number;
  volume_total?: number;
  qtd_negocios?: number;
  trades_total?: number;
  preco_medio_ponderado?: number;
  vwap?: number;
  taxa_media_ponderada?: number;
  taxa_media?: number;
}

export interface B3MarketKpis {
  atualizado_em: string;
  ultimo_pregao: {
    data: string;
    volume_financeiro: number;
    total_trades: number;
    ativos_negociados: number;
    prazo_medio_du: number;
    top_ativos: B3TopAsset[];
  };
  ultimos_30_dias: {
    volume_financeiro: number;
    total_trades: number;
    ativos_unicos: number;
    top_volume: B3TopAsset[];
    top_trades: B3TopAsset[];
  };
  acumulado_ano?: {
    volume_financeiro: number;
    total_trades: number;
    ativos_unicos: number;
    top_volume?: B3TopAsset[];
    top_trades?: B3TopAsset[];
  };
  acumulado_ano_ytd?: {
    volume_financeiro: number;
    total_trades: number;
    ativos_unicos: number;
    total_pregoes?: number;
  };
  distribuicao_instrumento?: Record<string, { volume_total: number; trades_total: number; pct_volume: number }>;
  distribuicao_indexador?: Record<string, { volume_total: number; trades_total: number; pct_volume: number; taxa_media_ponderada: number }>;
}

export interface B3MarketSeriesPoint {
  date: string;
  datePretty: string;
  volume: number;
  volumeRaw: number;
  trades: number;
  price: number;
  yield: number;
  spread_bps: number | null;
}

export interface B3MarketSeriesPayload {
  atualizado_em: string;
  datas: string[];
  series: {
    TODOS: B3MarketSeriesPoint[];
    IPCA: B3MarketSeriesPoint[];
    'CDI+': B3MarketSeriesPoint[];
    'CDI%': B3MarketSeriesPoint[];
    PRE: B3MarketSeriesPoint[];
  };
}

export interface B3NoRateAsset {
  ticker: string;
  devedor: string;
  tipo: string;
  indexador: string;
  taxa_emissao?: number | string;
  rating?: string;
  duration?: number;
  vencimento?: string;
  setor?: string;
  incentivada?: string;
  total_volume: number;
  total_trades: number;
  total_qtd?: number;
  vwap_medio: number;
  ultimo_pu: number;
  ultimo_pregao: string;
  pregoes_ativos?: number;
}

export interface B3NoRatePayload {
  atualizado_em: string;
  total_ativos: number;
  total_volume: number;
  total_trades: number;
  items: B3NoRateAsset[];
}

/* ================= HELPERS DE FORMATAÇÃO ================= */

const formatMoney = (val?: number | string | null) => {
  if (val === undefined || val === null || val === '') return '-';
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(num)) return '-';
  if (num >= 1e9) return `R$ ${(num / 1e9).toFixed(2).replace('.', ',')} bi`;
  if (num >= 1e6) return `R$ ${(num / 1e6).toFixed(2).replace('.', ',')} mi`;
  if (num >= 1e3) return `R$ ${(num / 1e3).toFixed(1).replace('.', ',')} mil`;
  return `R$ ${num.toFixed(2).replace('.', ',')}`;
};

const formatPU = (val?: number | string | null) => {
  if (val === undefined || val === null || val === '') return '-';
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(num)) return '-';
  return `R$ ${num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatTaxa = (val?: number | string | null, indexador?: string) => {
  if (val === undefined || val === null || val === '') return '-';
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(num)) return '-';

  const formatted = num.toFixed(2).replace('.', ',');
  const idx = (indexador || '').toUpperCase();
  if (idx.includes('IPCA') || idx.includes('IGP')) {
    return `${formatted}% a.a.`;
  }
  if (idx.includes('DI+') || idx.includes('CDI+')) {
    return `CDI + ${formatted}%`;
  }
  if (idx.includes('DI%') || idx.includes('%CDI')) {
    return `${formatted}% CDI`;
  }
  if (idx.includes('PRÉ') || idx.includes('PRE')) {
    return `${formatted}% a.a.`;
  }
  return `${formatted}%`;
};

const formatDateBR = (isoDate?: string) => {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDate;
};

const RATING_RANK: Record<string, number> = {
  AAA: 21, 'AA+': 20, AA: 19, 'AA-': 18,
  'A+': 17, A: 16, 'A-': 15,
  'BBB+': 14, BBB: 13, 'BBB-': 12,
  'BB+': 11, BB: 10, 'BB-': 9,
  'B+': 8, B: 7, 'B-': 6,
  'CCC+': 5, CCC: 4, 'CCC-': 3,
  CC: 2, C: 1, D: 0
};

/** Maps national credit ratings to an ordinal score, returning -1 when absent. */
const getRatingScore = (rating?: string | null): number => {
  const clean = String(rating || '')
    .toUpperCase()
    .replace(/\(BRA\)|\.BR/g, '')
    .trim();
  if (!clean || clean === '-' || clean === 'NAN' || clean === 'N/D' || clean === 'SEM RATING') {
    return -1;
  }
  if (RATING_RANK[clean] !== undefined) return RATING_RANK[clean];
  const base = clean.split(' ')[0];
  return RATING_RANK[base] !== undefined ? RATING_RANK[base] : -1;
};

/** Compares numeric values while always sorting missing (null) entries to the bottom. */
const compareNullableNumbers = (valA: number | null, valB: number | null, dir: 'asc' | 'desc'): number => {
  if (valA === null && valB === null) return 0;
  if (valA === null) return 1;
  if (valB === null) return -1;
  return dir === 'asc' ? valA - valB : valB - valA;
};

/** Compares optional strings while always sorting empty placeholders to the bottom. */
const compareOptionalStrings = (rawA?: string | null, rawB?: string | null, dir: 'asc' | 'desc' = 'asc'): number => {
  const clean = (v?: string | null) => {
    const s = String(v || '').trim();
    const low = s.toLowerCase();
    return (!s || s === '-' || low === 'nan' || low === 'n/d') ? '' : s;
  };
  const a = clean(rawA);
  const b = clean(rawB);
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  const cmp = a.localeCompare(b, 'pt-BR');
  return dir === 'asc' ? cmp : -cmp;
};

/** Renders an unambiguous active directional arrow or neutral sort indicator. */
const renderSortIcon = (isActive: boolean, direction: 'asc' | 'desc') => {
  if (!isActive) return <ArrowUpDown size={12} className="text-slate-400 shrink-0" />;
  return direction === 'asc'
    ? <ArrowUp size={12} className="text-blue-600 shrink-0" />
    : <ArrowDown size={12} className="text-blue-600 shrink-0" />;
};

/* ================= CUSTOM TOOLTIP DO GRÁFICO ================= */

const CustomChartTooltip: React.FC<{
  active?: boolean;
  payload?: any[];
  label?: string;
  metric: 'price' | 'yield' | 'spread' | 'volume';
  indexador?: string;
  movingAveragePeriod?: number;
}> = ({ active, payload, metric, indexador, movingAveragePeriod }) => {
  if (!active || !payload || !payload.length) return null;
  const data = payload[0].payload;
  const idx = indexador || data.indexador;

  return (
    <div className="bg-slate-900 text-white p-3.5 rounded-xl shadow-2xl border border-slate-700 text-xs space-y-1.5 min-w-[220px] z-50">
      <div className="flex items-center justify-between border-b border-slate-700/80 pb-1.5 font-mono">
        <span className="font-bold text-slate-300">Pregão:</span>
        <span className="font-black text-white">{formatDateBR(data.date)}</span>
      </div>

      <div className="space-y-1 pt-0.5">
        {data.spread !== undefined && data.spread !== null && (
          <div className="flex items-center justify-between">
            <span className="text-amber-300 font-medium">Spread:</span>
            <strong className="text-amber-400 font-mono text-sm">
              {data.spread > 0 ? `+${Number(data.spread).toFixed(1)} bps` : `${Number(data.spread).toFixed(1)} bps`}
            </strong>
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-slate-400">PU médio:</span>
          <strong className="text-blue-400 font-mono text-sm">{formatPU(data.price)}</strong>
        </div>

        {data.priceMin && data.priceMax && data.priceMin !== data.priceMax && (
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Mín–Máx:</span>
            <span className="font-mono text-slate-200">{Number(data.priceMin).toFixed(0)} – {Number(data.priceMax).toFixed(0)}</span>
          </div>
        )}

        {data.yield !== undefined && (
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Taxa média:</span>
            <strong className="text-emerald-400 font-mono">{formatTaxa(data.yield, idx)}</strong>
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Volume:</span>
          <strong className="text-white font-mono">{formatMoney(data.volumeRaw || data.volume * 1e6)}</strong>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-slate-400">Negócios:</span>
          <strong className="text-amber-300 font-mono">{Number(data.trades || 0).toLocaleString('pt-BR')}</strong>
        </div>

        {movingAveragePeriod && movingAveragePeriod > 0 && data.maValue !== undefined && data.maValue !== null && (
          <div className="flex items-center justify-between text-amber-300 pt-1.5 border-t border-slate-700/80">
            <span className="font-bold">
              MM ({movingAveragePeriod}d):
            </span>
            <strong className="font-mono text-amber-300 font-black">
              {metric === 'price' ? formatPU(data.maValue) :
               metric === 'yield' ? `${Number(data.maValue).toFixed(2)}%` :
               metric === 'spread' ? `${Number(data.maValue) > 0 ? `+${Number(data.maValue).toFixed(1)}` : Number(data.maValue).toFixed(1)} bps` :
               formatMoney(data.maValue * 1e6)}
            </strong>
          </div>
        )}

        {idx && (
          <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-slate-800">
            <span>Indexador:</span>
            <span className="font-mono font-bold text-slate-300">{idx}</span>
          </div>
        )}
      </div>
    </div>
  );
};

/* ================= COMPONENTE PRINCIPAL ================= */

const Trades: React.FC = () => {
  const { user, isConfigured } = useAuth();
  const [pendingCsvModal, setPendingCsvModal] = useState<'trades' | 'no_rate' | null>(null);
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState<B3MarketKpis | null>(null);
  const [trades, setTrades] = useState<B3TradeRow[]>([]);
  
  // Período do Box de Destaques
  const [kpiPeriod, setKpiPeriod] = useState<'pregao' | '30d' | 'ytd'>('pregao');

  // Filtros Unificados da Tabela, Gráfico e Download (Default: últimos 5 pregões)
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [instrumentFilter, setInstrumentFilter] = useState<string>('TODOS');
  const [indexerFilter, setIndexerFilter] = useState<string>('TODOS');
  const [sectorFilter, setSectorFilter] = useState<string>('TODOS');
  const [debtorFilter, setDebtorFilter] = useState<string>('TODOS');
  const [grupoFilter, setGrupoFilter] = useState<string>('TODOS');
  const [topRankMode, setTopRankMode] = useState<'papel' | 'grupo' | 'emissor'>('papel');
  const [assetGroupMap, setAssetGroupMap] = useState<Record<string, { grupo: string; slug: string }>>({});
  const [ratingFilter, setRatingFilter] = useState<string>('TODOS');
  const [taxFreeFilter, setTaxFreeFilter] = useState<string>('TODOS');
  const [searchParams] = useSearchParams();
  const urlSearchQuery = (searchParams.get('search') || searchParams.get('q') || '').trim();
  const [search, setSearch] = useState(urlSearchQuery);

  // Filtro Consolidado de Ativos (Foco em ativo e exclusão de distorções da média)
  const [includedTickers, setIncludedTickers] = useState<string[]>([]);
  const [excludedTickers, setExcludedTickers] = useState<string[]>([]);
  const [excludeInputValue, setExcludeInputValue] = useState<string>('');
  const [showMoreFilters, setShowMoreFilters] = useState<boolean>(false);

  // Estados do Gráfico (Defaults: Mercado Geral em Volume)
  const [chartMetric, setChartMetric] = useState<'price' | 'yield' | 'spread' | 'volume'>('volume');
  const [chartTarget, setChartTarget] = useState<'ticker' | 'market'>('market');
  const [selectedTicker, setSelectedTicker] = useState<string>('RENTQ8');
  const [movingAveragePeriod, setMovingAveragePeriod] = useState<0 | 3 | 5>(0);

  // Séries YTD de Mercado e Ativos sem Taxa
  const [marketSeries, setMarketSeries] = useState<B3MarketSeriesPayload | null>(null);
  const [noRatePayload, setNoRatePayload] = useState<B3NoRatePayload | null>(null);

  // Aba ativa da tabela (Com taxa vs Sem taxa / a PU)
  const [activeTableTab, setActiveTableTab] = useState<'com_taxa' | 'sem_taxa'>('com_taxa');
  const [noRatePage, setNoRatePage] = useState(1);
  const [noRatePageSize, setNoRatePageSize] = useState(25);
  const [noRateSortField, setNoRateSortField] = useState<
    | 'volume'
    | 'trades'
    | 'pu'
    | 'ticker'
    | 'pregao'
    | 'tipo'
    | 'devedor'
    | 'setor'
    | 'indexador'
    | 'taxa_emissao'
    | 'rating'
    | 'duration'
    | 'vencimento'
  >('volume');
  const [noRateSortDirection, setNoRateSortDirection] = useState<'asc' | 'desc'>('desc');

  // Ordenação da Tabela
  const [sortField, setSortField] = useState<'volume' | 'trades' | 'taxa' | 'pu' | 'ticker' | 'data'>('volume');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Paginação & Scroll Refs
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const tradesTableRef = useRef<HTMLDivElement>(null);
  const noRateTableRef = useRef<HTMLDivElement>(null);

  const handleMainSort = (field: 'volume' | 'trades' | 'taxa' | 'pu' | 'ticker' | 'data') => {
    setCurrentPage(1);
    if (sortField === field) {
      setSortDirection(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'ticker' ? 'asc' : 'desc');
    }
  };

  useEffect(() => {
    if (tradesTableRef.current) tradesTableRef.current.scrollTop = 0;
  }, [currentPage, sortField, sortDirection]);

  useEffect(() => {
    if (noRateTableRef.current) noRateTableRef.current.scrollTop = 0;
  }, [noRatePage, noRateSortField, noRateSortDirection]);

  /* ================= CARGA DE DADOS COM CRUZAMENTO CADASTRAL ================= */

  useEffect(() => {
    document.title = 'Negócios B3 — Renda Fixa & Crédito Privado | FIXDATA';

    const loadData = async () => {
      try {
        setLoading(true);

        // Carrega simultaneamente o JSON de KPIs, CSV de negócios recentes, base cadastral, séries YTD e papéis sem taxa
        const [kpiRes, rawTrades, assetsMaster, seriesRes, noRateRes] = await Promise.all([
          fetch('/data/b3_market_kpis.json').then(r => r.json()).catch(() => null),
          fetchCSV<B3TradeRow>('/data/b3_trades_recent.csv').catch(() => []),
          fetchCSV<Asset>('/data/assets_master.csv').catch(() => []),
          fetch('/data/b3_market_series_ytd.json').then(r => r.json()).catch(() => null),
          fetch('/data/b3_trades_no_rate.json').then(r => r.json()).catch(() => null)
        ]);

        if (kpiRes) setKpis(kpiRes);
        if (seriesRes) setMarketSeries(seriesRes);
        if (noRateRes) setNoRatePayload(noRateRes);

        // Cria mapa de ativos para cruzamento cadastral instantâneo O(1)
        const assetMap = new Map<string, Asset>();
        const gMap: Record<string, { grupo: string; slug: string }> = {};
        assetsMaster.forEach(a => {
          if (a.ticker) {
            const tkUp = a.ticker.trim().toUpperCase();
            assetMap.set(tkUp, a);
            if (a.grupo_economico && a.grupo_economico.trim().toUpperCase() !== 'PULVERIZADO') {
              gMap[tkUp] = { grupo: a.grupo_economico, slug: a.grupo_slug || '' };
            }
          }
          if (a.isin) {
            assetMap.set(a.isin.trim().toUpperCase(), a);
          }
        });
        setAssetGroupMap(gMap);

        // Cruza os negócios com o cadastro
        const enrichedTrades: B3TradeRow[] = (rawTrades || []).map(t => {
          const tk = (t.ticker || '').trim().toUpperCase();
          const cadastral = assetMap.get(tk) || (t.isin ? assetMap.get(t.isin.trim().toUpperCase()) : undefined);

          return {
            ...t,
            devedor: t.devedor || cadastral?.issuer || 'Emissor Privado',
            tipo: t.tipo || cadastral?.tipo || 'Debênture',
            indexador: t.indexador || cadastral?.indexador || '-',
            taxa_emissao: t.taxa_emissao || cadastral?.taxa_emissao || undefined,
            rating: cadastral?.rating_normalizado || cadastral?.rating || '-',
            vencimento: cadastral?.vencimento || undefined,
            grupo_economico: cadastral?.grupo_economico || undefined,
            grupo_slug: cadastral?.grupo_slug || undefined,
            duration: cadastral?.duration || undefined,
            setor: normalizeSector(cadastral?.setor || cadastral?.sector || (t as any).setor),
            origem_setor: cadastral?.origem_setor,
            confianca_setor: cadastral?.confianca_setor,
            incentivada: cadastral?.incentivada || (cadastral?.lei === '1' || cadastral?.lei?.includes('12.431') ? 'Sim' : undefined)
          };
        });

        setTrades(enrichedTrades);
      } catch (err) {
        console.error('Erro ao carregar negócios B3:', err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  /* ================= LISTA DE DATAS DISPONÍVEIS ================= */

  const availableDates = useMemo(() => {
    const dates = Array.from(new Set(trades.map(t => t.data_negocio))).filter(Boolean);
    return dates.sort().reverse();
  }, [trades]);

  const latestDate = availableDates[0] || (kpis?.ultimo_pregao?.data || '2026-09-03');
  const earliestDate = availableDates[availableDates.length - 1] || latestDate;
  const defaultStartDate = availableDates[Math.min(4, Math.max(availableDates.length - 1, 0))] || latestDate;
  const effectiveStartDate = startDate || defaultStartDate;
  const effectiveEndDate = endDate || latestDate;

  // Sincroniza busca via URL (?search=...) e expande janela se necessário
  useEffect(() => {
    if (!urlSearchQuery) return;
    setSearch(urlSearchQuery);
    setCurrentPage(1);
    setNoRatePage(1);
  }, [urlSearchQuery]);

  useEffect(() => {
    if (!urlSearchQuery || !trades.length || startDate) return;
    const q = urlSearchQuery.toLowerCase();
    const matchesInDefault = trades.some(t =>
      t.data_negocio >= defaultStartDate &&
      t.data_negocio <= latestDate &&
      (
        (t.ticker || '').toLowerCase().includes(q) ||
        (t.devedor || '').toLowerCase().includes(q) ||
        (t.isin || '').toLowerCase().includes(q)
      )
    );
    if (!matchesInDefault) {
      const matchesAnyDate = trades.some(t =>
        (t.ticker || '').toLowerCase().includes(q) ||
        (t.devedor || '').toLowerCase().includes(q) ||
        (t.isin || '').toLowerCase().includes(q)
      );
      if (matchesAnyDate && earliestDate) {
        setStartDate(earliestDate);
      } else if (noRatePayload?.items?.some(r =>
        (r.ticker || '').toLowerCase().includes(q) ||
        (r.devedor || '').toLowerCase().includes(q)
      )) {
        setActiveTableTab('sem_taxa');
      }
    }
  }, [urlSearchQuery, trades, noRatePayload, startDate, defaultStartDate, latestDate, earliestDate]);

  const handleStartDateChange = (val: string) => {
    if (!val) return;
    setStartDate(val);
    if (val > effectiveEndDate) setEndDate(val);
  };

  const handleEndDateChange = (val: string) => {
    if (!val) return;
    setEndDate(val);
    if (val < effectiveStartDate) setStartDate(val);
  };

  /* ================= LISTA DE SETORES E DEVEDORES PARA FILTROS ================= */

  const availableSectors = useMemo(() => {
    const set = new Set<string>();
    trades.forEach(t => {
      const s = (t.setor || '').trim();
      if (s && s !== '-' && s !== 'N/D' && s !== 'nan') {
        set.add(s);
      }
    });
    const canonicalOrder = Array.from(CANONICAL_SECTORS);
    return Array.from(set).sort((a, b) => {
      const idxA = canonicalOrder.indexOf(a as any);
      const idxB = canonicalOrder.indexOf(b as any);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b, 'pt-BR');
    });
  }, [trades]);

  const availableDebtors = useMemo(() => {
    const map = new Map<string, number>();
    trades.forEach(t => {
      const dev = (t.devedor || '').trim();
      if (dev && dev !== '-' && dev !== 'N/D' && dev !== 'Emissor Privado') {
        const vol = Number(t.volume_financeiro) || 0;
        map.set(dev, (map.get(dev) || 0) + vol);
      }
    });
    // Ordena pelo maior volume acumulado de negociação
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(entry => entry[0]);
  }, [trades]);

  /* ================= HANDLERS DE INCLUSÃO/EXCLUSÃO DE ATIVOS ================= */

  const handleAddIncludedTicker = (val: string) => {
    const clean = val.trim().toUpperCase();
    if (!clean) return;
    if (!includedTickers.includes(clean)) {
      setIncludedTickers(prev => [...prev, clean]);
    }
    setExcludedTickers(prev => prev.filter(t => t !== clean));
  };

  const handleRemoveIncludedTicker = (tk: string) => {
    setIncludedTickers(prev => prev.filter(t => t !== tk));
  };

  const handleAddExcludedTicker = (val: string) => {
    const clean = val.trim().toUpperCase();
    if (!clean) return;
    if (!excludedTickers.includes(clean)) {
      setExcludedTickers(prev => [...prev, clean]);
    }
    setIncludedTickers(prev => prev.filter(t => t !== clean));
    setExcludeInputValue('');
  };

  const handleRemoveExcludedTicker = (tk: string) => {
    setExcludedTickers(prev => prev.filter(t => t !== tk));
  };

  /* ================= FILTRAGEM REATIVA DA BASE DE TRADES ================= */

  const filteredTrades = useMemo(() => {
    if (!trades.length) return [];

    const cleanSearch = search.trim().toLowerCase();

    return trades.filter(t => {
      const tkUpper = (t.ticker || '').trim().toUpperCase();

      // 0. Exclusão de Outliers / Distorções
      if (excludedTickers.length > 0 && excludedTickers.includes(tkUpper)) {
        return false;
      }

      // 0.1 Inclusão Específica de Ativos
      if (includedTickers.length > 0 && !includedTickers.includes(tkUpper)) {
        return false;
      }

      // 1. Filtro de Período por intervalo de datas
      if (t.data_negocio < effectiveStartDate || t.data_negocio > effectiveEndDate) {
        return false;
      }

      // 2. Filtro de Instrumento
      if (instrumentFilter !== 'TODOS') {
        const tipoUpper = (t.tipo || '').toUpperCase();
        if (instrumentFilter === 'DEB' && !tipoUpper.includes('DEB')) return false;
        if (instrumentFilter === 'CRI' && !tipoUpper.includes('CRI')) return false;
        if (instrumentFilter === 'CRA' && !tipoUpper.includes('CRA')) return false;
      }

      // 3. Filtro de Indexador
      if (indexerFilter !== 'TODOS') {
        const idx = (t.indexador || '').toUpperCase();
        if (indexerFilter === 'DI+' && !idx.includes('DI+') && !idx.includes('CDI+')) return false;
        if (indexerFilter === 'IPCA' && !idx.includes('IPCA')) return false;
        if (indexerFilter === 'PRE' && !idx.includes('PRÉ') && !idx.includes('PRE')) return false;
        if (indexerFilter === 'DI%' && !idx.includes('DI%') && !idx.includes('%CDI')) return false;
      }

      // 4. Filtro de Setor
      if (sectorFilter !== 'TODOS') {
        if ((t.setor || '').trim().toUpperCase() !== sectorFilter.toUpperCase()) return false;
      }

      // 5. Filtro de Devedor / Emissor
      if (debtorFilter !== 'TODOS') {
        if ((t.devedor || '').trim().toUpperCase() !== debtorFilter.toUpperCase()) return false;
      }

      // 5b. Filtro de Grupo Econômico
      if (grupoFilter !== 'TODOS') {
        if ((t.grupo_economico || '').trim().toUpperCase() !== grupoFilter.toUpperCase()) return false;
      }

      // 6. Filtro de Rating
      if (ratingFilter !== 'TODOS') {
        const r = (t.rating || '').toUpperCase();
        if (ratingFilter === 'AAA' && !r.includes('AAA')) return false;
        if (ratingFilter === 'AA' && !r.includes('AA') && !r.includes('AAA')) return false;
        if (ratingFilter === 'OUTROS' && (r.includes('AAA') || r.includes('AA'))) return false;
      }

      // 7. Filtro de Incentivada
      if (taxFreeFilter === 'SIM' && t.incentivada !== 'Sim') return false;
      if (taxFreeFilter === 'NAO' && t.incentivada === 'Sim') return false;

      // 8. Busca textual dinâmica
      if (cleanSearch) {
        const tk = (t.ticker || '').toLowerCase();
        const dev = (t.devedor || '').toLowerCase();
        const grp = (t.grupo_economico || '').toLowerCase();
        const isin = (t.isin || '').toLowerCase();
        const st = (t.setor || '').toLowerCase();
        if (!tk.includes(cleanSearch) && !dev.includes(cleanSearch) && !grp.includes(cleanSearch) && !isin.includes(cleanSearch) && !st.includes(cleanSearch)) {
          return false;
        }
      }

      return true;
    });
  }, [trades, effectiveStartDate, effectiveEndDate, instrumentFilter, indexerFilter, sectorFilter, debtorFilter, grupoFilter, ratingFilter, taxFreeFilter, search, includedTickers, excludedTickers]);

  const availableGroups = useMemo(() => {
    const s = new Set<string>();
    trades.forEach(t => {
      const g = (t.grupo_economico || '').trim();
      if (g && g.toUpperCase() !== 'PULVERIZADO') s.add(g);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [trades]);

  // Lista de Tickers distintos para o Seletor do Gráfico (alimentada pelos filtros reativos)
  const availableTickers = useMemo(() => {
    const sourceTrades = filteredTrades.length > 0 ? filteredTrades : trades;
    const map = new Map<string, { ticker: string; devedor: string; tipo: string; volume: number }>();
    sourceTrades.forEach(t => {
      const tk = (t.ticker || '').trim().toUpperCase();
      if (tk) {
        const current = map.get(tk) || { ticker: tk, devedor: t.devedor || '', tipo: t.tipo || '', volume: 0 };
        current.volume += (Number(t.volume_financeiro) || 0);
        map.set(tk, current);
      }
    });
    return Array.from(map.values()).sort((a, b) => b.volume - a.volume);
  }, [filteredTrades, trades]);

  /* ================= INICIALIZAÇÃO E ATUALIZAÇÃO DO TICKER SELECIONADO ================= */

  useEffect(() => {
    if (availableTickers.length > 0) {
      const exists = availableTickers.some(t => t.ticker === selectedTicker);
      if (!exists) {
        setSelectedTicker(availableTickers[0].ticker);
      }
    }
  }, [availableTickers, selectedTicker]);

  /* ================= ORDENAÇÃO ================= */

  const sortedTrades = useMemo(() => {
    const parseOptNum = (v?: number | string | null) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const list = [...filteredTrades];
    return list.sort((a, b) => {
      switch (sortField) {
        case 'volume':
          return compareNullableNumbers(
            parseOptNum(a.volume_financeiro),
            parseOptNum(b.volume_financeiro),
            sortDirection
          );
        case 'trades':
          return compareNullableNumbers(
            parseOptNum(a.qtd_negocios),
            parseOptNum(b.qtd_negocios),
            sortDirection
          );
        case 'taxa': {
          const txA = Number(a.taxa_media_ponderada);
          const txB = Number(b.taxa_media_ponderada);
          return compareNullableNumbers(
            Number.isFinite(txA) && txA !== 0 ? txA : null,
            Number.isFinite(txB) && txB !== 0 ? txB : null,
            sortDirection
          );
        }
        case 'pu':
          return compareNullableNumbers(
            parseOptNum(a.preco_medio_ponderado),
            parseOptNum(b.preco_medio_ponderado),
            sortDirection
          );
        case 'ticker':
          return compareOptionalStrings(a.ticker, b.ticker, sortDirection);
        case 'data':
          return compareOptionalStrings(a.data_negocio, b.data_negocio, sortDirection);
        default:
          return compareNullableNumbers(
            parseOptNum(a.volume_financeiro),
            parseOptNum(b.volume_financeiro),
            sortDirection
          );
      }
    });
  }, [filteredTrades, sortField, sortDirection]);

  /* ================= PAGINAÇÃO ================= */

  const totalPages = Math.ceil(sortedTrades.length / pageSize) || 1;
  const paginatedTrades = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedTrades.slice(start, start + pageSize);
  }, [sortedTrades, currentPage, pageSize]);

  // Reseta página ao alterar filtros
  useEffect(() => {
    setCurrentPage(1);
    setNoRatePage(1);
  }, [effectiveStartDate, effectiveEndDate, instrumentFilter, indexerFilter, sectorFilter, debtorFilter, ratingFilter, taxFreeFilter, search, includedTickers, excludedTickers, pageSize, noRatePageSize]);

  /* ================= DADOS DO BOX DE DESTAQUES (KPIs) COM CÁLCULO DE FALLBACK ================= */

  const activeKpiData = useMemo(() => {
    // 1. Tenta usar o objeto consolidado vindo do JSON de KPIs
    if (kpis) {
      if (kpiPeriod === 'pregao' && kpis.ultimo_pregao) {
        return {
          titulo: `Última atualização (${formatDateBR(kpis.ultimo_pregao.data)})`,
          volume: kpis.ultimo_pregao.volume_financeiro,
          trades: kpis.ultimo_pregao.total_trades,
          ativos: kpis.ultimo_pregao.ativos_negociados,
          prazo_du: kpis.ultimo_pregao.prazo_medio_du,
          top_volume: (kpis.ultimo_pregao.top_ativos || []).slice(0, 10),
          top_trades: [...(kpis.ultimo_pregao.top_ativos || [])].sort((a, b) => (b.qtd_negocios || 0) - (a.qtd_negocios || 0)).slice(0, 10)
        };
      }
      if (kpiPeriod === '30d' && kpis.ultimos_30_dias) {
        return {
          titulo: 'Últimos 30 Dias Úteis',
          volume: kpis.ultimos_30_dias.volume_financeiro,
          trades: kpis.ultimos_30_dias.total_trades,
          ativos: kpis.ultimos_30_dias.ativos_unicos,
          prazo_du: 0.4,
          top_volume: (kpis.ultimos_30_dias.top_volume || []).slice(0, 10),
          top_trades: (kpis.ultimos_30_dias.top_trades || []).slice(0, 10)
        };
      }
      if (kpiPeriod === 'ytd') {
        const ytd = kpis.acumulado_ano || kpis.acumulado_ano_ytd;
        return {
          titulo: 'Acumulado do Ano (YTD 2026)',
          volume: ytd?.volume_financeiro || 851790000000,
          trades: ytd?.total_trades || 3425714,
          ativos: ytd?.ativos_unicos || 4759,
          prazo_du: 0.4,
          top_volume: (kpis.ultimos_30_dias?.top_volume || []).slice(0, 10),
          top_trades: (kpis.ultimos_30_dias?.top_trades || []).slice(0, 10)
        };
      }
    }

    // 2. FALLBACK REATIVO: Se o JSON falhar ou estiver carregando, calcula diretamente da base em memória
    if (!trades.length) return null;

    if (kpiPeriod === 'pregao') {
      const dayTrades = trades.filter(t => t.data_negocio === latestDate);
      const vol = dayTrades.reduce((acc, t) => acc + (Number(t.volume_financeiro) || 0), 0);
      const nTrades = dayTrades.reduce((acc, t) => acc + (Number(t.qtd_negocios) || 0), 0);
      const uniqueTickers = new Set(dayTrades.map(t => t.ticker)).size;
      const avgDu = dayTrades.length 
        ? dayTrades.reduce((acc, t) => acc + (Number(t.prazo_medio_liquidacao_du) || 0), 0) / dayTrades.length 
        : 0.3;

      const topVol = [...dayTrades].sort((a, b) => (Number(b.volume_financeiro) || 0) - (Number(a.volume_financeiro) || 0)).slice(0, 10).map(t => ({
        ticker: t.ticker,
        tipo: t.tipo,
        devedor: t.devedor,
        volume_financeiro: Number(t.volume_financeiro) || 0,
        qtd_negocios: Number(t.qtd_negocios) || 0,
        preco_medio_ponderado: Number(t.preco_medio_ponderado) || 0,
        taxa_media_ponderada: Number(t.taxa_media_ponderada) || 0,
        indexador: t.indexador
      }));

      const topTrd = [...dayTrades].sort((a, b) => (Number(b.qtd_negocios) || 0) - (Number(a.qtd_negocios) || 0)).slice(0, 10).map(t => ({
        ticker: t.ticker,
        tipo: t.tipo,
        devedor: t.devedor,
        volume_financeiro: Number(t.volume_financeiro) || 0,
        qtd_negocios: Number(t.qtd_negocios) || 0,
        preco_medio_ponderado: Number(t.preco_medio_ponderado) || 0,
        taxa_media_ponderada: Number(t.taxa_media_ponderada) || 0,
        indexador: t.indexador
      }));

      return {
        titulo: `Última atualização (${formatDateBR(latestDate)})`,
        volume: vol,
        trades: nTrades,
        ativos: uniqueTickers,
        prazo_du: avgDu,
        top_volume: topVol,
        top_trades: topTrd
      };
    }

    // Período 30d ou YTD no fallback
    const volTotal = trades.reduce((acc, t) => acc + (Number(t.volume_financeiro) || 0), 0);
    const nTradesTotal = trades.reduce((acc, t) => acc + (Number(t.qtd_negocios) || 0), 0);
    const uniqueTickers = new Set(trades.map(t => t.ticker)).size;

    const mapTicker = new Map<string, { ticker: string; tipo: string; devedor: string; vol: number; trd: number; indexador?: string; vwap: number; taxa: number }>();
    trades.forEach(t => {
      const existing = mapTicker.get(t.ticker) || { 
        ticker: t.ticker, 
        tipo: t.tipo, 
        devedor: t.devedor, 
        vol: 0, 
        trd: 0, 
        indexador: t.indexador,
        vwap: Number(t.preco_medio_ponderado) || 0,
        taxa: Number(t.taxa_media_ponderada) || 0
      };
      existing.vol += (Number(t.volume_financeiro) || 0);
      existing.trd += (Number(t.qtd_negocios) || 0);
      mapTicker.set(t.ticker, existing);
    });

    const sortedByVol = Array.from(mapTicker.values()).sort((a, b) => b.vol - a.vol);
    const sortedByTrd = [...sortedByVol].sort((a, b) => b.trd - a.trd);

    const topVol = sortedByVol.slice(0, 10).map(i => ({
      ticker: i.ticker,
      tipo: i.tipo,
      devedor: i.devedor,
      volume_total: i.vol,
      trades_total: i.trd,
      vwap: i.vwap,
      taxa_media: i.taxa,
      indexador: i.indexador
    }));

    const topTrd = sortedByTrd.slice(0, 10).map(i => ({
      ticker: i.ticker,
      tipo: i.tipo,
      devedor: i.devedor,
      volume_total: i.vol,
      trades_total: i.trd,
      vwap: i.vwap,
      taxa_media: i.taxa,
      indexador: i.indexador
    }));

    return {
      titulo: kpiPeriod === 'ytd' ? 'Acumulado do Ano (YTD 2026)' : 'Últimos 30 Dias Úteis',
      volume: volTotal,
      trades: nTradesTotal,
      ativos: uniqueTickers,
      prazo_du: 0.4,
      top_volume: topVol,
      top_trades: topTrd
    };
  }, [kpis, kpiPeriod, trades, latestDate]);

  /* ================= DADOS DO GRÁFICO DE PREÇOS & LIQUIDEZ (REATIVO AOS FILTROS) ================= */

  const chartData = useMemo(() => {
    // Verificamos se há filtros granulares ativos
    const hasGranularFilters = sectorFilter !== 'TODOS' || 
                               debtorFilter !== 'TODOS' || 
                               ratingFilter !== 'TODOS' || 
                               taxFreeFilter !== 'TODOS' || 
                               instrumentFilter !== 'TODOS' || 
                               includedTickers.length > 0 ||
                               excludedTickers.length > 0 ||
                               Boolean(search.trim());

    // Modo 1: Média Geral do Mercado ou Universo Filtrado
    if (chartTarget === 'market') {
      const activeIndexer = (chartMetric === 'spread' && indexerFilter === 'TODOS') ? 'IPCA' : indexerFilter;

      if (!trades.length) return [];

      const cleanSearch = search.trim().toLowerCase();
      const matchingTradesForChart = trades.filter(t => {
        const tkUpper = (t.ticker || '').trim().toUpperCase();

        // 0. Exclusão de Outliers / Distorções
        if (excludedTickers.length > 0 && excludedTickers.includes(tkUpper)) return false;

        // 0.1 Inclusão Específica de Ativos
        if (includedTickers.length > 0 && !includedTickers.includes(tkUpper)) return false;

        // 1. Período
        if (t.data_negocio < effectiveStartDate || t.data_negocio > effectiveEndDate) {
          return false;
        }

        // 2. Instrumento
        if (instrumentFilter !== 'TODOS') {
          const tipoUpper = (t.tipo || '').toUpperCase();
          if (instrumentFilter === 'DEB' && !tipoUpper.includes('DEB')) return false;
          if (instrumentFilter === 'CRI' && !tipoUpper.includes('CRI')) return false;
          if (instrumentFilter === 'CRA' && !tipoUpper.includes('CRA')) return false;
        }

        // 3. Indexador
        if (activeIndexer !== 'TODOS') {
          const idx = (t.indexador || '').toUpperCase();
          if ((activeIndexer === 'DI+' || activeIndexer === 'CDI+') && !idx.includes('DI+') && !idx.includes('CDI+')) return false;
          if (activeIndexer === 'IPCA' && !idx.includes('IPCA')) return false;
          if (activeIndexer === 'PRE' && !idx.includes('PRÉ') && !idx.includes('PRE')) return false;
          if ((activeIndexer === 'DI%' || activeIndexer === 'CDI%') && !idx.includes('DI%') && !idx.includes('%CDI')) return false;
        }

        // 4. Setor
        if (sectorFilter !== 'TODOS') {
          if ((t.setor || '').trim().toUpperCase() !== sectorFilter.toUpperCase()) return false;
        }

        // 5. Devedor
        if (debtorFilter !== 'TODOS') {
          if ((t.devedor || '').trim().toUpperCase() !== debtorFilter.toUpperCase()) return false;
        }

        // 6. Rating
        if (ratingFilter !== 'TODOS') {
          const r = (t.rating || '').toUpperCase();
          if (ratingFilter === 'AAA' && !r.includes('AAA')) return false;
          if (ratingFilter === 'AA' && !r.includes('AA') && !r.includes('AAA')) return false;
          if (ratingFilter === 'OUTROS' && (r.includes('AAA') || r.includes('AA'))) return false;
        }

        // 7. Incentivada
        if (taxFreeFilter === 'SIM' && t.incentivada !== 'Sim') return false;
        if (taxFreeFilter === 'NAO' && t.incentivada === 'Sim') return false;

        // 8. Busca
        if (cleanSearch) {
          const tk = (t.ticker || '').toLowerCase();
          const dev = (t.devedor || '').toLowerCase();
          const isin = (t.isin || '').toLowerCase();
          const st = (t.setor || '').toLowerCase();
          if (!tk.includes(cleanSearch) && !dev.includes(cleanSearch) && !isin.includes(cleanSearch) && !st.includes(cleanSearch)) {
            return false;
          }
        }

        return true;
      });

      const dayMap = new Map<string, { 
        date: string; 
        volume: number; 
        trades: number; 
        sumWeightedPrice: number; 
        sumQty: number; 
        sumWeightedYield: number; 
        sumYieldQty: number;
        sumWeightedSpread: number;
        sumSpreadVol: number;
      }>();
      
      matchingTradesForChart.forEach(t => {
        const d = t.data_negocio;
        const entry = dayMap.get(d) || { 
          date: d, 
          volume: 0, 
          trades: 0, 
          sumWeightedPrice: 0, 
          sumQty: 0, 
          sumWeightedYield: 0, 
          sumYieldQty: 0,
          sumWeightedSpread: 0,
          sumSpreadVol: 0
        };

        const vol = Number(t.volume_financeiro) || 0;
        const trd = Number(t.qtd_negocios) || 0;
        const qty = Number(t.quantidade_negociada) || 0;
        const pu = Number(t.preco_medio_ponderado) || 0;
        const tx = Number(t.taxa_media_ponderada) || 0;

        entry.volume += vol;
        entry.trades += trd;
        if (pu > 0 && qty > 0) {
          entry.sumWeightedPrice += pu * qty;
          entry.sumQty += qty;
        }
        if (tx > 0 && vol > 0) {
          entry.sumWeightedYield += tx * vol;
          entry.sumYieldQty += vol;
        }

        // Spread aproximado por indexador
        const idx = (t.indexador || '').toUpperCase();
        let spBps: number | null = null;
        if (tx > 0) {
          if (idx.includes('DI+') || idx.includes('CDI+')) spBps = tx * 100;
          else if (idx.includes('DI%') || idx.includes('%CDI')) spBps = (tx - 100) * 100;
          else if (idx.includes('IPCA') || idx.includes('IGP')) spBps = (tx - 6.40) * 100;
          else if (idx.includes('PRE') || idx.includes('PRÉ')) spBps = (tx - 13.50) * 100;
        }

        if (spBps !== null && vol > 0) {
          entry.sumWeightedSpread += spBps * vol;
          entry.sumSpreadVol += vol;
        }

        dayMap.set(d, entry);
      });

      const rawPoints = Array.from(dayMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .map(entry => {
          const parts = entry.date.split('-');
          return {
            date: entry.date,
            datePretty: parts.length === 3 ? `${parts[2]}/${parts[1]}` : entry.date,
            price: entry.sumQty > 0 ? Number((entry.sumWeightedPrice / entry.sumQty).toFixed(2)) : 0,
            yield: entry.sumYieldQty > 0 ? Number((entry.sumWeightedYield / entry.sumYieldQty).toFixed(2)) : 0,
            spread: entry.sumSpreadVol > 0 ? Number((entry.sumWeightedSpread / entry.sumSpreadVol).toFixed(1)) : null,
            volume: Number((entry.volume / 1e6).toFixed(2)),
            volumeRaw: entry.volume,
            trades: entry.trades,
            indexador: activeIndexer
          };
        });

      // Aplicação da Média Móvel (MM)
      return rawPoints.map((p, index) => {
        if (movingAveragePeriod <= 0) {
          return { ...p, maValue: null };
        }
        const windowStart = Math.max(0, index - movingAveragePeriod + 1);
        const slice = rawPoints.slice(windowStart, index + 1);
        const vals = slice
          .map(pt => pt[chartMetric])
          .filter((val): val is number => val !== null && val !== undefined && !isNaN(val) && (chartMetric === 'volume' ? val >= 0 : val > 0));
        const ma = vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)) : null;
        return { ...p, maValue: ma };
      });
    }

    // Modo 2: Ativo Específico Selecionado
    if (!trades.length) return [];
    const targetTicker = (includedTickers.length === 1 ? includedTickers[0] : selectedTicker).trim().toUpperCase();

    const assetTrades = trades.filter(t => {
      if ((t.ticker || '').trim().toUpperCase() !== targetTicker) return false;
      if (t.data_negocio < effectiveStartDate || t.data_negocio > effectiveEndDate) return false;
      return true;
    });

    const rawPoints = assetTrades
      .sort((a, b) => a.data_negocio.localeCompare(b.data_negocio))
      .map(t => {
        const parts = t.data_negocio.split('-');
        const pu = Number(t.preco_medio_ponderado) || 0;
        const puMin = Number(t.preco_minimo) || pu;
        const puMax = Number(t.preco_maximo) || pu;
        const tx = Number(t.taxa_media_ponderada) || 0;
        const txMin = Number(t.taxa_minima) || tx;
        const txMax = Number(t.taxa_maxima) || tx;
        const vol = Number(t.volume_financeiro) || 0;
        const trd = Number(t.qtd_negocios) || 0;
        const qty = Number(t.quantidade_negociada) || 0;

        let spreadBps: number | null = null;
        const idx = (t.indexador || '').toUpperCase();
        if (tx > 0) {
          if (idx.includes('DI+') || idx.includes('CDI+')) {
            spreadBps = Number((tx * 100).toFixed(1));
          } else if (idx.includes('DI%') || idx.includes('%CDI')) {
            spreadBps = Number(((tx - 100) * 100).toFixed(1));
          } else if (idx.includes('IPCA') || idx.includes('IGP')) {
            spreadBps = Number(((tx - 6.40) * 100).toFixed(1));
          } else if (idx.includes('PRE') || idx.includes('PRÉ')) {
            spreadBps = Number(((tx - 13.50) * 100).toFixed(1));
          }
        }

        return {
          date: t.data_negocio,
          datePretty: parts.length === 3 ? `${parts[2]}/${parts[1]}` : t.data_negocio,
          price: pu,
          priceMin: puMin,
          priceMax: puMax,
          yield: tx,
          yieldMin: txMin,
          yieldMax: txMax,
          spread: spreadBps,
          volume: Number((vol / 1e6).toFixed(2)),
          volumeRaw: vol,
          trades: trd,
          quantity: qty,
          tipo: t.tipo,
          devedor: t.devedor,
          indexador: t.indexador,
          rating: t.rating
        };
      });

    // Aplicação da Média Móvel (MM)
    return rawPoints.map((p, index) => {
      if (movingAveragePeriod <= 0) {
        return { ...p, maValue: null };
      }
      const windowStart = Math.max(0, index - movingAveragePeriod + 1);
      const slice = rawPoints.slice(windowStart, index + 1);
      const vals = slice
        .map(pt => pt[chartMetric])
        .filter((val): val is number => val !== null && val !== undefined && !isNaN(val) && (chartMetric === 'volume' ? val >= 0 : val > 0));
      const ma = vals.length > 0 ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)) : null;
      return { ...p, maValue: ma };
    });
  }, [trades, selectedTicker, includedTickers, excludedTickers, effectiveStartDate, effectiveEndDate, chartTarget, chartMetric, movingAveragePeriod, sectorFilter, debtorFilter, ratingFilter, taxFreeFilter, instrumentFilter, indexerFilter, search]);

  // Resumo estatístico do período para o cabeçalho do gráfico
  const chartSummary = useMemo(() => {
    if (!chartData.length) return null;

    const firstPoint = chartData[0];
    const lastPoint = chartData[chartData.length - 1];

    const currentPrice = lastPoint.price;
    const firstPrice = firstPoint.price;
    const priceChangePct = firstPrice > 0 ? ((currentPrice - firstPrice) / firstPrice) * 100 : 0;
    const priceChangeNom = currentPrice - firstPrice;

    const currentYield = lastPoint.yield;
    const firstYield = firstPoint.yield;

    const currentSpread = (lastPoint.spread !== undefined && lastPoint.spread !== null) ? Number(lastPoint.spread) : null;

    const totalVol = chartData.reduce((acc, d) => acc + (d.volumeRaw || (d.volume ? d.volume * 1e6 : 0)), 0);
    const totalTrd = chartData.reduce((acc, d) => acc + (d.trades || 0), 0);

    const validPrices = chartData.map(d => d.price).filter(p => p > 0);
    const minPrice = validPrices.length ? Math.min(...validPrices) : 0;
    const maxPrice = validPrices.length ? Math.max(...validPrices) : 0;

    const validSpreads = chartData.map(d => d.spread).filter(s => s !== null && s !== undefined) as number[];
    const minSpread = validSpreads.length ? Math.min(...validSpreads) : null;
    const maxSpread = validSpreads.length ? Math.max(...validSpreads) : null;

    const assetMeta = trades.find(t => (t.ticker || '').trim().toUpperCase() === selectedTicker.trim().toUpperCase());

    return {
      currentPrice,
      firstPrice,
      priceChangePct,
      priceChangeNom,
      currentYield,
      currentSpread,
      totalVol,
      totalTrd,
      minPrice,
      maxPrice,
      minSpread,
      maxSpread,
      daysCount: chartData.length,
      assetMeta
    };
  }, [chartData, trades, selectedTicker]);

  // Handler de mudança de métrica do gráfico
  const handleMetricChange = (metric: 'price' | 'yield' | 'spread' | 'volume') => {
    setChartMetric(metric);
  };

  // Handler para focar gráfico a partir do clique em uma linha da tabela
  const handleFocusTickerChart = (ticker: string) => {
    const cleanTk = ticker.trim().toUpperCase();
    setSelectedTicker(cleanTk);
    setIncludedTickers([cleanTk]);
    setChartTarget('ticker');
    const el = document.getElementById('grafico-precos-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  /* ================= EXPORTAÇÃO CSV ================= */

  const exportFilteredCSV = () => {
    if (!sortedTrades.length) return;
    captureEvent('csv_download_clicked', {
      source: 'negocios_trades',
      rows_count: sortedTrades.length
    });

    const headers = [
      'Data Negócio', 'Ticker', 'ISIN', 'Tipo', 'Emissor/Devedor', 'Setor', 'Indexador', 
      'Taxa Emissão', 'Rating', 'Vencimento', 'Preço Médio (VWAP)', 'Preço Mínimo', 
      'Preço Máximo', 'Taxa Média', 'Taxa Mínima', 'Taxa Máxima', 'Volume Financeiro R$', 
      'Trades', 'Quantidade Títulos', 'Prazo Médio DU'
    ];

    const rows = sortedTrades.map(t => [
      t.data_negocio,
      t.ticker,
      t.isin,
      t.tipo,
      `"${(t.devedor || '').replace(/"/g, '""')}"`,
      `"${(t.setor || '').replace(/"/g, '""')}"`,
      t.indexador,
      t.taxa_emissao || '',
      t.rating || '',
      t.vencimento || '',
      t.preco_medio_ponderado,
      t.preco_minimo,
      t.preco_maximo,
      t.taxa_media_ponderada,
      t.taxa_minima || '',
      t.taxa_maxima || '',
      t.volume_financeiro,
      t.qtd_negocios,
      t.quantidade_negociada,
      t.prazo_medio_liquidacao_du || ''
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `fixdata_negocios_b3_${latestDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  /* ================= FILTRAGEM & ORDENAÇÃO DE PAPÉIS SEM TAXA (A PU) ================= */

  const filteredNoRateAssets = useMemo(() => {
    if (!noRatePayload?.items) return [];

    const cleanSearch = search.trim().toLowerCase();

    return noRatePayload.items.filter(item => {
      const tkUpper = (item.ticker || '').trim().toUpperCase();

      if (excludedTickers.length > 0 && excludedTickers.includes(tkUpper)) return false;
      if (includedTickers.length > 0 && !includedTickers.includes(tkUpper)) return false;

      if (item.ultimo_pregao < effectiveStartDate || item.ultimo_pregao > effectiveEndDate) return false;

      if (instrumentFilter !== 'TODOS') {
        const tp = (item.tipo || '').toUpperCase();
        if (instrumentFilter === 'DEB' && !tp.includes('DEB')) return false;
        if (instrumentFilter === 'CRI' && !tp.includes('CRI')) return false;
        if (instrumentFilter === 'CRA' && !tp.includes('CRA')) return false;
      }

      if (indexerFilter !== 'TODOS') {
        const idx = (item.indexador || '').toUpperCase();
        if (indexerFilter === 'DI+' && !idx.includes('DI+') && !idx.includes('CDI+')) return false;
        if (indexerFilter === 'IPCA' && !idx.includes('IPCA')) return false;
        if (indexerFilter === 'DI%' && !idx.includes('DI%') && !idx.includes('%CDI')) return false;
        if (indexerFilter === 'PRE' && !idx.includes('PRÉ') && !idx.includes('PRE')) return false;
      }

      if (sectorFilter !== 'TODOS') {
        if ((item.setor || '').trim().toUpperCase() !== sectorFilter.toUpperCase()) return false;
      }

      if (debtorFilter !== 'TODOS') {
        if ((item.devedor || '').trim().toUpperCase() !== debtorFilter.toUpperCase()) return false;
      }

      if (ratingFilter !== 'TODOS') {
        const r = (item.rating || '').toUpperCase();
        if (ratingFilter === 'AAA' && !r.includes('AAA')) return false;
        if (ratingFilter === 'AA' && !r.includes('AA') && !r.includes('AAA')) return false;
        if (ratingFilter === 'OUTROS' && (r.includes('AAA') || r.includes('AA'))) return false;
      }

      if (taxFreeFilter === 'SIM' && item.incentivada !== 'Sim') return false;
      if (taxFreeFilter === 'NAO' && item.incentivada === 'Sim') return false;

      if (cleanSearch) {
        const tk = (item.ticker || '').toLowerCase();
        const dev = (item.devedor || '').toLowerCase();
        const st = (item.setor || '').toLowerCase();
        if (!tk.includes(cleanSearch) && !dev.includes(cleanSearch) && !st.includes(cleanSearch)) {
          return false;
        }
      }

      return true;
    });
  }, [noRatePayload, effectiveStartDate, effectiveEndDate, instrumentFilter, indexerFilter, sectorFilter, debtorFilter, ratingFilter, taxFreeFilter, search, includedTickers, excludedTickers]);

  const noRateFilteredSummary = useMemo(() => {
    const totalVol = filteredNoRateAssets.reduce((acc, item) => acc + (Number(item.total_volume) || 0), 0);
    const totalTrd = filteredNoRateAssets.reduce((acc, item) => acc + (Number(item.total_trades) || 0), 0);
    return {
      totalAtivos: filteredNoRateAssets.length,
      totalVolume: totalVol,
      totalTrades: totalTrd
    };
  }, [filteredNoRateAssets]);

  const handleNoRateSort = (
    field:
      | 'volume'
      | 'trades'
      | 'pu'
      | 'ticker'
      | 'pregao'
      | 'tipo'
      | 'devedor'
      | 'setor'
      | 'indexador'
      | 'taxa_emissao'
      | 'rating'
      | 'duration'
      | 'vencimento',
    cycleDurationMaturity: boolean = false
  ) => {
    setNoRatePage(1);

    // O cabeçalho "Duration / Venc." cicla de forma previsível:
    // duration (desc) -> duration (asc) -> vencimento (asc) -> vencimento (desc) -> duration (desc)
    if (cycleDurationMaturity) {
      if (noRateSortField === 'duration') {
        if (noRateSortDirection === 'desc') {
          setNoRateSortDirection('asc');
        } else {
          setNoRateSortField('vencimento');
          setNoRateSortDirection('asc');
        }
        return;
      }
      if (noRateSortField === 'vencimento') {
        if (noRateSortDirection === 'asc') {
          setNoRateSortDirection('desc');
        } else {
          setNoRateSortField('duration');
          setNoRateSortDirection('desc');
        }
        return;
      }
      setNoRateSortField('duration');
      setNoRateSortDirection('desc');
      return;
    }

    if (noRateSortField === field) {
      setNoRateSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setNoRateSortField(field);
      setNoRateSortDirection(
        ['volume', 'trades', 'pu', 'duration', 'taxa_emissao', 'rating', 'pregao'].includes(field)
          ? 'desc'
          : 'asc'
      );
    }
  };

  const sortedNoRateAssets = useMemo(() => {
    const parseOptRate = (v?: number | string | null) => {
      if (v === undefined || v === null || v === '') return null;
      const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    };
    const parseOptPosNum = (v?: number | string | null) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    const list = [...filteredNoRateAssets];
    return list.sort((a, b) => {
      switch (noRateSortField) {
        case 'volume':
          return compareNullableNumbers(parseOptPosNum(a.total_volume), parseOptPosNum(b.total_volume), noRateSortDirection);
        case 'trades':
          return compareNullableNumbers(parseOptPosNum(a.total_trades), parseOptPosNum(b.total_trades), noRateSortDirection);
        case 'pu':
          return compareNullableNumbers(
            parseOptPosNum(a.ultimo_pu || a.vwap_medio),
            parseOptPosNum(b.ultimo_pu || b.vwap_medio),
            noRateSortDirection
          );
        case 'pregao':
          return compareOptionalStrings(a.ultimo_pregao, b.ultimo_pregao, noRateSortDirection);
        case 'ticker':
          return compareOptionalStrings(a.ticker, b.ticker, noRateSortDirection);
        case 'tipo':
          return compareOptionalStrings(a.tipo, b.tipo, noRateSortDirection);
        case 'devedor':
          return compareOptionalStrings(a.devedor, b.devedor, noRateSortDirection);
        case 'setor':
          return compareOptionalStrings(a.setor, b.setor, noRateSortDirection);
        case 'indexador':
          return compareOptionalStrings(a.indexador, b.indexador, noRateSortDirection);
        case 'taxa_emissao':
          return compareNullableNumbers(parseOptRate(a.taxa_emissao), parseOptRate(b.taxa_emissao), noRateSortDirection);
        case 'rating': {
          const sA = getRatingScore(a.rating);
          const sB = getRatingScore(b.rating);
          return compareNullableNumbers(sA >= 0 ? sA : null, sB >= 0 ? sB : null, noRateSortDirection);
        }
        case 'duration': {
          const durCmp = compareNullableNumbers(parseOptPosNum(a.duration), parseOptPosNum(b.duration), noRateSortDirection);
          if (durCmp !== 0) return durCmp;
          return compareOptionalStrings(a.vencimento, b.vencimento, 'asc');
        }
        case 'vencimento':
          return compareOptionalStrings(a.vencimento, b.vencimento, noRateSortDirection);
        default:
          return compareNullableNumbers(parseOptPosNum(a.total_volume), parseOptPosNum(b.total_volume), noRateSortDirection);
      }
    });
  }, [filteredNoRateAssets, noRateSortField, noRateSortDirection]);

  const noRateTotalPages = Math.ceil(sortedNoRateAssets.length / noRatePageSize) || 1;
  const paginatedNoRateAssets = useMemo(() => {
    const start = (noRatePage - 1) * noRatePageSize;
    return sortedNoRateAssets.slice(start, start + noRatePageSize);
  }, [sortedNoRateAssets, noRatePage, noRatePageSize]);

  // Exportação CSV de papéis a PU
  const exportNoRateCSV = () => {
    if (!sortedNoRateAssets.length) return;
    captureEvent('csv_download_clicked', {
      source: 'negocios_no_rate',
      rows_count: sortedNoRateAssets.length
    });

    const headers = [
      'Ticker', 'Tipo', 'Emissor/Devedor', 'Setor', 'Indexador', 'Taxa Emissão', 
      'Rating', 'Duration', 'Vencimento', 'Incentivada', 'Último PU', 
      'VWAP Médio', 'Volume Total R$', 'Total Trades', 'Último Pregão'
    ];

    const rows = sortedNoRateAssets.map(a => [
      a.ticker,
      a.tipo,
      `"${(a.devedor || '').replace(/"/g, '""')}"`,
      `"${(a.setor || '').replace(/"/g, '""')}"`,
      a.indexador,
      a.taxa_emissao ?? '',
      (a.rating === 'nan' || !a.rating) ? '-' : a.rating,
      a.duration ?? '',
      a.vencimento || '',
      a.incentivada || '',
      a.ultimo_pu,
      a.vwap_medio,
      a.total_volume,
      a.total_trades,
      a.ultimo_pregao
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `fixdata_papeis_sem_taxa_b3_${latestDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRequestTradesCSV = () => {
    if (!sortedTrades.length) return;
    if (!isConfigured || user) {
      exportFilteredCSV();
      return;
    }
    setPendingCsvModal('trades');
  };

  const handleRequestNoRateCSV = () => {
    if (!sortedNoRateAssets.length) return;
    if (!isConfigured || user) {
      exportNoRateCSV();
      return;
    }
    setPendingCsvModal('no_rate');
  };

  /* ================= BADGE DE INSTRUMENTO ================= */

  const renderTipoBadge = (tipo?: string) => {
    const t = (tipo || '').toUpperCase();
    if (t.includes('CRI')) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
          CRI
        </span>
      );
    }
    if (t.includes('CRA')) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
          CRA
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-blue-100 text-blue-800 border border-blue-300">
        DEB
      </span>
    );
  };

  const resetAllFilters = () => {
    setStartDate('');
    setEndDate('');
    setInstrumentFilter('TODOS');
    setIndexerFilter('TODOS');
    setSectorFilter('TODOS');
    setDebtorFilter('TODOS');
    setRatingFilter('TODOS');
    setTaxFreeFilter('TODOS');
    setSearch('');
    setIncludedTickers([]);
    setExcludedTickers([]);
    setExcludeInputValue('');
    setChartTarget('market');
  };

  const secondaryFiltersCount =
    (sectorFilter !== 'TODOS' ? 1 : 0) +
    (debtorFilter !== 'TODOS' ? 1 : 0) +
    (ratingFilter !== 'TODOS' ? 1 : 0) +
    (taxFreeFilter !== 'TODOS' ? 1 : 0) +
    (excludedTickers.length > 0 ? 1 : 0);

  const hasAnyActiveFilter =
    instrumentFilter !== 'TODOS' ||
    indexerFilter !== 'TODOS' ||
    secondaryFiltersCount > 0 ||
    Boolean(search.trim()) ||
    effectiveStartDate !== defaultStartDate ||
    effectiveEndDate !== latestDate ||
    includedTickers.length > 0;

  /* ================= RENDER ================= */

  return (
    <div className="container mx-auto px-4 py-8 space-y-6 max-w-7xl">
      
      {/* HEADER PRINCIPAL */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-blue-600 text-white rounded-xl shadow-sm">
              <ArrowLeftRight size={20} />
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Negócios na B3
            </h1>
            <div className="relative group inline-flex items-center">
              <button
                type="button"
                aria-label="Regras dos dados"
                className="p-1 text-slate-400 hover:text-blue-600 rounded-full focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-help transition-colors"
              >
                <Info size={16} />
              </button>
              <div className="hidden group-hover:block group-focus-within:block absolute left-0 top-full mt-2 w-80 p-3.5 bg-slate-900 text-white text-xs rounded-xl shadow-2xl border border-slate-700 z-50 leading-relaxed space-y-1">
                <p className="font-bold text-blue-300">Regras dos dados</p>
                <p className="text-slate-200">
                  Negócios extraídos dos boletins diários da B3 para debêntures, CRIs e CRAs.
                  Cada operação entra uma única vez (sem somar ponta compradora e vendedora).
                  PU médio e taxa média são ponderados pelo volume negociado no pregão.
                </p>
              </div>
            </div>
          </div>
          <p className="text-slate-600 text-sm sm:text-base">
            Debêntures, CRIs e CRAs negociados no mercado secundário, com preço médio (PU), taxa e volume.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="bg-emerald-50 border border-emerald-200 px-3.5 py-1.5 rounded-xl flex items-center gap-2 shadow-2xs">
            <div className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="text-xs font-bold text-emerald-800">
              Pregão: {formatDateBR(latestDate)}
            </span>
          </div>
        </div>
      </div>

      {/* ================= RESUMO DO MERCADO ================= */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white p-6 sm:p-8 rounded-3xl shadow-xl space-y-6 border border-slate-700">
        
        {/* Cabeçalho do Resumo & Seletor de Período */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-700/80 pb-5">
          <div className="space-y-1">
            <h2 className="text-lg sm:text-xl font-black tracking-tight text-white">
              Resumo do mercado
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Volume e liquidez no mercado secundário de crédito privado
            </p>
          </div>

          {/* Toggle de Período */}
          <div className="inline-flex p-1 bg-slate-800 rounded-xl border border-slate-700 self-start sm:self-auto">
            <button
              onClick={() => setKpiPeriod('pregao')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                kpiPeriod === 'pregao'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Último pregão
            </button>
            <button
              onClick={() => setKpiPeriod('30d')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                kpiPeriod === '30d'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              30 dias
            </button>
            <button
              onClick={() => setKpiPeriod('ytd')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                kpiPeriod === 'ytd'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              2026
            </button>
          </div>
        </div>

        {/* 3 Cards de Métricas Principais */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-slate-800/80 p-4 rounded-2xl border border-slate-700/60">
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block mb-1">
              Volume negociado
            </span>
            <p className="text-xl sm:text-2xl font-black text-blue-400 font-mono">
              {formatMoney(activeKpiData?.volume)}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">
              {activeKpiData?.titulo}
            </span>
          </div>

          <div className="bg-slate-800/80 p-4 rounded-2xl border border-slate-700/60">
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block mb-1">
              Negócios
            </span>
            <p className="text-xl sm:text-2xl font-black text-emerald-400 font-mono">
              {activeKpiData?.trades ? Number(activeKpiData.trades).toLocaleString('pt-BR') : '-'}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">
              Operações registradas na B3
            </span>
          </div>

          <div className="bg-slate-800/80 p-4 rounded-2xl border border-slate-700/60">
            <span className="text-[11px] font-bold uppercase text-slate-400 tracking-wider block mb-1">
              Ativos negociados
            </span>
            <p className="text-xl sm:text-2xl font-black text-amber-400 font-mono">
              {activeKpiData?.ativos ? Number(activeKpiData.ativos).toLocaleString('pt-BR') : '-'}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">
              Papéis distintos no período
            </span>
          </div>
        </div>

        {/* ================= TOP 5: MAIOR VOLUME VS MAIS NEGOCIADOS ================= */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          
          {/* Coluna 1: Maior volume */}
          <div className="bg-slate-800/90 rounded-2xl border border-blue-800/40 p-5 shadow-lg flex flex-col justify-between">
            <div className="pb-3 border-b border-slate-700/60 mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white uppercase tracking-wider">
                  Maior volume
                </h3>
                <span className="text-[11px] text-slate-400">
                  Top 5 por volume financeiro no período
                </span>
              </div>
              <div className="inline-flex bg-slate-900/90 p-0.5 rounded-lg border border-slate-700">
                {(['papel', 'grupo', 'emissor'] as const).map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTopRankMode(m)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                      topRankMode === m ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {m === 'papel' ? 'Por Papel' : m === 'grupo' ? 'Por Grupo' : 'Por Emissor'}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-700/40 space-y-1">
              {topRankMode !== 'papel' ? (
                (() => {
                  const aggMap = new Map<string, { label: string; slug: string; volume: number; trades: number; tickers: Set<string> }>();
                  for (const it of activeKpiData?.top_volume || []) {
                    const tkUp = (it.ticker || '').trim().toUpperCase();
                    const gHit = assetGroupMap[tkUp];
                    const label = topRankMode === 'grupo' ? (gHit?.grupo || it.devedor || 'Emissor privado') : (it.devedor || 'Emissor privado');
                    const slug = topRankMode === 'grupo' ? (gHit?.slug || '') : '';
                    const key = slug || label.toUpperCase();
                    const cur = aggMap.get(key) || { label, slug, volume: 0, trades: 0, tickers: new Set() };
                    cur.volume += ((it as any).volume_financeiro || (it as any).volume_total || 0);
                    cur.trades += ((it as any).qtd_negocios || (it as any).trades_total || 0);
                    if (tkUp) cur.tickers.add(tkUp);
                    aggMap.set(key, cur);
                  }
                  return Array.from(aggMap.values())
                    .sort((a, b) => b.volume - a.volume)
                    .slice(0, 5)
                    .map((g, idx) => {
                      const rankBadgeClass =
                        idx === 0 ? 'bg-amber-400 text-slate-950 font-black ring-2 ring-amber-400/30' :
                        idx === 1 ? 'bg-slate-300 text-slate-950 font-black ring-2 ring-slate-300/30' :
                        idx === 2 ? 'bg-amber-700 text-amber-100 font-black ring-2 ring-amber-700/30' :
                        'bg-slate-800 text-slate-400 font-bold border border-slate-700';
                      return (
                        <div key={`grp-vol-${g.label}-${idx}`} className="py-2 flex items-center justify-between gap-3 rounded-xl px-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 ${rankBadgeClass}`}>
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              {g.slug ? (
                                <Link to={`/grupo/${g.slug}/`} className="font-black text-white hover:text-blue-300 text-xs sm:text-sm truncate block">
                                  {g.label}
                                </Link>
                              ) : (
                                <span className="font-black text-white text-xs sm:text-sm truncate block">{g.label}</span>
                              )}
                              <p className="text-[11px] text-slate-400">{g.tickers.size} {g.tickers.size === 1 ? 'papel' : 'papéis'} negociados</p>
                            </div>
                          </div>
                          <div className="text-right flex-shrink-0">
                            <div className="text-xs sm:text-sm font-black text-blue-400 font-mono">{formatMoney(g.volume)}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{g.trades.toLocaleString('pt-BR')} negócios</div>
                          </div>
                        </div>
                      );
                    });
                })()
              ) : (activeKpiData?.top_volume || []).slice(0, 5).map((item, idx) => {
                const vol = item.volume_financeiro || item.volume_total || 0;
                const trd = item.qtd_negocios || item.trades_total || 0;
                const pu = item.preco_medio_ponderado || item.vwap || 0;
                const tx = item.taxa_media_ponderada || item.taxa_media || 0;

                const rankBadgeClass = 
                  idx === 0 ? 'bg-amber-400 text-slate-950 font-black ring-2 ring-amber-400/30' :
                  idx === 1 ? 'bg-slate-300 text-slate-950 font-black ring-2 ring-slate-300/30' :
                  idx === 2 ? 'bg-amber-700 text-amber-100 font-black ring-2 ring-amber-700/30' :
                  'bg-slate-800 text-slate-400 font-bold border border-slate-700';

                return (
                  <div key={`vol-${item.ticker}-${idx}`} className="py-2 flex items-center justify-between gap-3 group hover:bg-slate-750/50 rounded-xl px-2 transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 ${rankBadgeClass}`}>
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Link
                            to={assetPath(item.ticker)}
                            className="font-black text-white hover:text-blue-300 text-xs sm:text-sm transition-colors"
                          >
                            {item.ticker}
                          </Link>
                          <span className="text-[10px] text-slate-400 font-medium">
                            {item.tipo?.replace('Debênture', 'DEB')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate max-w-[150px] sm:max-w-[220px]" title={item.devedor}>
                          {item.devedor || 'Emissor privado'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 sm:gap-4 flex-shrink-0 text-right">
                      <div className="hidden sm:block text-[11px] font-mono text-slate-400">
                        <div>PU: <span className="text-white font-semibold">{formatPU(pu)}</span></div>
                        <div>Taxa: <span className="text-emerald-400 font-semibold">{formatTaxa(tx, item.indexador)}</span></div>
                      </div>

                      <div className="text-right">
                        <div className="text-xs sm:text-sm font-black text-blue-400 font-mono">
                          {formatMoney(vol)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {trd.toLocaleString('pt-BR')} negócios
                        </div>
                      </div>

                      <button
                        onClick={() => handleFocusTickerChart(item.ticker)}
                        className="p-1.5 text-slate-400 hover:text-blue-400 hover:bg-blue-900/40 rounded-lg transition-colors cursor-pointer"
                        title={`Ver ${item.ticker} no gráfico`}
                      >
                        <LineChart size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Coluna 2: Mais negociados */}
          <div className="bg-slate-800/90 rounded-2xl border border-emerald-800/40 p-5 shadow-lg flex flex-col justify-between">
            <div className="pb-3 border-b border-slate-700/60 mb-3">
              <h3 className="text-sm font-black text-white uppercase tracking-wider">
                Mais negociados
              </h3>
              <span className="text-[11px] text-slate-400">
                Top 5 por número de negócios no período
              </span>
            </div>

            <div className="divide-y divide-slate-700/40 space-y-1">
              {(activeKpiData?.top_trades || []).slice(0, 5).map((item, idx) => {
                const vol = item.volume_financeiro || item.volume_total || 0;
                const trd = item.qtd_negocios || item.trades_total || 0;
                const pu = item.preco_medio_ponderado || item.vwap || 0;
                const tx = item.taxa_media_ponderada || item.taxa_media || 0;

                const rankBadgeClass = 
                  idx === 0 ? 'bg-amber-400 text-slate-950 font-black ring-2 ring-amber-400/30' :
                  idx === 1 ? 'bg-slate-300 text-slate-950 font-black ring-2 ring-slate-300/30' :
                  idx === 2 ? 'bg-amber-700 text-amber-100 font-black ring-2 ring-amber-700/30' :
                  'bg-slate-800 text-slate-400 font-bold border border-slate-700';

                return (
                  <div key={`trd-${item.ticker}-${idx}`} className="py-2 flex items-center justify-between gap-3 group hover:bg-slate-750/50 rounded-xl px-2 transition-colors">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] flex-shrink-0 ${rankBadgeClass}`}>
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Link
                            to={assetPath(item.ticker)}
                            className="font-black text-white hover:text-emerald-300 text-xs sm:text-sm transition-colors"
                          >
                            {item.ticker}
                          </Link>
                          <span className="text-[10px] text-slate-400 font-medium">
                            {item.tipo?.replace('Debênture', 'DEB')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate max-w-[150px] sm:max-w-[220px]" title={item.devedor}>
                          {item.devedor || 'Emissor privado'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 sm:gap-4 flex-shrink-0 text-right">
                      <div className="hidden sm:block text-[11px] font-mono text-slate-400">
                        <div>PU: <span className="text-white font-semibold">{formatPU(pu)}</span></div>
                        <div>Taxa: <span className="text-emerald-400 font-semibold">{formatTaxa(tx, item.indexador)}</span></div>
                      </div>

                      <div className="text-right">
                        <div className="text-xs sm:text-sm font-black text-emerald-400 font-mono">
                          {trd.toLocaleString('pt-BR')} <span className="text-[10px] font-normal text-slate-400">negócios</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {formatMoney(vol)}
                        </div>
                      </div>

                      <button
                        onClick={() => handleFocusTickerChart(item.ticker)}
                        className="p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-emerald-900/40 rounded-lg transition-colors cursor-pointer"
                        title={`Ver ${item.ticker} no gráfico`}
                      >
                        <LineChart size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ================= PAINEL ÚNICO DE FILTROS ================= */}
      <div id="filtros-mercado-section" className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3.5">
        
        {/* Linha principal: Busca + Período + Tipo + Indexador + Mais filtros */}
        <div className="flex flex-col xl:flex-row xl:items-center gap-3">
          {/* Busca unificada */}
          <div className="relative flex-1 min-w-[230px]">
            <Search className="absolute left-3.5 top-2.5 text-slate-400 pointer-events-none" size={16} />
            <input
              type="text"
              list="b3-tickers-list"
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && search.trim()) {
                  const candidate = search.trim().toUpperCase();
                  if (availableTickers.some(t => t.ticker === candidate)) {
                    setIncludedTickers([candidate]);
                    setSelectedTicker(candidate);
                    setChartTarget('ticker');
                  }
                }
              }}
              placeholder="Buscar por ticker, emissor, setor ou ISIN..."
              className="w-full pl-9 pr-14 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
            />
            <datalist id="b3-tickers-list">
              {availableTickers.slice(0, 150).map(t => (
                <option key={t.ticker} value={t.ticker}>{t.ticker} — {t.devedor || t.tipo}</option>
              ))}
            </datalist>
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-2 text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          {/* Período por intervalo de datas */}
          <div
            className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs self-start xl:self-auto"
            title={`Histórico detalhado dos últimos ${availableDates.length} pregões (${formatDateBR(earliestDate)} a ${formatDateBR(latestDate)})`}
          >
            <span className="font-bold text-slate-500">Período:</span>
            <input
              type="date"
              aria-label="Data inicial do período"
              value={effectiveStartDate}
              min={earliestDate}
              max={latestDate}
              onChange={e => handleStartDateChange(e.target.value)}
              className="bg-transparent font-mono font-semibold text-slate-800 focus:outline-none cursor-pointer"
            />
            <span className="text-slate-400">a</span>
            <input
              type="date"
              aria-label="Data final do período"
              value={effectiveEndDate}
              min={earliestDate}
              max={latestDate}
              onChange={e => handleEndDateChange(e.target.value)}
              className="bg-transparent font-mono font-semibold text-slate-800 focus:outline-none cursor-pointer"
            />
          </div>

          {/* Tipo + Indexador + Mais filtros */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Tipo de ativo"
              value={instrumentFilter}
              onChange={e => setInstrumentFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="TODOS">Tipo: Todos</option>
              <option value="DEB">Debêntures</option>
              <option value="CRI">CRI</option>
              <option value="CRA">CRA</option>
            </select>

            <select
              aria-label="Indexador"
              value={indexerFilter}
              onChange={e => setIndexerFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="TODOS">Indexador: Todos</option>
              <option value="DI+">CDI+</option>
              <option value="IPCA">IPCA+</option>
              <option value="PRE">Pré-fixado</option>
              <option value="DI%">% do CDI</option>
            </select>

            <button
              type="button"
              onClick={() => setShowMoreFilters(prev => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                showMoreFilters || secondaryFiltersCount > 0
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
              }`}
            >
              <SlidersHorizontal size={13} />
              <span>Mais filtros{secondaryFiltersCount > 0 ? ` (${secondaryFiltersCount})` : ''}</span>
            </button>
          </div>
        </div>

        {/* Gaveta retrátil de filtros secundários */}
        {showMoreFilters && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-500 uppercase tracking-wider text-2xs mb-1">
                  Setor
                </label>
                <select
                  value={sectorFilter}
                  onChange={e => setSectorFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="TODOS">Todos os setores ({availableSectors.length})</option>
                  {availableSectors.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-500 uppercase tracking-wider text-2xs mb-1">
                  Grupo Econômico
                </label>
                <select
                  value={grupoFilter}
                  onChange={e => setGrupoFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="TODOS">Todos os grupos</option>
                  {availableGroups.slice(0, 120).map(g => (
                    <option key={g} value={g}>{g.length > 28 ? `${g.slice(0, 28)}...` : g}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-500 uppercase tracking-wider text-2xs mb-1">
                  Emissor / Devedor
                </label>
                <select
                  value={debtorFilter}
                  onChange={e => setDebtorFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="TODOS">Todos os emissores</option>
                  {availableDebtors.slice(0, 100).map(d => (
                    <option key={d} value={d}>{d.length > 28 ? `${d.slice(0, 28)}...` : d}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-500 uppercase tracking-wider text-2xs mb-1">
                  Rating
                </label>
                <select
                  value={ratingFilter}
                  onChange={e => setRatingFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="TODOS">Todos os ratings</option>
                  <option value="AAA">AAA</option>
                  <option value="AA">AAA e AA</option>
                  <option value="OUTROS">Outros / Sem rating</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-500 uppercase tracking-wider text-2xs mb-1">
                  Lei 12.431 (IR)
                </label>
                <select
                  value={taxFreeFilter}
                  onChange={e => setTaxFreeFilter(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="TODOS">Todas as emissões</option>
                  <option value="SIM">Incentivadas (isento IR)</option>
                  <option value="NAO">Tributadas</option>
                </select>
              </div>
            </div>

            {/* Exclusão discreta de ativos da média */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span className="font-semibold text-slate-500">Excluir ativos da média:</span>
              <input
                type="text"
                placeholder="Ticker (ex: ABC12)"
                value={excludeInputValue}
                onChange={e => setExcludeInputValue(e.target.value.toUpperCase())}
                onKeyDown={e => {
                  if (e.key === 'Enter' && excludeInputValue.trim()) {
                    e.preventDefault();
                    handleAddExcludedTicker(excludeInputValue);
                  }
                }}
                className="w-40 px-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-800 uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => handleAddExcludedTicker(excludeInputValue)}
                disabled={!excludeInputValue.trim()}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white font-bold rounded-lg transition cursor-pointer"
              >
                Excluir
              </button>
            </div>
          </div>
        )}

        {/* Rodapé de chips ativos e contagem */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <Filter size={13} className="text-blue-600 shrink-0" />
            <span>
              <strong>{sortedTrades.length.toLocaleString('pt-BR')}</strong> negócios com taxa ·{' '}
              <strong>{sortedNoRateAssets.length.toLocaleString('pt-BR')}</strong> ativos a PU
            </span>

            {includedTickers.map(tk => (
              <span
                key={`inc-${tk}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold font-mono bg-blue-100 text-blue-800 border border-blue-200 ml-1"
              >
                <span>Ativo: {tk}</span>
                <button
                  type="button"
                  onClick={() => {
                    handleRemoveIncludedTicker(tk);
                    if (includedTickers.length <= 1) setChartTarget('market');
                  }}
                  className="text-blue-600 hover:text-blue-900 cursor-pointer"
                  title={`Remover foco em ${tk}`}
                >
                  <X size={12} />
                </button>
              </span>
            ))}

            {excludedTickers.map(tk => (
              <span
                key={`exc-${tk}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold font-mono bg-rose-100 text-rose-800 border border-rose-200 ml-1"
              >
                <span>Excluído: {tk}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveExcludedTicker(tk)}
                  className="text-rose-600 hover:text-rose-900 cursor-pointer"
                  title={`Restaurar ${tk}`}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>

          {hasAnyActiveFilter && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw size={12} /> Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* ================= GRÁFICO DE EVOLUÇÃO ================= */}
      <div id="grafico-precos-section" className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs space-y-6">
        
        {/* Cabeçalho do Gráfico — Título + Controles Integrados */}
        <div className="border-b border-slate-100 pb-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="p-2 bg-blue-100 text-blue-700 rounded-xl">
                <LineChart size={20} />
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {chartTarget === 'ticker'
                  ? `${includedTickers.length === 1 ? includedTickers[0] : selectedTicker} — Histórico de negociação`
                  : 'Evolução no período'}
              </h2>
              {chartTarget === 'ticker' && (
                <button
                  type="button"
                  onClick={() => {
                    setIncludedTickers([]);
                    setChartTarget('market');
                  }}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg transition cursor-pointer"
                >
                  Voltar para o mercado
                </button>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500">
              {chartTarget === 'ticker'
                ? `${chartSummary?.assetMeta?.devedor || 'Emissor privado'}${chartSummary?.assetMeta?.indexador ? ` · ${chartSummary.assetMeta.indexador}` : ''}`
                : `Média ponderada dos ${sortedTrades.length.toLocaleString('pt-BR')} negócios filtrados${chartMetric === 'spread' && indexerFilter === 'TODOS' ? ' · Referência de spread: IPCA+' : ''}`}
            </p>
          </div>

          {/* Controles de Visualização do Gráfico */}
          <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
            {/* Visão: Mercado vs Ativo */}
            <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setIncludedTickers([]);
                  setChartTarget('market');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartTarget === 'market'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mercado
              </button>
              <button
                type="button"
                onClick={() => {
                  setChartTarget('ticker');
                  if (includedTickers.length === 0 && availableTickers.length > 0) {
                    setIncludedTickers([availableTickers[0].ticker]);
                    setSelectedTicker(availableTickers[0].ticker);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartTarget === 'ticker'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ativo
              </button>
            </div>

            {/* Média Móvel discreta com tooltip explicativo */}
            <div className="inline-flex items-center p-1 bg-slate-100 border border-slate-200 rounded-xl shadow-2xs">
              <div className="relative group inline-flex items-center gap-1 px-2">
                <span className="text-[11px] font-bold text-slate-500">MM:</span>
                <button
                  type="button"
                  aria-label="O que é Média Móvel"
                  className="text-slate-400 hover:text-blue-600 focus:outline-none cursor-help transition-colors"
                >
                  <Info size={12} />
                </button>
                <div className="hidden group-hover:block group-focus-within:block absolute left-0 bottom-full mb-2 w-60 p-2.5 bg-slate-900 text-white text-[11px] rounded-xl shadow-2xl border border-slate-700 z-50 leading-relaxed">
                  <p className="font-bold text-blue-300 mb-0.5">Média Móvel</p>
                  <p className="text-slate-200">
                    Suaviza a série calculando a média dos últimos 3 ou 5 pregões para facilitar a leitura da tendência.
                  </p>
                </div>
              </div>
              {([0, 3, 5] as const).map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setMovingAveragePeriod(p)}
                  className={`px-2 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    movingAveragePeriod === p
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p === 0 ? 'Off' : `${p}d`}
                </button>
              ))}
            </div>

            {/* Métrica */}
            <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-xl shadow-2xs">
              <button
                type="button"
                onClick={() => handleMetricChange('volume')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartMetric === 'volume' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Volume
              </button>
              <button
                type="button"
                onClick={() => handleMetricChange('price')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartMetric === 'price' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                PU médio
              </button>
              <button
                type="button"
                onClick={() => handleMetricChange('yield')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartMetric === 'yield' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Taxa
              </button>
              <button
                type="button"
                onClick={() => handleMetricChange('spread')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  chartMetric === 'spread' ? 'bg-amber-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                Spread
              </button>
            </div>
          </div>
        </div>

        {/* 4 Indicadores Enxutos da Série */}
        {chartSummary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
              <span className="text-[11px] font-bold uppercase text-slate-400 block mb-0.5">
                {chartMetric === 'spread' ? 'Último spread' : 'Último PU'}
              </span>
              <p className={`text-lg font-black font-mono ${chartMetric === 'spread' ? 'text-amber-600' : 'text-slate-900'}`}>
                {chartMetric === 'spread' 
                  ? (chartSummary.currentSpread !== null ? `${chartSummary.currentSpread > 0 ? `+${chartSummary.currentSpread.toFixed(1)}` : chartSummary.currentSpread.toFixed(1)} bps` : '-')
                  : formatPU(chartSummary.currentPrice)}
              </p>
              <div className="flex items-center gap-1 mt-0.5">
                {chartSummary.priceChangePct >= 0 ? (
                  <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-0.5">
                    <TrendingUp size={12} /> +{chartSummary.priceChangePct.toFixed(2)}%
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-rose-600 flex items-center gap-0.5">
                    <TrendingDown size={12} /> {chartSummary.priceChangePct.toFixed(2)}%
                  </span>
                )}
                <span className="text-[10px] text-slate-400">no período</span>
              </div>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
              <span className="text-[11px] font-bold uppercase text-slate-400 block mb-0.5">
                Taxa média
              </span>
              <p className="text-lg font-black text-emerald-600 font-mono">
                {formatTaxa(chartSummary.currentYield, chartSummary.assetMeta?.indexador || indexerFilter)}
              </p>
              <span className="text-[11px] text-slate-400 block mt-0.5 font-medium">
                {chartTarget === 'market' ? (indexerFilter === 'TODOS' ? 'Mercado filtrado' : indexerFilter) : (chartSummary.assetMeta?.indexador || 'Mercado secundário')}
              </span>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
              <span className="text-[11px] font-bold uppercase text-slate-400 block mb-0.5">
                Volume no período
              </span>
              <p className="text-lg font-black text-blue-600 font-mono">
                {formatMoney(chartSummary.totalVol)}
              </p>
              <span className="text-[11px] text-slate-400 block mt-0.5 font-medium">
                Em {chartSummary.daysCount} pregões
              </span>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
              <span className="text-[11px] font-bold uppercase text-slate-400 block mb-0.5">
                Negócios
              </span>
              <p className="text-lg font-black text-violet-600 font-mono">
                {chartSummary.totalTrd.toLocaleString('pt-BR')}
              </p>
              {chartTarget === 'ticker' && chartSummary.assetMeta ? (
                <Link
                  to={assetPath(chartSummary.assetMeta.ticker)}
                  className="text-[11px] font-bold text-blue-600 hover:underline flex items-center gap-1 mt-0.5"
                >
                  <Eye size={12} /> Ver ativo
                </Link>
              ) : (
                <span className="text-[10px] text-slate-400 mt-0.5 block">Total no período</span>
              )}
            </div>
          </div>
        )}

        {/* Gráfico Recharts */}
        {chartData.length > 0 ? (
          <div className="h-80 w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorYield" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorSpread" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#d97706" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#d97706" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorVolume" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#7c3aed" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis 
                  dataKey="datePretty" 
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                />
                <YAxis 
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={val => {
                    if (chartMetric === 'price') return `R$ ${val >= 1000 ? Math.round(val) : val}`;
                    if (chartMetric === 'yield') return `${val}%`;
                    if (chartMetric === 'spread') return `${val > 0 ? `+${val}` : val} bps`;
                    return `${val}M`;
                  }}
                />
                <RechartsTooltip
                  content={
                    <CustomChartTooltip
                      metric={chartMetric}
                      indexador={chartSummary?.assetMeta?.indexador || indexerFilter}
                      movingAveragePeriod={movingAveragePeriod}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey={
                    chartMetric === 'price' ? 'price' :
                    chartMetric === 'yield' ? 'yield' :
                    chartMetric === 'spread' ? 'spread' : 'volume'
                  }
                  name={
                    chartMetric === 'price' ? 'Preço (VWAP)' :
                    chartMetric === 'yield' ? 'Taxa Média' :
                    chartMetric === 'spread' ? 'Spread Over' : 'Volume Negociado'
                  }
                  stroke={
                    chartMetric === 'price' ? '#2563eb' :
                    chartMetric === 'yield' ? '#059669' :
                    chartMetric === 'spread' ? '#d97706' : '#7c3aed'
                  }
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill={`url(#${
                    chartMetric === 'price' ? 'colorPrice' :
                    chartMetric === 'yield' ? 'colorYield' :
                    chartMetric === 'spread' ? 'colorSpread' : 'colorVolume'
                  })`}
                  dot={{
                    r: chartData.length > 40 ? 1.5 : 3,
                    fill: chartMetric === 'price' ? '#2563eb' : chartMetric === 'yield' ? '#059669' : chartMetric === 'spread' ? '#d97706' : '#7c3aed'
                  }}
                  activeDot={{ r: 6 }}
                />
                {movingAveragePeriod > 0 && (
                  <Line
                    type="monotone"
                    dataKey="maValue"
                    name={`Média Móvel (${movingAveragePeriod}D)`}
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={true}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="p-8 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300">
            <p className="text-sm font-semibold text-slate-500">
              Nenhum negócio registrado para {selectedTicker} no período selecionado.
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Experimente alterar o período ou selecionar outro ativo acima.
            </p>
          </div>
        )}
      </div>

      {/* ================= TABELA UNIFICADA: COM TAXA / SEM TAXA (A PU) ================= */}
      <div id="tabela-negocios-section" className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
        
        {/* Cabeçalho com Abas + Exportação CSV única */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200 self-start">
            <button
              type="button"
              onClick={() => setActiveTableTab('com_taxa')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                activeTableTab === 'com_taxa'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Com taxa ({sortedTrades.length.toLocaleString('pt-BR')})
            </button>
            <button
              type="button"
              onClick={() => setActiveTableTab('sem_taxa')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                activeTableTab === 'sem_taxa'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sem taxa / a PU ({sortedNoRateAssets.length.toLocaleString('pt-BR')})
            </button>
          </div>

          <div className="flex items-center gap-3 self-start lg:self-auto">
            <span className="text-xs text-slate-500 font-medium">
              {activeTableTab === 'com_taxa'
                ? `Mostrando ${paginatedTrades.length} de ${sortedTrades.length.toLocaleString('pt-BR')} negócios`
                : `Mostrando ${paginatedNoRateAssets.length} de ${sortedNoRateAssets.length.toLocaleString('pt-BR')} ativos`}
            </span>
            <button
              type="button"
              onClick={activeTableTab === 'com_taxa' ? handleRequestTradesCSV : handleRequestNoRateCSV}
              disabled={activeTableTab === 'com_taxa' ? !sortedTrades.length : !sortedNoRateAssets.length}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer shadow-2xs"
              title="Exportar tabela atual (com filtros aplicados) para CSV"
            >
              <Download size={14} /> Exportar CSV
            </button>
          </div>
        </div>

        {activeTableTab === 'com_taxa' ? (
          <>
            {loading ? (
              <div className="p-16 text-center space-y-3">
                <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-sm font-bold text-slate-700">Carregando negócios da B3...</p>
              </div>
            ) : sortedTrades.length === 0 ? (
              <div className="p-16 text-center space-y-3">
                <p className="text-base font-bold text-slate-800">Nenhum negócio encontrado com esses filtros.</p>
                <p className="text-sm text-slate-500">Tente ampliar o período ou limpar os filtros ativos.</p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-2 px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold shadow hover:bg-blue-700 cursor-pointer"
                >
                  Limpar filtros
                </button>
              </div>
            ) : (
              <div ref={tradesTableRef} className="overflow-x-auto max-h-[440px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs sm:text-sm">
                  <thead className="sticky top-0 bg-slate-100 z-10 shadow-sm">
                    <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 uppercase text-[11px] font-black tracking-wider">
                      <th 
                        onClick={() => handleMainSort('ticker')}
                        className="p-4 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center gap-1.5">
                          Ativo
                          {renderSortIcon(sortField === 'ticker', sortDirection)}
                        </div>
                      </th>
                      <th className="p-4">Emissor / Setor</th>
                      <th className="p-4">Indexador</th>
                      <th className="p-4">Rating</th>
                      <th 
                        onClick={() => handleMainSort('pu')}
                        className="p-4 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          PU médio
                          {renderSortIcon(sortField === 'pu', sortDirection)}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleMainSort('taxa')}
                        className="p-4 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          Taxa média
                          {renderSortIcon(sortField === 'taxa', sortDirection)}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleMainSort('volume')}
                        className="p-4 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          Volume
                          {renderSortIcon(sortField === 'volume', sortDirection)}
                        </div>
                      </th>
                      <th 
                        onClick={() => handleMainSort('trades')}
                        className="p-4 text-center cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          Negócios
                          {renderSortIcon(sortField === 'trades', sortDirection)}
                        </div>
                      </th>
                      <th className="p-4 text-center">Liq.</th>
                      <th 
                        onClick={() => handleMainSort('data')}
                        className="p-4 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          Data
                          {renderSortIcon(sortField === 'data', sortDirection)}
                        </div>
                      </th>
                      <th className="p-4 text-center">Gráfico</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100 font-medium">
                    {paginatedTrades.map((t, idx) => (
                      <tr 
                        key={`${t.ticker}-${t.data_negocio}-${idx}`}
                        className="hover:bg-blue-50/40 transition-colors group"
                      >
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            {renderTipoBadge(t.tipo)}
                            <Link 
                              to={assetPath(t.ticker)}
                              className="font-extrabold text-blue-600 hover:text-blue-800 hover:underline font-mono"
                            >
                              {t.ticker}
                            </Link>
                          </div>
                          <span className="text-[11px] text-slate-400 font-mono block mt-0.5">
                            {t.isin}
                          </span>
                        </td>

                        <td className="p-4 max-w-xs">
                          <p className="font-bold text-slate-900 line-clamp-1 group-hover:text-blue-950">
                            {t.devedor || 'Emissor privado'}
                          </p>
                          {t.setor && (
                            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 max-w-full">
                              <span className="truncate">{t.setor}</span>
                              <SectorOriginTooltip
                                origem={(t as any).origem_setor}
                                confianca={(t as any).confianca_setor}
                                setor={t.setor}
                                variant="light"
                              />
                            </span>
                          )}
                        </td>

                        <td className="p-4">
                          <span className="font-extrabold text-slate-800 block">
                            {t.indexador || '-'}
                          </span>
                          {t.taxa_emissao && (
                            <span className="text-[11px] text-slate-400">
                              Emissão: {Number(t.taxa_emissao) > 0 ? `+${Number(t.taxa_emissao).toFixed(2)}%` : `${t.taxa_emissao}%`}
                            </span>
                          )}
                        </td>

                        <td className="p-4">
                          {t.rating && t.rating !== '-' ? (
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold ${
                              t.rating.includes('AAA') 
                                ? 'bg-purple-100 text-purple-800 border border-purple-200' 
                                : t.rating.includes('AA')
                                ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}>
                              {t.rating}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-xs">-</span>
                          )}
                        </td>

                        <td className="p-4 text-right">
                          <p className="font-black text-slate-900 font-mono">
                            {formatPU(t.preco_medio_ponderado)}
                          </p>
                          {t.preco_minimo && t.preco_maximo && t.preco_minimo !== t.preco_maximo && (
                            <span className="text-[11px] text-slate-400 font-mono block">
                              [{Number(t.preco_minimo).toFixed(0)} - {Number(t.preco_maximo).toFixed(0)}]
                            </span>
                          )}
                        </td>

                        <td className="p-4 text-right">
                          <p className="font-black text-blue-700 font-mono">
                            {formatTaxa(t.taxa_media_ponderada, t.indexador)}
                          </p>
                          {t.taxa_minima && t.taxa_maxima && t.taxa_minima !== t.taxa_maxima && (
                            <span className="text-[11px] text-slate-400 font-mono block">
                              [{Number(t.taxa_minima).toFixed(2)}% a {Number(t.taxa_maxima).toFixed(2)}%]
                            </span>
                          )}
                        </td>

                        <td className="p-4 text-right">
                          <p className="font-black text-slate-900 font-mono">
                            {formatMoney(t.volume_financeiro)}
                          </p>
                          <span className="text-[11px] text-slate-400 font-mono block">
                            {Number(t.quantidade_negociada).toLocaleString('pt-BR')} títulos
                          </span>
                        </td>

                        <td className="p-4 text-center">
                          <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg text-xs font-black bg-slate-100 text-slate-800 font-mono">
                            {t.qtd_negocios}
                          </span>
                        </td>

                        <td className="p-4 text-center">
                          <span className="text-xs font-mono font-bold text-slate-600">
                            {t.prazo_medio_liquidacao_du !== undefined && t.prazo_medio_liquidacao_du !== '' 
                              ? `D+${Number(t.prazo_medio_liquidacao_du).toFixed(0)}` 
                              : 'D+0'}
                          </span>
                        </td>

                        <td className="p-4 text-right text-xs text-slate-600 font-mono">
                          {formatDateBR(t.data_negocio)}
                        </td>

                        <td className="p-4 text-center">
                          <button
                            type="button"
                            onClick={() => handleFocusTickerChart(t.ticker)}
                            title={`Ver gráfico de ${t.ticker}`}
                            className="p-1.5 bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 rounded-lg transition-all inline-flex items-center justify-center cursor-pointer"
                          >
                            <LineChart size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!loading && sortedTrades.length > 0 && (
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">Itens por página:</span>
                  <select
                    value={pageSize}
                    onChange={e => setPageSize(Number(e.target.value))}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700"
                  >
                    <option value={5}>5</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">
                    Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong>
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Página anterior de negócios"
                      onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
                      disabled={currentPage === 1}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="Próxima página de negócios"
                      onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
                      disabled={currentPage === totalPages}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            {/* Barra explicativa + 3 totais em linha */}
            <div className="px-5 pt-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <p className="text-slate-600">
                Ativos registrados na B3 apenas por preço unitário (PU), sem taxa informada no boletim.
              </p>
              <div className="flex flex-wrap items-center gap-4 font-mono shrink-0">
                <span className="text-slate-600">
                  Ativos: <strong className="text-slate-900">{noRateFilteredSummary.totalAtivos.toLocaleString('pt-BR')}</strong>
                </span>
                <span className="text-slate-600">
                  Volume 2026: <strong className="text-slate-900">{formatMoney(noRateFilteredSummary.totalVolume)}</strong>
                </span>
                <span className="text-slate-600">
                  Negócios: <strong className="text-blue-600">{noRateFilteredSummary.totalTrades.toLocaleString('pt-BR')}</strong>
                </span>
              </div>
            </div>

            {/* Tabela de Papéis a PU */}
            <div ref={noRateTableRef} className="overflow-x-auto max-h-[440px] overflow-y-auto border-t border-slate-100">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-100 z-10 shadow-sm">
                  <tr className="bg-slate-100 text-slate-700 uppercase text-[11px] font-black border-b border-slate-200">
                    <th 
                      className="p-3.5 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('ticker')}
                    >
                      <div className="flex items-center gap-1.5">
                        Ativo / Tipo
                        {renderSortIcon(noRateSortField === 'ticker' || noRateSortField === 'tipo', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('devedor')}
                    >
                      <div className="flex items-center gap-1.5">
                        Emissor / Setor
                        {renderSortIcon(noRateSortField === 'devedor' || noRateSortField === 'setor', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('indexador')}
                    >
                      <div className="flex items-center gap-1.5">
                        Indexador / Emissão
                        {renderSortIcon(noRateSortField === 'indexador' || noRateSortField === 'taxa_emissao', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('rating')}
                    >
                      <div className="flex items-center gap-1.5">
                        Rating
                        {renderSortIcon(noRateSortField === 'rating', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('duration', true)}
                      title="Clique em Duration ou Venc. para ordenar por prazo ou data de vencimento"
                    >
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleNoRateSort('duration');
                          }}
                          className={`uppercase font-black tracking-wider hover:text-blue-700 cursor-pointer ${
                            noRateSortField === 'duration' ? 'text-blue-700 underline underline-offset-2' : ''
                          }`}
                        >
                          Duration
                        </button>
                        <span className="text-slate-400">/</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleNoRateSort('vencimento');
                          }}
                          className={`uppercase font-black tracking-wider hover:text-blue-700 cursor-pointer ${
                            noRateSortField === 'vencimento' ? 'text-blue-700 underline underline-offset-2' : ''
                          }`}
                        >
                          Venc.
                        </button>
                        {renderSortIcon(noRateSortField === 'duration' || noRateSortField === 'vencimento', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('pu')}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        Último PU
                        {renderSortIcon(noRateSortField === 'pu', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('volume')}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        Volume 2026
                        {renderSortIcon(noRateSortField === 'volume', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 text-center cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('trades')}
                    >
                      <div className="flex items-center justify-center gap-1.5">
                        Negócios
                        {renderSortIcon(noRateSortField === 'trades', noRateSortDirection)}
                      </div>
                    </th>

                    <th 
                      className="p-3.5 text-right cursor-pointer hover:bg-slate-200/70 transition-colors select-none"
                      onClick={() => handleNoRateSort('pregao')}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        Último pregão
                        {renderSortIcon(noRateSortField === 'pregao', noRateSortDirection)}
                      </div>
                    </th>

                    <th className="p-3.5 text-center">Ativo</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 bg-white font-medium">
                  {paginatedNoRateAssets.map((item, idx) => (
                    <tr key={`${item.ticker}-${idx}`} className="hover:bg-amber-50/30 transition-colors group">
                      <td className="p-3.5">
                        <div className="flex items-center gap-2">
                          {renderTipoBadge(item.tipo)}
                          <Link 
                            to={assetPath(item.ticker)}
                            className="font-extrabold text-blue-600 hover:text-blue-800 hover:underline font-mono"
                          >
                            {item.ticker}
                          </Link>
                        </div>
                        {item.incentivada === 'Sim' && (
                          <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded mt-0.5 inline-block">
                            Incentivada 12.431
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 max-w-xs">
                        <p className="font-bold text-slate-900 line-clamp-1 group-hover:text-blue-950">
                          {item.devedor || 'Emissor privado'}
                        </p>
                        {item.setor && (
                          <span className="text-[11px] text-slate-400 inline-flex items-center gap-1 max-w-full">
                            <span className="truncate">{item.setor}</span>
                            <SectorOriginTooltip
                              origem={(item as any).origem_setor}
                              confianca={(item as any).confianca_setor}
                              setor={item.setor}
                              variant="light"
                            />
                          </span>
                        )}
                      </td>

                      <td className="p-3.5">
                        <span className="font-extrabold text-slate-800 block">
                          {item.indexador || '-'}
                        </span>
                        {item.taxa_emissao !== undefined && item.taxa_emissao !== null && item.taxa_emissao !== '' && (
                          <span className="text-[11px] text-slate-400">
                            Emissão: {Number(item.taxa_emissao) > 0 ? `+${Number(item.taxa_emissao).toFixed(2)}%` : `${item.taxa_emissao}%`}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5">
                        {item.rating && item.rating !== '-' && item.rating !== 'nan' ? (
                          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-extrabold ${
                            item.rating.includes('AAA') 
                              ? 'bg-purple-100 text-purple-800 border border-purple-200' 
                              : item.rating.includes('AA')
                              ? 'bg-blue-100 text-blue-800 border border-blue-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {item.rating}
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">-</span>
                        )}
                      </td>

                      <td className="p-3.5">
                        <span className="font-mono text-slate-800 font-bold block">
                          {item.duration ? `${Number(item.duration).toFixed(1)}a` : '-'}
                        </span>
                        {item.vencimento && (
                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatDateBR(item.vencimento)}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-right">
                        <p className="font-black text-slate-900 font-mono">
                          {formatPU(item.ultimo_pu || item.vwap_medio)}
                        </p>
                      </td>

                      <td className="p-3.5 text-right">
                        <p className="font-black text-slate-900 font-mono">
                          {formatMoney(item.total_volume)}
                        </p>
                        {item.total_qtd && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            {Number(item.total_qtd).toLocaleString('pt-BR')} títulos
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-center">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-lg text-xs font-black bg-amber-50 text-amber-900 font-mono border border-amber-200">
                          {item.total_trades}
                        </span>
                        {item.pregoes_ativos && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">
                            {item.pregoes_ativos} pregões
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-right text-xs text-slate-600 font-mono">
                        {formatDateBR(item.ultimo_pregao)}
                      </td>

                      <td className="p-3.5 text-center">
                        <Link
                          to={assetPath(item.ticker)}
                          title={`Ver página de ${item.ticker}`}
                          className="p-1.5 bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 rounded-lg transition-all inline-flex items-center justify-center"
                        >
                          <Eye size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}

                  {paginatedNoRateAssets.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-10 text-center text-slate-500 font-medium">
                        Nenhum papel sem taxa encontrado com os filtros aplicados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {sortedNoRateAssets.length > 0 && (
              <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">Itens por página:</span>
                  <select
                    value={noRatePageSize}
                    onChange={e => {
                      setNoRatePageSize(Number(e.target.value));
                      setNoRatePage(1);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 font-bold text-slate-700"
                  >
                    <option value={5}>5</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">
                    Página <strong>{noRatePage}</strong> de <strong>{noRateTotalPages}</strong>
                  </span>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Página anterior de papéis a PU"
                      onClick={() => setNoRatePage(p => Math.max(p - 1, 1))}
                      disabled={noRatePage === 1}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <button
                      type="button"
                      aria-label="Próxima página de papéis a PU"
                      onClick={() => setNoRatePage(p => Math.min(p + 1, noRateTotalPages))}
                      disabled={noRatePage === noRateTotalPages}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <CsvLoginModal
        isOpen={pendingCsvModal !== null}
        onClose={() => setPendingCsvModal(null)}
        onSuccessDownload={() => {
          if (pendingCsvModal === 'trades') exportFilteredCSV();
          else if (pendingCsvModal === 'no_rate') exportNoRateCSV();
        }}
        featureOrigin={pendingCsvModal === 'no_rate' ? 'negocios_no_rate_csv' : 'negocios_csv'}
        title="Exportar Negócios B3 em .CSV"
        subtitle={
          pendingCsvModal === 'no_rate'
            ? `Faça login gratuito com o Google para baixar os ${sortedNoRateAssets.length.toLocaleString('pt-BR')} ativos negociados a PU em .CSV automaticamente.`
            : `Faça login gratuito com o Google para baixar os ${sortedTrades.length.toLocaleString('pt-BR')} negócios filtrados da B3 em .CSV automaticamente.`
        }
      />

    </div>
  );
};

export default Trades;
