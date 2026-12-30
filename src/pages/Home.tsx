import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchCSV, fetchMetadata, Asset, Metadata, DocsOverview, DistressSummary, normalizeRating, getRatingBadgeClass } from '../utils/csv';
import { getCachedRaioXIndex, loadRaioXIndex, resolveRaioXCnpj, RaioXIndex } from '../utils/raioxLookup';
import { assetPath } from '../utils/urls';
import SearchBar from '../components/SearchBar';
import Watchlist from '../components/Watchlist';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip as RechartsTooltip,
  BarChart,
  Bar,
  Line,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid
} from 'recharts';
import {
  Layers,
  TrendingUp,
  CalendarDays,
  Coins,
  BarChart3,
  FileCheck,
  Building2,
  ShieldCheck,
  ArrowUpRight,
  PieChart as PieIcon,
  Activity,
  Flame,
  Clock,
  AlertTriangle,
  ExternalLink,
  Info,
  Sparkles,
  X,
  ArrowRight,
  Send,
  Download
} from 'lucide-react';

/* ================= TIPOS DE FLUXO & COBERTURA ================= */

interface CashflowItem {
  ano: string;
  label?: string;
  vencimentoBi?: number;
  amortizacaoBi: number;
  principalTotalBi?: number;
  jurosBi: number;
  totalBi: number;
  acumuladoBi?: number;
  quantidade: number;
  titulosVencendo?: number;
}

interface CoberturaProduto {
  total_ativos: number;
  cobertos_oficial: number;
  pct_oficial: number;
  volume_futuro_bi: number;
}

interface ResumoFluxos {
  realizado?: {
    total_eventos: number;
    total_ativos: number;
    qtd_amortizacoes: number;
    qtd_juros: number;
  };
  previsto?: {
    total_eventos: number;
    total_ativos: number;
    qtd_amortizacoes: number;
    qtd_juros: number;
  };
}

interface CashflowWallPayload {
  ALL: CashflowItem[];
  B3_ONLY: CashflowItem[];
  MONTHLY_ALL?: CashflowItem[];
  MONTHLY_B3?: CashflowItem[];
  cobertura_produtos?: Record<string, CoberturaProduto>;
  resumo_fluxos?: ResumoFluxos;
  metadata?: {
    gerado_em: string;
    total_ativos_vivos: number;
    volume_total_futuro_bi: number;
  };
}

/* ================= HELPERS ================= */

const parseNumber = (v: any) => {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/\./g, '').replace(/,/g, '.').replace(/[^0-9.\-]/g, '');
    const n = parseFloat(cleaned);
    return isNaN(n) ? NaN : n;
  }
  return NaN;
};

const countBy = (arr: Asset[], key: keyof Asset) => {
  const map: Record<string, number> = {};
  arr.forEach(a => {
    const k = String(a[key] || 'Outros');
    map[k] = (map[k] || 0) + 1;
  });
  return map;
};

const PIE_COLORS_RATING = [
  '#10b981', // AAA (emerald)
  '#059669', // AA (green)
  '#0284c7', // A (sky)
  '#2563eb', // BBB (blue)
  '#f59e0b', // High Yield (amber)
  '#94a3b8'  // Sem Rating (slate)
];

const PIE_COLORS_TIPO = [
  '#2563eb', // Debêntures
  '#8b5cf6', // CRI
  '#10b981'  // CRA
];

const PIE_COLORS_INDEX = [
  '#2563eb', // IPCA
  '#0284c7', // DI+
  '#10b981', // DI%
  '#f59e0b', // Pré
  '#94a3b8'  // Outros
];

/* ================= COMPONENT ================= */

const Home: React.FC = () => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [docsoverview, setDocsOverview] = useState<DocsOverview[]>([]);
  const [metadata, setMetadata] = useState<Metadata | null>(null);
  const [distressSummary, setDistressSummary] = useState<DistressSummary | null>(null);
  const [cashflowWallData, setCashflowWallData] = useState<CashflowWallPayload | null>(null);
  const [raioxIndex, setRaioxIndex] = useState<RaioXIndex | null>(getCachedRaioXIndex());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadRaioXIndex().then(setRaioxIndex);
  }, []);
  const [maturityWallFilter, setMaturityWallFilter] = useState<'ALL' | 'B3_ONLY'>('ALL');
  const [cashflowPeriodMode, setCashflowPeriodMode] = useState<'YEARLY' | 'MONTHLY'>('YEARLY');
  const [showPrimaryModal, setShowPrimaryModal] = useState(false);
  const [showTelegramBanner, setShowTelegramBanner] = useState(true);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    try {
      const hasDismissedTelegram = localStorage.getItem('fixdata_telegram_banner_dismissed');
      if (hasDismissedTelegram) {
        setShowTelegramBanner(false);
      }
    } catch (e) {
      // Ignora erro se localStorage restrito
    }
  }, []);

  const handleClosePrimaryModal = () => {
    try {
      localStorage.setItem('fixdata_primary_modal_v1', 'true');
    } catch (e) {}
    setShowPrimaryModal(false);
  };

  const handleDismissTelegramBanner = () => {
    try {
      localStorage.setItem('fixdata_telegram_banner_dismissed', 'true');
    } catch (e) {}
    setShowTelegramBanner(false);
  };

  /* ================= LOAD ================= */

  useEffect(() => {
    const loadData = async () => {
      try {
        const [assetsData, metaData, docsoverviewData, distressData, cashflowData] = await Promise.all([
          fetchCSV<Asset>('/data/assets_master.csv'),
          fetchMetadata(),
          fetchCSV<DocsOverview>('/data/docs_overview.csv'),
          fetch('/data/distress_summary.json').then(r => r.ok ? r.json() : null).catch(() => null),
          fetch('/data/cashflow_wall.json').then(r => r.ok ? r.json() : null).catch(() => null)
        ]);

        setAssets(assetsData || []);
        setMetadata(metaData);
        setDocsOverview(docsoverviewData || []);
        setDistressSummary(distressData);
        setCashflowWallData(cashflowData);
      } catch (err) {
        console.error('Erro ao carregar home', err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, []);

  /* ================= CALCULATED METRICS ================= */

  const totalAssets = assets.length;

  const totalDocs = useMemo(() => {
    return docsoverview.reduce((acc, d) => acc + (parseFloat(d.qtd_documentos) || 0), 0);
  }, [docsoverview]);

  // Ativos Vivos (Não Vencidos e Não Resgatados)
  const ativosVivos = useMemo(() => {
    const hoje = new Date();
    return assets.filter(asset => {
      // 1. Exclui títulos liquidados/resgatados ou vencidos
      if (asset.flag_resgatado === 1 || asset.flag_resgatado === '1' || asset.status_ativo === 'Resgatado') return false;
      if (asset.flag_vencido === 1 || asset.flag_vencido === '1' || asset.status_ativo === 'Vencido') return false;
      if (asset.status_ativo === 'Inadimplente') return false;
      if (asset.status_ativo === 'Ativo') return true;

      // 2. Validação pela data de vencimento contratual
      if (!asset.vencimento) return false;
      let dataVenc: Date;
      if (asset.vencimento.includes('/')) {
        const [d, m, y] = asset.vencimento.split('/');
        dataVenc = new Date(`${y}-${m}-${d}`);
      } else {
        dataVenc = new Date(asset.vencimento);
      }
      return dataVenc >= hoje;
    });
  }, [assets]);

  // Ativos Vivos Negociados na B3
  const ativosVivosB3 = useMemo(() => {
    return ativosVivos.filter(a => a.flag_b3 === 1 || a.flag_b3 === '1');
  }, [ativosVivos]);

  // Volume Total Não Vencido
  const volumeTotalVivos = useMemo(() => {
    return ativosVivos.reduce((acc, a) => {
      const v = Number(a.volume);
      return acc + (isNaN(v) ? 0 : v);
    }, 0);
  }, [ativosVivos]);

  // Duration Média
  const durationMedia = useMemo(() => {
    const durations = ativosVivos
      .map(a => parseFloat(a.duration || ''))
      .filter(d => !isNaN(d) && d > 0);
    if (!durations.length) return 0;
    return durations.reduce((a, b) => a + b, 0) / durations.length;
  }, [ativosVivos]);

  // Emissores Únicos
  const totalEmissores = useMemo(() => {
    return new Set(assets.map(a => a.issuer).filter(Boolean)).size;
  }, [assets]);

  /* ================= GRÁFICOS: 1. QUALIDADE DE CRÉDITO (RATINGS NORMALIZADOS) ================= */

  const ratingDistribution = useMemo(() => {
    const buckets: Record<string, number> = {
      'AAA': 0,
      'AA': 0,
      'A': 0,
      'BBB': 0,
      'High Yield (BB a D)': 0,
      'Sem Rating': 0
    };

    ativosVivos.forEach(a => {
      const norm = a.rating_normalizado || normalizeRating(a.rating);
      if (norm === 'AAA') buckets['AAA']++;
      else if (norm.startsWith('AA')) buckets['AA']++;
      else if (norm.startsWith('A')) buckets['A']++;
      else if (norm.startsWith('BBB')) buckets['BBB']++;
      else if (['BB+', 'BB', 'BB-', 'B+', 'B', 'B-', 'CCC+', 'CCC', 'CCC-', 'CC', 'C', 'D'].includes(norm)) {
        buckets['High Yield (BB a D)']++;
      } else {
        buckets['Sem Rating']++;
      }
    });

    const total = ativosVivos.length || 1;
    return Object.entries(buckets).map(([name, count]) => ({
      name,
      count,
      percent: Math.round((count / total) * 100)
    }));
  }, [ativosVivos]);

  /* ================= GRÁFICOS: 2. TIPO DE ATIVO (DEBÊNTURES, CRI, CRA) ================= */

  const tipoDistribution = useMemo(() => {
    const buckets: Record<string, { count: number; volume: number }> = {
      'Debêntures': { count: 0, volume: 0 },
      'CRI': { count: 0, volume: 0 },
      'CRA': { count: 0, volume: 0 }
    };

    ativosVivos.forEach(a => {
      const tipo = (a.tipo || '').toLowerCase();
      const vol = Number(a.volume) || 0;

      if (tipo.includes('deb')) {
        buckets['Debêntures'].count++;
        buckets['Debêntures'].volume += vol;
      } else if (tipo.includes('cri')) {
        buckets['CRI'].count++;
        buckets['CRI'].volume += vol;
      } else if (tipo.includes('cra')) {
        buckets['CRA'].count++;
        buckets['CRA'].volume += vol;
      }
    });

    const totalCount = ativosVivos.length || 1;
    return Object.entries(buckets).map(([name, val]) => ({
      name,
      count: val.count,
      volumeBi: (val.volume / 1e9).toFixed(1),
      percent: Math.round((val.count / totalCount) * 100)
    }));
  }, [ativosVivos]);

  /* ================= GRÁFICOS: 3. INDEXADORES ================= */

  const indexadorDistribution = useMemo(() => {
    const raw = countBy(ativosVivos, 'indexador');
    const mapping: Record<string, number> = {
      'IPCA': 0,
      'DI+ (CDI + Spread)': 0,
      'DI% (% do CDI)': 0,
      'Pré-Fixado': 0,
      'Outros (IGP-M/TR)': 0
    };

    Object.entries(raw).forEach(([idx, count]) => {
      if (idx === 'IPCA') mapping['IPCA'] += count;
      else if (idx === 'DI+') mapping['DI+ (CDI + Spread)'] += count;
      else if (idx === 'DI%') mapping['DI% (% do CDI)'] += count;
      else if (idx === 'Pré-Fixado' || idx === 'PRE') mapping['Pré-Fixado'] += count;
      else mapping['Outros (IGP-M/TR)'] += count;
    });

    const total = ativosVivos.length || 1;
    return Object.entries(mapping).map(([name, count]) => ({
      name,
      count,
      percent: Math.round((count / total) * 100)
    }));
  }, [ativosVivos]);

  /* ================= GRÁFICOS: 4. MATURITY & CASHFLOW WALL ================= */

  const maturityWall = useMemo(() => {
    let list: CashflowItem[] = [];
    if (cashflowWallData) {
      if (cashflowPeriodMode === 'MONTHLY') {
        const key = maturityWallFilter === 'B3_ONLY' ? 'MONTHLY_B3' : 'MONTHLY_ALL';
        if (cashflowWallData[key]) list = [...cashflowWallData[key]];
      } else {
        if (cashflowWallData[maturityWallFilter]) list = [...cashflowWallData[maturityWallFilter]];
      }
    }

    if (list.length === 0) {
      // Fallback paramétrico se o JSON ainda não tiver sido carregado
      const yearsMap: Record<string, { count: number; titulosVencendo: number; vencimentoBi: number; amortizacaoBi: number; jurosBi: number; totalBi: number }> = {};
      for (let y = 2026; y <= 2045; y++) {
        yearsMap[String(y)] = { count: 0, titulosVencendo: 0, vencimentoBi: 0, amortizacaoBi: 0, jurosBi: 0, totalBi: 0 };
      }
      yearsMap['2046+'] = { count: 0, titulosVencendo: 0, vencimentoBi: 0, amortizacaoBi: 0, jurosBi: 0, totalBi: 0 };

      const targetList = maturityWallFilter === 'B3_ONLY'
        ? ativosVivos.filter(a => a.flag_b3 === 1 || a.flag_b3 === '1')
        : ativosVivos;

      targetList.forEach(a => {
        if (!a.vencimento) return;
        let yr: number;
        if (a.vencimento.includes('/')) {
          yr = parseInt(a.vencimento.split('/')[2], 10);
        } else {
          yr = parseInt(a.vencimento.split('-')[0], 10);
        }

        if (isNaN(yr)) return;
        const vol = (Number(a.volume) || 0) / 1e9; // em R$ Bilhões

        let bucket = '2046+';
        if (yr <= 2026) bucket = '2026';
        else if (yr >= 2027 && yr <= 2045) bucket = String(yr);

        if (yearsMap[bucket]) {
          yearsMap[bucket].count++;
          yearsMap[bucket].titulosVencendo++;
          yearsMap[bucket].vencimentoBi += vol;
          yearsMap[bucket].jurosBi += vol * 0.08;
          yearsMap[bucket].totalBi += vol * 1.08;
        }
      });

      list = Object.entries(yearsMap).map(([ano, data]) => ({
        ano,
        quantidade: data.count,
        titulosVencendo: data.titulosVencendo,
        vencimentoBi: Number(data.vencimentoBi.toFixed(2)),
        amortizacaoBi: Number(data.amortizacaoBi.toFixed(2)),
        principalTotalBi: Number((data.vencimentoBi + data.amortizacaoBi).toFixed(2)),
        jurosBi: Number(data.jurosBi.toFixed(2)),
        totalBi: Number(data.totalBi.toFixed(2))
      }));
    }

    // Garante o cálculo do acumulado em linha
    let running = 0;
    return list.map(item => {
      running += (Number(item.totalBi) || 0);
      return {
        ...item,
        acumuladoBi: item.acumuladoBi !== undefined ? item.acumuladoBi : Number(running.toFixed(2))
      };
    });
  }, [ativosVivos, maturityWallFilter, cashflowPeriodMode, cashflowWallData]);

  /* ================= TOP DEVEDORES & MAIORES SPREADS ================= */

  const [topDebtorsMode, setTopDebtorsMode] = useState<'grupo' | 'emissor'>('grupo');

  const isExcludedCorporate = (up: string) => {
    if (
      up.includes('SECURITIZADORA') ||
      up.includes('SECURITIZACAO') ||
      up.includes('SECURITIZAÇÃO') ||
      up.includes('COMPANHIA DE SECURITIZACAO') ||
      up.includes('CIA SEC') ||
      up.includes('CIA. SEC') ||
      up.includes('TRUSTEE') ||
      up.includes('OPEA') ||
      up.includes('VIRGO') ||
      up.includes('VERT') ||
      up.includes('TRUESEC') ||
      up.startsWith('TRUE ') ||
      up === 'TRUE' ||
      up.includes('ECOAGRO') ||
      up.includes('ECO. SEC') ||
      up.includes('HABITASEC') ||
      up.includes('FORTESEC') ||
      up.includes('PROVINCIA') ||
      up.includes('PROVÍNCIA') ||
      up.includes('TRAVESSIA') ||
      up === 'BARI' ||
      up.includes('BARI SEC') ||
      up.includes('CANAL SEC') ||
      up.includes('CANAL CIA') ||
      up.includes('LEVERAGE') ||
      up.includes('RIZA') ||
      up.includes('PENTAGONO') ||
      up.includes('PENTÁGONO') ||
      up.includes('CIBRASEC') ||
      up.includes('OCTANTE') ||
      up.includes('GAIA') ||
      up.includes('VORTX') ||
      up.includes('VÓRTX') ||
      up.includes('ISEC') ||
      up.includes('OLIVEIRA TRUST') ||
      up.includes('REIT SEC') ||
      up.includes('LIQI') ||
      up.includes('ÉXES') ||
      up.includes('EXES') ||
      /\bSEC\.?\s+\d+E\b/.test(up) ||
      /\bSPE\s+\d+\b/.test(up) ||
      up.includes('ARRENDAMENTO MERCANTIL') ||
      up.includes('ARREND. MERCANTIL') ||
      up.includes('LEASING S.A') ||
      up.includes('PULVERIZAD') ||
      up.includes('NÃO INFORMADO') ||
      up.includes('NAO INFORMADO') ||
      up.includes('INDEFINIDO') ||
      up.includes('DIVERSIFICADO') ||
      up === 'N/D' ||
      up === '-'
    ) {
      return true;
    }
    return false;
  };

  const topEmissores = useMemo(() => {
    const issuerMap: Record<string, { count: number; volume: number; cnpjCounts: Record<string, number> }> = {};

    ativosVivos.forEach(a => {
      const issuer = a.issuer?.trim();
      if (!issuer || issuer.toLowerCase() in { nan: 1, none: 1, '': 1 }) return;
      const up = issuer.toUpperCase();
      if (isExcludedCorporate(up)) return;

      if (!issuerMap[issuer]) {
        issuerMap[issuer] = { count: 0, volume: 0, cnpjCounts: {} };
      }
      issuerMap[issuer].count++;
      issuerMap[issuer].volume += (Number(a.volume) || 0);
      const rawCnpj = String(a.cnpj_emissor || '').replace(/\D/g, '');
      if (rawCnpj.length === 14 && rawCnpj !== '00000000000000') {
        issuerMap[issuer].cnpjCounts[rawCnpj] = (issuerMap[issuer].cnpjCounts[rawCnpj] || 0) + 1;
      }
    });

    return Object.entries(issuerMap)
      .sort((a, b) => b[1].volume - a[1].volume)
      .slice(0, 6)
      .map(([name, d]) => {
        const bestCnpj = Object.entries(d.cnpjCounts).sort((x, y) => y[1] - x[1])[0]?.[0];
        return {
          name,
          cnpj: bestCnpj,
          count: d.count,
          volumeBi: (d.volume / 1e9).toFixed(2)
        };
      });
  }, [ativosVivos]);

  const topGrupos = useMemo(() => {
    const EXCLUDED_FIN_GROUPS = new Set([
      'itau-unibanco', 'bradesco', 'santander', 'safra', 'btg-pactual', 'banco-bv',
      'banco-do-brasil', 'caixa-economica-federal',
    ]);
    const grpMap: Record<string, { name: string; slug: string; count: number; volume: number; issuers: Set<string> }> = {};

    ativosVivos.forEach(a => {
      const issuer = a.issuer?.trim();
      if (!issuer || issuer.toLowerCase() in { nan: 1, none: 1, '': 1 }) return;
      if (isExcludedCorporate(issuer.toUpperCase())) return;
      const gNome = String(a.grupo_economico || '').trim();
      const gSlug = String(a.grupo_slug || '').trim();
      if (!gNome || !gSlug || gNome.toUpperCase() === 'PULVERIZADO' || EXCLUDED_FIN_GROUPS.has(gSlug)) return;

      if (!grpMap[gSlug]) {
        grpMap[gSlug] = { name: gNome, slug: gSlug, count: 0, volume: 0, issuers: new Set() };
      }
      grpMap[gSlug].count++;
      grpMap[gSlug].volume += (Number(a.volume) || 0);
      grpMap[gSlug].issuers.add(issuer);
    });

    return Object.values(grpMap)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 6)
      .map(g => ({
        name: g.name,
        slug: g.slug,
        count: g.count,
        issuersCount: g.issuers.size,
        volumeBi: (g.volume / 1e9).toFixed(2),
      }));
  }, [ativosVivos]);

  // Top Oportunidades / Spreads Mais Altos no Mercado Secundário (IPCA com rating AAA, exclui RJ e sem secundário)
  const topSpreads = useMemo(() => {
    return ativosVivos
      .map(a => {
        if (a.indexador !== 'IPCA') return null;
        if (String(a.em_recuperacao_judicial || '').toLowerCase() === 'sim') return null;
        const norm = (a.rating_normalizado || normalizeRating(a.rating) || '').toUpperCase();
        if (norm !== 'AAA') return null;

        const txMkt = parseFloat(String(a.taxa_mercado || ''));
        const spMkt = parseFloat(String(a.spread_mercado || ''));
        const txAnb = parseFloat(String(a.taxa_indicativa_anbima || ''));
        const spAnb = parseFloat(String(a.spread_anbima || ''));

        const hasMkt = !isNaN(txMkt) && txMkt > 0 && !isNaN(spMkt) && spMkt > 0 && spMkt < 0.25;
        const hasAnb = !isNaN(txAnb) && txAnb > 0 && !isNaN(spAnb) && spAnb > 0 && spAnb < 0.25;
        if (!hasMkt && !hasAnb) return null;

        const secSpread = hasMkt ? spMkt : spAnb;
        const secRate = hasMkt ? txMkt : txAnb;
        const secSource = hasMkt ? 'B3' : 'ANBIMA';
        return { asset: a, secSpread, secRate, secSource };
      })
      .filter((x): x is { asset: Asset; secSpread: number; secRate: number; secSource: 'B3' | 'ANBIMA' } => x !== null)
      .sort((a, b) => b.secSpread - a.secSpread)
      .slice(0, 5);
  }, [ativosVivos]);

  return (
    <div className="space-y-12 py-8">

      {/* ================= HERO SECTION ================= */}
      <section className="text-center space-y-6 px-4 max-w-4xl mx-auto">
        <h1 className="text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight text-slate-900 leading-tight">
          FIX<span className="text-blue-600">DATA</span>
        </h1>

        <p className="text-slate-600 text-lg md:text-xl font-normal leading-relaxed">
          Plataforma aberta de inteligência e dados de mercado para{' '}
          <strong className="text-slate-900 font-semibold">Debêntures, CRIs e CRAs</strong>.
          Acompanhe taxas indicativas ANBIMA, negócios secundários na B3, spreads sobre NTN-B e curvas de vencimento.
        </p>

        <div className="pt-2">
          <SearchBar assets={assets} />
        </div>

        {/* Banner Canal Telegram */}
        {showTelegramBanner && (
          <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white rounded-2xl p-3 sm:p-4 border border-blue-900/60 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 text-left animate-in fade-in duration-300">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0 text-blue-400 mt-0.5 sm:mt-0">
                <Send size={17} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold uppercase tracking-wider bg-blue-500 text-slate-950 px-2 py-0.5 rounded-full">Canal Oficial Telegram</span>
                  <span className="text-xs text-blue-200 font-semibold">Inteligência de Mercado</span>
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-snug">
                  Radar matinal com a <strong>agenda de pagamentos do dia</strong> e <strong>fechamento secundário B3</strong> direto no celular.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <a
                href="https://t.me/fixdatabrasil"
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl transition flex items-center gap-1.5 shadow-sm"
              >
                <span>Acessar Canal</span>
                <ArrowRight size={14} />
              </a>
              <button
                type="button"
                onClick={handleDismissTelegramBanner}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg transition"
                title="Dispensar aviso"
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ================= KPI CARDS (METRICAS PRINCIPAIS EM 2 FILEIRAS) ================= */}
      <section className="container mx-auto px-4 space-y-4">
        {/* Fileira 1: Universo de Ativos & Volume (4 cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-blue-50 text-blue-600 rounded-xl shrink-0">
                <Layers size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Universo Mapeado</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{totalAssets.toLocaleString('pt-BR')}</p>
                <p className="text-[10px] text-slate-400 font-medium mt-0.5 sm:truncate">Emissões cadastradas</p>
              </div>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-emerald-50 text-emerald-600 rounded-xl shrink-0">
                <CalendarDays size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Títulos em Circulação</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{ativosVivos.length.toLocaleString('pt-BR')}</p>
                <p className="text-[10px] text-emerald-600 font-semibold mt-0.5 sm:truncate">Títulos vigentes</p>
              </div>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-indigo-50 text-indigo-600 rounded-xl shrink-0">
                <TrendingUp size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Negociados na B3</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-indigo-600 whitespace-nowrap tabular-nums">{ativosVivosB3.length.toLocaleString('pt-BR')}</p>
                <p className="text-[10px] text-indigo-600 font-semibold mt-0.5 sm:truncate">Com liquidez secundária</p>
              </div>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-purple-50 text-purple-600 rounded-xl shrink-0">
                <Coins size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Volume em Circulação</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">R$ 2,00 tri</p>
                <p className="text-[10px] text-slate-400 font-medium mt-0.5 sm:truncate">R$ {(volumeTotalVivos / 1e9).toFixed(0)} bi de estoque vivo</p>
              </div>
            </div>
          </div>
        </div>

        {/* Fileira 2: Métricas Analíticas & Cobertura (3 cards) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-amber-50 text-amber-600 rounded-xl shrink-0">
                <BarChart3 size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Duration Média</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{durationMedia.toFixed(2)} anos</p>
                <p className="text-[10px] text-amber-600 font-semibold mt-0.5 sm:truncate">Prazo médio ponderado</p>
              </div>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-sky-50 text-sky-600 rounded-xl shrink-0">
                <Building2 size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Companhias Emissoras</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{totalEmissores.toLocaleString('pt-BR')}</p>
                <p className="text-[10px] text-sky-600 font-semibold mt-0.5 sm:truncate">Devedores mapeados</p>
              </div>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
            <div className="flex items-center gap-2.5 sm:gap-3">
              <div className="p-2 sm:p-2.5 bg-purple-50 text-purple-600 rounded-xl shrink-0">
                <FileCheck size={20} className="sm:w-[22px] sm:h-[22px]" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs text-slate-500 font-medium sm:truncate">Documentos CVM</p>
                <p className="text-base sm:text-xl md:text-2xl font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{totalDocs.toLocaleString('pt-BR')}</p>
                <p className="text-[10px] text-purple-600 font-semibold mt-0.5 sm:truncate">Informes e relatórios</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= GRÁFICOS: SEÇÃO DE ESTRUTURA DO MERCADO ================= */}
      {!loading && (
        <section className="container mx-auto px-4 space-y-6">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
              <PieIcon size={24} className="text-blue-600" />
              Estrutura e Qualidade do Mercado de Crédito
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Composição dos {ativosVivos.length.toLocaleString('pt-BR')} ativos em circulação por régua de rating, tipo de instrumento e indexador.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

            {/* CARD 1: QUALIDADE DE CRÉDITO (RATINGS NORMALIZADOS) */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <ShieldCheck size={18} className="text-emerald-600" />
                    Qualidade de Crédito (Rating Normalizado)
                  </h3>
                </div>

                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={ratingDistribution}
                        dataKey="count"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={75}
                        paddingAngle={3}
                      >
                        {ratingDistribution.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS_RATING[idx % PIE_COLORS_RATING.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(val: any, name: any, item: any) => [
                          `${val.toLocaleString('pt-BR')} ativos (${item.payload.percent}%)`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                {ratingDistribution.map((d, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: PIE_COLORS_RATING[i % PIE_COLORS_RATING.length] }}
                    />
                    <span className="text-slate-600 truncate" title={d.name}>
                      {d.name}: <strong className="text-slate-800">{d.percent}%</strong>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* CARD 2: TIPO DE ATIVO */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <Layers size={18} className="text-blue-600" />
                    Instrumentos (Debêntures / CRI / CRA)
                  </h3>
                </div>

                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={tipoDistribution}
                        dataKey="count"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={75}
                        paddingAngle={3}
                      >
                        {tipoDistribution.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS_TIPO[idx % PIE_COLORS_TIPO.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(val: any, name: any, item: any) => [
                          `${val.toLocaleString('pt-BR')} títulos | R$ ${item.payload.volumeBi} bi (${item.payload.percent}%)`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-2 text-xs">
                {tipoDistribution.map((d, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: PIE_COLORS_TIPO[i % PIE_COLORS_TIPO.length] }}
                      />
                      <span className="text-slate-700 font-medium">{d.name}</span>
                    </div>
                    <span className="text-slate-600">
                      <strong>{d.count.toLocaleString('pt-BR')}</strong> ({d.percent}%) — <span className="text-slate-500">R$ {d.volumeBi} bi</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* CARD 3: INDEXADORES */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                    <TrendingUp size={18} className="text-sky-600" />
                    Indexadores de Mercado
                  </h3>
                </div>

                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={indexadorDistribution}
                        dataKey="count"
                        nameKey="name"
                        innerRadius={50}
                        outerRadius={75}
                        paddingAngle={3}
                      >
                        {indexadorDistribution.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS_INDEX[idx % PIE_COLORS_INDEX.length]} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(val: any, name: any, item: any) => [
                          `${val.toLocaleString('pt-BR')} ativos (${item.payload.percent}%)`,
                          name
                        ]}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                {indexadorDistribution.map((d, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ background: PIE_COLORS_INDEX[i % PIE_COLORS_INDEX.length] }}
                      />
                      <span className="text-slate-700">{d.name}</span>
                    </div>
                    <span className="text-slate-600">
                      <strong>{d.count.toLocaleString('pt-BR')}</strong> ({d.percent}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </section>
      )}

      {/* ================= GRÁFICO 4: MATURITY & CASHFLOW WALL (CRONOGRAMA DE AMORTIZAÇÕES E CUPONS) ================= */}
      {!loading && (
        <section className="container mx-auto px-4">
          <div className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-5 sm:space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
                  <CalendarDays size={22} className="text-blue-600" />
                  Fluxo de Vencimentos & Pagamentos da Dívida
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Distribuição {cashflowPeriodMode === 'MONTHLY' ? 'mês a mês dos próximos 24 meses' : 'ano a ano (2026 a 2045+)'} dos fluxos da dívida privada corporativa viva a preços de hoje (R$ Bi), segregando Vencimento Bullet vs. Amortizações Parciais vs. Juros/Cupons sobre o saldo remanescente.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Bullet Interativo de Cobertura de Ativos por Produto com Tooltip Popover */}
                <div className="relative group">
                  <button className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold transition cursor-pointer">
                    <Info size={14} className="text-blue-600" />
                    <span>Cobertura & Metodologia</span>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  </button>

                  {/* Popover Tooltip no Hover */}
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-[min(20rem,calc(100vw-2rem))] md:w-96 bg-slate-900 text-white rounded-xl shadow-2xl p-4 text-xs z-50 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto transition-all duration-200 border border-slate-700">
                    <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2.5">
                      <span className="font-bold text-slate-100 flex items-center gap-1.5">
                        <ShieldCheck size={16} className="text-emerald-400" />
                        Cobertura de Ativos por Produto
                      </span>
                      <span className="text-[10px] text-slate-400">Base Ativa</span>
                    </div>

                    <div className="space-y-2">
                      {cashflowWallData?.cobertura_produtos ? (
                        Object.entries(cashflowWallData.cobertura_produtos).map(([prod, cob]) => (
                          <div key={prod} className="flex items-center justify-between bg-slate-800/70 p-2 rounded-lg border border-slate-700/50">
                            <div>
                              <div className="font-semibold text-slate-200">{prod}</div>
                              <div className="text-[11px] text-slate-400">
                                {cob.total_ativos.toLocaleString('pt-BR')} ativos vivos • <span className="text-emerald-400 font-medium">{cob.pct_oficial}%</span> oficial
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-slate-100">
                                R$ {cob.volume_futuro_bi.toLocaleString('pt-BR')} Bi
                              </div>
                              <div className="text-[10px] text-slate-400">fluxo futuro</div>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-slate-400">Carregando métricas de cobertura...</div>
                      )}
                    </div>

                    {/* Divisão dos Pagamentos: Realizados no Histórico vs Previstos no Futuro */}
                    <div className="mt-3 pt-2.5 border-t border-slate-800 text-[11px] space-y-1.5">
                      <div className="text-slate-400 font-medium">Natureza dos Pagamentos na Base:</div>
                      <div className="flex justify-between items-center">
                        <span className="text-emerald-400 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          Realizados no Histórico:
                        </span>
                        <span className="font-semibold text-slate-200">
                          {cashflowWallData?.resumo_fluxos?.realizado?.total_eventos?.toLocaleString('pt-BR') || '103.845'} eventos liquidados
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-blue-400 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                          Previstos no Futuro:
                        </span>
                        <span className="font-semibold text-slate-200">
                          {cashflowWallData?.resumo_fluxos?.previsto?.total_eventos?.toLocaleString('pt-BR') || '140.055'} eventos a liquidar
                        </span>
                      </div>
                    </div>

                    {/* Nota Metodológica Institucional */}
                    <div className="mt-3 pt-2.5 border-t border-slate-800 text-[11px] space-y-1">
                      <div className="text-slate-300 font-semibold flex items-center gap-1.5">
                        <Info size={13} className="text-blue-400" />
                        <span>Metodologia FixData:</span>
                      </div>
                      <p className="text-[10px] text-slate-400 leading-relaxed">
                        Fluxos projetados a preços de hoje sobre o saldo devedor atual (VNA ANBIMA para Debêntures e Valor dos Certificados CVM Res. 60 para CRI/CRA, sem compor inflação futura), com amortizações sobre o saldo remanescente, expurgo de resgates antecipados e exclusão de debêntures de leasing bancário.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Seletor de Periodicidade (Ano a Ano vs Mês a Mês) */}
                <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-semibold">
                  <button
                    onClick={() => setCashflowPeriodMode('YEARLY')}
                    className={`px-3 py-1 rounded-md transition ${
                      cashflowPeriodMode === 'YEARLY'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Ano a Ano
                  </button>
                  <button
                    onClick={() => setCashflowPeriodMode('MONTHLY')}
                    className={`px-3 py-1 rounded-md transition ${
                      cashflowPeriodMode === 'MONTHLY'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mês a Mês (24M)
                  </button>
                </div>

                {/* Seletor de Base do Cashflow Wall */}
                <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-semibold">
                  <button
                    onClick={() => setMaturityWallFilter('ALL')}
                    className={`px-3 py-1 rounded-md transition ${
                      maturityWallFilter === 'ALL'
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Títulos em Circulação ({(cashflowWallData?.metadata?.total_ativos_vivos ?? ativosVivos.length).toLocaleString('pt-BR')})
                  </button>
                  <button
                    onClick={() => setMaturityWallFilter('B3_ONLY')}
                    className={`px-3 py-1 rounded-md transition ${
                      maturityWallFilter === 'B3_ONLY'
                        ? 'bg-white text-emerald-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Mercado B3 ({ativosVivosB3.length.toLocaleString('pt-BR')})
                  </button>
                </div>

                {/* Legenda das Pilhas e Linha de Acumulado */}
                <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-600">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-blue-700" />
                    Vencimentos (Resgate Bullet)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-sky-400" />
                    Amortizações Periódicas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-amber-500" />
                    Juros & Cupons
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 font-bold">
                    <span className="w-4 h-0.5 rounded-full bg-emerald-500" />
                    Acumulado (Eixo Dir.)
                  </span>
                </div>
              </div>
            </div>

            <div className="h-60 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={maturityWall}
                  margin={
                    isMobile
                      ? { top: 12, right: 8, left: -8, bottom: 16 }
                      : { top: 20, right: 35, left: 10, bottom: cashflowPeriodMode === 'MONTHLY' ? 18 : 5 }
                  }
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey={cashflowPeriodMode === 'MONTHLY' ? 'label' : 'ano'}
                    stroke="#64748b"
                    fontSize={isMobile ? 9 : (cashflowPeriodMode === 'MONTHLY' ? 10 : 11)}
                    tickLine={false}
                    interval={isMobile ? 'preserveStartEnd' : 0}
                    minTickGap={isMobile ? 22 : 5}
                    angle={isMobile ? -35 : (cashflowPeriodMode === 'MONTHLY' ? -35 : -45)}
                    textAnchor={isMobile || cashflowPeriodMode === 'MONTHLY' || cashflowPeriodMode === 'YEARLY' ? 'end' : 'middle'}
                    height={isMobile ? 38 : (cashflowPeriodMode === 'MONTHLY' ? 45 : 35)}
                  />
                  <YAxis
                    yAxisId="left"
                    stroke="#64748b"
                    fontSize={isMobile ? 10 : 12}
                    width={isMobile ? 46 : 60}
                    tickLine={false}
                    unit=" bi"
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="#10b981"
                    fontSize={12}
                    tickLine={false}
                    unit=" bi"
                    hide={isMobile}
                  />
                  <RechartsTooltip
                    cursor={{ fill: '#f8fafc' }}
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload as CashflowItem;
                        return (
                          <div className="bg-slate-900 text-white p-3.5 rounded-xl shadow-xl border border-slate-700 text-xs space-y-1.5">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-1 gap-4">
                              <span className="font-bold text-slate-100">
                                {cashflowPeriodMode === 'MONTHLY' ? `Mês ${data.label || label}` : `Ano ${label}`}
                              </span>
                              <span className="text-[10px] text-blue-400 bg-blue-950/80 px-1.5 py-0.5 rounded border border-blue-800/50">
                                Fluxo Previsto
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 text-slate-300">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded bg-blue-600" />
                                Vencimento (Resgate Bullet):
                              </span>
                              <span className="font-semibold text-slate-100">
                                R$ {data.vencimentoBi !== undefined ? data.vencimentoBi : (data.amortizacaoBi || 0)} Bi
                              </span>
                            </div>
                            {Boolean(data.amortizacaoBi && data.vencimentoBi !== undefined && data.amortizacaoBi > 0) && (
                              <div className="flex items-center justify-between gap-4 text-slate-300">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded bg-sky-400" />
                                  Amortizações Periódicas:
                                </span>
                                <span className="font-semibold text-slate-100">R$ {data.amortizacaoBi} Bi</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-4 text-slate-300">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded bg-amber-500" />
                                Juros & Cupons Projetados:
                              </span>
                              <span className="font-semibold text-slate-100">R$ {data.jurosBi} Bi</span>
                            </div>
                            <div className="border-t border-slate-800 pt-1.5 flex items-center justify-between gap-4 font-bold text-slate-100">
                              <span>Compromisso {cashflowPeriodMode === 'MONTHLY' ? 'Mensal' : 'Anual'} Total:</span>
                              <span className="text-blue-400">R$ {data.totalBi} Bi</span>
                            </div>
                            {data.acumuladoBi !== undefined && (
                              <div className="flex items-center justify-between gap-4 font-bold text-emerald-400 pt-1 border-t border-slate-800/80">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                  Volume Acumulado até o período:
                                </span>
                                <span>R$ {data.acumuladoBi.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bi</span>
                              </div>
                            )}
                            <div className="text-[10px] text-slate-400 flex items-center justify-between pt-1 border-t border-slate-800/60 gap-4">
                              <span className="text-blue-300 font-semibold">
                                📌 {data.titulosVencendo?.toLocaleString('pt-BR') || 0} títulos vencem {cashflowPeriodMode === 'MONTHLY' ? 'no mês' : 'no ano'}
                              </span>
                              <span>{data.quantidade?.toLocaleString('pt-BR') || 0} com pagamentos</span>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Bar yAxisId="left" dataKey="vencimentoBi" name="Vencimento (Resgate Bullet)" fill="#1d4ed8" stackId="cf" radius={[0, 0, 0, 0]} maxBarSize={cashflowPeriodMode === 'MONTHLY' ? 22 : 36} />
                  <Bar yAxisId="left" dataKey="amortizacaoBi" name="Amortizações Periódicas" fill="#38bdf8" stackId="cf" radius={[0, 0, 0, 0]} maxBarSize={cashflowPeriodMode === 'MONTHLY' ? 22 : 36} />
                  <Bar yAxisId="left" dataKey="jurosBi" name="Juros & Cupons Projetados" fill="#f59e0b" stackId="cf" radius={[4, 4, 0, 0]} maxBarSize={cashflowPeriodMode === 'MONTHLY' ? 22 : 36} />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="acumuladoBi"
                    name="Volume Acumulado"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 2.5, fill: '#10b981' }}
                    activeDot={{ r: 5, fill: '#10b981', stroke: '#fff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      {/* ================= DESTAQUES DE MERCADO & TOP EMISSORES ================= */}
      {!loading && (
        <section className="container mx-auto px-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            {/* TOP SPREADS NO MERCADO SECUNDÁRIO (OPORTUNIDADES DE RETORNO) */}
            <div className="bg-white p-4 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Flame size={20} className="text-amber-500" />
                  Maiores Spreads Indicativos (IPCA + Prêmio vs NTN-B)
                </h3>
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  Rating AAA
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-slate-500 text-xs font-semibold uppercase">
                    <tr>
                      <th className="p-2.5">Ticker</th>
                      <th className="p-2.5">Devedor</th>
                      <th className="p-2.5">Rating</th>
                      <th className="p-2.5">Vencimento</th>
                      <th className="p-2.5 text-right">Spread vs NTN-B</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {topSpreads.map((item, i) => {
                      const a = item.asset;
                      const spread = item.secSpread * 100;
                      const norm = a.rating_normalizado || normalizeRating(a.rating);
                      return (
                        <tr key={i} className="hover:bg-slate-50 transition">
                          <td className="p-2.5 font-bold">
                            <Link to={assetPath(a.ticker)} className="text-blue-600 hover:underline">
                              {a.ticker}
                            </Link>
                          </td>
                          <td className="p-2.5 text-slate-700 max-w-[140px] truncate" title={a.issuer}>
                            {a.issuer || '-'}
                          </td>
                          <td className="p-2.5">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-bold border ${getRatingBadgeClass(norm)}`}>
                              {norm}
                            </span>
                          </td>
                          <td className="p-2.5 text-slate-600 font-mono text-xs whitespace-nowrap tabular-nums">{a.vencimento || '-'}</td>
                          <td className="p-2.5 text-right">
                            <span className="font-bold text-emerald-600 block">+{spread.toFixed(2)}%</span>
                            <span className="text-[10px] text-slate-400 font-medium whitespace-nowrap">
                              IPCA+{item.secRate.toFixed(2).replace('.', ',')}% · {item.secSource}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* TOP 6 MAIORES EMISSORES / GRUPOS CORPORATIVOS */}
            <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Building2 size={20} className="text-blue-600" />
                    Top Devedores Corporativos em Circulação
                  </h3>
                  <span className="text-[11px] text-slate-500 font-medium">Exclui Securitizadoras e Bancos/Leasing</span>
                </div>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setTopDebtorsMode('grupo')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                      topDebtorsMode === 'grupo'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Por Grupo
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopDebtorsMode('emissor')}
                    className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                      topDebtorsMode === 'emissor'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Por Emissor
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                {topDebtorsMode === 'grupo'
                  ? topGrupos.map((item, idx) => (
                      <Link
                        key={item.slug}
                        to={`/grupo/${item.slug}/`}
                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition group cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-6 h-6 shrink-0 rounded-full bg-blue-100 text-blue-800 font-bold text-xs flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors flex items-center gap-1.5 truncate">
                              {item.name}
                              <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                            </p>
                            <p className="text-xs text-slate-500">
                              {item.count} títulos ativos
                              {item.issuersCount > 1 && ` • ${item.issuersCount} emissores`}
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="text-sm font-extrabold text-slate-900">R$ {item.volumeBi} bi</p>
                          <p className="text-xs text-slate-400 group-hover:text-blue-600 font-medium">
                            Ver Grupo →
                          </p>
                        </div>
                      </Link>
                    ))
                  : topEmissores.map((item, idx) => {
                      const matchedRaioXCnpj = resolveRaioXCnpj(raioxIndex, { cnpj: item.cnpj, issuer: item.name });
                      const destLink = matchedRaioXCnpj
                        ? `/raiox-devedor/?cnpj=${matchedRaioXCnpj}`
                        : `/negocios/?search=${encodeURIComponent(item.name)}`;
                      return (
                        <Link
                          key={idx}
                          to={destLink}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-50 hover:bg-blue-50/70 transition group cursor-pointer"
                        >
                          <div className="flex items-center gap-3">
                            <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-800 font-bold text-xs flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition-colors">
                              {idx + 1}
                            </span>
                            <div>
                              <p className="text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors flex items-center gap-1.5">
                                {item.name}
                                <ArrowUpRight size={13} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                              </p>
                              <p className="text-xs text-slate-500">{item.count} títulos emitidos</p>
                            </div>
                          </div>

                          <div className="text-right">
                            <p className="text-sm font-extrabold text-slate-900">R$ {item.volumeBi} bi</p>
                            <p className="text-xs text-slate-400 group-hover:text-blue-600 font-medium">
                              {matchedRaioXCnpj ? 'Ver Raio-X →' : 'Ver Negócios →'}
                            </p>
                          </div>
                        </Link>
                      );
                    })}
              </div>
            </div>

          </div>
        </section>
      )}

      {/* ================= SEÇÃO DE DISTRESS & RECUPERAÇÃO JUDICIAL (FARIA LIMA MONITOR) ================= */}
      {!loading && (
        <section className="container mx-auto px-4">
          <div className="bg-gradient-to-br from-rose-950 via-slate-900 to-slate-950 p-6 md:p-8 rounded-3xl border border-rose-900/40 shadow-xl text-white space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold uppercase tracking-wider mb-2">
                  <AlertTriangle size={14} className="text-rose-400" />
                  Monitor de Crédito Distressed & Special Situations
                </div>
                <h2 className="text-xl md:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                  Empresas em Recuperação Judicial & Falência
                </h2>
                <p className="text-xs md:text-sm text-slate-300 mt-1 max-w-3xl">
                  Rastreamento automatizado de devedores e emissores sob regime judicial de insolvência (CVM / ANBIMA / B3) com volume em aberto e documentos oficiais.
                </p>
              </div>

              <Link
                to="/charts/"
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition shadow-lg flex items-center gap-1.5"
              >
                <span>Filtrar no Dashboard</span>
                <ArrowUpRight size={16} />
              </Link>
            </div>

            {/* Mini KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-rose-900/30">
              <div className="bg-white/5 backdrop-blur p-4 rounded-2xl border border-white/10">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Emissores em RJ / Falência</p>
                <p className="text-2xl font-black text-rose-400 mt-1">
                  {distressSummary?.total_empresas_rj || 65}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Identificados pela CVM & ANBIMA</p>
              </div>

              <div className="bg-white/5 backdrop-blur p-4 rounded-2xl border border-white/10">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Títulos de Crédito em Risco</p>
                <p className="text-2xl font-black text-amber-400 mt-1">
                  {distressSummary?.total_ativos_rj || 79}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Debêntures e CRIs/CRAs afetados</p>
              </div>

              <div className="bg-white/5 backdrop-blur p-4 rounded-2xl border border-white/10">
                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Volume Total em Circulação</p>
                <p className="text-2xl font-black text-white mt-1">
                  R$ {((distressSummary?.volume_total_rj || 9800000000) / 1e9).toFixed(2)} Bi
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">Volume emitido em aberto</p>
              </div>
            </div>

            {/* Lista dos Principais Casos */}
            {distressSummary?.top_casos && distressSummary.top_casos.length > 0 && (
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Principais Casos Corporativos no Mercado
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {distressSummary.top_casos.slice(0, 6).map((caso, i) => (
                    <div
                      key={i}
                      className="p-3.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex flex-col justify-between space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded bg-rose-500/30 text-rose-300 border border-rose-500/40 text-[10px] font-extrabold">
                              {caso.tipo_evento || 'Recuperação Judicial'}
                            </span>
                            {caso.data_evento && (
                              <span className="text-[10px] text-slate-400">
                                {caso.data_evento}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-white leading-tight" title={caso.razao_social}>
                            {caso.razao_social}
                          </p>
                        </div>

                        {caso.link_documento && (
                          <a
                            href={caso.link_documento}
                            target="_blank"
                            rel="noreferrer"
                            className="text-slate-400 hover:text-white p-1"
                            title="Ver Fato Relevante Oficial na CVM"
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/10 text-xs">
                        <div className="flex items-center gap-1 flex-wrap">
                          {caso.tickers?.slice(0, 3).map(tk => (
                            <Link
                              key={tk}
                              to={assetPath(tk)}
                              className="font-mono font-bold text-[11px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 hover:bg-blue-500/40"
                            >
                              {tk}
                            </Link>
                          ))}
                          {caso.tickers && caso.tickers.length > 3 && (
                            <span className="text-[10px] text-slate-400 font-mono">
                              +{caso.tickers.length - 3}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <p className="font-extrabold text-white">
                            R$ {((caso.volume_emitido || 0) / 1e9).toFixed(2)} Bi
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= EXPLORAR POR CATEGORIA, SETORES & EMISSORES ================= */}
      <section className="container mx-auto px-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
              Explorar por Categoria, Setores & Emissores
            </h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Catálogos públicos organizados de ativos vigentes, setores ANBIMA e companhias emissoras.
            </p>
          </div>
          <a
            href="/emissores/"
            className="text-xs font-bold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1"
          >
            <span>Ver Diretório de Emissores</span>
            <ArrowRight size={14} />
          </a>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <a
            href="/debentures/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-blue-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">Instrumento</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-blue-600">Debêntures</h3>
            <p className="text-[11px] text-slate-500">Papéis ativos & liquidez B3</p>
          </a>

          <a
            href="/debentures-incentivadas/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-emerald-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Isento de IR</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-emerald-700">Lei 12.431/11</h3>
            <p className="text-[11px] text-slate-500">Debêntures incentivadas</p>
          </a>

          <a
            href="/cri/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-violet-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-violet-600 uppercase tracking-wider">Imobiliário</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-violet-700">CRIs Ativos</h3>
            <p className="text-[11px] text-slate-500">Recebíveis imobiliários</p>
          </a>

          <a
            href="/cra/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-teal-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-teal-600 uppercase tracking-wider">Agronegócio</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-teal-700">CRAs Ativos</h3>
            <p className="text-[11px] text-slate-500">Recebíveis do agro</p>
          </a>

          <a
            href="/setores/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-indigo-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider">ANBIMA</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-indigo-700">Setores</h3>
            <p className="text-[11px] text-slate-500">Energia, saneamento e mais</p>
          </a>

          <a
            href="/emissores/"
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-amber-400 hover:shadow-sm transition group space-y-1"
          >
            <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">Companhias</span>
            <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-amber-700">Emissores</h3>
            <p className="text-[11px] text-slate-500">Top 500 devedores ativos</p>
          </a>
        </div>
      </section>

      {/* ================= WATCHLIST ================= */}
      <section className="container mx-auto px-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-extrabold text-slate-900">
            Sua Carteira de Monitoramento (Watchlist)
          </h2>
        </div>

        {!loading && <Watchlist assets={assets} />}
      </section>

      <div className="container mx-auto px-4 flex justify-center">
        <Link
          to="/charts/"
          className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-blue-400 text-slate-700 hover:text-blue-700 text-xs sm:text-sm font-semibold shadow-xs transition"
        >
          <Download size={16} />
          <span>Base Completa disponível para Download em .CSV gratuitamente após o login</span>
          <ArrowUpRight size={15} />
        </Link>
      </div>

      {/* ================= MODAL DE AVISO: MERCADO PRIMÁRIO ================= */}
      {showPrimaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl p-6 space-y-4 relative">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-blue-600 font-bold text-xs uppercase tracking-wider">
                <Sparkles size={14} />
                <span>Novo Módulo</span>
              </div>
              <button
                onClick={handleClosePrimaryModal}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                title="Fechar"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-slate-900">
                Mercado Primário
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Acompanhe o pipeline de ofertas públicas de Debêntures, CRIs e CRAs registradas na CVM antes mesmo da listagem no secundário.
              </p>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <Link
                to="/primary/"
                onClick={handleClosePrimaryModal}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition"
              >
                <span>Acessar Primário</span>
                <ArrowRight size={15} />
              </Link>
              <button
                onClick={handleClosePrimaryModal}
                className="px-4 py-2.5 rounded-xl text-slate-600 hover:bg-slate-100 font-medium text-sm transition cursor-pointer"
              >
                Agora não
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default Home;
