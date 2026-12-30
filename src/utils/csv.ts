import Papa from 'papaparse';
import { normalizeSector } from './sectors';

export interface Asset {
  ticker: string;
  tipo?: string;
  issuer?: string;
  grupo_economico?: string;
  grupo_slug?: string;
  cd_cvm?: string;
  indexador?: string;
  taxa_emissao?: string;
  taxa_mercado?: string;
  taxa_negocio_b3?: string;
  taxa_indicativa_anbima?: string;
  taxa_ativo?: string;
  taxa_compra?: string;
  taxa_venda?: string;
  pu_emissao?: string;
  pu_mercado?: string;
  pu?: string;
  volume_emissao?: string;
  volume?: string;
  quantidade_emitida?: string;
  quantidade?: string;
  data_emissao?: string;
  vencimento?: string;
  emissao?: string;
  serie?: string;
  isin?: string;
  incentivada?: string;
  em_recuperacao_judicial?: string;
  lei?: string;
  rating_original?: string;
  rating?: string;
  rating_normalizado?: string;
  rating_agencia?: string;
  agencia?: string;
  rating_data?: string;
  divulgacao?: string;
  duration?: string;
  spread?: string;
  spread_mercado?: string;
  spread_anbima?: string;
  fonte_precificacao?: string;
  cnpj_emissor?: string;
  issuer_cnpj?: string;
  setor?: string;
  sector?: string;
  origem_setor?: string;
  confianca_setor?: string | number;
  agente_fiduciario?: string;
  coordenador_lider?: string;
  ntnb_referencia?: string;
  taxa_ntnb?: string;
  data_ultimo_negocio?: string;
  dias_negociados_30d?: number;
  asset_type?: string;
  series?: string;
  seniority?: string;
  guarantee?: string;
  issue_date?: string;
  status_ativo?: string;
  flag_vencido?: number | string;
  flag_resgatado?: number | string;
  flag_b3?: number | string;
  data_resgate?: string;
  fonte_resgate?: string;
  publico_alvo?: string;
  periodicidade_cupom?: string;
  data_proximo_cupom?: string;
  vna?: string | number;
  pu_par?: string | number;
  pu_mercado_mediano?: string | number;
  agio_desagio_pct?: string | number;
}

export interface PaymentEvent {
  ticker: string;
  data_evento: string;
  data_liquidacao?: string;
  tipo_evento: string;
  taxa?: string;
  valor_real?: string;
  valor_projetado?: string;
  status?: string;
  flag_status?: string;
  fonte?: string;
}

export interface AssetDocument {
  ticker: string;
  isin: string;
  data_referencia?: string;
  data_entrega?: string;
  categoria_documento?: string;
  tipo_documento?: string;
  securitizadora?: string;
  link_download: string;
  fonte?: string;
  escopo?: string;
  assunto?: string;
}

export interface IssuerDocument {
  num_sequencia?: string;
  data_entrega?: string;
  data_referencia?: string;
  categoria?: string;
  tipo?: string;
  especie?: string;
  assunto?: string;
  modalidade?: string;
  versao?: number | null;
  link_download: string;
  fonte?: string;
}

export interface DistressCase {
  cnpj: string;
  cnpj_formatado?: string;
  razao_social: string;
  tipo_evento: string;
  data_evento?: string;
  volume_emitido?: number;
  qtd_ativos?: number;
  tickers?: string[];
  link_documento?: string;
}

export interface DistressSummary {
  total_empresas_rj: number;
  total_ativos_rj: number;
  volume_total_rj: number;
  top_casos: DistressCase[];
  atualizado_em: string;
}

export interface SpreadHistoryRecord {
  date: string;
  indexador: string;
  spread_mediano_bps: string;
  spread_medio_bps: string;
  taxa_media: string;
  count: string;
}

export const RATING_SCALE_ORDER = [
  'AAA',
  'AA+',
  'AA',
  'AA-',
  'A+',
  'A',
  'A-',
  'BBB+',
  'BBB',
  'BBB-',
  'BB+',
  'BB',
  'BB-',
  'B+',
  'B',
  'B-',
  'CCC+',
  'CCC',
  'CCC-',
  'CC',
  'C',
  'D',
  'Sem Rating'
];

export const normalizeRating = (val?: string | null): string => {
  if (!val || typeof val !== 'string') return 'Sem Rating';
  let r = val.trim();
  if (['nan', 'none', 'n/a', '', '-'].includes(r.toLowerCase())) {
    return 'Sem Rating';
  }

  // Substituir hífens especiais
  r = r.replace(/[–—−]/g, '-');

  // Tratar ratings compostos como Ba2/Aa2.br -> pegar a escala nacional se existir
  if (r.includes('/')) {
    const parts = r.split('/');
    for (let i = parts.length - 1; i >= 0; i--) {
      const pNorm = normalizeRating(parts[i]);
      if (pNorm !== 'Sem Rating') return pNorm;
    }
  }

  // Tratar parênteses não fechados como AA+(bra
  if (r.includes('(') && !r.includes(')')) {
    r = r.replace(/\(.*/, '');
  }

  // Remover anotações entre parênteses: (P), (sf), (exp), (o.e.), (bra), (Bra), (br), etc.
  r = r.replace(/\s*\([^)]*\)/gi, '');

  // Remover prefixos nacionais: 'br.', 'Br.', 'br', 'Br'
  r = r.replace(/^(br\.|br|br\s+)/gi, '');

  // Tratar sufixos estruturados sf, exp, oe, sr
  r = r.replace(/(AAA|AA\+|AA-|AA|A\+|A-|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|CCC\+|CCC-|CCC|CC|C|D)\s*sf\b/gi, '$1');
  r = r.replace(/\b(sf|exp|oe|sr)\b/gi, '');
  r = r.replace(/SR$/gi, '');

  // Remover sufixos nacionais: '.br', '-br', '.BR', 'br'
  r = r.replace(/(\.br|-br|\s+br)$/gi, '');

  // Limpeza de pontuação e espaços
  r = r.replace(/^[.\s\-_]+|[.\s\-_]+$/g, '');

  const rUp = r.toUpperCase();

  // Mapeamento escala Moody's global / alfanumérica
  const moodysMap: Record<string, string> = {
    'AAA': 'AAA',
    'AA1': 'AA+',
    'AA2': 'AA',
    'AA3': 'AA-',
    'A1': 'A+',
    'A2': 'A',
    'A3': 'A-',
    'BAA1': 'BBB+',
    'BAA2': 'BBB',
    'BAA3': 'BBB-',
    'BA1': 'BB+',
    'BA2': 'BB',
    'BA3': 'BB-',
    'B1': 'B+',
    'B2': 'B',
    'B3': 'B-',
    'CAA1': 'CCC+',
    'CAA2': 'CCC',
    'CAA3': 'CCC-',
    'CA': 'CC',
    'C': 'C',
    'D': 'D'
  };

  if (moodysMap[rUp]) return moodysMap[rUp];

  // Regex padrão da escala Fitch / S&P
  const match = rUp.match(/^(AAA|AA\+|AA-|AA|A\+|A-|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|CCC\+|CCC-|CCC|CC|C|D)\b/);
  if (match) {
    return match[1];
  }

  return rUp || 'Sem Rating';
};

export const getRatingBadgeClass = (normRating: string): string => {
  if (['AAA', 'AA+', 'AA', 'AA-'].includes(normRating)) {
    return 'bg-emerald-600 text-white border-emerald-700 shadow-sm shadow-emerald-600/30';
  }
  if (['A+', 'A', 'A-'].includes(normRating)) {
    return 'bg-teal-600 text-white border-teal-700 shadow-sm shadow-teal-600/30';
  }
  if (['BBB+', 'BBB', 'BBB-'].includes(normRating)) {
    return 'bg-blue-600 text-white border-blue-700 shadow-sm shadow-blue-600/30';
  }
  if (['BB+', 'BB', 'BB-', 'B+', 'B', 'B-'].includes(normRating)) {
    return 'bg-amber-500 text-white border-amber-600 shadow-sm shadow-amber-500/30';
  }
  if (['CCC+', 'CCC', 'CCC-', 'CC', 'C', 'D'].includes(normRating)) {
    return 'bg-rose-600 text-white border-rose-700 shadow-sm shadow-rose-600/30';
  }
  return 'bg-slate-700 text-slate-100 border-slate-600';
};

export const getTipoBadgeClass = (tipo?: string | null): string => {
  const t = (tipo || '').toUpperCase();
  if (t.includes('DEB')) {
    return 'bg-blue-600 text-white border-blue-700 shadow-sm shadow-blue-600/30';
  }
  if (t.includes('CRI')) {
    return 'bg-emerald-600 text-white border-emerald-700 shadow-sm shadow-emerald-600/30';
  }
  if (t.includes('CRA')) {
    return 'bg-purple-600 text-white border-purple-700 shadow-sm shadow-purple-600/30';
  }
  return 'bg-slate-800 text-white border-slate-700';
};

export interface DocsOverview {
  tipo: string;
  qtd_documentos: string;
}

export interface PriceRecord {
  date: string;
  ticker: string;
  isin: string;
  price: string;
  clean_price: string;
  yield: string;
  ytm: string;
  spread_over_ref: string;
  volume_traded: string;
}

export interface NtnbRecord {
  date: string;
  data_vencimento: string;
  taxa_indicativa: string;
  taxa_compra?: string;
  taxa_venda?: string;
  pu: string;
  vencimento_iso: string;
  vertice_ano: string;
  titulo_nome: string;
}

export interface DiFuturoRecord {
  date: string;
  ticker: string;
  data_vencimento: string;
  vertice_ano: string;
  mes_codigo: string;
  dias_uteis: string;
  taxa_ajuste: string;
  pu_ajuste?: string;
  taxa_fechamento?: string;
  negocios?: string;
  contratos?: string;
  volume_financeiro?: string;
}

export interface EttjRecord {
  date: string;
  vertice_dias: string;
  prazo_anos: string;
  taxa_ettj_pref: string;
  taxa_ettj_ipca: string;
  inflacao_implicita: string;
}

export interface Emitter {
  cnpj: string;
  cnpj_formatado?: string;
  raiz_cnpj?: string;
  cd_cvm?: string;
  aliases?: string;
  razao_social: string;
  nome_fantasia?: string;
  setor?: string;
  categoria_cvm?: string;
  situacao_cvm?: string;
  site_ri?: string;
  email?: string;
  municipio?: string;
  uf?: string;
  tipo_emissor?: string;
  fonte_principal?: string;
  descricao?: string;
  grupo_economico?: string;
  grupo_slug?: string;
}

export interface EconomicGroupMember {
  cnpj: string;
  razao_social: string;
  nome_curto: string;
  cd_cvm?: string | null;
  metodo: string;
  fonte_detalhe: string;
  pct_controle?: number | null;
  volume_ativo: number;
  qtd_ativos_vivos: number;
}

export interface EconomicGroupRecord {
  slug: string;
  nome: string;
  setor_principal?: string;
  tipo_grupo?: string;
  cnpj_lider?: string | null;
  cd_cvm_lider?: string | null;
  volume_ativo: number;
  qtd_ativos_vivos: number;
  qtd_debentures: number;
  qtd_cri: number;
  qtd_cra: number;
  qtd_b3: number;
  qtd_emissores: number;
  pior_rating?: string | null;
  melhor_rating?: string | null;
  duration_media_pond?: number | null;
  origens: string[];
  emissores: EconomicGroupMember[];
}

export interface EconomicGroupsPayload {
  atualizado_em: string;
  total_grupos: number;
  grupos: EconomicGroupRecord[];
}

export const fetchEconomicGroups = async (): Promise<EconomicGroupRecord[]> => {
  const cacheBuster = Math.floor(Date.now() / 3600000);
  const resp = await fetch(`/data/grupos_economicos.json?_t=${cacheBuster}`, {
    credentials: 'same-origin',
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ao carregar grupos_economicos.json`);
  }
  const rawText = await resp.text();
  const safeText = rawText.replace(/:\s*NaN\b/g, ': null').replace(/:\s*Infinity\b/g, ': null');
  const parsed = JSON.parse(safeText) as EconomicGroupsPayload;
  return Array.isArray(parsed?.grupos) ? parsed.grupos : [];
};

export interface Metadata {
  last_update: string;
}

export const sanitizeIssuerName = (name?: string | null): string => {
  if (!name || typeof name !== 'string') return '';
  let s = name.trim();
  if (['nan', 'none', 'n/a', '-', ''].includes(s.toLowerCase())) return '';
  if (/emiss[aã]o|s[eé]rie/i.test(s)) {
    s = s.replace(/\s+BR[A-Z0-9]{10}\b.*$/i, '').trim();
    s = s.replace(/\s+\d{2}\/\d{4}$/, '').trim();
    const m = s.match(/s[eé]rie(?:\(s\))?[:\s]+(?:\d+)(?:\s*\(\+\d+\))?\s+(.*)$/i);
    if (m && m[1]) {
      s = m[1].trim();
    } else {
      s = s.replace(/^.*?(?:CRI|CRA)?\s*Emiss[aã]o[:\s]+\d+\s*(?:S[eé]rie[:\s]+\d+)?\s*/i, '').trim();
    }
    s = s.replace(/^(?:CRI|CRA)\s+/i, '').trim();
    s = s.replace(/\s+\d{2}\/\d{4}$/, '').trim();
    if (s && !s.includes(' ') && s.length > 8) {
      s = s.replace(/([a-z])([A-Z])/g, '$1 $2');
    }
  }
  return s;
};

const csvCache = new Map<string, Promise<any[]>>();

export const fetchCSV = <T,>(url: string): Promise<T[]> => {
  let normalizedUrl = url;
  
  // Trata caminhos para garantir que resolvam a partir da raiz /data/...
  if (normalizedUrl.startsWith('./data/')) {
    normalizedUrl = '/data/' + normalizedUrl.slice(7);
  } else if (normalizedUrl.startsWith('data/')) {
    normalizedUrl = '/data/' + normalizedUrl.slice(5);
  } else if (!normalizedUrl.startsWith('/') && !normalizedUrl.startsWith('http')) {
    normalizedUrl = '/' + normalizedUrl;
  }

  if (csvCache.has(normalizedUrl)) {
    return csvCache.get(normalizedUrl) as Promise<T[]>;
  }

  const promise = new Promise<T[]>((resolve, reject) => {
    // Cache buster com timestamp por hora para garantir dados frescos sem sobrecarregar CDN
    const cacheBuster = Math.floor(Date.now() / 3600000);
    const fetchTarget = normalizedUrl.includes('?') 
      ? `${normalizedUrl}&_t=${cacheBuster}` 
      : `${normalizedUrl}?_t=${cacheBuster}`;

    fetch(fetchTarget, { credentials: 'same-origin' })
      .then(async (resp) => {
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} ao carregar CSV ${normalizedUrl}`);
        }
        const csvText = await resp.text();
        if (csvText.trimStart().slice(0, 20).toLowerCase().includes('<!doctype') || csvText.trimStart().slice(0, 20).toLowerCase().includes('<html')) {
          throw new Error(`HTML 404 recebido em vez do CSV ${normalizedUrl}`);
        }
        Papa.parse(csvText, {
          header: true,
          skipEmptyLines: true,
          complete: (results) => {
            if (results.data && results.data.length > 0) {
              if (normalizedUrl.includes('assets_master.csv')) {
                (results.data as any[]).forEach(row => {
                  if (row) {
                    if (row.issuer) {
                      row.issuer = sanitizeIssuerName(row.issuer);
                    }
                    if (row.setor || row.sector) {
                      row.setor = normalizeSector(row.setor || row.sector);
                    }
                    // Normalize indexer with canonical priority (never use taxa_mercado, as stressed bonds trade at 30%+, which is not %DI)
                    const te = parseFloat(row.taxa_emissao || '');
                    const idxUpper = (row.indexador || '').trim().toUpperCase();
                    
                    if (idxUpper === 'DI+' || idxUpper === 'CDI+' || idxUpper === 'CDI +' || idxUpper === 'DI +' || (idxUpper.includes('DI') && idxUpper.includes('+'))) {
                      row.indexador = 'DI+';
                    } else if (idxUpper === 'DI%' || idxUpper === '%DI' || idxUpper.includes('% DO CDI') || idxUpper.includes('%DO CDI')) {
                      row.indexador = '%DI';
                    } else if (idxUpper === 'DI' || idxUpper === 'CDI') {
                      if (!isNaN(te) && te >= 70 && te <= 200) {
                        row.indexador = '%DI';
                      } else {
                        row.indexador = 'DI+';
                      }
                    }
                  }
                });
              }
            }
            resolve(results.data as T[]);
          },
          error: (error: Error) => {
            csvCache.delete(normalizedUrl);
            reject(error);
          }
        });
      })
      .catch((error) => {
        csvCache.delete(normalizedUrl);
        reject(error);
      });
  });

  csvCache.set(normalizedUrl, promise);
  return promise;
};

export const fetchMetadata = async (): Promise<Metadata | null> => {
  try {
    const response = await fetch('/data/_metadata.json');
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};
