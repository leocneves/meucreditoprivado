import React, { useEffect, useState } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { fetchCSV, Asset, PriceRecord, Emitter, PaymentEvent, AssetDocument, IssuerDocument, normalizeRating, getRatingBadgeClass, getTipoBadgeClass } from '../utils/csv';
import { cleanCnpj14, normCompanyKey, isSecuritizadoraName, getCachedRaioXIndex, loadRaioXIndex, resolveRaioXCnpj, RaioXIndex } from '../utils/raioxLookup';
import { assetPath, slugify } from '../utils/urls';
import ChartComponent from '../components/ChartComponent';
import SectorOriginTooltip from '../components/SectorOriginTooltip';
import { ArrowLeft, Star, FileText, Calendar, Percent, Building2, Globe, ExternalLink, ShieldCheck, Receipt, CalendarDays, CheckCircle2, Clock, Sparkles, AlertTriangle, TrendingUp, Tag, Landmark, Layers, FileDown, FolderOpen, ArrowRight, Activity, ArrowLeftRight, Calculator, HelpCircle, Info, Users } from 'lucide-react';

// Componente de Tooltip Interativo (Hover) com terminologia transparente de mercado financeiro
const InfoTooltip: React.FC<{ text: string }> = ({ text }) => {
  return (
    <span className="relative group inline-flex items-center ml-1 align-middle cursor-help">
      <HelpCircle size={13} className="text-slate-400 group-hover:text-blue-600 transition-colors" />
      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 w-64 sm:w-72 p-2.5 text-xs font-normal text-white bg-slate-900/95 backdrop-blur-md rounded-xl shadow-2xl border border-slate-700/80 leading-relaxed text-left normal-case">
        {text}
        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
      </span>
    </span>
  );
};

// Componente de Tooltip para blocos escuros (Dark Cards)
const InfoTooltipDark: React.FC<{ text: string }> = ({ text }) => {
  return (
    <span className="relative group inline-flex items-center ml-1 align-middle cursor-help">
      <HelpCircle size={13} className="text-slate-400 group-hover:text-blue-400 transition-colors" />
      <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 w-64 sm:w-72 p-2.5 text-xs font-normal text-slate-100 bg-slate-800/98 backdrop-blur-md rounded-xl shadow-2xl border border-slate-600/90 leading-relaxed text-left normal-case">
        {text}
        <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
      </span>
    </span>
  );
};

const getPublicoAlvoBadge = (pa?: string) => {
  if (!pa || pa === 'Não Informado') {
    return {
      label: 'Público Não Informado',
      className: 'bg-slate-100 text-slate-600 border-slate-200',
    };
  }
  const low = pa.toLowerCase();
  if (low.includes('geral') || low.includes('varejo')) {
    return {
      label: 'Público Geral',
      className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    };
  }
  if (low.includes('pós lock-up') || low.includes('pos lock-up')) {
    return {
      label: 'Investidor Qualificado (Pós Lock-up)',
      className: 'bg-blue-50 text-blue-800 border-blue-300',
    };
  }
  if (low.includes('qualificado')) {
    return {
      label: 'Investidor Qualificado',
      className: 'bg-indigo-50 text-indigo-800 border-indigo-300',
    };
  }
  if (low.includes('profissional')) {
    return {
      label: 'Investidor Profissional',
      className: 'bg-purple-50 text-purple-800 border-purple-300',
    };
  }
  return {
    label: pa,
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  };
};

const cleanIntegerStr = (val?: string | number) => {
  if (val === undefined || val === null || val === '') return '';
  const s = String(val).trim();
  if (s === '-' || s.toLowerCase() === 'nan' || s.toLowerCase() === 'none') return '';
  if (s.endsWith('.0')) return s.slice(0, -2);
  const n = Number(s);
  if (!isNaN(n) && Number.isInteger(n)) return String(n);
  return s;
};

const getPrazoAnosInfo = (vctoStr?: string) => {
  if (!vctoStr) return null;
  const parts = vctoStr.split('-');
  if (parts.length < 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  const vcto = new Date(y, m, d);
  if (isNaN(vcto.getTime())) return null;
  const now = new Date();
  const diffMs = vcto.getTime() - now.getTime();
  if (diffMs <= 0) return { anosStr: 'Vencido', diasStr: '0 dias', isVencido: true };
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  const diffYears = diffDays / 365.25;
  return {
    anosStr: `${diffYears.toFixed(1).replace('.', ',')} anos`,
    diasStr: `${diffDays} dias corridos`,
    isVencido: false
  };
};

const matchEmitter = (issuers: Emitter[], asset: Asset): Emitter | null => {
  const issuerName = (asset.issuer || '').trim();
  const cnpjClean = cleanCnpj14(asset.cnpj_emissor);
  const isCriCra = ['CRI', 'CRA'].includes((asset.tipo || '').trim().toUpperCase());
  const issIsSec = isSecuritizadoraName(issuerName);

  // 1. Para CRI/CRA cujo issuer é o devedor (não securitizadora), prioriza nome do devedor ou aliases
  if (isCriCra && !issIsSec && issuerName && !['nan', 'none', '-', ''].includes(issuerName.toLowerCase()) && !issuerName.toLowerCase().includes('pulverizad')) {
    const target = issuerName.toLowerCase();
    const targetNorm = normCompanyKey(issuerName);
    const byName = issuers.find(e => {
      const rs = (e.razao_social || '').trim().toLowerCase();
      const nf = (e.nome_fantasia || '').trim().toLowerCase();
      if (rs === target || nf === target || (targetNorm && (normCompanyKey(e.razao_social) === targetNorm || normCompanyKey(e.nome_fantasia) === targetNorm))) {
        return true;
      }
      if (targetNorm && e.aliases) {
        return e.aliases.split('|').some(al => normCompanyKey(al) === targetNorm);
      }
      return false;
    });
    if (byName && !isSecuritizadoraName(byName.razao_social, byName.setor)) {
      return byName;
    }
  }

  // 2. Busca por CNPJ de 14 dígitos
  if (cnpjClean) {
    const byCnpj = issuers.find(e => cleanCnpj14(e.cnpj) === cnpjClean);
    if (byCnpj && !(isCriCra && !issIsSec && isSecuritizadoraName(byCnpj.razao_social, byCnpj.setor))) {
      return byCnpj;
    }
  }

  // 2.5 Busca por CD_CVM
  const assetCdCvm = String(asset.cd_cvm || '').split('.')[0].trim();
  if (assetCdCvm && !['nan', 'none', '0', ''].includes(assetCdCvm)) {
    const byCdCvm = issuers.find(e => String(e.cd_cvm || '').split('.')[0].trim() === assetCdCvm && !isSecuritizadoraName(e.razao_social, e.setor));
    if (byCdCvm) return byCdCvm;
  }

  // 3. Busca por nome exato, normalizado ou aliases (sem match frouxo de substring)
  if (issuerName && !['nan', 'none', '-', ''].includes(issuerName.toLowerCase())) {
    const target = issuerName.toLowerCase();
    const targetNorm = normCompanyKey(issuerName);
    const exactOrNorm = issuers.find(e => {
      const rs = (e.razao_social || '').trim().toLowerCase();
      const nf = (e.nome_fantasia || '').trim().toLowerCase();
      if (rs === target || nf === target || (targetNorm && (normCompanyKey(e.razao_social) === targetNorm || normCompanyKey(e.nome_fantasia) === targetNorm))) {
        return true;
      }
      if (targetNorm && e.aliases) {
        return e.aliases.split('|').some(al => normCompanyKey(al) === targetNorm);
      }
      return false;
    });
    if (exactOrNorm) return exactOrNorm;

    // 4. Busca por raiz de CNPJ (8 dígitos, exceto securitizadoras)
    if (cnpjClean) {
      const root8 = cnpjClean.slice(0, 8);
      const byRoot = issuers.find(e => {
        const ec = cleanCnpj14(e.cnpj);
        return ec.slice(0, 8) === root8 && !isSecuritizadoraName(e.razao_social, e.setor);
      });
      if (byRoot) return byRoot;
    }

    return {
      cnpj: asset.cnpj_emissor || '-',
      cnpj_formatado: asset.cnpj_emissor || '-',
      razao_social: issuerName,
      nome_fantasia: issuerName,
      setor: asset.setor || 'Crédito Privado',
      tipo_emissor: 'Emissor / Devedor',
      situacao_cvm: 'Ativo',
      descricao: `Emissor/Devedor registrado no mercado de Crédito Privado para a emissão de ${asset.tipo || 'Títulos'} (${asset.ticker}).`
    };
  }

  return null;
};

// Cache em memória para navegação SPA instantânea (0ms) entre ativos
const assetMemoryCache = new Map<string, any>();

const getPreloadedPayload = (targetKey: string, cleanTargetKey: string) => {
  if (typeof document === 'undefined') return null;
  const preloadedEl = document.getElementById('__PRELOADED_ASSET__');
  if (preloadedEl && preloadedEl.textContent) {
    try {
      const payload = JSON.parse(preloadedEl.textContent);
      if (payload && payload.asset) {
        const pTk = (payload.asset.ticker || '').trim().toUpperCase();
        const pIsin = (payload.asset.isin || '').trim().toUpperCase();
        const pTkClean = pTk.replace(/[\s\-]/g, '');
        const pIsinClean = pIsin.replace(/[\s\-]/g, '');

        if (pTk === targetKey || pIsin === targetKey || 
            (cleanTargetKey && (pTkClean === cleanTargetKey || pIsinClean === cleanTargetKey))) {
          return payload;
        }
      }
    } catch (e) {}
  }
  return null;
};

interface RelatedAssetItem {
  ticker: string;
  tipo: string;
  issuer: string;
  vencimento?: string;
}

const AssetPage: React.FC = () => {
  const { ticker } = useParams<{ ticker: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const targetKey = decodeURIComponent(ticker || '').trim().toUpperCase();
  const cleanTargetKey = targetKey.replace(/[\s\-]/g, '');

  const initialPayload = assetMemoryCache.get(targetKey) || 
                         assetMemoryCache.get(cleanTargetKey) || 
                         getPreloadedPayload(targetKey, cleanTargetKey);

  const [asset, setAsset] = useState<Asset | null>(initialPayload ? initialPayload.asset : null);
  const [emitter, setEmitter] = useState<Emitter | null>(initialPayload ? initialPayload.emitter : null);
  const [raioxCnpj, setRaioxCnpj] = useState<string | null>(initialPayload && 'raiox_cnpj' in initialPayload ? initialPayload.raiox_cnpj : null);
  const [raioxIndex, setRaioxIndex] = useState<RaioXIndex | null>(getCachedRaioXIndex());
  const [prices, setPrices] = useState<PriceRecord[]>(initialPayload ? (initialPayload.prices || []) : []);
  const [paymentEvents, setPaymentEvents] = useState<PaymentEvent[]>(initialPayload ? (initialPayload.paymentEvents || []) : []);
  const [documents, setDocuments] = useState<AssetDocument[]>(initialPayload ? (initialPayload.documents || []) : []);
  const [relatedIssuer, setRelatedIssuer] = useState<RelatedAssetItem[]>(initialPayload?.relatedIssuer || []);
  const [relatedSector, setRelatedSector] = useState<RelatedAssetItem[]>(initialPayload?.relatedSector || []);
  const [issuerSlug, setIssuerSlug] = useState<string | null>(initialPayload?.issuerSlug || null);
  const [sectorSlug, setSectorSlug] = useState<string | null>(initialPayload?.sectorSlug || null);
  const [filterType, setFilterType] = useState<'ALL' | 'JUROS' | 'AMORTIZACAO' | 'FUTUROS'>('ALL');
  const [docFilter, setDocFilter] = useState<'ALL' | 'PROSPECTO' | 'RELATORIO' | 'ASSEMBLEIA'>('ALL');
  const [docTab, setDocTab] = useState<'EMISSAO' | 'EMISSOR'>('EMISSAO');
  const [issuerDocs, setIssuerDocs] = useState<IssuerDocument[]>([]);
  const [issuerDocFilter, setIssuerDocFilter] = useState<'ALL' | 'DEBENTURES' | 'FATOS' | 'BALANCOS' | 'ASSEMBLEIA'>('ALL');
  const [loading, setLoading] = useState(!initialPayload);
  const [isFavorite, setIsFavorite] = useState(false);

  const rawCdCvmForDocs = cleanIntegerStr(asset?.cd_cvm || emitter?.cd_cvm);
  const cdCvmDigitsForDocs = rawCdCvmForDocs.replace(/\D/g, '');
  const cdCvmNumForDocs = cdCvmDigitsForDocs ? String(parseInt(cdCvmDigitsForDocs, 10)) : '';

  useEffect(() => {
    let active = true;
    if (!cdCvmNumForDocs || cdCvmNumForDocs === '0' || cdCvmNumForDocs === 'NaN') {
      setIssuerDocs([]);
      return;
    }
    const cachedIssuer = (window as any).__issuerDocsCache?.get?.(cdCvmNumForDocs);
    if (cachedIssuer) {
      setIssuerDocs(cachedIssuer);
      return;
    }
    fetch(`/data/issuer_docs/${encodeURIComponent(cdCvmNumForDocs)}.json`)
      .then(async (resp) => {
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || ct.includes('text/html')) return [];
        const data = await resp.json();
        return Array.isArray(data) ? (data as IssuerDocument[]) : [];
      })
      .then((list) => {
        if (!active) return;
        if (!(window as any).__issuerDocsCache) {
          (window as any).__issuerDocsCache = new Map<string, IssuerDocument[]>();
        }
        (window as any).__issuerDocsCache.set(cdCvmNumForDocs, list);
        setIssuerDocs(list);
      })
      .catch(() => {
        if (active) setIssuerDocs([]);
      });
    return () => {
      active = false;
    };
  }, [cdCvmNumForDocs]);

  useEffect(() => {
    if (documents.length === 0 && issuerDocs.length > 0) {
      setDocTab('EMISSOR');
    } else if (documents.length > 0) {
      setDocTab('EMISSAO');
    }
  }, [targetKey, documents.length, issuerDocs.length]);

  useEffect(() => {
    let active = true;
    loadRaioXIndex().then((idx) => {
      if (active) setRaioxIndex(idx);
    });
    return () => {
      active = false;
    };
  }, []);

  const formatDatePretty = (dateStr?: string | null) => {
    if (!dateStr) return "-";

    const s = dateStr.trim();
    let date: Date | null = null;

    // Formato brasileiro DD/MM/YYYY[ HH:MM[:SS]]
    const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s.*)?$/);
    if (brMatch) {
      date = new Date(Number(brMatch[3]), Number(brMatch[2]) - 1, Number(brMatch[1]));
    } else {
      // Formato ISO YYYY-MM-DD[ HH:MM[:SS]] ou YYYY-MM-DDTHH:MM...
      const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[\sT].*)?$/);
      if (isoMatch) {
        date = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
      } else {
        // Formato MM/YYYY
        const mmYyyyMatch = s.match(/^(\d{2})\/(\d{4})$/);
        if (mmYyyyMatch) {
          date = new Date(Number(mmYyyyMatch[2]), Number(mmYyyyMatch[1]) - 1, 1);
        }
      }
    }

    if (!date || isNaN(date.getTime())) return "-";

    return date.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  };

  const formatDurationDisplay = (dur?: string | number | null) => {
    if (!dur) return "-";
    const d = Number(dur);
    if (isNaN(d) || d <= 0) return "-";
    return `${d.toFixed(2)} anos`;
  };

  const formatVolumeDisplay = (vol?: string | number | null) => {
    if (!vol) return "-";
    const v = Number(vol);
    if (isNaN(v) || v <= 0) return "-";
    if (v >= 1e9) {
      return `R$ ${(v / 1e9).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Bi`;
    }
    return `R$ ${(v / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MM`;
  };

  const formatPUParDisplay = (pu?: string | number | null) => {
    if (!pu) return "-";
    const p = Number(String(pu).replace(',', '.'));
    if (isNaN(p) || p <= 0) return "-";
    return `R$ ${p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatPUMercadoDisplay = (pu?: string | number | null) => {
    if (!pu) return "-";
    const p = Number(String(pu).replace(',', '.'));
    if (isNaN(p) || p <= 0) return "-";
    return `R$ ${p.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  const formatTaxaValue = (taxa?: string | number | null, indexador?: string | null) => {
    if (taxa === null || taxa === undefined || taxa === '' || taxa === 'nan' || taxa === 'None') {
      return null;
    }
    const s = String(taxa).trim();
    if (s.toLowerCase() === 'nan' || s.toLowerCase() === 'none' || s === '-') return null;
    const taxaNum = Number(s.replace('%', '').replace(',', '.').trim());
    if (isNaN(taxaNum)) {
      return s !== '-' && s !== 'nan' ? s : null;
    }

    const idx = (indexador || '').trim();
    const idxUp = idx.toUpperCase();

    if (idxUp.includes('IPCA') || idxUp.includes('IGP')) {
      return `${idx} + ${taxaNum.toFixed(2)}% a.a.`;
    }
    if (idx.includes('DI%') || idx.includes('%CDI') || idx === '%DI' || idx.includes('% DI')) {
      return `${taxaNum.toFixed(2)}% do CDI`;
    }
    if (idx.includes('DI+') || idx.includes('CDI+')) {
      return `CDI + ${taxaNum.toFixed(2)}% a.a.`;
    }
    if (idxUp.includes('PRE') || idxUp.includes('PRÉ') || idxUp === 'PRÉ') {
      return `${taxaNum.toFixed(2)}% a.a. Pré`;
    }
    if (idx) {
      if (taxaNum > 25 && (idxUp.includes('DI') || idxUp.includes('CDI'))) {
        return `${taxaNum.toFixed(2)}% do CDI`;
      }
      return `${idx} + ${taxaNum.toFixed(2)}%`.trim();
    }
    return `${taxaNum.toFixed(2)}% a.a.`;
  };

  const formatTaxaDisplay = (a: Asset) => {
    const idx = (a.indexador || '').trim();
    const tMercado = a.taxa_mercado || a.taxa_ativo;
    const tEmissao = a.taxa_emissao;
    const taxaNum = tMercado ? Number(tMercado) : (tEmissao ? Number(tEmissao) : null);
    
    if (taxaNum === null || isNaN(taxaNum)) {
      return idx || 'A definir';
    }

    if (idx.includes('IPCA') || idx.includes('IGP')) {
      return `${idx} + ${taxaNum.toFixed(2)}% a.a.`;
    }
    if (idx.includes('DI%') || idx.includes('%CDI') || idx === '%DI') {
      return `${taxaNum.toFixed(2)}% do CDI`;
    }
    if (idx.includes('DI+') || idx.includes('CDI+')) {
      return `CDI + ${taxaNum.toFixed(2)}% a.a.`;
    }
    if (idx.includes('PRE') || idx.includes('PRÉ') || idx === 'Pré') {
      return `${taxaNum.toFixed(2)}% a.a. Pré`;
    }
    return `${idx} ${taxaNum > 0 ? `+ ${taxaNum.toFixed(2)}%` : ''}`.trim();
  };

  const applyLoadedData = (payload: {
    asset: Asset;
    prices?: PriceRecord[];
    emitter?: Emitter | null;
    raiox_cnpj?: string | null;
    paymentEvents?: PaymentEvent[];
    documents?: AssetDocument[];
    aiSummary?: string | null;
    relatedIssuer?: RelatedAssetItem[];
    relatedSector?: RelatedAssetItem[];
    issuerSlug?: string | null;
    sectorSlug?: string | null;
  }) => {
    const found = payload.asset;
    const canonicalTickerLower = (found.ticker || targetKey).trim().toLowerCase();
    const canonicalPath = assetPath(canonicalTickerLower);
    if (location.pathname !== canonicalPath) {
      navigate(`${canonicalPath}${location.search}${location.hash}`, { replace: true });
    }
    setAsset(found);
    setPrices(payload.prices || []);
    setEmitter(payload.emitter || null);
    setRaioxCnpj('raiox_cnpj' in payload ? (payload.raiox_cnpj || null) : null);
    setRelatedIssuer(Array.isArray(payload.relatedIssuer) ? payload.relatedIssuer : []);
    setRelatedSector(Array.isArray(payload.relatedSector) ? payload.relatedSector : []);
    setIssuerSlug(payload.issuerSlug || null);
    setSectorSlug(payload.sectorSlug || null);

    const assetEvents = [...(payload.paymentEvents || [])];
    assetEvents.sort((a, b) => (a.data_evento || '').localeCompare(b.data_evento || ''));
    setPaymentEvents(assetEvents);

    const assetDocs = [...(payload.documents || [])];
    assetDocs.sort((a, b) => {
      const da = (a.data_entrega || a.data_referencia || '').trim();
      const db = (b.data_entrega || b.data_referencia || '').trim();
      return db.localeCompare(da);
    });
    setDocuments(assetDocs);

    // SEO dinâmico por ativo (preservando metadados estruturais de alta qualidade)
    const tipoStr = found.tipo || 'Título';
    const tickerStr = (found.ticker || canonicalTickerLower.toUpperCase()).trim();
    const tipoPrefix = tickerStr.toUpperCase().startsWith(tipoStr.toUpperCase()) ? '' : `${tipoStr} `;
    const rawIssuerName = payload.emitter?.razao_social || found.issuer || '';
    const issuerDisp = rawIssuerName.length > 28 ? `${rawIssuerName.slice(0, 26).trim()}…` : rawIssuerName;
    const vctoStr = String(found.vencimento || '').trim();
    const vctoYear = /^\d{4}/.test(vctoStr) ? `Vcto ${vctoStr.slice(0, 4)}` : '';
    const normR = found.rating_normalizado || normalizeRating(found.rating);
    const featParts = [
      found.indexador && found.indexador !== '-' ? found.indexador : '',
      vctoYear,
      normR && normR !== 'Sem Rating' ? `Rating ${normR}` : (found.spread ? 'Spread NTN-B' : 'Histórico B3')
    ].filter(Boolean);
    document.title = `${tipoPrefix}${tickerStr}${issuerDisp ? ` (${issuerDisp})` : ''}${featParts.length ? ` — ${featParts.join(', ')}` : ''} | FIXDATA`;

    const spreadNum = found.spread !== undefined && found.spread !== null && !isNaN(Number(found.spread)) ? (Number(found.spread) * 100).toFixed(2) : null;
    const summaryForGoogle =
      payload.aiSummary ||
      `O ativo ${tickerStr} é um título de crédito privado do tipo ${tipoStr} emitido por ${rawIssuerName || 'Emissor Privado'}${found.indexador && found.indexador !== '-' ? `, indexado a ${found.indexador}` : ''}${vctoStr ? `, com vencimento em ${vctoStr}` : ''}.${normR && normR !== 'Sem Rating' ? ` Rating normalizado: ${normR}.` : ''} Dados analíticos consolidados via FIXDATA (fixdatabrasil.com.br).`;
    const descText = payload.aiSummary
      ? payload.aiSummary.slice(0, 240)
      : `Consulte dados de mercado de ${tipoStr} ${tickerStr}${rawIssuerName ? ` emitido por ${rawIssuerName}` : ''}. Indexador ${found.indexador || '-'}, vencimento ${vctoStr || '-'}${normR && normR !== 'Sem Rating' ? `, rating ${normR}` : ''}${spreadNum ? `, spread de ${spreadNum}%` : ''}. Acompanhe taxas ANBIMA, negócios B3 e fluxo de pagamentos no FIXDATA.`;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', descText);
    }

    const canonicalUrl = `https://fixdatabrasil.com.br/asset/${canonicalTickerLower}/`;
    const metaCan = document.querySelector('link[rel="canonical"]');
    if (metaCan) {
      metaCan.setAttribute('href', canonicalUrl);
    }

    let metaRobots = document.querySelector('meta[name="robots"]');
    if (!metaRobots) {
      metaRobots = document.createElement('meta');
      metaRobots.setAttribute('name', 'robots');
      document.head.appendChild(metaRobots);
    }
    metaRobots.setAttribute('content', String(found.status_ativo || '').trim() === 'Ativo' ? 'index, follow' : 'noindex, follow');

    const rawModDate = [found.data_ultimo_negocio, (found as any).data_anbima, found.data_emissao]
      .map((d) => String(d || '').trim().slice(0, 10))
      .find((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

    const additionalProperty: Array<{ '@type': string; name: string; value: string }> = [];
    if (found.indexador && found.indexador !== '-') {
      additionalProperty.push({ '@type': 'PropertyValue', name: 'Indexador', value: String(found.indexador) });
    }
    if (vctoStr && vctoStr !== '-') {
      additionalProperty.push({ '@type': 'PropertyValue', name: 'Vencimento', value: vctoStr });
    }
    if (normR && normR !== 'Sem Rating' && normR !== '-') {
      additionalProperty.push({ '@type': 'PropertyValue', name: 'Rating Nacional', value: String(normR) });
    }
    if (found.setor && found.setor !== '-') {
      additionalProperty.push({ '@type': 'PropertyValue', name: 'Setor ANBIMA', value: String(found.setor) });
    }
    if (spreadNum) {
      additionalProperty.push({ '@type': 'PropertyValue', name: 'Spread', value: `${spreadNum}%` });
    }

    let ldEl = document.getElementById('fixdata-asset-ldjson') as HTMLScriptElement | null;
    if (!ldEl) {
      ldEl = document.createElement('script');
      ldEl.id = 'fixdata-asset-ldjson';
      ldEl.type = 'application/ld+json';
      document.head.appendChild(ldEl);
    }
    ldEl.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          url: canonicalUrl,
          name: document.title,
          ...(rawModDate ? { dateModified: rawModDate } : {}),
          inLanguage: 'pt-BR',
        },
        {
          '@type': 'FinancialProduct',
          name: `${tipoPrefix}${tickerStr}${rawIssuerName ? ` (${rawIssuerName})` : ''}`,
          identifier: tickerStr,
          ...(found.isin && found.isin !== '-' ? { isin: found.isin } : {}),
          description: descText,
          abstract: summaryForGoogle,
          ...(rawModDate ? { dateModified: rawModDate } : {}),
          ...(additionalProperty.length ? { additionalProperty } : {}),
          url: canonicalUrl,
          category: tipoStr,
          provider: {
            '@type': 'Organization',
            name: rawIssuerName || 'Emissor Privado',
            ...(payload.issuerSlug ? { url: `https://fixdatabrasil.com.br/emissor/${payload.issuerSlug}/` } : {}),
          },
        },
      ],
    });
  };

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      // Bloqueia códigos sintéticos gerados incorretamente no passado
      if (targetKey.startsWith('CRI_') || targetKey.startsWith('CRA_') || targetKey.startsWith('DEB_') || targetKey === '-' || targetKey === '0') {
        if (!isMounted) return;
        setAsset(null);
        setLoading(false);
        return;
      }

      // 1. FAST PATH 1: Cache em memória (0ms - instantâneo entre cliques)
      const cached = assetMemoryCache.get(targetKey) || assetMemoryCache.get(cleanTargetKey);
      if (cached && cached.asset) {
        applyLoadedData(cached);
        if (!isMounted) return;
        setLoading(false);
        return;
      }

      // 2. FAST PATH 2: Pré-carregado no HTML SSR da página (0ms de rede)
      const preloaded = getPreloadedPayload(targetKey, cleanTargetKey);
      if (preloaded && preloaded.asset) {
        assetMemoryCache.set(targetKey, preloaded);
        if (cleanTargetKey) assetMemoryCache.set(cleanTargetKey, preloaded);
        applyLoadedData(preloaded);
        if (!isMounted) return;
        setLoading(false);
        return;
      }

      try {
        setLoading(true);

        // 3. FAST PATH 3: Busca JSON individual pré-processado (~10 KB em vez de 90 MB)
        const tryKeys = [cleanTargetKey, targetKey].filter(Boolean);
        for (const k of tryKeys) {
          try {
            const jsonResp = await fetch(`/data/assets/${encodeURIComponent(k)}.json`);
            const cType = jsonResp.headers.get('content-type') || '';
            if (jsonResp.ok && !cType.includes('text/html')) {
              const rawText = await jsonResp.text();
              const payload = JSON.parse(rawText.replace(/\bNaN\b/g, 'null'));
              if (payload && payload.asset) {
                assetMemoryCache.set(targetKey, payload);
                if (cleanTargetKey) assetMemoryCache.set(cleanTargetKey, payload);
                applyLoadedData(payload);
                if (!isMounted) return;
                setLoading(false);
                return;
              }
            }
          } catch (eJson) {}
        }

        // 4. FALLBACK RÁPIDO: Se não houver JSON individual, busca APENAS o cadastro mestre (5 MB)
        // NÃO baixa cricra_documents (47MB) nem schedules (25MB) para não travar a experiência
        const [assetsData, emittersData] = await Promise.all([
          fetchCSV<Asset>('/data/assets_master.csv').catch(() => []),
          fetchCSV<Emitter>('/data/emitters_master.csv').catch(() => [])
        ]);

        if (!isMounted) return;

        const found = assetsData.find(a => {
          const tk = (a.ticker || '').trim().toUpperCase();
          const isin = (a.isin || '').trim().toUpperCase();
          const tkClean = tk.replace(/[\s\-]/g, '');
          const isinClean = isin.replace(/[\s\-]/g, '');
          return tk === targetKey || isin === targetKey || 
                 (cleanTargetKey.length > 0 && (tkClean === cleanTargetKey || isinClean === cleanTargetKey));
        });

        if (found) {
          const matched = matchEmitter(emittersData || [], found);
          const minimalPayload = {
            asset: found,
            emitter: matched,
            prices: [],
            paymentEvents: [],
            documents: []
          };
          applyLoadedData(minimalPayload);
          setLoading(false);

          // 5. LAZY BACKGROUND: Carrega histórico complementar em segundo plano sem bloquear a tela
          const foundTicker = (found.ticker || '').trim().toUpperCase();
          const foundIsin = (found.isin || '').trim().toUpperCase();
          Promise.all([
            fetchCSV<PriceRecord>('/data/prices.csv').catch(() => []),
            fetchCSV<PaymentEvent>('/data/payment_schedules.csv').catch(() => []),
            fetchCSV<AssetDocument>('/data/cricra_documents.csv').catch(() => [])
          ]).then(([pricesData, schedulesData, docsData]) => {
            if (!isMounted) return;
            const assetPrices = (pricesData || []).filter(p => {
              if (!p) return false;
              const pTk = (p.ticker || '').trim().toUpperCase();
              const pIsin = (p.isin || '').trim().toUpperCase();
              return (foundTicker && pTk === foundTicker) || (foundIsin && (pTk === foundIsin || pIsin === foundIsin));
            });
            const assetEvents = (schedulesData || []).filter(e => {
              if (!e) return false;
              const eTk = (e.ticker || '').trim().toUpperCase();
              const eIsin = ((e as any).isin || (e as any).ISIN || '').trim().toUpperCase();
              return (foundTicker && eTk === foundTicker) || (foundIsin && (eTk === foundIsin || eIsin === foundIsin));
            });
            const assetDocs = (docsData || []).filter(d => {
              if (!d) return false;
              const dTk = (d.ticker || '').trim().toUpperCase();
              const dIsin = (d.isin || '').trim().toUpperCase();
              return (foundTicker && dTk === foundTicker) || (foundIsin && (dTk === foundIsin || dIsin === foundIsin));
            });

            const fullPayload = {
              asset: found,
              emitter: matched,
              prices: assetPrices,
              paymentEvents: assetEvents,
              documents: assetDocs
            };
            assetMemoryCache.set(targetKey, fullPayload);
            applyLoadedData(fullPayload);
          }).catch(() => {});
        }

        const saved = localStorage.getItem('watchlist');
        if (saved) {
          const watchlist = (JSON.parse(saved) as string[]).map(t => (t || '').trim().toUpperCase());
          const curTicker = (ticker || '').trim().toUpperCase();
          const cachedAsset = assetMemoryCache.get(targetKey)?.asset;
          const curIsin = (cachedAsset?.isin || '').trim().toUpperCase();
          setIsFavorite(watchlist.includes(curTicker) || (!!curIsin && watchlist.includes(curIsin)));
        }
      } catch (err) {
        console.error("Error loading asset detail", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, [ticker]);

  useEffect(() => {
    if (!loading && !asset) {
      let metaRobots = document.querySelector('meta[name="robots"]');
      if (!metaRobots) {
        metaRobots = document.createElement('meta');
        metaRobots.setAttribute('name', 'robots');
        document.head.appendChild(metaRobots);
      }
      metaRobots.setAttribute('content', 'noindex, nofollow');
    }
  }, [loading, asset]);

  const toggleFavorite = () => {
    const targetTicker = (asset?.ticker || ticker || '').trim().toUpperCase();
    if (!targetTicker) return;

    const saved = localStorage.getItem('watchlist');
    let watchlist = saved ? (JSON.parse(saved) as string[]) : [];
    const isinTarget = (asset?.isin || '').trim().toUpperCase();

    if (isFavorite) {
      watchlist = watchlist.filter(t => {
        const up = (t || '').trim().toUpperCase();
        return up !== targetTicker && up !== isinTarget;
      });
    } else {
      const upList = watchlist.map(t => (t || '').trim().toUpperCase());
      if (!upList.includes(targetTicker)) {
        watchlist.push(targetTicker);
      }
    }

    localStorage.setItem('watchlist', JSON.stringify(watchlist));
    setIsFavorite(!isFavorite);
    window.dispatchEvent(new Event('fixdata-watchlist-update'));
  };

  if (loading) return <div className="p-10 text-center text-slate-600 font-semibold">Carregando dados do ativo...</div>;

  if (!asset) return (
    <div className="p-10 text-center space-y-4">
      <p className="text-xl font-bold text-slate-800">Ativo não encontrado na base de dados.</p>
      <Link to="/" className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white font-bold rounded-xl shadow-sm hover:bg-blue-700 transition">
        <ArrowLeft size={16} /> Voltar para a busca
      </Link>
    </div>
  );

  const normRating = asset.rating_normalizado || normalizeRating(asset.rating);

  const tMercadoVal = asset.taxa_mercado || asset.taxa_negocio_b3 || asset.taxa_indicativa_anbima || (asset.taxa_ativo && asset.taxa_ativo !== asset.taxa_emissao ? asset.taxa_ativo : null);
  const taxaMercadoFormatted = formatTaxaValue(tMercadoVal, asset.indexador);

  const tEmissaoVal = asset.taxa_emissao || (asset.taxa_mercado ? null : asset.taxa_ativo);
  const taxaEmissaoFormatted = formatTaxaValue(tEmissaoVal, asset.indexador);

  const effectiveRaioXCnpj =
    raioxCnpj ||
    resolveRaioXCnpj(raioxIndex, {
      issuer: asset.issuer || emitter?.razao_social,
      cnpj: asset.cnpj_emissor,
      emitterCnpj: emitter?.cnpj,
      tipo: asset.tipo
    });
  const debtorRaioXLink = effectiveRaioXCnpj ? `/raiox-devedor/?cnpj=${effectiveRaioXCnpj}` : null;
  const prazoInfo = getPrazoAnosInfo(asset.vencimento);
  const categoryHubHref = (asset.tipo || '').toLowerCase().includes('deb')
    ? '/debentures/'
    : (asset.tipo || '').toUpperCase() === 'CRI'
    ? '/cri/'
    : (asset.tipo || '').toUpperCase() === 'CRA'
    ? '/cra/'
    : '/';
  const resolvedSectorSlug = sectorSlug || (asset.setor && !['Outros Serviços', 'Crédito Privado', 'Sem Setor Definido', '-'].includes(asset.setor) ? slugify(asset.setor) : null);

  return (
    <div className="container mx-auto px-4 py-8 space-y-8 max-w-7xl">

      {/* BARRA DE NAVEGAÇÃO SUPERIOR & ABAS DO ATIVO */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-3 sm:p-4 rounded-2xl border border-slate-200 shadow-xs">
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-300 font-bold text-xs sm:text-sm transition-all group shrink-0"
        >
          <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform text-blue-600" />
          Voltar para busca
        </Link>

        {/* ABAS / ATALHOS DO ATIVO */}
        <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto py-1">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-black shadow-xs border border-blue-200">
            <Tag size={13} />
            Ficha do Ativo
          </span>

          {debtorRaioXLink && (
            <Link
              to={debtorRaioXLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-xs font-bold transition border border-slate-200 hover:border-indigo-300 group"
              title="Ir para o Raio-X e Balanço do Devedor"
            >
              <Building2 size={13} className="text-indigo-600 group-hover:scale-110 transition-transform" />
              <span>Raio-X do Devedor</span>
              <span className="px-1.5 py-0.2 bg-indigo-600 text-white text-[9px] font-black rounded-full uppercase">Novo</span>
            </Link>
          )}

          {asset.grupo_slug && asset.grupo_economico && asset.grupo_economico.trim().toUpperCase() !== 'PULVERIZADO' && (
            <Link
              to={`/grupo/${asset.grupo_slug}/`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold transition border border-slate-200 hover:border-blue-300"
              title="Ver dívida consolidada, subsidiárias e vencimentos do Grupo Econômico"
            >
              <Building2 size={13} className="text-blue-600" />
              <span>Grupo: {asset.grupo_economico}</span>
            </Link>
          )}

          <Link
            to={`/negocios/?search=${encodeURIComponent(asset.ticker)}`}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold transition border border-slate-200 hover:border-blue-300"
            title="Ver histórico de negócios B3 deste ativo"
          >
            <ArrowLeftRight size={13} className="text-blue-600" />
            Negócios B3
          </Link>

          <a
            href="#secao-precos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 text-xs font-semibold transition border border-slate-200"
          >
            <TrendingUp size={13} className="text-slate-500" />
            Preços & Taxas
          </a>

          <a
            href="#secao-cronograma"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 text-xs font-semibold transition border border-slate-200"
          >
            <Receipt size={13} className="text-slate-500" />
            Cronograma
          </a>

          <a
            href="#secao-documentos"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 text-xs font-semibold transition border border-slate-200"
          >
            <FileText size={13} className="text-slate-500" />
            Documentos CVM
          </a>
        </div>

        <div className="flex items-center gap-2">
          {asset && (
            <Link
              to={`/calculadora/?ticker=${encodeURIComponent(asset.ticker)}`}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold bg-blue-50 text-blue-600 hover:bg-blue-100 border border-blue-200 transition shadow-xs"
              title="Simular este ativo na Calculadora de Equivalência e Gross-up"
            >
              <Calculator size={15} />
              <span>Simular na Calculadora</span>
            </Link>
          )}

          <button
            onClick={toggleFavorite}
            className={`flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs shrink-0 ${
              isFavorite
                ? 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Star size={16} className={isFavorite ? 'text-amber-500 fill-amber-400' : 'text-slate-400'} />
            {isFavorite ? 'Ativo Salvo' : 'Seguir Ativo'}
          </button>
        </div>
      </div>

      {/* ================= HERO CARD PRINCIPAL DO ATIVO ================= */}
      {(() => {
        const isResgatado = String(asset.flag_resgatado) === '1' || asset.status_ativo === 'Resgatado';
        const isInadimplente = asset.status_ativo === 'Inadimplente';
        const isVencido = !isResgatado && !isInadimplente && (String(asset.flag_vencido) === '1' || asset.status_ativo === 'Vencido');
        const dtResgFmt = asset.data_resgate && String(asset.data_resgate).trim() && String(asset.data_resgate).toLowerCase() !== 'nan'
          ? formatDatePretty(asset.data_resgate)
          : '';
        const ftResg = asset.fonte_resgate && String(asset.fonte_resgate).trim() && String(asset.fonte_resgate).toLowerCase() !== 'nan'
          ? String(asset.fonte_resgate).trim()
          : '';
        return (
      <div className="bg-white rounded-3xl p-4 sm:p-8 border border-slate-200 shadow-sm space-y-5 sm:space-y-6">
        {isResgatado && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 sm:p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950">
            <div className="flex items-start sm:items-center gap-2.5">
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs sm:text-sm leading-snug">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-200/80 text-amber-950 font-black text-[11px] uppercase tracking-wide mr-2">
                  Resgate Antecipado Confirmado
                </span>
                <span>
                  Liquidação antecipada confirmada{dtResgFmt ? ` em ${dtResgFmt}` : ''}{ftResg ? ` (Fonte: ${ftResg})` : ''}. Pagamentos futuros foram encerrados e removidos da agenda.
                </span>
              </div>
            </div>
          </div>
        )}
        {isInadimplente && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 sm:p-4 rounded-2xl bg-red-50 border border-red-200 text-red-950">
            <div className="flex items-start sm:items-center gap-2.5">
              <AlertTriangle size={18} className="text-red-600 shrink-0 mt-0.5 sm:mt-0" />
              <div className="text-xs sm:text-sm leading-snug">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-red-200/80 text-red-950 font-black text-[11px] uppercase tracking-wide mr-2">
                  Inadimplente / Vencimento Antecipado
                </span>
                <span>
                  Operação reportada como vencida antecipadamente ou inadimplente pela securitizadora. Pagamentos futuros previstos foram removidos da agenda.
                </span>
              </div>
            </div>
          </div>
        )}
        {isVencido && (
          <div className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm">
            <Clock size={16} className="text-slate-500 shrink-0" />
            <span>
              <strong className="uppercase text-[11px] tracking-wide mr-1.5 text-slate-800">Título Vencido:</strong>
              Prazo contratual encerrado em {formatDatePretty(asset.vencimento)}.
            </span>
          </div>
        )}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* IDENTIFICAÇÃO DO ATIVO (SEM TAGS POLUINDO O TOPO DO TICKER) */}
          <div className="space-y-1 min-w-0">
            <span className="text-xs font-mono font-bold text-slate-400 uppercase tracking-widest block">
              {asset.isin || 'Código do Ativo'}
            </span>
            <h1 className="text-3xl sm:text-5xl font-black text-slate-900 tracking-tight break-words">
              {asset.ticker}
            </h1>
            <p className="text-base sm:text-xl font-semibold text-slate-600 mt-1 break-words">
              {issuerSlug ? (
                <a href={`/emissor/${issuerSlug}/`} className="hover:text-blue-600 transition-colors">
                  {asset.issuer || 'Emissor Privado'}
                </a>
              ) : (
                asset.issuer || 'Emissor Privado'
              )}
            </p>
            {asset.grupo_slug && asset.grupo_economico && asset.grupo_economico.trim().toUpperCase() !== 'PULVERIZADO' && (
              <div className="pt-1">
                <Link
                  to={`/grupo/${asset.grupo_slug}/`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-semibold transition border border-slate-200 hover:border-blue-300"
                >
                  <Building2 size={12} className="text-blue-600 shrink-0" />
                  <span>Grupo Econômico: <strong className="font-bold">{asset.grupo_economico}</strong></span>
                </Link>
              </div>
            )}
          </div>

          {/* PAINEL DE COTAÇÕES E TAXAS (LAYOUT INSTITUCIONAL LIMPO E PROFISSIONAL) */}
          <div className="w-full lg:w-auto min-w-0 sm:min-w-[500px]">
            <div className="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 gap-4 sm:gap-6">
                {/* COLUNA 1: MERCADO SECUNDÁRIO */}
                <div className="flex flex-col justify-between space-y-3 sm:pr-2 min-w-0">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                        <TrendingUp size={14} className="text-blue-600 shrink-0" />
                        Mercado Secundário
                        <InfoTooltip text="Taxa apurada com base na mediana dos negócios na B3 ou taxa indicativa de fechamento ANBIMA." />
                      </span>
                      {asset.data_ultimo_negocio && (
                        <span className="text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md whitespace-nowrap tabular-nums shrink-0">
                          {formatDatePretty(asset.data_ultimo_negocio)}
                        </span>
                      )}
                    </div>
                    <p className="text-xl sm:text-3xl font-bold font-mono text-slate-900 tracking-tight whitespace-nowrap tabular-nums">
                      {taxaMercadoFormatted || 'Sem cotação'}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-medium inline-flex items-center">
                        PU Mercado:
                        <InfoTooltip text="Preço Unitário (PU) apurado nas negociações da B3 ou fechamento a mercado ANBIMA." />
                      </span>
                      <strong className="font-mono text-slate-900 whitespace-nowrap tabular-nums">
                        {formatPUMercadoDisplay(asset.pu_mercado_mediano || asset.pu_mercado || asset.pu)}
                      </strong>
                    </div>

                    {asset.agio_desagio_pct !== undefined && asset.agio_desagio_pct !== null && asset.agio_desagio_pct !== '' && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 font-medium inline-flex items-center">
                          Ágio / Deságio:
                          <InfoTooltip text="Variação percentual do PU de mercado em relação ao PU Par patrimonial ((PU Mercado / PU Par) - 1)." />
                        </span>
                        <span className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap tabular-nums ${
                          Number(asset.agio_desagio_pct) > 0 
                            ? 'text-blue-700 bg-blue-50 border border-blue-200' 
                            : (Number(asset.agio_desagio_pct) < 0 
                                ? 'text-amber-800 bg-amber-50 border border-amber-200' 
                                : 'text-slate-700 bg-slate-100 border border-slate-200')
                        }`}>
                          {Number(asset.agio_desagio_pct) > 0 ? '+' : ''}{Number(asset.agio_desagio_pct).toFixed(2)}%
                        </span>
                      </div>
                    )}

                    {(() => {
                      if (!asset.spread) return null;

                      const rawIdx = (asset.indexador || '').trim();
                      const idxUp = rawIdx.toUpperCase();

                      // Títulos em % do CDI (ex: 102% do CDI, 114.92% do CDI) não possuem Spread Over sobre curva de juros.
                      // O percentual apurado é uma proporção flutuante do CDI, não uma taxa aditiva linear.
                      const isDiPercent = idxUp === '%DI' || idxUp === 'DI%' || idxUp.includes('%CDI') || idxUp.includes('% CDI') || idxUp.includes('% DO CDI') || idxUp.includes('%DO CDI') || ((idxUp === 'DI' || idxUp === 'CDI') && !idxUp.includes('+') && !idxUp.includes('%') && Number(tMercadoVal || asset.taxa_emissao || 0) >= 70);

                      if (isDiPercent) return null;

                      const spreadNum = Number(asset.spread);
                      if (isNaN(spreadNum)) return null;

                      const isDiSpread = idxUp.includes('DI+') || idxUp.includes('CDI+') || idxUp === 'DI +' || idxUp === 'CDI +' || ((idxUp === 'DI' || idxUp === 'CDI') && !idxUp.includes('+') && !idxUp.includes('%'));
                      const isPre = idxUp.includes('PRE') || idxUp.includes('PRÉ') || idxUp === 'PRÉ' || idxUp === 'PRE';
                      const isIpca = idxUp.includes('IPCA') || idxUp.includes('IGP') || idxUp.includes('INPC');

                      let tooltipText = "Prêmio de crédito apurado em relação ao benchmark de duration equivalente.";
                      if (isIpca) {
                        const refStr = asset.ntnb_referencia ? ` (${formatDatePretty(asset.ntnb_referencia)}${asset.taxa_ntnb ? ` @ ${Number(asset.taxa_ntnb).toFixed(2)}%` : ''})` : '';
                        tooltipText = `Prêmio de crédito em relação à taxa soberana da NTN-B de vencimento equivalente${refStr}.`;
                      } else if (isPre) {
                        const refStr = asset.taxa_ntnb ? ` (@ ${Number(asset.taxa_ntnb).toFixed(2)}%)` : '';
                        tooltipText = `Prêmio de crédito em relação à curva soberana do DI Futuro de duration equivalente${refStr}.`;
                      } else if (isDiSpread) {
                        tooltipText = "Spread anual de crédito acima de 100% do CDI.";
                      }

                      const spreadPct = spreadNum * 100;
                      const isPositive = spreadPct >= 0;
                      const formattedSpread = `${isPositive ? '+' : ''}${spreadPct.toFixed(2)}%`;

                      return (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-500 font-medium inline-flex items-center">
                            Spread Over:
                            <InfoTooltip text={tooltipText} />
                          </span>
                          <span className={`font-mono text-[11px] font-bold px-1.5 py-0.5 rounded ${
                            isPositive 
                              ? 'text-emerald-800 bg-emerald-50 border border-emerald-200' 
                              : 'text-blue-700 bg-blue-50 border border-blue-200'
                          }`}>
                            {formattedSpread}
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* COLUNA 2: EMISSÃO CONTRATUAL */}
                <div className="flex flex-col justify-between space-y-3 pt-3 sm:pt-0 sm:pl-6 min-w-0">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                        <Percent size={14} className="text-slate-500 shrink-0" />
                        Emissão Contratual
                        <InfoTooltip text="Remuneração estipulada na escritura original do ativo." />
                      </span>
                      <span className="text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                        Escritura
                      </span>
                    </div>
                    <p className="text-xl sm:text-3xl font-bold font-mono text-slate-900 tracking-tight whitespace-nowrap tabular-nums">
                      {taxaEmissaoFormatted || (asset.indexador || '-')}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 font-medium inline-flex items-center">
                        PU Par:
                        <InfoTooltip text="Valor patrimonial integral do título na data presente (saldo principal amortizado somado aos juros e correção acumulados pro-rata die)." />
                      </span>
                      <strong className="font-mono text-slate-900 whitespace-nowrap tabular-nums">
                        {formatPUParDisplay(asset.pu_par || asset.pu_emissao || asset.pu)}
                      </strong>
                    </div>

                    {asset.vna && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 font-medium inline-flex items-center">
                          VNA Principal:
                          <InfoTooltip text="Valor Nominal Atualizado: Saldo devedor do principal do título após amortizações, sem juros acruados." />
                        </span>
                        <span className="font-mono text-slate-700 font-semibold whitespace-nowrap tabular-nums">
                          {formatPUParDisplay(asset.vna)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* GRID DE CARDS KPI (4 MÉTRICAS ESTRUTURAIS LIMPAS - SEM REPETIÇÃO) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3.5 pt-4 border-t border-slate-100">
          <div className="p-3 sm:p-3.5 bg-slate-50 rounded-2xl border border-slate-100 hover:border-blue-200 transition-colors min-w-0">
            <div className="flex items-center gap-1.5 text-blue-600 mb-1">
              <Percent size={16} />
              <span className="text-[11px] font-bold text-slate-400 uppercase">Indexador</span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 whitespace-nowrap truncate">{asset.indexador || '-'}</p>
            <span className="text-[11px] text-slate-400 font-medium">Contratual</span>
          </div>

          <div className="p-3 sm:p-3.5 bg-slate-50 rounded-2xl border border-slate-100 hover:border-indigo-200 transition-colors min-w-0">
            <div className="flex items-center justify-between gap-1 mb-1">
              <div className="flex items-center gap-1.5 text-indigo-600">
                <Clock size={16} />
                <span className="text-[11px] font-bold text-slate-400 uppercase">Duration</span>
              </div>
              <InfoTooltip text="Calculada pelo FIXDATA com base no fluxo de amortizações e cupons, ou obtida diretamente da ANBIMA quando disponível na precificação indicativa oficial." />
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
              {formatDurationDisplay(asset.duration)}
            </p>
            <span className="text-[11px] text-slate-400 font-medium">Dias Úteis / 252</span>
          </div>

          <div className="p-3 sm:p-3.5 bg-slate-50 rounded-2xl border border-slate-100 hover:border-emerald-200 transition-colors min-w-0">
            <div className="flex items-center gap-1.5 text-emerald-600 mb-1">
              <Calendar size={16} />
              <span className="text-[11px] font-bold text-slate-400 uppercase">Vencimento</span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 whitespace-nowrap tabular-nums">{formatDatePretty(asset.vencimento)}</p>
            <span className="text-[11px] text-emerald-700 font-bold">
              {prazoInfo ? `Prazo: ${prazoInfo.anosStr}` : 'Data Final'}
            </span>
          </div>

          <div className="p-3 sm:p-3.5 bg-slate-50 rounded-2xl border border-slate-100 hover:border-violet-200 transition-colors min-w-0">
            <div className="flex items-center gap-1.5 text-violet-600 mb-1">
              <Landmark size={16} />
              <span className="text-[11px] font-bold text-slate-400 uppercase">Volume Total</span>
            </div>
            <p className="text-sm sm:text-base font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
              {formatVolumeDisplay(asset.volume || asset.volume_emissao)}
            </p>
            <span className="text-[11px] text-slate-400 font-medium">Série Emitida</span>
          </div>
        </div>
      </div>
        );
      })()}

      {/* ================= ESPECIFICAÇÕES TÉCNICAS DO PAPEL ================= */}
      <div className="bg-slate-900 text-white p-4 sm:p-8 rounded-3xl shadow-xl space-y-5 sm:space-y-6 border border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <h3 className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5">
            <FileText size={20} className="text-blue-400" />
            Especificações Técnicas da Emissão
          </h3>
        </div>

        {/* ALERTA DE RECUPERAÇÃO JUDICIAL SE APLICÁVEL */}
        {asset.em_recuperacao_judicial === 'Sim' && (
          <div className="flex items-center gap-3 p-4 bg-rose-950/80 border border-rose-500/60 text-rose-200 rounded-2xl text-xs font-semibold">
            <AlertTriangle size={20} className="text-rose-400 shrink-0" />
            <div>
              <span className="font-black text-rose-300 uppercase tracking-wide mr-1.5">Alerta Crítico:</span>
              Emissor em Processo de Recuperação Judicial (RJ). Título sujeito a risco de reestruturação de dívida, haircut ou moratória contratual de fluxos.
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4 text-xs sm:text-sm">
          {/* 1. INSTRUMENTO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1.5">
              Instrumento
              <InfoTooltipDark text="Classe e modalidade jurídica do título de renda fixa corporativa (Debênture, CRI, CRA ou Nota Comercial)." />
            </span>
            <p className="text-sm font-bold text-blue-400 flex items-center gap-1.5">
              <Tag size={13} className="text-blue-400 shrink-0" />
              <span>{asset.tipo || 'Título de Crédito'}</span>
            </p>
          </div>

          {/* 2. RATING DE CRÉDITO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1.5">
              Rating de Crédito
              <InfoTooltipDark text="Rating de crédito normalizado na escala nacional pelo FIXDATA (S&P, Fitch, Moody's ou Austin), unificando variações e sufixos (.br, bra, etc.) para permitir comparação homogênea de risco de crédito." />
            </span>
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded text-xs font-black ${getRatingBadgeClass(normRating)}`}>
                {normRating}
              </span>
              {asset.agencia && asset.agencia !== '-' && (
                <span className="text-slate-300 text-xs font-medium">({asset.agencia})</span>
              )}
            </div>
            <span className="text-[10px] text-slate-400 font-medium block mt-1">Normalizado nacional</span>
          </div>

          {/* 3. TRATAMENTO TRIBUTÁRIO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1.5">
              Tratamento Tributário
              <InfoTooltipDark text="Títulos enquadrados na Lei 12.431/2011 contam com isenção total de Imposto de Renda para pessoas físicas residentes no Brasil." />
            </span>
            {asset.incentivada === 'Sim' ? (
              <p className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                <Sparkles size={13} className="text-emerald-400 shrink-0" />
                <span>Isento de IR (Lei 12.431)</span>
              </p>
            ) : (
              <p className="text-sm font-semibold text-slate-300">
                Tributado (Regressivo)
              </p>
            )}
          </div>

          {/* 4. PÚBLICO-ALVO CVM */}
          {(() => {
            const pa = asset.publico_alvo?.trim() || 'Não Informado';
            const isGeral = pa.toLowerCase().includes('geral') || pa.toLowerCase().includes('varejo');
            const isProf = pa.toLowerCase().includes('prof');
            return (
              <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
                <span className="text-slate-400 text-xs font-bold uppercase block mb-1.5">
                  Público-Alvo (CVM)
                  <InfoTooltipDark text="Regulação CVM 160 / 476: Define a classe de investidores habilitada para subscrição e negociação. Ofertas restritas contam com lock-up de 90 dias após distribuição para Investidores Qualificados." />
                </span>
                <p className={`text-sm font-bold flex items-center gap-1.5 ${
                  isGeral ? 'text-emerald-400' : (isProf ? 'text-purple-300' : 'text-blue-300')
                }`}>
                  <Users size={13} className="shrink-0" />
                  <span>{pa}</span>
                </p>
              </div>
            );
          })()}

          {/* 5. CÓDIGO ISIN */}
          <div className="p-3 sm:p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70 min-w-0">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Código ISIN
              <InfoTooltipDark text="Código internacional padrão ISO 6166 de 12 caracteres que identifica univocamente este título financeiro globalmente." />
            </span>
            <p className="font-mono text-[11px] sm:text-sm font-bold text-blue-300 break-all sm:break-normal">{asset.isin || '-'}</p>
          </div>

          {/* 6. EMISSÃO / SÉRIE */}
          {(() => {
            const em = cleanIntegerStr(asset.emissao);
            const se = cleanIntegerStr(asset.serie);
            const emText = em ? `${em}ª Emissão` : '-';
            const seText = se ? `${se}ª Série` : '-';
            return (
              <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
                <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
                  Emissão / Série
                  <InfoTooltipDark text="Número da emissão da companhia e série específica do título conforme averbado na CVM e B3." />
                </span>
                <p className="font-semibold text-slate-100">{emText} / {seText}</p>
              </div>
            );
          })()}

          {/* 7. DATA DE EMISSÃO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Data de Emissão
              <InfoTooltipDark text="Data formal de liquidação e início da fluência dos juros contratuais na CBLC/B3." />
            </span>
            <p className="font-semibold text-slate-100">{formatDatePretty(asset.data_emissao)}</p>
          </div>

          {/* 8. REF. BENCHMARK */}
          {(() => {
            const rawIdx = (asset.indexador || '').trim().toUpperCase();
            const isPre = rawIdx.includes('PRE') || rawIdx.includes('PRÉ');
            const isIpca = rawIdx.includes('IPCA') || rawIdx.includes('IGP');

            let cardTitle = "Ref. NTN-B (Benchmark)";
            let cardTip = "Título público Tesouro IPCA+ (NTN-B) soberano de vencimento correspondente utilizado como taxa livre de risco de referência para o cálculo do spread de crédito na mesma data.";

            if (isPre) {
              cardTitle = "Ref. DI Futuro (Benchmark)";
              cardTip = "Taxa soberana da curva de juros DI Futuro / ETTJ Pré correspondente à duration do ativo utilizada para o cálculo do spread de crédito.";
            } else if (!isIpca) {
              cardTitle = "Benchmark de Referência";
              cardTip = "Taxa soberana ou curva livre de risco utilizada para precificação e apuração de spread.";
            }

            const refDisplay = asset.ntnb_referencia 
              ? (isPre ? asset.ntnb_referencia : formatDatePretty(asset.ntnb_referencia)) 
              : '-';

            return (
              <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
                <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
                  {cardTitle}
                  <InfoTooltipDark text={cardTip} />
                </span>
                <p className="font-semibold text-slate-100">
                  {refDisplay}
                  {asset.taxa_ntnb && <span className="text-blue-300 ml-1 font-mono">({Number(asset.taxa_ntnb).toFixed(2)}%)</span>}
                </p>
              </div>
            );
          })()}

          {/* 9. PERIODICIDADE DE CUPONS */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Periodicidade de Cupons
              <InfoTooltipDark text="Frequência contratual de fluxo de pagamentos de juros estipulada na escritura (Semestral, Mensal, Anual ou No Vencimento/Bullet)." />
            </span>
            <p className="font-semibold text-slate-100">
              {(!asset.periodicidade_cupom || asset.periodicidade_cupom.toLowerCase() === 'nan' || asset.periodicidade_cupom.toLowerCase() === 'null' || asset.periodicidade_cupom.trim() === '' || asset.periodicidade_cupom === 'Não Informado') ? '-' : asset.periodicidade_cupom}
            </p>
          </div>

          {/* 10. PRÓXIMO CUPOM */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Próximo Cupom
              <InfoTooltipDark text="Data prevista para o próximo evento de pagamento de juros ou amortização de principal creditado em conta na CBLC." />
            </span>
            <p className="font-semibold text-emerald-400">
              {asset.data_proximo_cupom ? (
                formatDatePretty(asset.data_proximo_cupom)
              ) : (asset.periodicidade_cupom && (asset.periodicidade_cupom.toLowerCase().includes('bullet') || asset.periodicidade_cupom.toLowerCase().includes('vencimento'))) ? (
                `No Vencimento (${asset.vencimento ? formatDatePretty(asset.vencimento) : '-'})`
              ) : (
                '-'
              )}
            </p>
          </div>

          {/* 11. VNA / PU PAR */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              VNA / PU Par
              <InfoTooltipDark text="Comparativo entre VNA (saldo devedor limpo do principal já deduzidas amortizações) e PU Par (preço justo patrimonial com juros e correção monetária acumulados pro-rata die)." />
            </span>
            <p className="font-mono text-xs font-bold text-slate-100">
              {asset.vna ? `VNA: ${formatPUParDisplay(asset.vna)}` : 'VNA: -'}
              <br />
              <span className="text-indigo-300">{asset.pu_par ? `Par: ${formatPUParDisplay(asset.pu_par)}` : ''}</span>
            </p>
          </div>

          {/* 12. SETOR ECONÔMICO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase flex items-center gap-1.5 mb-1">
              <span>Setor Econômico</span>
              <SectorOriginTooltip
                origem={asset.origem_setor}
                confianca={asset.confianca_setor}
                setor={asset.setor}
                variant="dark"
                showBadge
              />
            </span>
            {resolvedSectorSlug ? (
              <a href={`/setores/${resolvedSectorSlug}/`} className="font-semibold text-blue-300 hover:underline">
                {asset.setor || 'Sem Setor Definido'}
              </a>
            ) : (
              <p className="font-semibold text-slate-100">{asset.setor || 'Sem Setor Definido'}</p>
            )}
          </div>

          {/* 13. AGENTE FIDUCIÁRIO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Agente Fiduciário
              <InfoTooltipDark text="Instituição financeira independente mandatada para proteger os interesses dos debenturistas e certificar covenants e pagamentos." />
            </span>
            <p className="font-semibold text-slate-100 truncate" title={asset.agente_fiduciario}>{asset.agente_fiduciario || '-'}</p>
          </div>

          {/* 14. COORDENADOR LÍDER */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Coordenador Líder
              <InfoTooltipDark text="Banco de investimento ou instituição responsável pela estruturação, sindicação e colocação da oferta no mercado." />
            </span>
            <p className="font-semibold text-slate-100 truncate" title={asset.coordenador_lider}>{asset.coordenador_lider || '-'}</p>
          </div>

          {/* 15. PRAZO ATÉ VENCIMENTO */}
          <div className="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70">
            <span className="text-slate-400 text-xs font-bold uppercase block mb-1">
              Prazo até Vencimento
              <InfoTooltipDark text="Tempo remanescente em anos corridos e dias até o vencimento e liquidação final do título." />
            </span>
            <p className="font-semibold text-emerald-400">
              {prazoInfo ? `${prazoInfo.anosStr} (${prazoInfo.diasStr})` : '-'}
            </p>
          </div>
        </div>
      </div>

        {/* ================= PERFIL DO EMISSOR / DEVEDOR ================= */}
        {(() => {
          const fallbackCnpj14 = cleanCnpj14(asset.cnpj_emissor);
          const hasRealIssuer = !!asset.issuer && !['nan', 'none', '-', '', 'emissor privado'].includes(asset.issuer.trim().toLowerCase()) && !asset.issuer.toLowerCase().includes('pulverizad') && !isSecuritizadoraName(asset.issuer);
          const effectiveEmitter: Emitter | null = emitter || (hasRealIssuer ? {
            cnpj: fallbackCnpj14 || '',
            cnpj_formatado: fallbackCnpj14 ? `${fallbackCnpj14.slice(0,2)}.${fallbackCnpj14.slice(2,5)}.${fallbackCnpj14.slice(5,8)}/${fallbackCnpj14.slice(8,12)}-${fallbackCnpj14.slice(12,14)}` : '-',
            cd_cvm: asset.cd_cvm ? String(asset.cd_cvm).split('.')[0] : undefined,
            razao_social: asset.issuer,
            setor: asset.setor || 'Sem Setor Definido',
            categoria_cvm: ['CRI', 'CRA'].includes((asset.tipo || '').toUpperCase()) ? 'Devedor (CRI/CRA)' : 'Emissor Privado',
            situacao_cvm: 'Ativo',
            tipo_emissor: ['CRI', 'CRA'].includes((asset.tipo || '').toUpperCase()) ? 'Devedor (CRI/CRA)' : 'Emissor / Devedor',
            descricao: `${asset.issuer} é o devedor/emissor vinculado à série ${asset.ticker}.`,
          } : null);
          if (!effectiveEmitter) return null;
          const cdCvmClean = String(effectiveEmitter.cd_cvm || asset.cd_cvm || '').split('.')[0].trim();
          const hasCdCvm = !!cdCvmClean && !['nan', 'none', '0', ''].includes(cdCvmClean);
          return (
          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className="px-2.5 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded-md uppercase tracking-wider">
                  {effectiveEmitter.tipo_emissor || 'Emissor / Devedor'}
                </span>
                <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">
                  {effectiveEmitter.razao_social || asset.issuer || effectiveEmitter.nome_fantasia}
                </h3>
                {effectiveEmitter.nome_fantasia && effectiveEmitter.razao_social && effectiveEmitter.nome_fantasia !== effectiveEmitter.razao_social && (
                  <p className="text-xs text-slate-500 font-medium mt-0.5">{effectiveEmitter.nome_fantasia}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {debtorRaioXLink ? (
                  <Link
                    to={debtorRaioXLink}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs sm:text-sm font-extrabold rounded-xl transition shadow-xs hover:shadow-md active:scale-95 group"
                    title="Abrir Demonstrações Financeiras, Balanço, Ratings e Risco no Raio-X do Devedor"
                  >
                    <Activity size={16} className="text-blue-200 group-hover:scale-110 transition-transform" />
                    <span>Ir para análise do devedor</span>
                    <ArrowRight size={14} className="text-blue-200 group-hover:translate-x-1 transition-transform" />
                  </Link>
                ) : (
                  <span
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 text-slate-400 border border-slate-200 text-xs font-semibold rounded-xl cursor-not-allowed select-none"
                    title="Este emissor/devedor não possui demonstrações financeiras abertas (DFP/ITR) registradas na CVM para o Raio-X do Devedor"
                  >
                    <Activity size={14} className="text-slate-400" />
                    <span>Sem análise de balanço CVM</span>
                  </span>
                )}

                {issuerSlug && (
                  <a
                    href={`/emissor/${issuerSlug}/`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold rounded-xl transition border border-slate-200 shadow-xs"
                  >
                    <Building2 size={15} className="text-blue-600" />
                    Ver todos os títulos do emissor
                    <ArrowRight size={13} />
                  </a>
                )}

                {effectiveEmitter.site_ri && (
                  <a
                    href={effectiveEmitter.site_ri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold rounded-xl transition border border-slate-200 shadow-xs"
                  >
                    <Globe size={15} />
                    Portal RI
                    <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-400 font-bold uppercase block mb-1">CNPJ do Emissor</span>
                <p className="font-mono text-sm font-bold text-slate-800">{effectiveEmitter.cnpj_formatado || effectiveEmitter.cnpj || '-'}</p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-400 font-bold uppercase flex items-center gap-1.5 mb-1">
                  <span>Setor de Atuação</span>
                  <SectorOriginTooltip
                    origem={(effectiveEmitter as any).origem_setor || asset.origem_setor}
                    confianca={(effectiveEmitter as any).confianca_setor || asset.confianca_setor}
                    setor={effectiveEmitter.setor}
                    variant="light"
                    showBadge
                  />
                </span>
                <p className="text-sm font-semibold text-slate-800">{effectiveEmitter.setor || 'Sem Setor Definido'}</p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-400 font-bold uppercase block mb-1">Registro CVM</span>
                <p className="text-sm font-medium text-slate-800">
                  {effectiveEmitter.categoria_cvm || 'Emissor Registrado'} — <span className="text-emerald-700 font-semibold">{effectiveEmitter.situacao_cvm || 'Ativo'}</span>
                  {hasCdCvm && <span className="ml-1.5 px-1.5 py-0.5 bg-blue-100 text-blue-800 rounded text-[11px] font-mono font-bold">CVM {cdCvmClean}</span>}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100">
                <span className="text-xs text-slate-400 font-bold uppercase block mb-1">Sede Corporativa</span>
                <p className="text-sm font-medium text-slate-800">
                  {effectiveEmitter.municipio ? `${effectiveEmitter.municipio} / ${effectiveEmitter.uf}` : (effectiveEmitter.uf || 'Brasil')}
                </p>
              </div>
            </div>

            {effectiveEmitter.descricao && (
              <div className="p-4 bg-slate-50/80 rounded-xl border border-slate-100 text-sm text-slate-600 leading-relaxed">
                <p className="font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
                  <Building2 size={16} className="text-blue-600" />
                  Sobre a Empresa:
                </p>
                <p>{effectiveEmitter.descricao}</p>
              </div>
            )}
          </div>
          );
        })()}

        {/* ================= HISTÓRICO DE PREÇOS E TAXAS ================= */}
        <div id="secao-precos">
          <ChartComponent 
            prices={prices} 
            ticker={asset.ticker} 
            indexador={asset.indexador}
          />
        </div>

        {/* ================= CRONOGRAMA DE CUPONS E AMORTIZAÇÕES ================= */}
        <div id="secao-cronograma" className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <span className="px-2.5 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded-md uppercase tracking-wider">
                Fluxo de Pagamentos & Cronograma
              </span>
              <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 flex items-center gap-2">
                <Receipt size={22} className="text-blue-600" />
                Agenda de Cupons e Amortizações
              </h3>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {paymentEvents.length} eventos registrados no histórico e projeção contratual
              </p>
            </div>

            {/* Filtros rápidos */}
            {paymentEvents.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600">
                <button
                  onClick={() => setFilterType('ALL')}
                  className={`px-3 py-1.5 rounded-lg transition ${filterType === 'ALL' ? 'bg-white text-blue-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                >
                  Todos ({paymentEvents.length})
                </button>
                <button
                  onClick={() => setFilterType('JUROS')}
                  className={`px-3 py-1.5 rounded-lg transition ${filterType === 'JUROS' ? 'bg-white text-blue-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                >
                  Cupons
                </button>
                <button
                  onClick={() => setFilterType('AMORTIZACAO')}
                  className={`px-3 py-1.5 rounded-lg transition ${filterType === 'AMORTIZACAO' ? 'bg-white text-blue-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                >
                  Amortizações
                </button>
                <button
                  onClick={() => setFilterType('FUTUROS')}
                  className={`px-3 py-1.5 rounded-lg transition ${filterType === 'FUTUROS' ? 'bg-white text-blue-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                >
                  Futuros
                </button>
              </div>
            )}
          </div>

          {/* Tabela (Desktop) e Cards (Mobile) */}
          {paymentEvents.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-sm">
              Nenhum evento de pagamento registrado para este ativo até o momento.
            </div>
          ) : (() => {
            const isResgatadoAsset = String(asset.flag_resgatado) === '1' || asset.status_ativo === 'Resgatado';
            const isInadimplenteAsset = asset.status_ativo === 'Inadimplente';
            const todayIso = new Date().toISOString().slice(0, 10);
            const filteredEvents = paymentEvents.filter(ev => {
              if ((isResgatadoAsset || isInadimplenteAsset) && (ev.status || '') === 'Previsto' && String(ev.data_evento || '') >= todayIso) {
                return false;
              }
              if (filterType === 'JUROS') {
                return (ev.tipo_evento || '').toLowerCase().includes('juros') || (ev.tipo_evento || '').toLowerCase().includes('cupom');
              }
              if (filterType === 'AMORTIZACAO') {
                return (ev.tipo_evento || '').toLowerCase().includes('amortiza') || (ev.tipo_evento || '').toLowerCase().includes('vencimento');
              }
              if (filterType === 'FUTUROS') {
                return (ev.status || '') === 'Previsto';
              }
              return true;
            });

            if (isResgatadoAsset && filteredEvents.length === 0) {
              return (
                <div className="p-6 text-center bg-amber-50/70 rounded-xl border border-amber-200 text-amber-900 text-xs sm:text-sm font-medium">
                  Eventos futuros encerrados devido ao resgate antecipado confirmado deste título.
                </div>
              );
            }

            return (
              <>
                {isResgatadoAsset && (
                  <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs font-medium">
                    Eventos futuros encerrados devido ao resgate antecipado — histórico liquidado preservado abaixo.
                  </div>
                )}
                {/* Card-View Mobile */}
                <div className="sm:hidden space-y-2.5 max-h-96 overflow-y-auto pr-0.5">
                  {filteredEvents.map((ev, idx) => {
                    const isLiquidado = ev.status === 'Liquidado';
                    const isJuros = (ev.tipo_evento || '').toLowerCase().includes('juros') || (ev.tipo_evento || '').toLowerCase().includes('cupom');
                    const isAmort = (ev.tipo_evento || '').toLowerCase().includes('amortiza');
                    return (
                      <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-800 whitespace-nowrap tabular-nums">
                            {formatDatePretty(ev.data_evento)}
                          </span>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            isJuros
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : isAmort
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}>
                            {ev.tipo_evento || 'Evento'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {ev.valor_real && Number(ev.valor_real) > 0
                              ? `R$ ${Number(ev.valor_real).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
                              : ev.taxa && Number(ev.taxa) > 0
                              ? `${Number(ev.taxa).toFixed(2)}%`
                              : isLiquidado ? '-' : 'A liquidar'}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            isLiquidado
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${isLiquidado ? 'bg-emerald-500' : 'bg-blue-500'}`}></span>
                            {ev.status || 'Previsto'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tabela Desktop */}
                <div className="hidden sm:block relative overflow-x-auto overflow-y-auto max-h-80 rounded-xl border border-slate-200 shadow-inner">
                  <table className="w-full text-left text-sm text-slate-600">
                    <thead className="text-xs uppercase bg-slate-100 text-slate-700 font-bold sticky top-0 z-10 shadow-sm border-b border-slate-200">
                      <tr>
                        <th scope="col" className="px-4 py-3">Data do Evento</th>
                        <th scope="col" className="px-4 py-3">Tipo de Evento</th>
                        <th scope="col" className="px-4 py-3 text-right">Taxa / %</th>
                        <th scope="col" className="px-4 py-3 text-right">Valor Pago (R$)</th>
                        <th scope="col" className="px-4 py-3 text-center">Status</th>
                        <th scope="col" className="px-4 py-3">Fonte</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredEvents.map((ev, idx) => {
                          const isLiquidado = ev.status === 'Liquidado';
                          const isJuros = (ev.tipo_evento || '').toLowerCase().includes('juros') || (ev.tipo_evento || '').toLowerCase().includes('cupom');
                          const isAmort = (ev.tipo_evento || '').toLowerCase().includes('amortiza');
                          
                          return (
                            <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                              <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                                {formatDatePretty(ev.data_evento)}
                              </td>
                              <td className="px-4 py-3">
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold ${
                                  isJuros
                                    ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                    : isAmort
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-purple-50 text-purple-700 border border-purple-200'
                                }`}>
                                  {ev.tipo_evento || 'Evento de Pagamento'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-slate-700">
                                {ev.taxa && Number(ev.taxa) > 0 ? `${Number(ev.taxa).toFixed(2)}%` : '-'}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                                {ev.valor_real && Number(ev.valor_real) > 0 ? (
                                  `R$ ${Number(ev.valor_real).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`
                                ) : (
                                  <span className="text-slate-400 font-normal text-xs">{isLiquidado ? '-' : 'A liquidar'}</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-center whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  isLiquidado
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-blue-50 text-blue-700 border border-blue-200'
                                }`}>
                                  <span className={`w-1.5 h-1.5 rounded-full ${isLiquidado ? 'bg-emerald-500' : 'bg-blue-500'}`}></span>
                                  {ev.status || 'Previsto'}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">
                                {ev.fonte || 'Cronograma Contratual'}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>

        {/* ================= DOCUMENTOS OFICIAIS (B3 FNET / CVM PRIMÁRIO / CVM RAD) ================= */}
        <div id="secao-documentos" className="bg-white p-4 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-md uppercase tracking-wider">
                  B3 FNET • CVM Primário • CVM RAD
                </span>
                <h3 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1 flex items-center gap-2">
                  <FileText size={22} className="text-emerald-600" />
                  Documentos Oficiais
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  {documents.length} documento(s) vinculado(s) à emissão
                  {issuerDocs.length > 0 ? ` • ${issuerDocs.length} arquivamento(s) corporativo(s) do emissor na CVM` : ''}
                </p>
              </div>

              {/* Abas Da Emissão vs Do Emissor */}
              {(issuerDocs.length > 0 || cdCvmNumForDocs) && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-bold text-slate-600">
                  <button
                    onClick={() => setDocTab('EMISSAO')}
                    className={`px-3 py-1.5 rounded-lg transition ${docTab === 'EMISSAO' ? 'bg-white text-emerald-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                  >
                    Da Emissão ({documents.length})
                  </button>
                  <button
                    onClick={() => setDocTab('EMISSOR')}
                    className={`px-3 py-1.5 rounded-lg transition ${docTab === 'EMISSOR' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                  >
                    Corporativos do Emissor • CVM ({issuerDocs.length})
                  </button>
                </div>
              )}
            </div>

            {docTab === 'EMISSAO' ? (
              <>
                {documents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-100 text-xs font-bold text-slate-600 w-fit">
                    <button
                      onClick={() => setDocFilter('ALL')}
                      className={`px-3 py-1.5 rounded-lg transition ${docFilter === 'ALL' ? 'bg-white text-emerald-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Todos ({documents.length})
                    </button>
                    <button
                      onClick={() => setDocFilter('PROSPECTO')}
                      className={`px-3 py-1.5 rounded-lg transition ${docFilter === 'PROSPECTO' ? 'bg-white text-emerald-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Prospectos & Escrituras
                    </button>
                    <button
                      onClick={() => setDocFilter('RELATORIO')}
                      className={`px-3 py-1.5 rounded-lg transition ${docFilter === 'RELATORIO' ? 'bg-white text-emerald-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Relatórios
                    </button>
                    <button
                      onClick={() => setDocFilter('ASSEMBLEIA')}
                      className={`px-3 py-1.5 rounded-lg transition ${docFilter === 'ASSEMBLEIA' ? 'bg-white text-emerald-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Assembleias
                    </button>
                  </div>
                )}

                {documents.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-sm">
                    Nenhum documento específico vinculado a esta emissão até o momento.
                    {issuerDocs.length > 0 && (
                      <button
                        onClick={() => setDocTab('EMISSOR')}
                        className="ml-2 text-indigo-600 font-bold hover:underline"
                      >
                        Ver {issuerDocs.length} documento(s) do emissor na CVM →
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="relative overflow-x-auto overflow-y-auto max-h-80 rounded-xl border border-slate-200 shadow-inner">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="text-xs uppercase bg-slate-100 text-slate-700 font-bold sticky top-0 z-10 shadow-sm border-b border-slate-200">
                        <tr>
                          <th scope="col" className="px-4 py-3">Data de Entrega</th>
                          <th scope="col" className="px-4 py-3">Categoria / Fonte</th>
                          <th scope="col" className="px-4 py-3">Tipo de Documento</th>
                          <th scope="col" className="px-4 py-3">Securitizadora / Origem</th>
                          <th scope="col" className="px-4 py-3 text-center">Download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {documents
                          .filter(doc => {
                            const t = (doc.tipo_documento || '').toLowerCase();
                            const c = (doc.categoria_documento || '').toLowerCase();
                            if (docFilter === 'PROSPECTO') {
                              return t.includes('prospecto') || t.includes('termo') || t.includes('lâmina') || t.includes('lamina') || t.includes('escritura') || t.includes('aditamento') || t.includes('aviso') || t.includes('anúncio') || t.includes('anuncio') || c.includes('oferta') || c.includes('escritura');
                            }
                            if (docFilter === 'RELATORIO') {
                              return t.includes('relatório') || t.includes('relatorio') || t.includes('demonstraç') || t.includes('demonstrac') || c.includes('relatório') || c.includes('informes');
                            }
                            if (docFilter === 'ASSEMBLEIA') {
                              return t.includes('ago') || t.includes('age') || t.includes('agdeb') || t.includes('assembl') || c.includes('assembl');
                            }
                            return true;
                          })
                          .map((doc, idx) => {
                            const isProspecto = (doc.tipo_documento || '').toLowerCase().includes('prospecto') || (doc.tipo_documento || '').toLowerCase().includes('termo') || (doc.categoria_documento || '').toLowerCase().includes('escritura');
                            const fonteLabel = doc.fonte || 'B3 FNET';
                            const fonteCls = fonteLabel === 'CVM Primário'
                              ? 'bg-blue-50 text-blue-700 border-blue-200'
                              : fonteLabel === 'CVM RAD'
                                ? 'bg-purple-50 text-purple-700 border-purple-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                            return (
                              <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                                <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap text-xs">
                                  {formatDatePretty(doc.data_entrega || doc.data_referencia)}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${fonteCls}`}>
                                      {fonteLabel}
                                    </span>
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700">
                                      {doc.categoria_documento || 'Geral'}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-3 font-medium text-slate-900">
                                  <div className="flex items-center gap-1.5">
                                    {isProspecto && <Sparkles size={14} className="text-amber-500 flex-shrink-0" />}
                                    <span className={isProspecto ? 'font-bold text-slate-900' : 'text-slate-800'}>
                                      {doc.tipo_documento || 'Documento Oficial'}
                                    </span>
                                  </div>
                                  {doc.assunto && doc.assunto !== doc.tipo_documento && (
                                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2" title={doc.assunto}>
                                      {doc.assunto}
                                    </p>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-xs font-semibold text-slate-700 whitespace-nowrap truncate max-w-[220px]" title={doc.securitizadora}>
                                  {doc.securitizadora || '-'}
                                </td>
                                <td className="px-4 py-3 text-center whitespace-nowrap">
                                  <a
                                    href={doc.link_download}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 hover:text-emerald-800 text-xs font-bold rounded-lg border border-emerald-200 transition shadow-sm"
                                  >
                                    <ExternalLink size={13} />
                                    Baixar PDF
                                  </a>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 text-xs text-indigo-900 flex items-center gap-2">
                  <Info size={15} className="text-indigo-600 flex-shrink-0" />
                  <span>
                    Arquivamentos corporativos da companhia <strong>CVM {cdCvmNumForDocs}</strong> no RAD.CVM (aplicáveis ao emissor como um todo, incluindo fatos relevantes, ITR/DFP e atas).
                  </span>
                </div>

                {issuerDocs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-100 text-xs font-bold text-slate-600 w-fit">
                    <button
                      onClick={() => setIssuerDocFilter('ALL')}
                      className={`px-3 py-1.5 rounded-lg transition ${issuerDocFilter === 'ALL' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Todos ({issuerDocs.length})
                    </button>
                    <button
                      onClick={() => setIssuerDocFilter('DEBENTURES')}
                      className={`px-3 py-1.5 rounded-lg transition ${issuerDocFilter === 'DEBENTURES' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Debêntures
                    </button>
                    <button
                      onClick={() => setIssuerDocFilter('FATOS')}
                      className={`px-3 py-1.5 rounded-lg transition ${issuerDocFilter === 'FATOS' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Fatos & Comunicados
                    </button>
                    <button
                      onClick={() => setIssuerDocFilter('BALANCOS')}
                      className={`px-3 py-1.5 rounded-lg transition ${issuerDocFilter === 'BALANCOS' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Balanços (ITR/DFP/FRE)
                    </button>
                    <button
                      onClick={() => setIssuerDocFilter('ASSEMBLEIA')}
                      className={`px-3 py-1.5 rounded-lg transition ${issuerDocFilter === 'ASSEMBLEIA' ? 'bg-white text-indigo-700 shadow-sm font-extrabold' : 'hover:text-slate-900'}`}
                    >
                      Assembleias
                    </button>
                  </div>
                )}

                {issuerDocs.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-sm">
                    Nenhum arquivamento corporativo recente encontrado no RAD.CVM para este emissor.
                  </div>
                ) : (
                  <div className="relative overflow-x-auto overflow-y-auto max-h-80 rounded-xl border border-slate-200 shadow-inner">
                    <table className="w-full text-left text-sm text-slate-600">
                      <thead className="text-xs uppercase bg-slate-100 text-slate-700 font-bold sticky top-0 z-10 shadow-sm border-b border-slate-200">
                        <tr>
                          <th scope="col" className="px-4 py-3">Data</th>
                          <th scope="col" className="px-4 py-3">Categoria</th>
                          <th scope="col" className="px-4 py-3">Tipo / Assunto</th>
                          <th scope="col" className="px-4 py-3 text-center">Download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {issuerDocs
                          .filter(doc => {
                            const cat = (doc.categoria || '').toLowerCase();
                            const tp = (doc.tipo || '').toLowerCase();
                            const ass = (doc.assunto || '').toLowerCase();
                            if (issuerDocFilter === 'DEBENTURES') {
                              return cat.includes('debênture') || cat.includes('debenture') || tp.includes('agdeb') || cat.includes('oferta') || ass.includes('debênture') || ass.includes('debenture');
                            }
                            if (issuerDocFilter === 'FATOS') {
                              return cat.includes('fato relevante') || cat.includes('comunicado');
                            }
                            if (issuerDocFilter === 'BALANCOS') {
                              return cat.includes('itr') || cat.includes('dfp') || cat.includes('fre') || cat.includes('econômico-financeiro');
                            }
                            if (issuerDocFilter === 'ASSEMBLEIA') {
                              return cat.includes('assembleia') || tp.includes('ago') || tp.includes('age') || tp.includes('agdeb');
                            }
                            return true;
                          })
                          .map((doc, idx) => (
                            <tr key={doc.num_sequencia || idx} className="hover:bg-slate-50/80 transition-colors">
                              <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap text-xs">
                                {formatDatePretty(doc.data_entrega || doc.data_referencia)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-100">
                                    {doc.categoria || 'CVM RAD'}
                                  </span>
                                  {doc.modalidade === 'RE' && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200" title="Reapresentação">
                                      RE
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-medium text-slate-900">
                                <div className="text-slate-800 font-semibold">
                                  {doc.tipo && doc.tipo !== '-' ? doc.tipo : doc.categoria}
                                </div>
                                {doc.assunto && (
                                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-2" title={doc.assunto}>
                                    {doc.assunto}
                                  </p>
                                )}
                              </td>
                              <td className="px-4 py-3 text-center whitespace-nowrap">
                                <a
                                  href={doc.link_download}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-800 text-xs font-bold rounded-lg border border-indigo-200 transition shadow-sm"
                                >
                                  <ExternalLink size={13} />
                                  Baixar PDF
                                </a>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>

      {/* ================= TÍTULOS RELACIONADOS & MALHA DE LINKS INTERNOS (PRESERVADO NA HIDRATAÇÃO) ================= */}
      {(relatedIssuer.length > 0 || relatedSector.length > 0) && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200 space-y-6">
          <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-lg font-black text-slate-900">Títulos Relacionados & Mercado Secundário</h3>
              <p className="text-xs text-slate-500">Explore emissões ativas da mesma companhia e oportunidades comparáveis no mesmo setor econômico.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <Link to="/negocios/" className="text-blue-600 hover:underline">Negócios B3</Link>
              <span className="text-slate-300">•</span>
              <Link to="/comparar/" className="text-blue-600 hover:underline">Comparador</Link>
              <span className="text-slate-300">•</span>
              <a href={categoryHubHref} className="text-blue-600 hover:underline">
                {asset.tipo === 'Debênture' ? 'Debêntures' : asset.tipo === 'CRI' ? 'CRIs' : asset.tipo === 'CRA' ? 'CRAs' : 'Catálogo'}
              </a>
              <span className="text-slate-300">•</span>
              <Link to="/metodologia/" className="text-blue-600 hover:underline">Metodologia</Link>
            </div>
          </div>

          {relatedIssuer.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <span>Outros Títulos Ativos de {asset.issuer || 'Mesmo Emissor'}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-semibold">{relatedIssuer.length} papéis</span>
                </h4>
                {issuerSlug && (
                  <a href={`/emissor/${issuerSlug}/`} className="text-xs font-bold text-blue-600 hover:underline">
                    Ver página do emissor →
                  </a>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {relatedIssuer.map((it) => (
                  <Link
                    key={it.ticker}
                    to={assetPath(it.ticker)}
                    className="p-3.5 bg-slate-50 hover:bg-blue-50/70 rounded-2xl border border-slate-200/80 hover:border-blue-300 transition-all flex flex-col justify-between group"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-slate-900 group-hover:text-blue-600 text-sm">{it.ticker}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">{it.tipo}</span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium line-clamp-1">{it.issuer}</p>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-600">
                      <span>Venc: <strong className="text-slate-800">{it.vencimento || '-'}</strong></span>
                      <span className="text-blue-600 font-bold group-hover:translate-x-0.5 transition-transform">Ver ativo →</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {relatedSector.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
                  <span>Títulos Ativos no Setor ({asset.setor || 'Crédito Privado'})</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-semibold">{relatedSector.length} papéis</span>
                </h4>
                {resolvedSectorSlug && (
                  <a href={`/setores/${resolvedSectorSlug}/`} className="text-xs font-bold text-emerald-700 hover:underline">
                    Ver setor completo →
                  </a>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {relatedSector.map((it) => (
                  <Link
                    key={it.ticker}
                    to={assetPath(it.ticker)}
                    className="p-3.5 bg-slate-50 hover:bg-emerald-50/70 rounded-2xl border border-slate-200/80 hover:border-emerald-300 transition-all flex flex-col justify-between group"
                  >
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="font-black text-slate-900 group-hover:text-emerald-700 text-sm">{it.ticker}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{it.tipo}</span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium line-clamp-1">{it.issuer}</p>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-600">
                      <span>Venc: <strong className="text-slate-800">{it.vencimento || '-'}</strong></span>
                      <span className="text-emerald-700 font-bold group-hover:translate-x-0.5 transition-transform">Ver ativo →</span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

    </div>
  );
};

export default AssetPage;
