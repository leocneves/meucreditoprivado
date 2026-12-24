import React, { useEffect, useState, useMemo } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { fetchCSV, NtnbRecord, DiFuturoRecord, EttjRecord } from '../utils/csv';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from 'recharts';
import {
  TrendingUp,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  CheckSquare,
  Square
} from 'lucide-react';

type CurveTab = 'ntnb' | 'di' | 'ettj';

const COLORS = [
  '#2563eb',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#06b6d4',
  '#ec4899',
  '#64748b',
  '#84cc16',
  '#f97316',
  '#14b8a6',
  '#6366f1',
  '#d946ef',
  '#0ea5e9'
];

const MES_PT: Record<string, string> = {
  F: 'Jan',
  G: 'Fev',
  H: 'Mar',
  J: 'Abr',
  K: 'Mai',
  M: 'Jun',
  N: 'Jul',
  Q: 'Ago',
  U: 'Set',
  V: 'Out',
  X: 'Nov',
  Z: 'Dez'
};

const formatDatePretty = (dStr: string) => {
  if (!dStr) return '-';
  const parts = dStr.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return dStr;
};

const formatDateShort = (dStr: string) => {
  if (!dStr) return '-';
  const parts = dStr.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0].slice(2)}`;
  return dStr;
};

const formatVolumeCompact = (v: number | null) => {
  if (v === null || isNaN(v) || v <= 0) return '-';
  if (v >= 1e9) return `R$ ${(v / 1e9).toFixed(2).replace('.', ',')} Bi`;
  if (v >= 1e6) return `R$ ${(v / 1e6).toFixed(1).replace('.', ',')} Mi`;
  if (v >= 1e3) return `R$ ${(v / 1e3).toFixed(0)} mil`;
  return `R$ ${v.toFixed(0)}`;
};

const parseNum = (val: unknown): number | null => {
  if (val === undefined || val === null || val === '') return null;
  const n = parseFloat(String(val).replace(',', '.'));
  return isNaN(n) ? null : n;
};

const formatContractSub = (ticker: string, mesCode: string, year: number) => {
  const m = MES_PT[mesCode] || mesCode;
  return `${ticker} · ${m}/${String(year).slice(-2)}`;
};

const NtnbDashboard: React.FC = () => {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = useMemo<CurveTab>(() => {
    const q = searchParams.get('tab');
    if (q === 'di' || q === 'ettj' || q === 'ntnb') return q;
    if (location.pathname.startsWith('/curva-di')) return 'di';
    return 'ntnb';
  }, [searchParams, location.pathname]);

  const [activeTab, setActiveTab] = useState<CurveTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const handleSelectTab = (tab: CurveTab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  // ==================== DATA LOADING ====================
  const [ntnbData, setNtnbData] = useState<NtnbRecord[]>([]);
  const [diData, setDiData] = useState<DiFuturoRecord[]>([]);
  const [ettjData, setEttjData] = useState<EttjRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      const [ntnbRes, diRes, ettjRes] = await Promise.all([
        fetchCSV<NtnbRecord>('/data/ntnb_history.csv').catch(() => []),
        fetchCSV<DiFuturoRecord>('/data/di_futuro_history.csv').catch(() => []),
        fetchCSV<EttjRecord>('/data/ettj_history.csv').catch(() => [])
      ]);
      if (!active) return;
      setNtnbData(ntnbRes || []);
      setDiData(diRes || []);
      setEttjData(ettjRes || []);
      setLoading(false);
    };
    loadAll();
    return () => {
      active = false;
    };
  }, []);

  // ==================== TAB 1: NTN-B ====================
  const [selectedVertices, setSelectedVertices] = useState<number[]>([2027, 2029, 2035, 2045, 2055]);
  const [timeRange, setTimeRange] = useState<'30' | '90' | '180' | 'ALL'>('180');
  const [metricMode, setMetricMode] = useState<'yield' | 'pu'>('yield');

  const allVertices = useMemo(() => {
    const setV = new Set<number>();
    ntnbData.forEach(d => {
      const yr = parseInt(d.vertice_ano, 10);
      if (!isNaN(yr)) setV.add(yr);
    });
    return Array.from(setV).sort((a, b) => a - b);
  }, [ntnbData]);

  const allNtnbDates = useMemo(() => {
    const setD = new Set<string>();
    ntnbData.forEach(d => {
      if (d.date) setD.add(d.date);
    });
    return Array.from(setD).sort();
  }, [ntnbData]);

  const latestNtnbDate = allNtnbDates[allNtnbDates.length - 1] || '';
  const ntnb30dAgo = allNtnbDates[Math.max(0, allNtnbDates.length - 22)] || '';
  const ntnb90dAgo = allNtnbDates[Math.max(0, allNtnbDates.length - 65)] || '';

  const filteredNtnbDates = useMemo(() => {
    if (timeRange === '30') return allNtnbDates.slice(-22);
    if (timeRange === '90') return allNtnbDates.slice(-65);
    if (timeRange === '180') return allNtnbDates.slice(-130);
    return allNtnbDates;
  }, [allNtnbDates, timeRange]);

  const ntnbTimeSeriesData = useMemo(() => {
    const dateMap: Record<string, any> = {};
    filteredNtnbDates.forEach(dt => {
      dateMap[dt] = { date: dt, datePretty: formatDateShort(dt) };
    });
    ntnbData.forEach(d => {
      if (dateMap[d.date]) {
        const yr = parseInt(d.vertice_ano, 10);
        if (selectedVertices.includes(yr)) {
          const val = parseNum(metricMode === 'yield' ? d.taxa_indicativa : d.pu);
          if (val !== null) dateMap[d.date][`NTNB_${yr}`] = val;
        }
      }
    });
    return Object.values(dateMap);
  }, [ntnbData, filteredNtnbDates, selectedVertices, metricMode]);

  const ntnbCurveData = useMemo(() => {
    const mapV: Record<number, any> = {};
    allVertices.forEach(v => {
      mapV[v] = { vertice: `${v}`, ano: v, taxaAtual: null, taxa30d: null, taxa90d: null };
    });
    ntnbData.forEach(d => {
      const yr = parseInt(d.vertice_ano, 10);
      const taxa = parseNum(d.taxa_indicativa);
      if (taxa === null || !mapV[yr]) return;
      if (d.date === latestNtnbDate) mapV[yr].taxaAtual = taxa;
      else if (d.date === ntnb30dAgo) mapV[yr].taxa30d = taxa;
      else if (d.date === ntnb90dAgo) mapV[yr].taxa90d = taxa;
    });
    return Object.values(mapV).sort((a: any, b: any) => a.ano - b.ano);
  }, [ntnbData, allVertices, latestNtnbDate, ntnb30dAgo, ntnb90dAgo]);

  const ntnbTableData = useMemo(() => {
    const mapS: Record<number, any> = {};
    allVertices.forEach(yr => {
      mapS[yr] = {
        ano: yr,
        titulo: `NTN-B ${yr}`,
        vencimento: '',
        taxaAtual: null,
        taxaCompra: null,
        taxaVenda: null,
        pu: null,
        minTaxa: Infinity,
        maxTaxa: -Infinity,
        taxa30d: null,
        var1mBps: null
      };
    });
    ntnbData.forEach(d => {
      const yr = parseInt(d.vertice_ano, 10);
      const taxa = parseNum(d.taxa_indicativa);
      if (isNaN(yr) || !mapS[yr]) return;
      if (taxa !== null) {
        if (taxa < mapS[yr].minTaxa) mapS[yr].minTaxa = taxa;
        if (taxa > mapS[yr].maxTaxa) mapS[yr].maxTaxa = taxa;
      }
      if (d.date === latestNtnbDate) {
        mapS[yr].vencimento = d.vencimento_iso || d.data_vencimento;
        mapS[yr].taxaAtual = taxa;
        mapS[yr].taxaCompra = parseNum(d.taxa_compra);
        mapS[yr].taxaVenda = parseNum(d.taxa_venda);
        mapS[yr].pu = parseNum(d.pu);
      }
      if (d.date === ntnb30dAgo && taxa !== null) mapS[yr].taxa30d = taxa;
    });
    return Object.values(mapS).map((row: any) => {
      if (row.taxaAtual !== null && row.taxa30d !== null) {
        row.var1mBps = (row.taxaAtual - row.taxa30d) * 100;
      }
      return row;
    });
  }, [ntnbData, allVertices, latestNtnbDate, ntnb30dAgo]);

  const kpiCurta = ntnbTableData.find(t => t.ano === 2029) || ntnbTableData.find(t => t.ano === 2028);
  const kpiMedia = ntnbTableData.find(t => t.ano === 2035);
  const kpiLonga = ntnbTableData.find(t => t.ano === 2045);
  const kpiUltra = ntnbTableData.find(t => t.ano === 2055) || ntnbTableData.find(t => t.ano === 2060);
  const slopeBps =
    kpiLonga?.taxaAtual && kpiCurta?.taxaAtual
      ? Math.round((kpiLonga.taxaAtual - kpiCurta.taxaAtual) * 100)
      : null;

  const toggleVertice = (yr: number) => {
    if (selectedVertices.includes(yr)) {
      if (selectedVertices.length > 1) setSelectedVertices(selectedVertices.filter(v => v !== yr));
    } else {
      setSelectedVertices([...selectedVertices, yr].sort((a, b) => a - b));
    }
  };

  // ==================== TAB 2: DI FUTURO (B3) ====================
  const [diScope, setDiScope] = useState<'jan' | 'all'>('jan');
  const [diTimeRange, setDiTimeRange] = useState<'30' | '90' | '180' | 'ALL'>('180');
  const [diMetricMode, setDiMetricMode] = useState<'yield' | 'pu'>('yield');
  const [selectedDiTickers, setSelectedDiTickers] = useState<string[]>([]);

  const allDiDates = useMemo(() => {
    const setD = new Set<string>();
    diData.forEach(d => {
      if (d.date) setD.add(d.date);
    });
    return Array.from(setD).sort();
  }, [diData]);

  const latestDiDate = allDiDates[allDiDates.length - 1] || '';
  const diPrevDate = allDiDates[Math.max(0, allDiDates.length - 2)] || '';
  const di30dAgo = allDiDates[Math.max(0, allDiDates.length - 22)] || '';
  const di90dAgo = allDiDates[Math.max(0, allDiDates.length - 65)] || '';

  // Contratos disponíveis no último pregão
  const latestDiContracts = useMemo(() => {
    return diData
      .filter(d => d.date === latestDiDate)
      .map(d => ({
        ticker: d.ticker,
        vencimento: d.data_vencimento,
        ano: parseInt(d.vertice_ano, 10),
        mes: d.mes_codigo,
        du: parseInt(d.dias_uteis, 10) || 0,
        taxaAjuste: parseNum(d.taxa_ajuste)
      }))
      .filter(c => c.taxaAjuste !== null && c.du > 0)
      .sort((a, b) => a.du - b.du);
  }, [diData, latestDiDate]);

  const janTickers = useMemo(
    () => latestDiContracts.filter(c => c.mes === 'F').map(c => c.ticker),
    [latestDiContracts]
  );

  const defaultDiTickers = useMemo(() => {
    if (janTickers.length === 0) return [];
    const targetBuckets = [
      [150, 380],
      [381, 650],
      [651, 950],
      [951, 1450],
      [1451, 2100]
    ];
    const picked: string[] = [];
    const janObjs = latestDiContracts.filter(c => c.mes === 'F');
    targetBuckets.forEach(([minDu, maxDu]) => {
      const match = janObjs.find(c => c.du >= minDu && c.du <= maxDu && !picked.includes(c.ticker));
      if (match) picked.push(match.ticker);
    });
    if (picked.length < 4) {
      janTickers.slice(0, 5).forEach(t => {
        if (!picked.includes(t)) picked.push(t);
      });
    }
    return picked;
  }, [latestDiContracts, janTickers]);

  useEffect(() => {
    if (selectedDiTickers.length === 0 && defaultDiTickers.length > 0) {
      setSelectedDiTickers(defaultDiTickers);
    }
  }, [defaultDiTickers, selectedDiTickers.length]);

  const diTableData = useMemo(() => {
    const mapC: Record<string, any> = {};
    latestDiContracts.forEach(c => {
      mapC[c.ticker] = {
        ticker: c.ticker,
        vencimento: c.vencimento,
        ano: c.ano,
        mes: c.mes,
        du: c.du,
        taxaAtual: c.taxaAjuste,
        puAtual: null,
        taxaFech: null,
        negocios: null,
        contratos: null,
        volume: null,
        taxaPrev: null,
        taxa30d: null,
        taxa90d: null,
        var1dBps: null,
        var30dBps: null
      };
    });

    diData.forEach(d => {
      const row = mapC[d.ticker];
      if (!row) return;
      const tx = parseNum(d.taxa_ajuste);
      if (d.date === latestDiDate) {
        row.puAtual = parseNum(d.pu_ajuste);
        row.taxaFech = parseNum(d.taxa_fechamento);
        row.negocios = parseNum(d.negocios);
        row.contratos = parseNum(d.contratos);
        row.volume = parseNum(d.volume_financeiro);
      }
      if (d.date === diPrevDate && tx !== null) row.taxaPrev = tx;
      if (d.date === di30dAgo && tx !== null) row.taxa30d = tx;
      if (d.date === di90dAgo && tx !== null) row.taxa90d = tx;
    });

    return Object.values(mapC)
      .map((r: any) => {
        if (r.taxaAtual !== null && r.taxaPrev !== null && latestDiDate !== diPrevDate) {
          r.var1dBps = (r.taxaAtual - r.taxaPrev) * 100;
        }
        if (r.taxaAtual !== null && r.taxa30d !== null && latestDiDate !== di30dAgo) {
          r.var30dBps = (r.taxaAtual - r.taxa30d) * 100;
        }
        return r;
      })
      .sort((a: any, b: any) => a.du - b.du);
  }, [diData, latestDiContracts, latestDiDate, diPrevDate, di30dAgo, di90dAgo]);

  const diVisibleRows = useMemo(
    () => (diScope === 'jan' ? diTableData.filter((r: any) => r.mes === 'F') : diTableData),
    [diTableData, diScope]
  );

  const diCurveData = useMemo(
    () =>
      diVisibleRows.map((r: any) => ({
        label: r.mes === 'F' ? `Jan/${String(r.ano).slice(-2)}` : r.ticker.replace('DI1', ''),
        ticker: r.ticker,
        vencimento: r.vencimento,
        du: r.du,
        taxaAtual: r.taxaAtual,
        taxa30d: r.taxa30d,
        taxa90d: r.taxa90d,
        var1dBps: r.var1dBps
      })),
    [diVisibleRows]
  );

  const filteredDiDates = useMemo(() => {
    if (diTimeRange === '30') return allDiDates.slice(-22);
    if (diTimeRange === '90') return allDiDates.slice(-65);
    if (diTimeRange === '180') return allDiDates.slice(-130);
    return allDiDates;
  }, [allDiDates, diTimeRange]);

  const diTimeSeriesData = useMemo(() => {
    const dateMap: Record<string, any> = {};
    filteredDiDates.forEach(dt => {
      dateMap[dt] = { date: dt, datePretty: formatDateShort(dt) };
    });
    diData.forEach(d => {
      if (dateMap[d.date] && selectedDiTickers.includes(d.ticker)) {
        const val = parseNum(diMetricMode === 'yield' ? d.taxa_ajuste : d.pu_ajuste);
        if (val !== null) dateMap[d.date][d.ticker] = val;
      }
    });
    return Object.values(dateMap);
  }, [diData, filteredDiDates, selectedDiTickers, diMetricMode]);

  const diKpis = useMemo(() => {
    const janRows = diTableData.filter((r: any) => r.mes === 'F');
    const findBucket = (minDu: number, maxDu: number, exclude: string[]) =>
      janRows.find((r: any) => r.du >= minDu && r.du <= maxDu && !exclude.includes(r.ticker));

    const used: string[] = [];
    const k1 = findBucket(150, 380, used) || janRows[0];
    if (k1) used.push(k1.ticker);
    const k2 = findBucket(381, 650, used) || janRows[1];
    if (k2) used.push(k2.ticker);
    const k3 = findBucket(651, 1150, used) || janRows[2];
    if (k3) used.push(k3.ticker);
    const k4 = findBucket(1151, 1900, used) || janRows[3];

    const slopeDi =
      k4?.taxaAtual !== null && k4?.taxaAtual !== undefined && k2?.taxaAtual !== null && k2?.taxaAtual !== undefined
        ? Math.round((k4.taxaAtual - k2.taxaAtual) * 100)
        : null;

    return { k1, k2, k3, k4, slopeDi };
  }, [diTableData]);

  const toggleDiTicker = (tk: string) => {
    if (selectedDiTickers.includes(tk)) {
      if (selectedDiTickers.length > 1) setSelectedDiTickers(selectedDiTickers.filter(t => t !== tk));
    } else {
      setSelectedDiTickers([...selectedDiTickers, tk]);
    }
  };

  // ==================== TAB 3: INFLAÇÃO IMPLÍCITA (ETTJ) ====================
  const [ettjChartMode, setEttjChartMode] = useState<'implicita' | 'comp'>('implicita');
  const [ettjTimeRange, setEttjTimeRange] = useState<'30' | '90' | '180' | 'ALL'>('180');
  const [selectedEttjVertices, setSelectedEttjVertices] = useState<number[]>([252, 504, 756, 1260, 2268]);

  const allEttjDates = useMemo(() => {
    const setD = new Set<string>();
    ettjData.forEach(d => {
      if (d.date) setD.add(d.date);
    });
    return Array.from(setD).sort();
  }, [ettjData]);

  const latestEttjDate = allEttjDates[allEttjDates.length - 1] || '';
  const ettj30dAgo = allEttjDates[Math.max(0, allEttjDates.length - 22)] || '';
  const ettj90dAgo = allEttjDates[Math.max(0, allEttjDates.length - 65)] || '';

  const allEttjVertices = useMemo(() => {
    const setV = new Set<number>();
    ettjData.forEach(d => {
      const du = parseInt(d.vertice_dias, 10);
      if (!isNaN(du)) setV.add(du);
    });
    return Array.from(setV).sort((a, b) => a - b);
  }, [ettjData]);

  const ettjTableData = useMemo(() => {
    const mapV: Record<number, any> = {};
    allEttjVertices.forEach(du => {
      mapV[du] = {
        du,
        anos: +(du / 252).toFixed(1),
        label: `${(du / 252).toFixed(du % 252 === 0 ? 0 : 1).replace('.', ',')}A`,
        prefAtual: null,
        ipcaAtual: null,
        implAtual: null,
        impl30d: null,
        impl90d: null,
        var30dBps: null
      };
    });
    ettjData.forEach(d => {
      const du = parseInt(d.vertice_dias, 10);
      const row = mapV[du];
      if (!row) return;
      const pref = parseNum(d.taxa_ettj_pref);
      const ipca = parseNum(d.taxa_ettj_ipca);
      const impl = parseNum(d.inflacao_implicita);
      if (d.date === latestEttjDate) {
        row.prefAtual = pref;
        row.ipcaAtual = ipca;
        row.implAtual = impl;
      } else if (d.date === ettj30dAgo) {
        row.impl30d = impl;
      } else if (d.date === ettj90dAgo) {
        row.impl90d = impl;
      }
    });
    return Object.values(mapV)
      .map((r: any) => {
        if (r.implAtual !== null && r.impl30d !== null) {
          r.var30dBps = (r.implAtual - r.impl30d) * 100;
        }
        return r;
      })
      .sort((a: any, b: any) => a.du - b.du);
  }, [ettjData, allEttjVertices, latestEttjDate, ettj30dAgo, ettj90dAgo]);

  const filteredEttjDates = useMemo(() => {
    if (ettjTimeRange === '30') return allEttjDates.slice(-22);
    if (ettjTimeRange === '90') return allEttjDates.slice(-65);
    if (ettjTimeRange === '180') return allEttjDates.slice(-130);
    return allEttjDates;
  }, [allEttjDates, ettjTimeRange]);

  const ettjTimeSeriesData = useMemo(() => {
    const dateMap: Record<string, any> = {};
    filteredEttjDates.forEach(dt => {
      dateMap[dt] = { date: dt, datePretty: formatDateShort(dt) };
    });
    ettjData.forEach(d => {
      const du = parseInt(d.vertice_dias, 10);
      if (dateMap[d.date] && selectedEttjVertices.includes(du)) {
        const impl = parseNum(d.inflacao_implicita);
        if (impl !== null) dateMap[d.date][`DU_${du}`] = impl;
      }
    });
    return Object.values(dateMap);
  }, [ettjData, filteredEttjDates, selectedEttjVertices]);

  const ettj1A = ettjTableData.find((r: any) => r.du === 252);
  const ettj2A = ettjTableData.find((r: any) => r.du === 504);
  const ettj3A = ettjTableData.find((r: any) => r.du === 756);
  const ettj5A = ettjTableData.find((r: any) => r.du === 1260);

  const activeRefDate =
    activeTab === 'di'
      ? latestDiDate || latestNtnbDate
      : activeTab === 'ettj'
      ? latestEttjDate || latestNtnbDate
      : latestNtnbDate;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* HEADER */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Curvas de Juros
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Fechamento oficial ANBIMA e B3 · Ref.:{' '}
              <strong className="text-slate-700">{formatDatePretty(activeRefDate)}</strong>
            </p>
          </div>

          <Link
            to="/charts/"
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition inline-flex items-center gap-1.5 self-start md:self-auto shrink-0"
          >
            <span>Spreads de Crédito</span>
            <ArrowUpRight size={14} />
          </Link>
        </div>

        {/* ABAS */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
          {(
            [
              { id: 'ntnb', label: 'NTN-B (Juro Real)' },
              { id: 'di', label: 'DI Futuro (B3)' },
              { id: 'ettj', label: 'Inflação Implícita (ETTJ)' }
            ] as const
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ==================== CONTEÚDO ABA 1: NTN-B ==================== */}
      {activeTab === 'ntnb' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                NTN-B Curta ({kpiCurta?.ano || 2029})
              </span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {kpiCurta?.taxaAtual != null ? `${kpiCurta.taxaAtual.toFixed(2)}%` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-semibold">IPCA +</span>
              </div>
              {kpiCurta?.var1mBps != null && (
                <span className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${kpiCurta.var1mBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {kpiCurta.var1mBps >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {kpiCurta.var1mBps >= 0 ? `+${kpiCurta.var1mBps.toFixed(0)}` : kpiCurta.var1mBps.toFixed(0)} bps (30d)
                </span>
              )}
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">NTN-B 2035</span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {kpiMedia?.taxaAtual != null ? `${kpiMedia.taxaAtual.toFixed(2)}%` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-semibold">IPCA +</span>
              </div>
              {kpiMedia?.var1mBps != null && (
                <span className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${kpiMedia.var1mBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {kpiMedia.var1mBps >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {kpiMedia.var1mBps >= 0 ? `+${kpiMedia.var1mBps.toFixed(0)}` : kpiMedia.var1mBps.toFixed(0)} bps (30d)
                </span>
              )}
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">NTN-B 2045</span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {kpiLonga?.taxaAtual != null ? `${kpiLonga.taxaAtual.toFixed(2)}%` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-semibold">IPCA +</span>
              </div>
              {kpiLonga?.var1mBps != null && (
                <span className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${kpiLonga.var1mBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {kpiLonga.var1mBps >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {kpiLonga.var1mBps >= 0 ? `+${kpiLonga.var1mBps.toFixed(0)}` : kpiLonga.var1mBps.toFixed(0)} bps (30d)
                </span>
              )}
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                NTN-B {kpiUltra?.ano || 2055}
              </span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {kpiUltra?.taxaAtual != null ? `${kpiUltra.taxaAtual.toFixed(2)}%` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-semibold">IPCA +</span>
              </div>
              {kpiUltra?.var1mBps != null && (
                <span className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${kpiUltra.var1mBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                  {kpiUltra.var1mBps >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                  {kpiUltra.var1mBps >= 0 ? `+${kpiUltra.var1mBps.toFixed(0)}` : kpiUltra.var1mBps.toFixed(0)} bps (30d)
                </span>
              )}
            </div>

            <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 shadow-xs col-span-2 md:col-span-1">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                Inclinação (2045 − {kpiCurta?.ano || 2029})
              </span>
              <div className="flex items-baseline gap-1 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {slopeBps !== null ? `${slopeBps > 0 ? '+' : ''}${slopeBps}` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-bold">bps</span>
              </div>
              <span className="text-xs text-slate-500 mt-1 block">Spread longo vs curto</span>
            </div>
          </div>

          {/* GRÁFICO 1 NTN-B */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <Layers size={20} className="text-blue-600" />
                  Estrutura a Termo — NTN-B (IPCA+)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Fechamento atual versus 30 e 90 dias atrás.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                  {formatDatePretty(latestNtnbDate)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                  30D
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                  90D
                </span>
              </div>
            </div>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={ntnbCurveData} margin={{ top: 15, right: 24, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="vertice" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    domain={['auto', 'auto']}
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={v => `${Number(v).toFixed(2)}%`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const item = payload[0].payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                            <p className="font-bold border-b border-slate-700 pb-1">NTN-B {item.vertice}</p>
                            {item.taxaAtual !== null && <p className="text-blue-300 font-bold">Atual: {item.taxaAtual.toFixed(4)}% a.a.</p>}
                            {item.taxa30d !== null && <p className="text-emerald-300">30D: {item.taxa30d.toFixed(4)}% a.a.</p>}
                            {item.taxa90d !== null && <p className="text-amber-300">90D: {item.taxa90d.toFixed(4)}% a.a.</p>}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Line type="monotone" dataKey="taxaAtual" stroke="#2563eb" strokeWidth={2.8} dot={{ r: 3.5, fill: '#2563eb' }} />
                  <Line type="monotone" dataKey="taxa30d" stroke="#10b981" strokeWidth={1.8} strokeDasharray="4 4" dot={{ r: 2.5, fill: '#10b981' }} />
                  <Line type="monotone" dataKey="taxa90d" stroke="#f59e0b" strokeWidth={1.8} strokeDasharray="2 2" dot={{ r: 2.5, fill: '#f59e0b' }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* GRÁFICO 2 NTN-B */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <TrendingUp size={20} className="text-blue-600" />
                Evolução Histórica por Vencimento
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="p-1 bg-slate-100 rounded-xl flex items-center gap-1 text-xs font-bold">
                  {(['30', '90', '180', 'ALL'] as const).map(rng => (
                    <button
                      key={rng}
                      onClick={() => setTimeRange(rng)}
                      className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                        timeRange === rng ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {rng === 'ALL' ? 'Tudo' : `${rng}D`}
                    </button>
                  ))}
                </div>
                <div className="p-1 bg-slate-100 rounded-xl flex items-center text-xs font-bold">
                  <button
                    onClick={() => setMetricMode('yield')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      metricMode === 'yield' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Taxas (%)
                  </button>
                  <button
                    onClick={() => setMetricMode('pu')}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      metricMode === 'pu' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    PU
                  </button>
                </div>
                <button
                  onClick={() => setSelectedVertices([2027, 2029, 2035, 2045, 2055])}
                  className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 cursor-pointer"
                >
                  Principais
                </button>
                <button
                  onClick={() => setSelectedVertices(allVertices)}
                  className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 cursor-pointer"
                >
                  Todos
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allVertices.map((yr, idx) => {
                const isSelected = selectedVertices.includes(yr);
                const color = COLORS[idx % COLORS.length];
                return (
                  <button
                    key={yr}
                    onClick={() => toggleVertice(yr)}
                    style={{
                      borderColor: isSelected ? color : '#e2e8f0',
                      backgroundColor: isSelected ? `${color}15` : 'transparent',
                      color: isSelected ? color : '#64748b'
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer"
                  >
                    {isSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                    NTN-B {yr}
                  </button>
                );
              })}
            </div>

            <div className="w-full" style={{ height: '340px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={ntnbTimeSeriesData} margin={{ top: 10, right: 24, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="datePretty" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    domain={['auto', 'auto']}
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={v => (metricMode === 'yield' ? `${Number(v).toFixed(2)}%` : `R$ ${Number(v).toFixed(0)}`)}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 max-h-60 overflow-y-auto tabular-nums">
                            <p className="font-bold border-b border-slate-700 pb-1">{formatDatePretty(payload[0]?.payload?.date)}</p>
                            {payload.map((p: any) => (
                              <div key={p.dataKey} className="flex items-center justify-between gap-4 font-semibold">
                                <span style={{ color: p.color }}>{p.name}:</span>
                                <span className="font-mono">
                                  {metricMode === 'yield'
                                    ? `${Number(p.value).toFixed(4)}%`
                                    : `R$ ${Number(p.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                </span>
                              </div>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {selectedVertices.map(yr => {
                    const globalIdx = allVertices.indexOf(yr);
                    const color = COLORS[globalIdx >= 0 ? globalIdx % COLORS.length : 0];
                    return (
                      <Line
                        key={yr}
                        type="monotone"
                        dataKey={`NTNB_${yr}`}
                        name={`NTN-B ${yr}`}
                        stroke={color}
                        strokeWidth={2}
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    );
                  })}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* TABELA NTN-B */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">Grade de Fechamento — NTN-B</h2>
              <span className="text-xs font-bold text-slate-500">{ntnbTableData.length} vencimentos</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Título</th>
                    <th className="py-3 px-4">Vencimento</th>
                    <th className="py-3 px-4 text-right">Indicativa</th>
                    <th className="py-3 px-4 text-right">Compra</th>
                    <th className="py-3 px-4 text-right">Venda</th>
                    <th className="py-3 px-4 text-right">PU</th>
                    <th className="py-3 px-4 text-center">Var. 30D</th>
                    <th className="py-3 px-4 text-right">Mín / Máx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ntnbTableData.map((row: any) => (
                    <tr key={row.ano} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-4 font-bold text-slate-900">{row.titulo}</td>
                      <td className="py-3 px-4 font-mono text-slate-600">{formatDatePretty(row.vencimento)}</td>
                      <td className="py-3 px-4 text-right font-extrabold text-blue-700">
                        {row.taxaAtual !== null ? `${row.taxaAtual.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">
                        {row.taxaCompra !== null ? `${row.taxaCompra.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-600">
                        {row.taxaVenda !== null ? `${row.taxaVenda.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-800 font-semibold">
                        {row.pu !== null ? `R$ ${row.pu.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {row.var1mBps !== null ? (
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${row.var1mBps >= 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {row.var1mBps >= 0 ? `+${row.var1mBps.toFixed(0)}` : row.var1mBps.toFixed(0)} bps
                          </span>
                        ) : '-'}
                      </td>
                      <td className="py-3 px-4 text-right text-xs text-slate-500">
                        {row.minTaxa !== Infinity && row.maxTaxa !== -Infinity
                          ? `${row.minTaxa.toFixed(2)}% — ${row.maxTaxa.toFixed(2)}%`
                          : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== CONTEÚDO ABA 2: DI FUTURO (B3) ==================== */}
      {activeTab === 'di' && (
        <>
          {loading ? (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-sm text-slate-500">
              Carregando contratos DI1...
            </div>
          ) : diData.length === 0 ? (
            <div className="bg-white p-8 rounded-2xl border border-slate-200 text-sm text-slate-500">
              Sem dados de DI Futuro disponíveis no momento.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
                {[diKpis.k1, diKpis.k2, diKpis.k3, diKpis.k4].map((k, idx) => (
                  <div key={idx} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                      {k ? formatContractSub(k.ticker, k.mes, k.ano) : '-'}
                    </span>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <strong className="text-2xl font-extrabold text-slate-900">
                        {k?.taxaAtual != null ? `${k.taxaAtual.toFixed(2)}%` : '-'}
                      </strong>
                      <span className="text-xs text-slate-500 font-semibold">a.a.</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-xs font-bold">
                      {k?.var1dBps != null && (
                        <span className={k.var1dBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}>
                          {k.var1dBps >= 0 ? `+${k.var1dBps.toFixed(0)}` : k.var1dBps.toFixed(0)} bps (1D)
                        </span>
                      )}
                      {k?.var30dBps != null && (
                        <span className="text-slate-400 font-medium">
                          · {k.var30dBps >= 0 ? `+${k.var30dBps.toFixed(0)}` : k.var30dBps.toFixed(0)} (30D)
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 shadow-xs col-span-2 md:col-span-1">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
                    Inclinação ({diKpis.k4?.ticker || 'Longo'} − {diKpis.k2?.ticker || 'Curto'})
                  </span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <strong className="text-2xl font-extrabold text-slate-900">
                      {diKpis.slopeDi !== null ? `${diKpis.slopeDi > 0 ? '+' : ''}${diKpis.slopeDi}` : '-'}
                    </strong>
                    <span className="text-xs text-slate-500 font-bold">bps</span>
                  </div>
                  <span className="text-xs text-slate-500 mt-1 block">Diferencial longo vs curto</span>
                </div>
              </div>

              {/* GRÁFICO 1 DI1 */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                      <Layers size={20} className="text-blue-600" />
                      Estrutura a Termo — DI1 Futuro (B3)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Taxas de ajuste oficial B3 ({formatDatePretty(latestDiDate)}) versus 30 e 90 dias atrás.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <div className="p-1 bg-slate-100 rounded-xl flex items-center text-xs font-bold">
                      <button
                        type="button"
                        onClick={() => setDiScope('jan')}
                        className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                          diScope === 'jan' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Vencimentos de Janeiro
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiScope('all')}
                        className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                          diScope === 'all' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Todos os Contratos
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs font-semibold text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                        Atual
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                        30D
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                        90D
                      </span>
                    </div>
                  </div>
                </div>

                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={diCurveData} margin={{ top: 15, right: 24, left: 6, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#64748b"
                        fontSize={11}
                        tickLine={false}
                        tickFormatter={v => `${Number(v).toFixed(2)}%`}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const item = payload[0].payload;
                            return (
                              <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                                <p className="font-bold border-b border-slate-700 pb-1">
                                  {item.ticker} · {formatDatePretty(item.vencimento)} ({item.du} DU)
                                </p>
                                {item.taxaAtual !== null && (
                                  <p className="text-blue-300 font-bold">
                                    Ajuste: {item.taxaAtual.toFixed(3)}% a.a.
                                    {item.var1dBps !== null && (
                                      <span className="ml-1.5 text-slate-300 font-normal">
                                        ({item.var1dBps >= 0 ? `+${item.var1dBps.toFixed(0)}` : item.var1dBps.toFixed(0)} bps 1D)
                                      </span>
                                    )}
                                  </p>
                                )}
                                {item.taxa30d !== null && <p className="text-emerald-300">30D: {item.taxa30d.toFixed(3)}% a.a.</p>}
                                {item.taxa90d !== null && <p className="text-amber-300">90D: {item.taxa90d.toFixed(3)}% a.a.</p>}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Line type="monotone" dataKey="taxaAtual" stroke="#2563eb" strokeWidth={2.8} dot={{ r: 3.5, fill: '#2563eb' }} />
                      <Line type="monotone" dataKey="taxa30d" stroke="#10b981" strokeWidth={1.8} strokeDasharray="4 4" dot={{ r: 2.5, fill: '#10b981' }} />
                      <Line type="monotone" dataKey="taxa90d" stroke="#f59e0b" strokeWidth={1.8} strokeDasharray="2 2" dot={{ r: 2.5, fill: '#f59e0b' }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* GRÁFICO 2 DI1 */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                    <TrendingUp size={20} className="text-blue-600" />
                    Evolução Histórica por Contrato
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="p-1 bg-slate-100 rounded-xl flex items-center gap-1 text-xs font-bold">
                      {(['30', '90', '180', 'ALL'] as const).map(rng => (
                        <button
                          key={rng}
                          onClick={() => setDiTimeRange(rng)}
                          className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                            diTimeRange === rng ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {rng === 'ALL' ? 'Tudo' : `${rng}D`}
                        </button>
                      ))}
                    </div>
                    <div className="p-1 bg-slate-100 rounded-xl flex items-center text-xs font-bold">
                      <button
                        onClick={() => setDiMetricMode('yield')}
                        className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                          diMetricMode === 'yield' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Taxa Ajuste (%)
                      </button>
                      <button
                        onClick={() => setDiMetricMode('pu')}
                        className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                          diMetricMode === 'pu' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        PU Ajuste
                      </button>
                    </div>
                    <button
                      onClick={() => setSelectedDiTickers(defaultDiTickers)}
                      className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 cursor-pointer"
                    >
                      Principais
                    </button>
                    <button
                      onClick={() => setSelectedDiTickers(janTickers)}
                      className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg border border-slate-200 cursor-pointer"
                    >
                      Todos Jan (F)
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {janTickers.map((tk, idx) => {
                    const isSelected = selectedDiTickers.includes(tk);
                    const color = COLORS[idx % COLORS.length];
                    return (
                      <button
                        key={tk}
                        onClick={() => toggleDiTicker(tk)}
                        style={{
                          borderColor: isSelected ? color : '#e2e8f0',
                          backgroundColor: isSelected ? `${color}15` : 'transparent',
                          color: isSelected ? color : '#64748b'
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer"
                      >
                        {isSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                        {tk}
                      </button>
                    );
                  })}
                </div>

                <div className="w-full" style={{ height: '340px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={diTimeSeriesData} margin={{ top: 10, right: 24, left: 6, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="datePretty" stroke="#64748b" fontSize={11} tickLine={false} />
                      <YAxis
                        domain={['auto', 'auto']}
                        stroke="#64748b"
                        fontSize={11}
                        tickLine={false}
                        tickFormatter={v => (diMetricMode === 'yield' ? `${Number(v).toFixed(2)}%` : `${(Number(v) / 1000).toFixed(0)}k`)}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            return (
                              <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 max-h-60 overflow-y-auto tabular-nums">
                                <p className="font-bold border-b border-slate-700 pb-1">{formatDatePretty(payload[0]?.payload?.date)}</p>
                                {payload.map((p: any) => (
                                  <div key={p.dataKey} className="flex items-center justify-between gap-4 font-semibold">
                                    <span style={{ color: p.color }}>{p.name}:</span>
                                    <span className="font-mono">
                                      {diMetricMode === 'yield'
                                        ? `${Number(p.value).toFixed(3)}%`
                                        : Number(p.value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      {selectedDiTickers.map(tk => {
                        const globalIdx = janTickers.indexOf(tk);
                        const color = COLORS[globalIdx >= 0 ? globalIdx % COLORS.length : 0];
                        return (
                          <Line
                            key={tk}
                            type="monotone"
                            dataKey={tk}
                            name={tk}
                            stroke={color}
                            strokeWidth={2}
                            dot={false}
                            activeDot={{ r: 4 }}
                          />
                        );
                      })}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* TABELA DI1 */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h2 className="text-lg font-extrabold text-slate-900">Grade de Fechamento — DI1 (B3)</h2>
                  <span className="text-xs font-bold text-slate-500">{diVisibleRows.length} contratos</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3 px-3">Contrato</th>
                        <th className="py-3 px-3">Vencimento</th>
                        <th className="py-3 px-3 text-right">DU</th>
                        <th className="py-3 px-3 text-right">Taxa Ajuste</th>
                        <th className="py-3 px-3 text-right">Fechamento</th>
                        <th className="py-3 px-3 text-right">PU Ajuste</th>
                        <th className="py-3 px-3 text-center">Var. 1D</th>
                        <th className="py-3 px-3 text-center">Var. 30D</th>
                        <th className="py-3 px-3 text-right">Contratos</th>
                        <th className="py-3 px-3 text-right">Volume</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {diVisibleRows.map((row: any) => (
                        <tr key={row.ticker} className="hover:bg-slate-50 transition">
                          <td className="py-2.5 px-3 font-bold text-slate-900">{row.ticker}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-600">{formatDatePretty(row.vencimento)}</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">{row.du}</td>
                          <td className="py-2.5 px-3 text-right font-extrabold text-blue-700">
                            {row.taxaAtual !== null ? `${row.taxaAtual.toFixed(3)}%` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600">
                            {row.taxaFech !== null ? `${row.taxaFech.toFixed(3)}%` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-800">
                            {row.puAtual !== null ? row.puAtual.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {row.var1dBps !== null ? (
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${row.var1dBps >= 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                {row.var1dBps >= 0 ? `+${row.var1dBps.toFixed(0)}` : row.var1dBps.toFixed(0)} bps
                              </span>
                            ) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {row.var30dBps !== null ? (
                              <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${row.var30dBps >= 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                {row.var30dBps >= 0 ? `+${row.var30dBps.toFixed(0)}` : row.var30dBps.toFixed(0)} bps
                              </span>
                            ) : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600">
                            {row.contratos !== null ? Math.round(row.contratos).toLocaleString('pt-BR') : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-700 font-medium">
                            {formatVolumeCompact(row.volume)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* ==================== CONTEÚDO ABA 3: INFLAÇÃO IMPLÍCITA (ETTJ) ==================== */}
      {activeTab === 'ettj' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4 tabular-nums">
            {[
              { label: 'Implícita 1A', item: ettj1A },
              { label: 'Implícita 2A', item: ettj2A },
              { label: 'Implícita 3A', item: ettj3A },
              { label: 'Implícita 5A', item: ettj5A }
            ].map((k, idx) => (
              <div key={idx} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">{k.label}</span>
                <div className="flex items-baseline gap-1.5 mt-1">
                  <strong className="text-2xl font-extrabold text-slate-900">
                    {k.item?.implAtual != null ? `${k.item.implAtual.toFixed(2)}%` : '-'}
                  </strong>
                  <span className="text-xs text-slate-500 font-semibold">a.a.</span>
                </div>
                {k.item?.var30dBps != null && (
                  <span className={`text-xs font-bold mt-1 inline-flex items-center gap-0.5 ${k.item.var30dBps >= 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {k.item.var30dBps >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
                    {k.item.var30dBps >= 0 ? `+${k.item.var30dBps.toFixed(0)}` : k.item.var30dBps.toFixed(0)} bps (30d)
                  </span>
                )}
              </div>
            ))}

            <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 shadow-xs col-span-2 md:col-span-1">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">ETTJ Pré 5A</span>
              <div className="flex items-baseline gap-1.5 mt-1">
                <strong className="text-2xl font-extrabold text-slate-900">
                  {ettj5A?.prefAtual != null ? `${ettj5A.prefAtual.toFixed(2)}%` : '-'}
                </strong>
                <span className="text-xs text-slate-500 font-semibold">a.a.</span>
              </div>
              <span className="text-xs text-slate-500 mt-1 block">
                IPCA 5A: {ettj5A?.ipcaAtual != null ? `${ettj5A.ipcaAtual.toFixed(2)}%` : '-'}
              </span>
            </div>
          </div>

          {/* GRÁFICO 1 ETTJ */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <Layers size={20} className="text-blue-600" />
                  ETTJ ANBIMA — Inflação Implícita (Breakeven)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Vértices de 0,5 a 9,5 anos · Ref.: {formatDatePretty(latestEttjDate)}
                </p>
              </div>
              <div className="p-1 bg-slate-100 rounded-xl flex items-center text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setEttjChartMode('implicita')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    ettjChartMode === 'implicita' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Implícita (Hoje vs 30D vs 90D)
                </button>
                <button
                  type="button"
                  onClick={() => setEttjChartMode('comp')}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    ettjChartMode === 'comp' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pré vs IPCA vs Implícita
                </button>
              </div>
            </div>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={ettjTableData} margin={{ top: 15, right: 24, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="label" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    domain={['auto', 'auto']}
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={v => `${Number(v).toFixed(2)}%`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const item = payload[0].payload;
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                            <p className="font-bold border-b border-slate-700 pb-1">
                              Prazo {item.label} ({item.du} DU)
                            </p>
                            {ettjChartMode === 'implicita' ? (
                              <>
                                {item.implAtual !== null && <p className="text-blue-300 font-bold">Implícita Atual: {item.implAtual.toFixed(2)}%</p>}
                                {item.impl30d !== null && <p className="text-emerald-300">30D: {item.impl30d.toFixed(2)}%</p>}
                                {item.impl90d !== null && <p className="text-amber-300">90D: {item.impl90d.toFixed(2)}%</p>}
                              </>
                            ) : (
                              <>
                                {item.prefAtual !== null && <p className="text-blue-300 font-bold">ETTJ Pré: {item.prefAtual.toFixed(2)}%</p>}
                                {item.ipcaAtual !== null && <p className="text-emerald-300">ETTJ IPCA: {item.ipcaAtual.toFixed(2)}%</p>}
                                {item.implAtual !== null && <p className="text-amber-300">Implícita: {item.implAtual.toFixed(2)}%</p>}
                              </>
                            )}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {ettjChartMode === 'implicita' ? (
                    <>
                      <Line type="monotone" dataKey="implAtual" stroke="#2563eb" strokeWidth={2.8} dot={{ r: 3.5, fill: '#2563eb' }} />
                      <Line type="monotone" dataKey="impl30d" stroke="#10b981" strokeWidth={1.8} strokeDasharray="4 4" dot={{ r: 2.5, fill: '#10b981' }} />
                      <Line type="monotone" dataKey="impl90d" stroke="#f59e0b" strokeWidth={1.8} strokeDasharray="2 2" dot={{ r: 2.5, fill: '#f59e0b' }} />
                    </>
                  ) : (
                    <>
                      <Line type="monotone" dataKey="prefAtual" name="ETTJ Pré" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 3, fill: '#2563eb' }} />
                      <Line type="monotone" dataKey="ipcaAtual" name="ETTJ IPCA" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3, fill: '#10b981' }} />
                      <Line type="monotone" dataKey="implAtual" name="Implícita" stroke="#f59e0b" strokeWidth={2.2} strokeDasharray="4 4" dot={{ r: 3, fill: '#f59e0b' }} />
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* GRÁFICO 2 ETTJ */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                <TrendingUp size={20} className="text-blue-600" />
                Histórico da Inflação Implícita
              </h2>
              <div className="p-1 bg-slate-100 rounded-xl flex items-center gap-1 text-xs font-bold self-start lg:self-auto">
                {(['30', '90', '180', 'ALL'] as const).map(rng => (
                  <button
                    key={rng}
                    onClick={() => setEttjTimeRange(rng)}
                    className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                      ettjTimeRange === rng ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {rng === 'ALL' ? 'Tudo' : `${rng}D`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[252, 504, 756, 1260, 1764, 2268].map((du, idx) => {
                const isSelected = selectedEttjVertices.includes(du);
                const color = COLORS[idx % COLORS.length];
                const label = `${Math.round(du / 252)}A`;
                return (
                  <button
                    key={du}
                    onClick={() => {
                      if (isSelected) {
                        if (selectedEttjVertices.length > 1) {
                          setSelectedEttjVertices(selectedEttjVertices.filter(v => v !== du));
                        }
                      } else {
                        setSelectedEttjVertices([...selectedEttjVertices, du].sort((a, b) => a - b));
                      }
                    }}
                    style={{
                      borderColor: isSelected ? color : '#e2e8f0',
                      backgroundColor: isSelected ? `${color}15` : 'transparent',
                      color: isSelected ? color : '#64748b'
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer"
                  >
                    {isSelected ? <CheckSquare size={13} /> : <Square size={13} />}
                    {label} ({du} DU)
                  </button>
                );
              })}
            </div>

            <div className="w-full" style={{ height: '320px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={ettjTimeSeriesData} margin={{ top: 10, right: 24, left: 6, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis dataKey="datePretty" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis
                    domain={['auto', 'auto']}
                    stroke="#64748b"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={v => `${Number(v).toFixed(2)}%`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs space-y-1 tabular-nums">
                            <p className="font-bold border-b border-slate-700 pb-1">{formatDatePretty(payload[0]?.payload?.date)}</p>
                            {payload.map((p: any) => (
                              <div key={p.dataKey} className="flex items-center justify-between gap-4 font-semibold">
                                <span style={{ color: p.color }}>{p.name}:</span>
                                <span className="font-mono">{Number(p.value).toFixed(2)}%</span>
                              </div>
                            ))}
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  {selectedEttjVertices.map((du, idx) => (
                    <Line
                      key={du}
                      type="monotone"
                      dataKey={`DU_${du}`}
                      name={`${Math.round(du / 252)}A`}
                      stroke={COLORS[idx % COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4 }}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* TABELA ETTJ */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-extrabold text-slate-900">Grade ETTJ — ANBIMA</h2>
              <span className="text-xs font-bold text-slate-500">{ettjTableData.length} vértices</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead className="bg-slate-50 text-slate-500 text-xs uppercase font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4">Prazo</th>
                    <th className="py-3 px-4 text-right">DU</th>
                    <th className="py-3 px-4 text-right">ETTJ Pré</th>
                    <th className="py-3 px-4 text-right">ETTJ IPCA</th>
                    <th className="py-3 px-4 text-right">Inflação Implícita</th>
                    <th className="py-3 px-4 text-center">Var. Implícita 30D</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ettjTableData.map((row: any) => (
                    <tr key={row.du} className="hover:bg-slate-50 transition">
                      <td className="py-2.5 px-4 font-bold text-slate-900">{row.label}</td>
                      <td className="py-2.5 px-4 text-right text-slate-600">{row.du}</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-blue-700">
                        {row.prefAtual !== null ? `${row.prefAtual.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">
                        {row.ipcaAtual !== null ? `${row.ipcaAtual.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-extrabold text-slate-900">
                        {row.implAtual !== null ? `${row.implAtual.toFixed(4)}%` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {row.var30dBps !== null ? (
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold ${row.var30dBps >= 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {row.var30dBps >= 0 ? `+${row.var30dBps.toFixed(0)}` : row.var30dBps.toFixed(0)} bps
                          </span>
                        ) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default NtnbDashboard;
