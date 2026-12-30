import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchCSV,
  Asset,
  PriceRecord,
  SpreadHistoryRecord,
  normalizeRating,
  RATING_SCALE_ORDER,
  getRatingBadgeClass
} from '../utils/csv'
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  LabelList,
  AreaChart,
  Area,
  Legend
} from 'recharts'
import PieBox from '../components/PieBox'
import SearchMultiSelect from '../components/SearchMultiSelect'
import { TrendingUp, Clock, ShieldCheck, Activity, BarChart3, Database, Calendar, Droplets, Filter, SlidersHorizontal, Info, ChevronDown, ChevronUp, RotateCcw, ArrowUpDown, Copy, CheckCircle2 } from 'lucide-react'
import { normalizeSector, CANONICAL_SECTORS } from '../utils/sectors'
import SectorOriginTooltip from '../components/SectorOriginTooltip'
import { getCachedRaioXIndex, loadRaioXIndex, resolveRaioXCnpj, RaioXIndex } from '../utils/raioxLookup'
import { assetPath } from '../utils/urls'
import { captureEvent } from '../utils/posthog'
import { useAuth } from '../contexts/AuthContext'
import { CsvLoginModal } from '../components/CsvLoginModal'

/* ================= HELPERS ================= */

const unique = (arr: any[]) => Array.from(new Set(arr.filter(Boolean)))

export const normalizeIndexador = (idx: string | undefined | null): string => {
  if (!idx) return ''
  const trimmed = idx.trim()
  const upper = trimmed.toUpperCase()
  if (trimmed === 'DI%' || trimmed === '%DI' || upper.includes('DI%') || upper.includes('%DI') || upper.includes('% DO CDI') || upper.includes('%DO CDI')) return '%DI'
  if (upper.includes('PRÉ') || upper.includes('PRE')) return 'Pré'
  if (upper.includes('IPCA')) return 'IPCA'
  if (trimmed === 'DI+' || upper.includes('DI+') || upper.includes('CDI +') || upper.includes('CDI+')) return 'DI+'
  return trimmed
}

export const getAssetNormalizedIndexador = (a: { indexador?: string | null; taxa_emissao?: string | null; taxa_mercado?: string | null } | null | undefined): string => {
  if (!a) return ''
  let norm = normalizeIndexador(a.indexador)
  const tm = parseFloat(a.taxa_mercado || '')
  const te = parseFloat(a.taxa_emissao || '')

  if (norm === 'DI+') {
    if ((!isNaN(te) && te >= 80 && te <= 200) || (!isNaN(tm) && tm >= 25 && (isNaN(te) || te >= 50))) {
      return '%DI'
    }
  } else if (norm === '%DI') {
    if (!isNaN(tm) && tm < 25 && tm > 0.05) {
      return 'DI+'
    } else if (!isNaN(te) && te < 25 && te > 0.05 && (isNaN(tm) || tm < 50)) {
      return 'DI+'
    }
  }
  return norm
}

export const matchIndexador = (assetOrIdx: Asset | string | undefined | null, selectedIdxs: string[]): boolean => {
  if (!selectedIdxs.length) return true
  const normAsset = typeof assetOrIdx === 'string' || !assetOrIdx
    ? normalizeIndexador(assetOrIdx as string)
    : getAssetNormalizedIndexador(assetOrIdx)

  return selectedIdxs.some(s => {
    const normS = normalizeIndexador(s)
    return normAsset === normS || (typeof assetOrIdx === 'string' && assetOrIdx === s)
  })
}

export interface AssetSpreadDisplayResult {
  label: string
  rawValue: number | null
  unit: 'bps' | '% a.a.' | '% CDI'
}

export const getCustomSpreadDisplay = (
  normIdx: string,
  rateVal?: string | number | null,
  spreadVal?: string | number | null,
  taxaRefVal?: string | number | null
): AssetSpreadDisplayResult => {
  const tm = typeof rateVal === 'number' ? rateVal : parseFloat(String(rateVal || '').replace(',', '.'))
  const rawSp = typeof spreadVal === 'number' ? spreadVal : parseFloat(String(spreadVal || '').replace(',', '.'))
  const tRef = typeof taxaRefVal === 'number' ? taxaRefVal : parseFloat(String(taxaRefVal || '').replace(',', '.'))

  if (normIdx === '%DI') {
    if (!isNaN(tm) && tm > 0) {
      return { label: `${tm.toFixed(2)}% do CDI`, rawValue: tm, unit: '% CDI' }
    }
    if (!isNaN(rawSp)) {
      const val = (1.0 + rawSp) * 100.0
      return { label: `${val.toFixed(2)}% do CDI`, rawValue: val, unit: '% CDI' }
    }
    return { label: '-', rawValue: null, unit: '% CDI' }
  }

  if (normIdx === 'DI+') {
    if (!isNaN(tm) && tm > 0) {
      return { label: `CDI +${tm.toFixed(2)}%`, rawValue: tm, unit: '% a.a.' }
    }
    if (!isNaN(rawSp)) {
      const val = rawSp < 1 ? rawSp * 100 : rawSp
      return { label: `CDI +${val.toFixed(2)}%`, rawValue: val, unit: '% a.a.' }
    }
    return { label: '-', rawValue: null, unit: '% a.a.' }
  }

  // IPCA ou Pré: Spread Over soberano em bps
  if (!isNaN(rawSp)) {
    const bps = Math.abs(rawSp) < 1 ? Math.round(rawSp * 10000) : Math.round(rawSp)
    return { label: `${bps >= 0 ? `+${bps}` : bps} bps`, rawValue: bps, unit: 'bps' }
  }
  if (!isNaN(tm) && !isNaN(tRef) && tRef > 0) {
    const diffBps = Math.round((tm - tRef) * 100)
    return { label: `${diffBps >= 0 ? `+${diffBps}` : diffBps} bps`, rawValue: diffBps, unit: 'bps' }
  }

  return { label: '-', rawValue: null, unit: 'bps' }
}

export const getAssetSpreadDisplay = (a: Asset): AssetSpreadDisplayResult => {
  const norm = getAssetNormalizedIndexador(a)
  return getCustomSpreadDisplay(norm, a.taxa_mercado || a.taxa_ativo || a.taxa_indicativa_anbima || a.taxa_emissao, a.spread, a.taxa_ntnb)
}

const formatDateBr = (isoDate?: string | null): string => {
  if (!isoDate) return '-'
  if (isoDate.includes('/')) return isoDate
  const parts = isoDate.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return isoDate
}

const subtractDaysFromIso = (isoDate: string, days: number): string => {
  if (!isoDate) return ''
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() - days)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
}

const parseNumber = (v: any) => {
  if (v == null) return NaN
  if (typeof v === 'number') return v
  if (typeof v === 'string') {
    const cleaned = v.replace(/\./g, '').replace(/,/g, '.').replace(/[^0-9.\-]/g, '')
    return parseFloat(cleaned)
  }
  return NaN
}

const countBy = <T, K extends keyof T>(arr: T[], key: K) => {
  const map: Record<string, number> = {}
  arr.forEach(i => {
    const k = String(i[key] || 'Outros')
    map[k] = (map[k] || 0) + 1
  })
  return map
}

const toTopPieData = (obj: Record<string, number>, topN = 5) => {
  const validEntries = Object.entries(obj)
    .filter(([k, v]) => k && !['null', 'undefined', 'nan', '', '-'].includes(k.toLowerCase()) && v > 0)
    .sort((a, b) => b[1] - a[1]);

  const total = validEntries.reduce((acc, [, val]) => acc + val, 0);
  if (!total) return [];

  if (validEntries.length <= topN) {
    return validEntries.map(([name, count]) => ({
      name,
      count,
      value: Math.round((count / total) * 1000) / 10
    }));
  }

  const top = validEntries.slice(0, topN);
  const othersCount = validEntries.slice(topN).reduce((acc, [, val]) => acc + val, 0);

  const result = top.map(([name, count]) => ({
    name,
    count,
    value: Math.round((count / total) * 1000) / 10
  }));

  if (othersCount > 0) {
    result.push({
      name: `Outros (${validEntries.length - topN})`,
      count: othersCount,
      value: Math.round((othersCount / total) * 1000) / 10
    });
  }

  return result;
};

const downloadCSV = (rows: Asset[]) => {
  if (!rows.length) return
  captureEvent('csv_download_clicked', { source: 'charts_full_base', rows_count: rows.length })

  const fieldOrder: { key: keyof Asset | string; label: string }[] = [
    { key: 'ticker', label: 'ticker' },
    { key: 'tipo', label: 'tipo_ativo' },
    { key: 'issuer', label: 'emissor_devedor' },
    { key: 'setor', label: 'setor_anbima' },
    { key: 'indexador', label: 'indexador' },
    { key: 'incentivada', label: 'incentivada_lei_12431' },
    { key: 'em_recuperacao_judicial', label: 'em_recuperacao_judicial' },
    { key: 'taxa_emissao', label: 'taxa_emissao' },
    { key: 'taxa_mercado', label: 'taxa_mercado_ponderada_10du' },
    { key: 'spread_mercado', label: 'spread_over_mercado_decimal' },
    { key: 'taxa_indicativa_anbima', label: 'taxa_indicativa_anbima' },
    { key: 'spread_anbima', label: 'spread_over_anbima_decimal' },
    { key: 'taxa_ativo', label: 'taxa_referencia_prioritaria' },
    { key: 'spread', label: 'spread_over_prioritario_decimal' },
    { key: 'taxa_compra', label: 'taxa_bid_compra_anbima' },
    { key: 'taxa_venda', label: 'taxa_ask_venda_anbima' },
    { key: 'duration', label: 'duration_anos_du252' },
    { key: 'pu_emissao', label: 'pu_emissao' },
    { key: 'pu_mercado', label: 'pu_mercado_atual' },
    { key: 'data_ultimo_negocio', label: 'data_ultimo_negocio_b3' },
    { key: 'data_anbima', label: 'data_referencia_anbima' },
    { key: 'dias_negociados_30d', label: 'dias_negociados_30d_b3' },
    { key: 'volume_emissao', label: 'volume_emissao_brl' },
    { key: 'quantidade_emitida', label: 'quantidade_emitida' },
    { key: 'data_emissao', label: 'data_emissao' },
    { key: 'vencimento', label: 'data_vencimento' },
    { key: 'emissao', label: 'numero_emissao' },
    { key: 'serie', label: 'numero_serie' },
    { key: 'isin', label: 'codigo_isin' },
    { key: 'rating_normalizado', label: 'rating_normalizado' },
    { key: 'rating_original', label: 'rating_original' },
    { key: 'rating_agencia', label: 'rating_agencia' },
    { key: 'rating_data', label: 'rating_data_divulgacao' },
    { key: 'cnpj_emissor', label: 'cnpj_emissor' },
    { key: 'agente_fiduciario', label: 'agente_fiduciario' },
    { key: 'coordenador_lider', label: 'coordenador_lider' },
    { key: 'fonte_precificacao', label: 'fonte_precificacao' },
    { key: 'ntnb_referencia', label: 'ntnb_referencia' },
    { key: 'taxa_ntnb', label: 'taxa_ntnb_referencia' }
  ]

  const headers = fieldOrder.map(f => f.label)
  const csv = [
    headers.join(','),
    ...rows.map(r =>
      fieldOrder.map(f => {
        let val = (r as any)[f.key]
        if (['spread', 'spread_mercado', 'spread_anbima'].includes(f.key) && val != null && val !== '') {
          const num = parseFloat(String(val).replace(',', '.'))
          val = !isNaN(num) ? num.toFixed(6) : val
        }
        return `"${val ?? ''}"`
      }).join(',')
    )
  ].join('\n')

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)

  const link = document.createElement('a')
  link.href = url
  link.download = `fixdata_credito_privado_${new Date().toISOString().slice(0, 10)}.csv`
  link.click()

  URL.revokeObjectURL(url)
}

/* ================= KPI ================= */

const KPIBox = ({
  title,
  value,
  subtitle,
  icon: Icon,
  info
}: {
  title: string
  value: any
  subtitle?: string
  icon?: any
  info?: string
}) => (
  <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between">
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <p className="text-slate-500 text-xs font-bold uppercase tracking-wider">{title}</p>
        {info && (
          <span className="text-slate-400 hover:text-blue-600 cursor-help" title={info}>
            <Info size={13} />
          </span>
        )}
      </div>
      {Icon && <Icon size={18} className="text-blue-600" />}
    </div>
    <div className="mt-3">
      <p className="text-2xl sm:text-3xl font-extrabold text-slate-900">{value}</p>
      {subtitle && <p className="text-xs text-slate-400 font-medium mt-0.5">{subtitle}</p>}
    </div>
  </div>
)

/* ================= MAIN ================= */

const CreditDashboard: React.FC = () => {
  const { user, isConfigured } = useAuth()
  const [showCsvModal, setShowCsvModal] = useState(false)
  const [assets, setAssets] = useState<Asset[]>([])
  const [prices, setPrices] = useState<PriceRecord[]>([])
  const [spreadHistory, setSpreadHistory] = useState<SpreadHistoryRecord[]>([])
  const [b3Liquidity, setB3Liquidity] = useState<Record<string, { dias: number; last_date: string }>>({})
  const [raioxIndex, setRaioxIndex] = useState<RaioXIndex | null>(getCachedRaioXIndex())
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadRaioXIndex().then(setRaioxIndex)
  }, [])

  const [tiposSel, setTiposSel] = useState<string[]>([])
  const [setoresSel, setSetoresSel] = useState<string[]>([])
  const [incentivadaSel, setIncentivadaSel] = useState<'ALL' | 'SIM' | 'NAO'>('ALL')
  const [b3Filter, setB3Filter] = useState<'ALL' | 'B3_ONLY'>('ALL')
  const [rjSel, setRjSel] = useState<'ALL' | 'EXCLUIR_RJ' | 'APENAS_RJ'>('ALL')
  const [indexadoresSel, setIndexadoresSel] = useState<string[]>([])
  const [issuersSel, setIssuersSel] = useState<string[]>([])
  const [groupsSel, setGroupsSel] = useState<string[]>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('grupo')
      return p ? [p.trim()] : []
    } catch {
      return []
    }
  })
  const [pieConcMode, setPieConcMode] = useState<'grupo' | 'emissor'>('grupo')
  const [tickersSel, setTickersSel] = useState<string[]>([])
  const [ratingsSel, setRatingsSel] = useState<string[]>([])

  const [spreadMin, setSpreadMin] = useState<number | null>(null)
  const [spreadMax, setSpreadMax] = useState<number | null>(null)

  // Novos Filtros: Duration, Liquidez B3 e Data dos Negócios
  const [durationPreset, setDurationPreset] = useState<'ALL' | '<1' | '1-3' | '3-5' | '5-7' | '>7' | 'CUSTOM'>('ALL')
  const [durationMin, setDurationMin] = useState<number | null>(null)
  const [durationMax, setDurationMax] = useState<number | null>(null)

  const [bidAskFilter, setBidAskFilter] = useState<'ALL' | 'BID_ASK' | 'BID_ONLY' | 'ASK_ONLY'>('ALL')
  const [minDiasNegociados, setMinDiasNegociados] = useState<number>(0)

  const [tradeRecencyFilter, setTradeRecencyFilter] = useState<'ALL' | 'LATEST' | '3D' | '7D' | '15D' | '30D' | 'CUSTOM'>('ALL')
  const [tradeDateMin, setTradeDateMin] = useState<string>('')
  const [tradeDateMax, setTradeDateMax] = useState<string>('')

  const [spreadHistIdx, setSpreadHistIdx] = useState<'ALL' | 'IPCA' | 'DI+' | 'DI%' | 'PRE'>('ALL')
  const [tableSearch, setTableSearch] = useState('')
  const [tableSortCol, setTableSortCol] = useState<string>('ticker')
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>('asc')
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false)

  const activeAdvancedCount = useMemo(() => {
    let count = 0
    if (rjSel !== 'ALL') count++
    if (b3Filter !== 'ALL') count++
    if (spreadMin !== null || spreadMax !== null) count++
    if (durationPreset !== 'ALL' || durationMin !== null || durationMax !== null) count++
    if (bidAskFilter !== 'ALL') count++
    if (minDiasNegociados > 0) count++
    if (tradeRecencyFilter !== 'ALL' || tradeDateMin !== '' || tradeDateMax !== '') count++
    return count
  }, [rjSel, b3Filter, spreadMin, spreadMax, durationPreset, durationMin, durationMax, bidAskFilter, minDiasNegociados, tradeRecencyFilter, tradeDateMin, tradeDateMax])

  /* ---------- Load CSVs & B3 Liquidity ---------- */

  useEffect(() => {
    Promise.all([
      fetchCSV<Asset>('./data/assets_master.csv'),
      fetchCSV<PriceRecord>('./data/prices.csv').catch(() => []),
      fetchCSV<SpreadHistoryRecord>('./data/spread_history.csv').catch(() => []),
      fetch('/data/b3_liquidity_summary.json').then(r => r.json()).catch(() => ({}))
    ])
      .then(([assetsData, pricesData, historyData, b3Data]) => {
        setAssets(assetsData || [])
        setPrices(pricesData || [])
        setSpreadHistory(historyData || [])
        setB3Liquidity(b3Data || {})
      })
      .finally(() => setLoading(false))
  }, [])

  /* ---------- Ativos vivos ---------- */

  const ativosVivosBase = useMemo(() => {
    const hoje = new Date()

    return assets
      .filter(a => {
        if (a.flag_resgatado === 1 || a.flag_resgatado === '1' || a.status_ativo === 'Resgatado') return false
        if (a.flag_vencido === 1 || a.flag_vencido === '1' || a.status_ativo === 'Vencido') return false
        if (a.status_ativo === 'Inadimplente') return false
        if (a.status_ativo === 'Ativo') return true

        if (!a.vencimento) return false

        let d: Date
        if (a.vencimento.includes('/')) {
          const [dd, mm, yy] = a.vencimento.split('/')
          d = new Date(`${yy}-${mm}-${dd}`)
        } else {
          d = new Date(a.vencimento)
        }

        return d >= hoje
      })
      .filter(a => {
        if (b3Filter === 'B3_ONLY') {
          return a.flag_b3 === 1 || a.flag_b3 === '1'
        }
        return true
      })
      .map(a => {
        const tKey = (a.ticker || '').trim().toUpperCase()
        const b3Info = b3Liquidity[tKey]
        const b3LastDate = b3Info?.last_date
        const effectiveLastDate = b3LastDate && (!a.data_ultimo_negocio || b3LastDate > a.data_ultimo_negocio)
          ? b3LastDate
          : a.data_ultimo_negocio
        const dias30d = b3Info?.dias || 0

        return {
          ...a,
          issuer: (a.issuer || '').trim().toUpperCase(),
          rating_normalizado: a.rating_normalizado || normalizeRating(a.rating),
          setor: normalizeSector(a.setor),
          data_ultimo_negocio: effectiveLastDate,
          dias_negociados_30d: dias30d
        }
      })
  }, [assets, b3Liquidity, b3Filter])

  /* ---------- Data Máxima de Negócio Disponível ---------- */

  const maxAvailableTradeDate = useMemo(() => {
    let maxD = ''
    for (const a of ativosVivosBase) {
      if (a.data_ultimo_negocio && a.data_ultimo_negocio > maxD) {
        maxD = a.data_ultimo_negocio
      }
    }
    return maxD || '2026-09-10'
  }, [ativosVivosBase])

  /* ---------- Options encadeadas ---------- */

  const tiposOptions = useMemo(
    () => unique(ativosVivosBase.map(a => a.tipo)),
    [ativosVivosBase]
  )

  const setoresOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (indexadoresSel.length) base = base.filter(a => matchIndexador(a, indexadoresSel))
    const activeSectors = new Set(base.map(a => a.setor).filter(Boolean))
    return CANONICAL_SECTORS.filter(s => activeSectors.has(s))
  }, [ativosVivosBase, tiposSel, indexadoresSel])

  const indexadoresOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (setoresSel.length) base = base.filter(a => setoresSel.includes(a.setor || ''))

    const rawSet = new Set<string>()
    base.forEach(a => {
      const norm = getAssetNormalizedIndexador(a)
      if (norm) rawSet.add(norm)
    })

    const PRIMARY_ORDER = ['IPCA', 'DI+', '%DI', 'Pré']
    const primaries = PRIMARY_ORDER.filter(p => rawSet.has(p))
    const others = Array.from(rawSet).filter(x => !PRIMARY_ORDER.includes(x)).sort()
    return [...primaries, ...others]
  }, [ativosVivosBase, tiposSel, setoresSel])

  const groupsOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (setoresSel.length) base = base.filter(a => setoresSel.includes(a.setor || ''))
    if (indexadoresSel.length) base = base.filter(a => matchIndexador(a, indexadoresSel))
    const set = new Set<string>()
    base.forEach(a => {
      const g = (a.grupo_economico || '').trim()
      if (g && g.toUpperCase() !== 'PULVERIZADO' && g !== '-' && g !== 'N/D') set.add(g)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [ativosVivosBase, tiposSel, setoresSel, indexadoresSel])

  const issuersOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (setoresSel.length) base = base.filter(a => setoresSel.includes(a.setor || ''))
    if (indexadoresSel.length) base = base.filter(a => matchIndexador(a, indexadoresSel))
    const set = new Set<string>()
    base.forEach(a => {
      const name = (a.issuer || '').trim().toUpperCase()
      if (name && name !== '-' && name !== 'N/D') set.add(name)
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [ativosVivosBase, tiposSel, setoresSel, indexadoresSel])

  const tickersOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (setoresSel.length) base = base.filter(a => setoresSel.includes(a.setor || ''))
    if (indexadoresSel.length) base = base.filter(a => matchIndexador(a, indexadoresSel))
    if (issuersSel.length) base = base.filter(a => issuersSel.includes((a.issuer || '').trim().toUpperCase()))
    return unique(base.map(a => a.ticker))
  }, [ativosVivosBase, tiposSel, setoresSel, indexadoresSel, issuersSel])

  const ratingsOptions = useMemo(() => {
    let base = ativosVivosBase
    if (tiposSel.length) base = base.filter(a => tiposSel.includes(a.tipo || ''))
    if (setoresSel.length) base = base.filter(a => setoresSel.includes(a.setor || ''))
    if (indexadoresSel.length) base = base.filter(a => matchIndexador(a, indexadoresSel))
    if (issuersSel.length) base = base.filter(a => issuersSel.includes((a.issuer || '').trim().toUpperCase()))
    if (tickersSel.length) base = base.filter(a => tickersSel.includes(a.ticker))

    const existingRatings = unique(base.map(a => a.rating_normalizado || 'Sem Rating'))
    return RATING_SCALE_ORDER.filter(r => existingRatings.includes(r))
  }, [ativosVivosBase, tiposSel, setoresSel, indexadoresSel, issuersSel, tickersSel])

  /* ---------- Duration Helper ---------- */

  const durationYears = (a: Asset) => {
    const d = parseFloat(a.duration || '')
    return isNaN(d) || d <= 0 ? null : d
  }

  /* ---------- Filtered ---------- */

  const filteredAssets = useMemo(() => {
    let base = ativosVivosBase

    if (tiposSel.length)
      base = base.filter(a => tiposSel.includes(a.tipo || ''))

    if (setoresSel.length)
      base = base.filter(a => setoresSel.includes(a.setor || ''))

    if (incentivadaSel === 'SIM')
      base = base.filter(a => a.incentivada === 'Sim')

    if (incentivadaSel === 'NAO')
      base = base.filter(a => a.incentivada === 'Não')

    if (rjSel === 'EXCLUIR_RJ')
      base = base.filter(a => a.em_recuperacao_judicial !== 'Sim')

    if (rjSel === 'APENAS_RJ')
      base = base.filter(a => a.em_recuperacao_judicial === 'Sim')

    if (indexadoresSel.length) {
      base = base.filter(a => matchIndexador(a, indexadoresSel))
    }

    if (issuersSel.length)
      base = base.filter(a => issuersSel.includes((a.issuer || '').trim().toUpperCase()))

    if (groupsSel.length)
      base = base.filter(a => groupsSel.includes((a.grupo_economico || '').trim()))

    if (tickersSel.length)
      base = base.filter(a => tickersSel.includes(a.ticker))

    if (ratingsSel.length)
      base = base.filter(a => ratingsSel.includes(a.rating_normalizado || 'Sem Rating'))

    if (spreadMin !== null || spreadMax !== null) {
      base = base.filter(a => {
        const s = parseFloat(a.spread || '') * 100
        if (isNaN(s)) return false
        if (spreadMin !== null && s < spreadMin) return false
        if (spreadMax !== null && s > spreadMax) return false
        return true
      })
    }

    // Filtro de Duration
    if (durationMin !== null || durationMax !== null) {
      base = base.filter(a => {
        const d = durationYears(a)
        if (d === null) return false
        if (durationMin !== null && d < durationMin) return false
        if (durationMax !== null && d > durationMax) return false
        return true
      })
    }

    // Filtro de Liquidez B3: Cotações Firmes
    if (bidAskFilter === 'BID_ASK') {
      base = base.filter(a => {
        const c = parseFloat(a.taxa_compra || '')
        const v = parseFloat(a.taxa_venda || '')
        return !isNaN(c) && !isNaN(v) && c > 0 && v > 0
      })
    } else if (bidAskFilter === 'BID_ONLY') {
      base = base.filter(a => {
        const c = parseFloat(a.taxa_compra || '')
        return !isNaN(c) && c > 0
      })
    } else if (bidAskFilter === 'ASK_ONLY') {
      base = base.filter(a => {
        const v = parseFloat(a.taxa_venda || '')
        return !isNaN(v) && v > 0
      })
    }

    // Filtro de Liquidez B3: Dias Negociados (30D)
    if (minDiasNegociados > 0) {
      base = base.filter(a => (a.dias_negociados_30d || 0) >= minDiasNegociados)
    }

    // Filtro de Data dos Negócios
    if (tradeRecencyFilter !== 'ALL') {
      base = base.filter(a => {
        if (!a.data_ultimo_negocio) return false
        const d = a.data_ultimo_negocio
        if (tradeRecencyFilter === 'LATEST') {
          return d === maxAvailableTradeDate
        }
        if (tradeRecencyFilter === '3D') {
          return d >= subtractDaysFromIso(maxAvailableTradeDate, 3)
        }
        if (tradeRecencyFilter === '7D') {
          return d >= subtractDaysFromIso(maxAvailableTradeDate, 7)
        }
        if (tradeRecencyFilter === '15D') {
          return d >= subtractDaysFromIso(maxAvailableTradeDate, 15)
        }
        if (tradeRecencyFilter === '30D') {
          return d >= subtractDaysFromIso(maxAvailableTradeDate, 30)
        }
        if (tradeRecencyFilter === 'CUSTOM') {
          if (tradeDateMin && d < tradeDateMin) return false
          if (tradeDateMax && d > tradeDateMax) return false
          return true
        }
        return true
      })
    }

    return base
  }, [
    ativosVivosBase,
    tiposSel,
    setoresSel,
    incentivadaSel,
    rjSel,
    indexadoresSel,
    issuersSel,
    groupsSel,
    tickersSel,
    ratingsSel,
    spreadMin,
    spreadMax,
    durationMin,
    durationMax,
    bidAskFilter,
    minDiasNegociados,
    tradeRecencyFilter,
    tradeDateMin,
    tradeDateMax,
    maxAvailableTradeDate
  ])

  /* ---------- Metrics ---------- */

  const ativosVivos = filteredAssets.length

  const volumeVivo = useMemo(() => {
    return filteredAssets.reduce((s, a) => {
      const v = Number(a.volume_emissao || a.volume)
      return s + (isNaN(v) ? 0 : v)
    }, 0)
  }, [filteredAssets])

  const durationMedia = useMemo(() => {
    const arr = filteredAssets
      .map(durationYears)
      .filter((v): v is number => v !== null)

    if (!arr.length) return 0
    return arr.reduce((a, b) => a + b, 0) / arr.length
  }, [filteredAssets])

  const totalComPrecoMercado = useMemo(() => {
    return filteredAssets.filter(a => a.fonte_precificacao === 'ANBIMA Mercado' || a.taxa_mercado).length
  }, [filteredAssets])

  const totalIncentivados = useMemo(() => {
    return filteredAssets.filter(a => a.incentivada === 'Sim').length
  }, [filteredAssets])

  /* ---------- Pies ---------- */

  const pieIndexador = useMemo(() => {
    const counts: Record<string, number> = {}
    filteredAssets.forEach(a => {
      const idx = getAssetNormalizedIndexador(a) || 'Outros'
      counts[idx] = (counts[idx] || 0) + 1
    })
    return toTopPieData(counts, 5)
  }, [filteredAssets])

  const pieIssuer = useMemo(
    () => toTopPieData(countBy(filteredAssets, 'issuer'), 5),
    [filteredAssets]
  )

  const pieGrupo = useMemo(() => {
    const counts: Record<string, number> = {}
    filteredAssets.forEach(a => {
      const g = (a.grupo_economico || '').trim()
      if (!g || g.toUpperCase() === 'PULVERIZADO' || /\bsecuritizadora\b/i.test(g)) return
      counts[g] = (counts[g] || 0) + 1
    })
    return toTopPieData(counts, 5)
  }, [filteredAssets])

  const pieRating = useMemo(
    () => toTopPieData(countBy(filteredAssets, 'rating_normalizado'), 5),
    [filteredAssets]
  )

  /* ---------- Scatter ---------- */

  const [scatterViewIdx, setScatterViewIdx] = useState<string>('AUTO')
  const [copiedTicker, setCopiedTicker] = useState<string | null>(null)

  const handleScatterClick = (entry: any) => {
    const ticker = entry?.payload?.name || entry?.name || entry?.ticker
    if (ticker && typeof ticker === 'string') {
      navigator.clipboard.writeText(ticker).then(() => {
        setCopiedTicker(ticker)
        setTimeout(() => setCopiedTicker(null), 3000)
      }).catch(err => {
        console.error('Falha ao copiar ticker:', err)
      })
    }
  }

  const scatterData = useMemo(() => {
    return filteredAssets
      .map(a => {
        const x = durationYears(a)
        const spDisplay = getAssetSpreadDisplay(a)
        const normIdx = getAssetNormalizedIndexador(a)
        const y = spDisplay.rawValue

        if (x === null || y === null) return null

        return {
          x,
          y,
          spreadLabel: spDisplay.label,
          unit: spDisplay.unit,
          name: a.ticker,
          issuer: a.issuer,
          indexador: normIdx || a.indexador || 'Outros',
          tipo: a.tipo,
          incentivada: a.incentivada,
          rating: a.rating_normalizado || 'Sem Rating',
          fonte: a.fonte_precificacao || 'Duration Calculada'
        }
      })
      .filter(Boolean) as Array<{
        x: number
        y: number
        spreadLabel: string
        unit: 'bps' | '% a.a.' | '% CDI'
        name: string
        issuer?: string
        indexador: string
        tipo?: string
        incentivada?: string
        rating: string
        fonte: string
      }>
  }, [filteredAssets])

  const presentScatterIndexers = useMemo(() => {
    const set = new Set<string>()
    scatterData.forEach(d => {
      if (d.indexador) set.add(d.indexador)
    })
    const order = ['IPCA', 'DI+', '%DI', 'Pré']
    const primaries = order.filter(k => set.has(k))
    const others = Array.from(set).filter(k => !order.includes(k)).sort()
    return [...primaries, ...others]
  }, [scatterData])

  const displayedScatterPoints = useMemo(() => {
    if (scatterViewIdx !== 'AUTO' && scatterViewIdx !== 'ALL') {
      return scatterData.filter(d => d.indexador === scatterViewIdx)
    }
    return scatterData
  }, [scatterData, scatterViewIdx])

  const scatterBySeries = useMemo(() => {
    const groups: { [key: string]: typeof scatterData } = {
      'IPCA': [],
      'DI+': [],
      '%DI': [],
      'Pré': [],
      'Outros': []
    }
    displayedScatterPoints.forEach(p => {
      if (groups[p.indexador]) {
        groups[p.indexador].push(p)
      } else {
        groups['Outros'].push(p)
      }
    })
    return groups
  }, [displayedScatterPoints])

  const yAxisConfig = useMemo(() => {
    const effectiveView = (scatterViewIdx !== 'AUTO' && scatterViewIdx !== 'ALL')
      ? scatterViewIdx
      : (presentScatterIndexers.length === 1 ? presentScatterIndexers[0] : 'ALL')

    if (effectiveView === 'DI+') {
      return {
        label: 'Taxa / Spread CDI+ (% a.a.)',
        unit: '% a.a.',
        domain: [0, 'auto'] as [number, string]
      }
    }
    if (effectiveView === '%DI') {
      return {
        label: 'Taxa (% do CDI)',
        unit: '% CDI',
        domain: ['auto', 'auto'] as [string, string]
      }
    }
    if (effectiveView === 'IPCA') {
      return {
        label: 'Spread Over Soberano NTN-B (bps)',
        unit: 'bps',
        domain: ['auto', 'auto'] as [string, string]
      }
    }
    if (effectiveView === 'Pré') {
      return {
        label: 'Spread Over Curva DI B3 (bps)',
        unit: 'bps',
        domain: ['auto', 'auto'] as [string, string]
      }
    }
    return {
      label: 'Taxa / Spread (bps / % a.a. / % CDI)',
      unit: 'misto',
      domain: ['auto', 'auto'] as [string, string]
    }
  }, [scatterViewIdx, presentScatterIndexers])

  /* ---------- Histogram ---------- */

  const histogramData = useMemo(() => {
    const bins = [
      { name: '0-1a', min: 0, max: 1, value: 0 },
      { name: '1-3a', min: 1, max: 3, value: 0 },
      { name: '3-5a', min: 3, max: 5, value: 0 },
      { name: '5-7a', min: 5, max: 7, value: 0 },
      { name: '7-10a', min: 7, max: 10, value: 0 },
      { name: '10a+', min: 10, max: Infinity, value: 0 }
    ]

    filteredAssets.forEach(a => {
      const d = durationYears(a)
      if (d === null) return
      const bin = bins.find(b => d >= b.min && d < b.max)
      if (bin) bin.value++
    })

    return bins
  }, [filteredAssets])

  /* ---------- Spread History Time Series ---------- */

  const hasActiveFilters = useMemo(() => {
    return (
      tiposSel.length > 0 ||
      setoresSel.length > 0 ||
      incentivadaSel !== 'ALL' ||
      rjSel !== 'ALL' ||
      indexadoresSel.length > 0 ||
      issuersSel.length > 0 ||
      tickersSel.length > 0 ||
      ratingsSel.length > 0 ||
      spreadMin !== null ||
      spreadMax !== null ||
      durationPreset !== 'ALL' ||
      durationMin !== null ||
      durationMax !== null ||
      bidAskFilter !== 'ALL' ||
      minDiasNegociados > 0 ||
      tradeRecencyFilter !== 'ALL' ||
      tradeDateMin !== '' ||
      tradeDateMax !== '' ||
      b3Filter !== 'ALL'
    )
  }, [
    tiposSel,
    setoresSel,
    incentivadaSel,
    b3Filter,
    rjSel,
    indexadoresSel,
    issuersSel,
    groupsSel,
    tickersSel,
    ratingsSel,
    spreadMin,
    spreadMax,
    durationPreset,
    durationMin,
    durationMax,
    bidAskFilter,
    minDiasNegociados,
    tradeRecencyFilter,
    tradeDateMin,
    tradeDateMax
  ])

  const filteredTickerSet = useMemo(() => {
    return new Set(filteredAssets.map(a => a.ticker))
  }, [filteredAssets])

  const formattedSpreadHistory = useMemo(() => {
    if (!spreadHistory.length) return []

    const dateMap: Record<
      string,
      {
        date: string
        datePretty: string
        ipca?: number
        di?: number
        diRate?: number
        diPercent?: number
        pre?: number
      }
    > = {}

    spreadHistory.forEach(h => {
      if (!h.date) return
      if (!dateMap[h.date]) {
        const parts = h.date.split('-')
        dateMap[h.date] = {
          date: h.date,
          datePretty: parts.length === 3 ? `${parts[2]}/${parts[1]}` : h.date
        }
      }
      const val = parseFloat(h.spread_mediano_bps || '')
      const tm = parseFloat(h.taxa_media || '')
      if (!isNaN(val)) {
        const norm = normalizeIndexador(h.indexador)
        if (norm === 'IPCA') dateMap[h.date].ipca = Math.round(val)
        else if (norm === 'DI+') {
          dateMap[h.date].di = Math.round(val)
          dateMap[h.date].diRate = Number((val / 100).toFixed(2))
        }
        else if (norm === '%DI') {
          dateMap[h.date].diPercent = !isNaN(tm) && tm > 50 ? Number(tm.toFixed(2)) : Number((100 + val / 100).toFixed(2))
        }
        else if (norm === 'Pré') dateMap[h.date].pre = Math.round(val)
      }
    })

    return Object.values(dateMap).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  }, [spreadHistory])

  const dynamicSpreadHistory = useMemo(() => {
    if (!hasActiveFilters || !prices.length) {
      return formattedSpreadHistory
    }

    const dateMap: Record<
      string,
      {
        date: string
        datePretty: string
        ipcaValues: number[]
        diValues: number[]
        diPercentValues: number[]
        preValues: number[]
      }
    > = {}

    const tickerIndexadorMap = new Map<string, string>()
    filteredAssets.forEach(a => {
      tickerIndexadorMap.set(a.ticker, a.indexador || '')
    })

    prices.forEach(p => {
      if (!p.date || !p.ticker || !filteredTickerSet.has(p.ticker)) return
      const sp = parseFloat(String(p.spread_over_ref || ''))
      if (isNaN(sp)) return

      const rawIdx = tickerIndexadorMap.get(p.ticker) || ''
      const norm = normalizeIndexador(rawIdx)

      if (!dateMap[p.date]) {
        const parts = p.date.split('-')
        dateMap[p.date] = {
          date: p.date,
          datePretty: parts.length === 3 ? `${parts[2]}/${parts[1]}` : p.date,
          ipcaValues: [],
          diValues: [],
          diPercentValues: [],
          preValues: []
        }
      }

      if (norm === 'IPCA') {
        dateMap[p.date].ipcaValues.push(sp)
      } else if (norm === 'DI+') {
        dateMap[p.date].diValues.push(sp)
      } else if (norm === '%DI') {
        const yld = parseFloat(String(p.yield || ''))
        dateMap[p.date].diPercentValues.push(!isNaN(yld) && yld > 50 ? yld : (100 + sp / 100))
      } else if (norm === 'Pré') {
        dateMap[p.date].preValues.push(sp)
      }
    })

    const median = (arr: number[]) => {
      if (!arr.length) return undefined
      const sorted = [...arr].sort((a, b) => a - b)
      const mid = Math.floor(sorted.length / 2)
      return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
    }

    const result = Object.values(dateMap)
      .map(d => {
        const ipcaMed = d.ipcaValues.length ? Math.round(median(d.ipcaValues)!) : undefined
        const diMedBps = d.diValues.length ? Math.round(median(d.diValues)!) : undefined
        const diPercentMed = d.diPercentValues.length ? Number(median(d.diPercentValues)!.toFixed(2)) : undefined
        const preMed = d.preValues.length ? Math.round(median(d.preValues)!) : undefined

        return {
          date: d.date,
          datePretty: d.datePretty,
          ipca: ipcaMed,
          di: diMedBps,
          diRate: diMedBps !== undefined ? Number((diMedBps / 100).toFixed(2)) : undefined,
          diPercent: diPercentMed,
          pre: preMed
        }
      })
      .filter(d => d.ipca !== undefined || d.di !== undefined || d.diPercent !== undefined || d.pre !== undefined)
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

    return result
  }, [hasActiveFilters, prices, filteredTickerSet, filteredAssets, formattedSpreadHistory])

  /* ---------- Curvas Ativas no Gráfico de Spread Histórico ---------- */

  const { showIpcaCurve, showDiCurve, showDiPercentCurve, showPreCurve } = useMemo(() => {
    // 1. Filtro explícito de indexador via multiselect
    if (indexadoresSel.length > 0) {
      return {
        showIpcaCurve: indexadoresSel.some(s => normalizeIndexador(s) === 'IPCA'),
        showDiCurve: indexadoresSel.some(s => normalizeIndexador(s) === 'DI+'),
        showDiPercentCurve: indexadoresSel.some(s => normalizeIndexador(s) === '%DI'),
        showPreCurve: indexadoresSel.some(s => normalizeIndexador(s) === 'Pré')
      }
    }

    // 2. Filtro rápido de indexador selecionado no gráfico (spreadHistIdx)
    if (spreadHistIdx !== 'ALL') {
      return {
        showIpcaCurve: spreadHistIdx === 'IPCA',
        showDiCurve: spreadHistIdx === 'DI+',
        showDiPercentCurve: spreadHistIdx === 'DI%',
        showPreCurve: spreadHistIdx === 'PRE'
      }
    }

    // 3. spreadHistIdx === 'ALL' e sem indexadoresSel:
    // Se outros filtros estiverem ativos (ex: emissor ou setor), exibir apenas os indexadores presentes nos ativos filtrados
    if (hasActiveFilters) {
      const activeIdxs = new Set<string>()
      filteredAssets.forEach(a => {
        const norm = normalizeIndexador(a.indexador)
        if (norm) activeIdxs.add(norm)
      })
      return {
        showIpcaCurve: activeIdxs.has('IPCA'),
        showDiCurve: activeIdxs.has('DI+'),
        showDiPercentCurve: activeIdxs.has('%DI'),
        showPreCurve: activeIdxs.has('Pré')
      }
    }

    // 4. Sem nenhum filtro: exibir todas as 4 curvas separadas do mercado
    return {
      showIpcaCurve: true,
      showDiCurve: true,
      showDiPercentCurve: true,
      showPreCurve: true
    }
  }, [indexadoresSel, spreadHistIdx, hasActiveFilters, filteredAssets])

  const hasAnyVisibleCurve = showIpcaCurve || showDiCurve || showDiPercentCurve || showPreCurve

  const isOnlyDiPlus = showDiCurve && !showIpcaCurve && !showPreCurve && !showDiPercentCurve
  const isOnlyDiPercent = showDiPercentCurve && !showIpcaCurve && !showPreCurve && !showDiCurve
  const isOnlyIpca = showIpcaCurve && !showDiCurve && !showDiPercentCurve && !showPreCurve
  const isOnlyPre = showPreCurve && !showDiCurve && !showDiPercentCurve && !showIpcaCurve

  const chartTitle = isOnlyDiPlus
    ? 'Evolução Histórica da Taxa DI+ (CDI + % a.a.)'
    : isOnlyDiPercent
    ? 'Evolução Histórica da Taxa %DI (% do CDI)'
    : isOnlyIpca
    ? 'Evolução Histórica do Spread Over NTN-B (bps)'
    : isOnlyPre
    ? 'Evolução Histórica do Spread Over DI Futuro (bps)'
    : 'Evolução Histórica das Taxas e Spreads de Mercado'

  const chartSubtitle = hasActiveFilters
    ? `Série temporal recalculada dinamicamente para os ${filteredAssets.length} ativos selecionados.`
    : isOnlyDiPlus
    ? 'Acompanhamento do spread pós-fixado sobre o CDI (% ao ano).'
    : isOnlyDiPercent
    ? 'Acompanhamento da taxa média negociada no mercado secundário (% do CDI).'
    : isOnlyIpca
    ? 'Prêmio de crédito corporativo sobre a taxa soberana da NTN-B correspondente (bps).'
    : isOnlyPre
    ? 'Prêmio de crédito corporativo sobre a curva soberana de DI Futuro B3 (bps).'
    : 'Acompanhamento temporal dos prêmios de crédito e taxas de mercado secundário (ANBIMA / B3).'

  const yAxisUnit = isOnlyDiPlus
    ? '% a.a.'
    : isOnlyDiPercent
    ? '% do CDI'
    : isOnlyIpca || isOnlyPre
    ? ' bps'
    : ''

  /* ---------- Tabela Filtrada com Busca e Ordenação Dinâmica ---------- */

  const displayTableAssets = useMemo(() => {
    let list = filteredAssets
    if (tableSearch.trim()) {
      const q = tableSearch.toLowerCase().trim()
      list = list.filter(a =>
        (a.ticker && a.ticker.toLowerCase().includes(q)) ||
        (a.issuer && a.issuer.toLowerCase().includes(q)) ||
        (a.setor && a.setor.toLowerCase().includes(q)) ||
        (a.isin && a.isin.toLowerCase().includes(q)) ||
        (a.indexador && a.indexador.toLowerCase().includes(q))
      )
    }

    if (!tableSortCol) return list

    return [...list].sort((a, b) => {
      let comp = 0
      switch (tableSortCol) {
        case 'ticker':
          comp = (a.ticker || '').localeCompare(b.ticker || '')
          break
        case 'tipo':
          comp = (a.tipo || '').localeCompare(b.tipo || '')
          break
        case 'incentivada':
          comp = (a.incentivada || '').localeCompare(b.incentivada || '')
          break
        case 'issuer':
          comp = (a.issuer || '').localeCompare(b.issuer || '')
          break
        case 'setor':
          comp = (a.setor || '').localeCompare(b.setor || '')
          break
        case 'indexador':
          comp = (getAssetNormalizedIndexador(a) || a.indexador || '').localeCompare(getAssetNormalizedIndexador(b) || b.indexador || '')
          break
        case 'taxa_emissao': {
          const valA = parseFloat((a.taxa_emissao || '').replace(/[^\d.-]/g, '')) || 0
          const valB = parseFloat((b.taxa_emissao || '').replace(/[^\d.-]/g, '')) || 0
          comp = valA - valB
          break
        }
        case 'taxa_mercado': {
          const valA = a.taxa_mercado ? parseFloat(a.taxa_mercado) : -999999
          const valB = b.taxa_mercado ? parseFloat(b.taxa_mercado) : -999999
          comp = valA - valB
          break
        }
        case 'spread_mercado': {
          const valA = a.spread_mercado != null && a.spread_mercado !== '' ? parseFloat(a.spread_mercado) : -999999
          const valB = b.spread_mercado != null && b.spread_mercado !== '' ? parseFloat(b.spread_mercado) : -999999
          comp = valA - valB
          break
        }
        case 'taxa_indicativa_anbima': {
          const valA = a.taxa_indicativa_anbima ? parseFloat(String(a.taxa_indicativa_anbima).replace(',', '.')) : -999999
          const valB = b.taxa_indicativa_anbima ? parseFloat(String(b.taxa_indicativa_anbima).replace(',', '.')) : -999999
          comp = valA - valB
          break
        }
        case 'spread_anbima': {
          const valA = a.spread_anbima != null && a.spread_anbima !== '' ? parseFloat(a.spread_anbima) : -999999
          const valB = b.spread_anbima != null && b.spread_anbima !== '' ? parseFloat(b.spread_anbima) : -999999
          comp = valA - valB
          break
        }
        case 'taxa_compra': {
          const valA = parseFloat(a.taxa_compra || a.taxa_venda || '') || 0
          const valB = parseFloat(b.taxa_compra || b.taxa_venda || '') || 0
          comp = valA - valB
          break
        }
        case 'spread': {
          const valA = a.spread != null && a.spread !== '' ? parseFloat(a.spread) : (getAssetSpreadDisplay(a).rawValue ?? -999999)
          const valB = b.spread != null && b.spread !== '' ? parseFloat(b.spread) : (getAssetSpreadDisplay(b).rawValue ?? -999999)
          comp = (valA || 0) - (valB || 0)
          break
        }
        case 'duration': {
          const valA = parseFloat(a.duration || '') || 0
          const valB = parseFloat(b.duration || '') || 0
          comp = valA - valB
          break
        }
        case 'pu': {
          const valA = parseFloat(a.pu_mercado || a.pu || '') || 0
          const valB = parseFloat(b.pu_mercado || b.pu || '') || 0
          comp = valA - valB
          break
        }
        case 'data_ultimo_negocio':
          comp = (a.data_ultimo_negocio || '').localeCompare(b.data_ultimo_negocio || '')
          break
        case 'dias_negociados_30d': {
          const valA = Number(a.dias_negociados_30d) || 0
          const valB = Number(b.dias_negociados_30d) || 0
          comp = valA - valB
          break
        }
        case 'rating_normalizado': {
          const rA = a.rating_normalizado || normalizeRating(a.rating)
          const rB = b.rating_normalizado || normalizeRating(b.rating)
          const idxA = RATING_SCALE_ORDER.indexOf(rA)
          const idxB = RATING_SCALE_ORDER.indexOf(rB)
          comp = (idxA === -1 ? 999 : idxA) - (idxB === -1 ? 999 : idxB)
          break
        }
        case 'rating_original':
          comp = (a.rating || a.rating_original || '').localeCompare(b.rating || b.rating_original || '')
          break
        case 'vencimento':
          comp = (a.vencimento || '').localeCompare(b.vencimento || '')
          break
        case 'isin':
          comp = (a.isin || '').localeCompare(b.isin || '')
          break
        case 'fonte_precificacao':
          comp = (a.fonte_precificacao || '').localeCompare(b.fonte_precificacao || '')
          break
        default:
          comp = 0
      }
      return tableSortDir === 'asc' ? comp : -comp
    })
  }, [filteredAssets, tableSearch, tableSortCol, tableSortDir])

  const handleSort = (colKey: string) => {
    if (tableSortCol === colKey) {
      setTableSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setTableSortCol(colKey)
      const isNumericByDefault = ['taxa_mercado', 'spread_mercado', 'taxa_indicativa_anbima', 'spread_anbima', 'taxa_compra', 'spread', 'duration', 'pu', 'dias_negociados_30d'].includes(colKey)
      setTableSortDir(isNumericByDefault ? 'desc' : 'asc')
    }
  }

  const renderSortTh = (label: string, colKey: string, align: 'left' | 'right' | 'center' = 'left', titleTooltip?: string) => {
    const isSorted = tableSortCol === colKey
    return (
      <th
        onClick={() => handleSort(colKey)}
        className={`p-2.5 cursor-pointer hover:bg-slate-200 transition select-none ${
          align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
        }`}
        title={titleTooltip || `Clique para ordenar por ${label}`}
      >
        <div className={`inline-flex items-center gap-1.5 ${
          align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start'
        }`}>
          <span>{label}</span>
          {isSorted ? (
            tableSortDir === 'asc' ? (
              <ChevronUp size={13} className="text-blue-600 font-bold shrink-0" />
            ) : (
              <ChevronDown size={13} className="text-blue-600 font-bold shrink-0" />
            )
          ) : (
            <ArrowUpDown size={11} className="text-slate-400 opacity-50 shrink-0" />
          )}
        </div>
      </th>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="text-center space-y-3">
          <div className="animate-spin w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full mx-auto" />
          <p className="text-slate-500 font-medium text-sm">Carregando métricas e curvas de crédito...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-16">
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
              <Activity className="text-blue-600" size={30} />
              Dashboard do Mercado Secundário
            </h1>
            <span
              className="text-slate-400 hover:text-blue-600 cursor-help"
              title="Visão consolidada das curvas de spread over, durations (DU/252), cotações secundárias ANBIMA e negociações registradas na B3 para debêntures, CRIs e CRAs."
            >
              <Info size={16} />
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Curvas de spread over, dispersão duration x retorno, cotações secundárias ANBIMA e histórico de negociações B3.
          </p>
        </div>

        {/* Resumo do Universo Filtrado */}
        <div className="flex items-center gap-3 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs">
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Universo Filtrado</div>
            <div className="font-bold text-slate-800">
              {filteredAssets.length.toLocaleString('pt-BR')}{' '}
              <span className="text-slate-400 font-normal">de {assets.length.toLocaleString('pt-BR')} ativos</span>
            </div>
          </div>
          <div className="h-6 w-px bg-slate-200" />
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Volume Emitido</div>
            <div className="font-bold text-slate-800">
              R$ {(volumeVivo / 1e9).toFixed(1)} Bi
            </div>
          </div>
        </div>
      </div>

      {/* FILTROS DINÂMICOS */}
      <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        {/* Topo dos Filtros: Título e Botão de Limpar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter size={15} className="text-blue-600" />
            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Filtros de Mercado</h3>
          </div>
          {hasActiveFilters && (
            <button
              onClick={() => {
                setTiposSel([])
                setSetoresSel([])
                setIncentivadaSel('ALL')
                setB3Filter('ALL')
                setRjSel('ALL')
                setSpreadHistIdx('ALL')
                setIndexadoresSel([])
                setIssuersSel([])
                setGroupsSel([])
                setTickersSel([])
                setRatingsSel([])
                setSpreadMin(null)
                setSpreadMax(null)
                setDurationPreset('ALL')
                setDurationMin(null)
                setDurationMax(null)
                setBidAskFilter('ALL')
                setMinDiasNegociados(0)
                setTradeRecencyFilter('ALL')
                setTradeDateMin('')
                setTradeDateMax('')
              }}
              className="text-xs text-blue-600 font-bold hover:underline flex items-center gap-1.5"
            >
              <RotateCcw size={13} />
              Limpar todos os filtros
            </button>
          )}
        </div>

        {/* Linha 1: 7 SearchMultiSelects principais */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          <SearchMultiSelect
            label="Tipo de Ativo"
            options={tiposOptions}
            selected={tiposSel}
            onChange={setTiposSel}
          />
          <SearchMultiSelect
            label="Setor (ANBIMA)"
            options={setoresOptions}
            selected={setoresSel}
            onChange={setSetoresSel}
          />
          <SearchMultiSelect
            label="Indexadores"
            options={indexadoresOptions}
            selected={indexadoresSel}
            onChange={setIndexadoresSel}
          />
          <SearchMultiSelect
            label="Grupo Econômico"
            options={groupsOptions}
            selected={groupsSel}
            onChange={setGroupsSel}
          />
          <SearchMultiSelect
            label="Emissores"
            options={issuersOptions}
            selected={issuersSel}
            onChange={setIssuersSel}
          />
          <SearchMultiSelect
            label="Rating (Normalizado)"
            options={ratingsOptions}
            selected={ratingsSel}
            onChange={setRatingsSel}
          />
          <SearchMultiSelect
            label="Tickers"
            options={tickersOptions}
            selected={tickersSel}
            onChange={setTickersSel}
          />
        </div>

        {/* Linha 2: Barra Rápida com Indexadores, Incentivadas e Gatilho de Filtros Avançados */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4">
            {/* Indexador Rápido */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                Indexador:
              </span>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                <button
                  onClick={() => {
                    setSpreadHistIdx('ALL')
                    setIndexadoresSel([])
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    spreadHistIdx === 'ALL' && indexadoresSel.length === 0
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Todos
                </button>
                <button
                  onClick={() => {
                    setSpreadHistIdx('IPCA')
                    setIndexadoresSel(['IPCA'])
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    spreadHistIdx === 'IPCA' || (indexadoresSel.length === 1 && indexadoresSel[0] === 'IPCA')
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  IPCA
                </button>
                <button
                  onClick={() => {
                    setSpreadHistIdx('DI+')
                    setIndexadoresSel(['DI+'])
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    spreadHistIdx === 'DI+' || (indexadoresSel.length === 1 && indexadoresSel[0] === 'DI+')
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  DI+
                </button>
                <button
                  onClick={() => {
                    setSpreadHistIdx('DI%')
                    setIndexadoresSel(['%DI'])
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    spreadHistIdx === 'DI%' || (indexadoresSel.length === 1 && (indexadoresSel[0] === '%DI' || indexadoresSel[0] === 'DI%'))
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  %DI
                </button>
                <button
                  onClick={() => {
                    setSpreadHistIdx('PRE')
                    setIndexadoresSel(['Pré'])
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    spreadHistIdx === 'PRE' || (indexadoresSel.length === 1 && (indexadoresSel[0] === 'Pré' || indexadoresSel[0] === 'PRE'))
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pré
                </button>
              </div>
            </div>

            {/* Incentivadas */}
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                  Incentivadas:
                </span>
                <span
                  className="text-slate-400 hover:text-blue-600 cursor-help"
                  title="Debêntures e títulos emitidos com amparo da Lei 12.431/11 (isenção de IR para pessoas físicas residentes no país)."
                >
                  <Info size={12} />
                </span>
              </div>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-bold">
                <button
                  onClick={() => setIncentivadaSel('ALL')}
                  className={`px-3 py-1 rounded-lg transition ${
                    incentivadaSel === 'ALL' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Todos
                </button>
                <button
                  onClick={() => setIncentivadaSel('SIM')}
                  className={`px-3 py-1 rounded-lg transition ${
                    incentivadaSel === 'SIM' ? 'bg-emerald-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Isentos (12.431)
                </button>
                <button
                  onClick={() => setIncentivadaSel('NAO')}
                  className={`px-3 py-1 rounded-lg transition ${
                    incentivadaSel === 'NAO' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Comuns
                </button>
              </div>
            </div>
          </div>

          {/* Botão Retrátil de Filtros Avançados */}
          <button
            onClick={() => setShowAdvancedFilters(!showAdvancedFilters)}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
              showAdvancedFilters || activeAdvancedCount > 0
                ? 'bg-blue-50 border-blue-200 text-blue-700 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            <SlidersHorizontal size={14} className={activeAdvancedCount > 0 ? 'text-blue-600' : 'text-slate-500'} />
            <span>Filtros Avançados</span>
            {activeAdvancedCount > 0 && (
              <span className="bg-blue-600 text-white rounded-full px-1.5 py-0.2 text-[10px] font-extrabold">
                {activeAdvancedCount}
              </span>
            )}
            {showAdvancedFilters ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {/* PAINEL RETRÁTIL DE FILTROS AVANÇADOS */}
        {showAdvancedFilters && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Quadrante 1: Duration (anos DU/252) */}
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Clock size={13} className="text-blue-600" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Duration (anos DU/252)
                    </span>
                    <span
                      className="text-slate-400 hover:text-blue-600 cursor-help"
                      title="Duration em anos úteis (DU/252) calculada pelos fluxos de caixa descontados a valor presente pela curva de juros a termo."
                    >
                      <Info size={12} />
                    </span>
                  </div>
                  {(durationMin !== null || durationMax !== null || durationPreset !== 'ALL') && (
                    <button
                      onClick={() => {
                        setDurationPreset('ALL')
                        setDurationMin(null)
                        setDurationMax(null)
                      }}
                      className="text-[10px] text-blue-600 hover:underline font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                {/* Presets */}
                <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                  {[
                    { id: 'ALL', label: 'Todos', min: null, max: null },
                    { id: '<1', label: '< 1a', min: null, max: 1 },
                    { id: '1-3', label: '1-3a', min: 1, max: 3 },
                    { id: '3-5', label: '3-5a', min: 3, max: 5 },
                    { id: '5-7', label: '5-7a', min: 5, max: 7 },
                    { id: '>7', label: '> 7a', min: 7, max: null }
                  ].map(p => (
                    <button
                      key={p.id}
                      onClick={() => {
                        setDurationPreset(p.id as any)
                        setDurationMin(p.min)
                        setDurationMax(p.max)
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                        durationPreset === p.id
                          ? 'bg-blue-600 text-white shadow-xs font-bold'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {/* Min / Max inputs */}
                <div className="flex items-center gap-2 text-xs text-slate-600 pt-0.5">
                  <span className="text-[11px] font-medium">Faixa:</span>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Min"
                    value={durationMin ?? ''}
                    onChange={e => {
                      setDurationPreset('CUSTOM')
                      setDurationMin(e.target.value === '' ? null : Number(e.target.value))
                    }}
                    className="border border-slate-200 rounded-lg px-2 py-0.5 w-16 text-xs bg-white focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                  <span className="text-[11px]">até</span>
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Max"
                    value={durationMax ?? ''}
                    onChange={e => {
                      setDurationPreset('CUSTOM')
                      setDurationMax(e.target.value === '' ? null : Number(e.target.value))
                    }}
                    className="border border-slate-200 rounded-lg px-2 py-0.5 w-16 text-xs bg-white focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                  <span className="text-[11px] text-slate-400">anos</span>
                </div>
              </div>

              {/* Quadrante 2: Faixa de Spread / Taxa Over */}
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <TrendingUp size={13} className="text-emerald-600" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Faixa de Spread / Taxa
                    </span>
                    <span
                      className="text-slate-400 hover:text-blue-600 cursor-help"
                      title="Filtro numérico para taxa indicativa de mercado ou spread over em percentual ao ano."
                    >
                      <Info size={12} />
                    </span>
                  </div>
                  {(spreadMin !== null || spreadMax !== null) && (
                    <button
                      onClick={() => {
                        setSpreadMin(null)
                        setSpreadMax(null)
                      }}
                      className="text-[10px] text-blue-600 hover:underline font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                  <span className="text-[11px] font-medium">Mínimo:</span>
                  <input
                    type="number"
                    placeholder="Ex: 5.5"
                    value={spreadMin ?? ''}
                    onChange={e => setSpreadMin(e.target.value === '' ? null : Number(e.target.value))}
                    className="border border-slate-200 rounded-lg px-2 py-1 w-24 text-xs bg-white focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                  <span className="text-[11px]">até</span>
                  <input
                    type="number"
                    placeholder="Ex: 9.0"
                    value={spreadMax ?? ''}
                    onChange={e => setSpreadMax(e.target.value === '' ? null : Number(e.target.value))}
                    className="border border-slate-200 rounded-lg px-2 py-1 w-24 text-xs bg-white focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                  <span className="text-[11px] text-slate-400">% a.a.</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Aplica-se à taxa de mercado informada pela ANBIMA para o indexador selecionado.
                </p>
              </div>

              {/* Quadrante 3: Mercado & Risco (RJ e B3) */}
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-amber-600" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Mercado & Risco Especial
                    </span>
                  </div>
                  {(rjSel !== 'ALL' || b3Filter !== 'ALL') && (
                    <button
                      onClick={() => {
                        setRjSel('ALL')
                        setB3Filter('ALL')
                      }}
                      className="text-[10px] text-blue-600 hover:underline font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                {/* Recuperação Judicial */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Recuperação Judicial:
                  </div>
                  <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                    {[
                      { id: 'ALL', label: 'Todos' },
                      { id: 'EXCLUIR_RJ', label: 'Excluir em RJ' },
                      { id: 'APENAS_RJ', label: 'Apenas em RJ' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setRjSel(opt.id as any)}
                        className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                          rjSel === opt.id
                            ? opt.id === 'APENAS_RJ'
                              ? 'bg-rose-600 text-white shadow-xs font-bold'
                              : 'bg-emerald-600 text-white shadow-xs font-bold'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Mercado B3 */}
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Execução B3:
                  </div>
                  <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                    <button
                      onClick={() => setB3Filter('ALL')}
                      className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                        b3Filter === 'ALL' ? 'bg-blue-600 text-white shadow-xs font-bold' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Todos Vivos
                    </button>
                    <button
                      onClick={() => setB3Filter('B3_ONLY')}
                      className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                        b3Filter === 'B3_ONLY' ? 'bg-indigo-600 text-white shadow-xs font-bold' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Apenas com Negócios B3
                    </button>
                  </div>
                </div>
              </div>

              {/* Quadrante 4: Liquidez & Cotações ANBIMA / B3 */}
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Droplets size={13} className="text-emerald-600" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Liquidez & Cotações
                    </span>
                    <span
                      className="text-slate-400 hover:text-blue-600 cursor-help"
                      title="Cotações firmes de compra/venda informadas pelos formadores de mercado à ANBIMA e frequência de pregões com fechamento na B3."
                    >
                      <Info size={12} />
                    </span>
                  </div>
                  {(bidAskFilter !== 'ALL' || minDiasNegociados > 0) && (
                    <button
                      onClick={() => {
                        setBidAskFilter('ALL')
                        setMinDiasNegociados(0)
                      }}
                      className="text-[10px] text-blue-600 hover:underline font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                {/* Cotação Firme Bid/Ask ANBIMA */}
                <div className="space-y-1">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Cotações ANBIMA (Bid / Ask):
                  </div>
                  <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                    {[
                      { id: 'ALL', label: 'Todas' },
                      { id: 'BID_ASK', label: 'Bid & Ask' },
                      { id: 'BID_ONLY', label: 'Apenas Bid' },
                      { id: 'ASK_ONLY', label: 'Apenas Ask' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setBidAskFilter(opt.id as any)}
                        className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                          bidAskFilter === opt.id
                            ? 'bg-emerald-600 text-white shadow-xs font-bold'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Frequência B3 (30 Pregões) */}
                <div className="space-y-1 pt-0.5">
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                    Frequência B3 (Últimos 30 pregões):
                  </div>
                  <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                    {[
                      { val: 0, label: 'Todos' },
                      { val: 1, label: '≥ 1d' },
                      { val: 5, label: '≥ 5d' },
                      { val: 10, label: '≥ 10d' },
                      { val: 15, label: '≥ 15d' },
                      { val: 20, label: '≥ 20d' }
                    ].map(opt => (
                      <button
                        key={opt.val}
                        onClick={() => setMinDiasNegociados(opt.val)}
                        className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                          minDiasNegociados === opt.val
                            ? 'bg-emerald-600 text-white shadow-xs font-bold'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quadrante 5: Recência dos Negócios B3 */}
              <div className="bg-slate-50/80 p-3.5 rounded-xl border border-slate-200/80 space-y-2 md:col-span-2 lg:col-span-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Calendar size={13} className="text-indigo-600" />
                    <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                      Recência de Negociação B3
                    </span>
                    <span
                      className="text-slate-400 hover:text-blue-600 cursor-help"
                      title="Filtro temporal para isolar títulos com negócios recentes, garantindo comparabilidade sob as mesmas condições macroeconômicas de juros."
                    >
                      <Info size={12} />
                    </span>
                  </div>
                  {(tradeRecencyFilter !== 'ALL' || tradeDateMin !== '' || tradeDateMax !== '') && (
                    <button
                      onClick={() => {
                        setTradeRecencyFilter('ALL')
                        setTradeDateMin('')
                        setTradeDateMax('')
                      }}
                      className="text-[10px] text-blue-600 hover:underline font-bold"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                {/* Presets de Recência */}
                <div className="flex flex-wrap items-center gap-1 bg-white p-1 rounded-lg border border-slate-200/60 text-xs font-semibold">
                  {[
                    { id: 'ALL', label: 'Todas as Datas' },
                    { id: 'LATEST', label: `Última atualização (${formatDateBr(maxAvailableTradeDate).slice(0, 5)})` },
                    { id: '3D', label: '3 Dias' },
                    { id: '7D', label: '7 Dias' },
                    { id: '15D', label: '15 Dias' },
                    { id: '30D', label: '30 Dias' },
                    { id: 'CUSTOM', label: 'Personalizado' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setTradeRecencyFilter(opt.id as any)}
                      className={`px-2 py-0.5 rounded-md text-[11px] transition ${
                        tradeRecencyFilter === opt.id
                          ? 'bg-indigo-600 text-white shadow-xs font-bold'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {/* Intervalo personalizado */}
                {tradeRecencyFilter === 'CUSTOM' && (
                  <div className="flex items-center gap-2 text-xs text-slate-600 pt-1">
                    <span className="text-[11px]">De:</span>
                    <input
                      type="date"
                      value={tradeDateMin}
                      onChange={e => setTradeDateMin(e.target.value)}
                      className="border border-slate-200 rounded-lg px-2 py-0.5 text-xs bg-white focus:ring-1 focus:ring-indigo-500 outline-none"
                    />
                    <span className="text-[11px]">Até:</span>
                    <input
                      type="date"
                      value={tradeDateMax}
                      onChange={e => setTradeDateMax(e.target.value)}
                      className="border border-slate-200 rounded-lg px-2 py-0.5 text-xs bg-white focus:ring-1 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* KPIS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <KPIBox
          title="Ativos Vivos"
          value={ativosVivos.toLocaleString('pt-BR')}
          subtitle="Total filtrado"
          icon={TrendingUp}
          info="Quantidade de títulos de crédito privado em circulação (vivos) que atendem aos filtros selecionados."
        />
        <KPIBox
          title="Incentivados (12.431)"
          value={totalIncentivados.toLocaleString('pt-BR')}
          subtitle={`${Math.round((totalIncentivados / (ativosVivos || 1)) * 100)}% dos ativos`}
          icon={ShieldCheck}
          info="Debêntures e ativos enquadrados na Lei 12.431/11 com isenção de imposto de renda para pessoa física."
        />
        <KPIBox
          title="Volume Emitido"
          value={`R$ ${(volumeVivo / 1e9).toFixed(1)}B`}
          subtitle="Volume total emitido"
          icon={Database}
          info="Somatório do volume financeiro total emitido no mercado primário dos ativos selecionados."
        />
        <KPIBox
          title="Duration Média"
          value={`${durationMedia.toFixed(2)}a`}
          subtitle="Média ponderada DU/252"
          icon={Clock}
          info="Prazo médio ponderado de recebimento dos fluxos de amortização e juros, calculado em anos úteis (DU/252)."
        />
        <KPIBox
          title="Com Preço Mercado"
          value={totalComPrecoMercado.toLocaleString('pt-BR')}
          subtitle={`${Math.round((totalComPrecoMercado / (ativosVivos || 1)) * 100)}% com taxa secundária`}
          icon={Activity}
          info="Ativos que possuem taxa indicativa de mercado apurada e divulgada pela ANBIMA no mercado secundário."
        />
      </div>

      {/* ================= HISTÓRICO DE SPREAD OVER NO TEMPO ================= */}
      {dynamicSpreadHistory.length > 0 && (
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <BarChart3 className="text-blue-600" size={20} />
                  {chartTitle}
                </h2>
                {hasActiveFilters && (
                  <span className="text-[11px] font-extrabold px-2 py-0.5 bg-blue-100 text-blue-800 rounded-md">
                    Filtro Ativo ({filteredAssets.length} ativos)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {chartSubtitle}
              </p>
            </div>

            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-bold overflow-x-auto max-w-full">
              <button
                onClick={() => {
                  setSpreadHistIdx('ALL')
                  setIndexadoresSel([])
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  spreadHistIdx === 'ALL' && indexadoresSel.length === 0 ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos
              </button>
              <button
                onClick={() => {
                  setSpreadHistIdx('IPCA')
                  setIndexadoresSel(['IPCA'])
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  spreadHistIdx === 'IPCA' || (indexadoresSel.length === 1 && indexadoresSel[0] === 'IPCA') ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                IPCA (vs NTN-B)
              </button>
              <button
                onClick={() => {
                  setSpreadHistIdx('DI+')
                  setIndexadoresSel(['DI+'])
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  spreadHistIdx === 'DI+' || (indexadoresSel.length === 1 && indexadoresSel[0] === 'DI+') ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                DI+ (sobre CDI)
              </button>
              <button
                onClick={() => {
                  setSpreadHistIdx('DI%')
                  setIndexadoresSel(['%DI'])
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  spreadHistIdx === 'DI%' || (indexadoresSel.length === 1 && (indexadoresSel[0] === '%DI' || indexadoresSel[0] === 'DI%')) ? 'bg-white text-purple-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                %DI (% do CDI)
              </button>
              <button
                onClick={() => {
                  setSpreadHistIdx('PRE')
                  setIndexadoresSel(['Pré'])
                }}
                className={`px-3 py-1.5 rounded-lg transition whitespace-nowrap ${
                  spreadHistIdx === 'PRE' || (indexadoresSel.length === 1 && (indexadoresSel[0] === 'Pré' || indexadoresSel[0] === 'PRE')) ? 'bg-white text-amber-600 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pré (Taxa Pré)
              </button>
            </div>
          </div>

          {dynamicSpreadHistory.length === 0 || !hasAnyVisibleCurve ? (
            <div className="h-72 flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
              <BarChart3 size={32} className="text-slate-300" />
              <span>Nenhum histórico de spread disponível para a seleção atual.</span>
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dynamicSpreadHistory} margin={{ top: 10, right: 20, left: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="colorIpca" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorDi" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorDiPercent" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="colorPre" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="datePretty" stroke="#64748b" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748b" fontSize={11} tickLine={false} unit={yAxisUnit} domain={['auto', 'auto']} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const d = payload[0].payload
                        return (
                          <div className="bg-slate-900 text-white p-3 rounded-xl shadow-lg text-xs space-y-1.5 border border-slate-700">
                            <p className="font-semibold text-slate-300">Data: {d.date}</p>
                            {showIpcaCurve && d.ipca !== undefined && (
                              <p className="text-blue-300 font-bold">
                                Spread IPCA: {d.ipca >= 0 ? `+${d.ipca}` : d.ipca} bps ({d.ipca >= 0 ? `+${(d.ipca / 100).toFixed(2)}` : (d.ipca / 100).toFixed(2)}%)
                              </p>
                            )}
                            {showDiCurve && (d.diRate !== undefined || d.di !== undefined) && (
                              <p className="text-emerald-300 font-bold">
                                Taxa DI+: CDI +{(d.diRate ?? (d.di ? d.di / 100 : 0)).toFixed(2)}% a.a.
                              </p>
                            )}
                            {showDiPercentCurve && d.diPercent !== undefined && (
                              <p className="text-purple-300 font-bold">
                                Taxa %DI: {d.diPercent.toFixed(2)}% do CDI
                              </p>
                            )}
                            {showPreCurve && d.pre !== undefined && (
                              <p className="text-amber-300 font-bold">
                                Spread Pré: {d.pre >= 0 ? `+${d.pre}` : d.pre} bps ({d.pre >= 0 ? `+${(d.pre / 100).toFixed(2)}` : (d.pre / 100).toFixed(2)}%)
                              </p>
                            )}
                          </div>
                        )
                      }
                      return null
                    }}
                  />
                  <Legend />
                  {showIpcaCurve && (
                    <Area
                      type="monotone"
                      dataKey="ipca"
                      name="Spread IPCA vs NTN-B (bps)"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorIpca)"
                      connectNulls
                    />
                  )}
                  {showDiCurve && (
                    <Area
                      type="monotone"
                      dataKey={isOnlyDiPlus ? "diRate" : "di"}
                      name="Taxa DI+ sobre CDI (% a.a.)"
                      stroke="#10b981"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorDi)"
                      connectNulls
                    />
                  )}
                  {showDiPercentCurve && (
                    <Area
                      type="monotone"
                      dataKey="diPercent"
                      name="Taxa %DI (% do CDI)"
                      stroke="#8b5cf6"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorDiPercent)"
                      connectNulls
                    />
                  )}
                  {showPreCurve && (
                    <Area
                      type="monotone"
                      dataKey="pre"
                      name="Spread Pré sobre DI Futuro (bps)"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#colorPre)"
                      connectNulls
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* PIE CHARTS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <PieBox title="Indexador" subtitle="Top 5 + Outros" data={pieIndexador} />
        <div className="relative">
          <div className="absolute right-4 top-4 z-10 inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => setPieConcMode('grupo')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                pieConcMode === 'grupo' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Grupo
            </button>
            <button
              type="button"
              onClick={() => setPieConcMode('emissor')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                pieConcMode === 'emissor' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Emissor
            </button>
          </div>
          <PieBox
            title={pieConcMode === 'grupo' ? 'Grupos Mais Concentrados' : 'Emissores Mais Concentrados'}
            subtitle="Top 5 + Outros"
            data={pieConcMode === 'grupo' ? pieGrupo : pieIssuer}
          />
        </div>
        <PieBox title="Ratings Mais Frequentes" subtitle="Top 5 + Outros" data={pieRating} />
      </div>

      {/* SCATTER PLOT */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm min-h-[560px] flex flex-col">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-bold text-slate-900 text-lg">
              Dispersão: Spread Over x Duration (anos)
            </h2>
            <p className="text-xs text-slate-500">
              Relação de prazo médio ponderado e retorno. {displayedScatterPoints.length} ativos plotados. Clique na bolinha de qualquer papel para copiar o ticker.
            </p>
          </div>

          {/* Quick toggle if multiple indexers are present */}
          {presentScatterIndexers.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs font-semibold self-start md:self-auto">
              <button
                type="button"
                onClick={() => setScatterViewIdx('ALL')}
                className={`px-2.5 py-1 rounded-lg transition text-xs font-bold ${
                  (scatterViewIdx === 'ALL' || scatterViewIdx === 'AUTO')
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Todos ({scatterData.length})
              </button>
              {presentScatterIndexers.map(idx => {
                const count = scatterData.filter(d => d.indexador === idx).length
                const isSelected = scatterViewIdx === idx
                const colorClass =
                  idx === 'DI+' ? (isSelected ? 'bg-emerald-600 text-white shadow-sm' : 'text-emerald-700 hover:bg-emerald-50') :
                  idx === '%DI' ? (isSelected ? 'bg-purple-600 text-white shadow-sm' : 'text-purple-700 hover:bg-purple-50') :
                  idx === 'IPCA' ? (isSelected ? 'bg-blue-600 text-white shadow-sm' : 'text-blue-700 hover:bg-blue-50') :
                  (isSelected ? 'bg-amber-600 text-white shadow-sm' : 'text-amber-700 hover:bg-amber-50')

                const labelUnit =
                  idx === 'DI+' ? 'DI+ (% a.a.)' :
                  idx === '%DI' ? '%DI (% CDI)' :
                  idx === 'IPCA' ? 'IPCA (bps)' :
                  idx === 'Pré' ? 'Pré (bps)' : idx

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setScatterViewIdx(idx)}
                    className={`px-2.5 py-1 rounded-lg transition text-xs font-bold ${colorClass}`}
                  >
                    {labelUnit} ({count})
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {displayedScatterPoints.length === 0 ? (
          <div className="h-[460px] flex flex-col items-center justify-center text-slate-400 text-sm gap-2">
            <BarChart3 size={32} className="text-slate-300" />
            <span>Nenhum ativo com duration e taxa válidos para os filtros selecionados.</span>
          </div>
        ) : (
          <div className="w-full h-[460px] min-h-[460px]">
            <ResponsiveContainer width="100%" height={460}>
              <ScatterChart data={displayedScatterPoints} margin={{ top: 20, right: 20, bottom: 20, left: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                <XAxis
                  type="number"
                  dataKey="x"
                  stroke="#64748b"
                  fontSize={11}
                  domain={['auto', 'auto']}
                  label={{
                    value: 'Duration (anos úteis DU/252)',
                    position: 'insideBottom',
                    offset: -10,
                    fontSize: 12
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  stroke="#64748b"
                  fontSize={11}
                  domain={yAxisConfig.domain}
                  label={{
                    value: yAxisConfig.label,
                    angle: -90,
                    position: 'insideLeft',
                    fontSize: 12
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3' }}
                  content={(props: any) => {
                    if (!props.active || !props.payload || !props.payload.length) return null
                    const p = props.payload[0].payload

                    const badgeColor =
                      p.indexador === 'DI+' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' :
                      p.indexador === '%DI' ? 'bg-purple-500/20 text-purple-400 border-purple-500/40' :
                      p.indexador === 'IPCA' ? 'bg-blue-500/20 text-blue-400 border-blue-500/40' :
                      p.indexador === 'Pré' ? 'bg-amber-500/20 text-amber-400 border-amber-500/40' :
                      'bg-slate-700 text-slate-300 border-slate-600'

                    return (
                      <div className="bg-slate-900 text-white p-3.5 rounded-xl shadow-xl border border-slate-800 text-xs space-y-1.5 min-w-[230px]">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5 mb-1">
                          <span className="font-bold text-blue-400 text-sm font-mono">{p.name}</span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeColor}`}>
                            {p.indexador}
                          </span>
                        </div>
                        <div className="text-slate-300">Emissor: <span className="font-semibold text-white">{p.issuer || '-'}</span></div>
                        <div className="text-slate-300">Tipo: <span className="text-white">{p.tipo || '-'}</span> {p.incentivada === 'Sim' && <span className="text-emerald-400 font-bold ml-1">(Incentivado)</span>}</div>
                        <div className="text-slate-300">Rating: <span className="font-bold text-amber-300">{p.rating}</span></div>
                        <div className="text-slate-300">Duration: <span className="font-semibold text-white">{p.x.toFixed(2)} anos</span> <span className="text-[10px] text-slate-400">(DU/252)</span></div>
                        <div className="pt-1 border-t border-slate-800/80 flex items-center justify-between">
                          <span className="text-slate-400">Spread Prioritário:</span>
                          <span className="text-emerald-400 font-extrabold text-sm">{p.spreadLabel || `${p.y}`}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 border-t border-slate-800/80 pt-1 mt-1 flex items-center justify-between">
                          <span>Base: {p.fonte}</span>
                          <span className="text-blue-300 flex items-center gap-1 font-semibold">
                            <Copy size={10} /> Clique p/ copiar
                          </span>
                        </div>
                      </div>
                    )
                  }}
                />
                <Legend verticalAlign="top" height={36} />
                {scatterBySeries['IPCA'].length > 0 && (
                  <Scatter
                    name="IPCA (bps)"
                    data={scatterBySeries['IPCA']}
                    fill="#2563eb"
                    fillOpacity={0.7}
                    isAnimationActive={false}
                    onClick={handleScatterClick}
                    cursor="pointer"
                  />
                )}
                {scatterBySeries['DI+'].length > 0 && (
                  <Scatter
                    name="DI+ (% a.a.)"
                    data={scatterBySeries['DI+']}
                    fill="#10b981"
                    fillOpacity={0.7}
                    isAnimationActive={false}
                    onClick={handleScatterClick}
                    cursor="pointer"
                  />
                )}
                {scatterBySeries['%DI'].length > 0 && (
                  <Scatter
                    name="%DI (% do CDI)"
                    data={scatterBySeries['%DI']}
                    fill="#8b5cf6"
                    fillOpacity={0.7}
                    isAnimationActive={false}
                    onClick={handleScatterClick}
                    cursor="pointer"
                  />
                )}
                {scatterBySeries['Pré'].length > 0 && (
                  <Scatter
                    name="Pré (bps)"
                    data={scatterBySeries['Pré']}
                    fill="#f59e0b"
                    fillOpacity={0.7}
                    isAnimationActive={false}
                    onClick={handleScatterClick}
                    cursor="pointer"
                  />
                )}
                {scatterBySeries['Outros'].length > 0 && (
                  <Scatter
                    name="Outros"
                    data={scatterBySeries['Outros']}
                    fill="#64748b"
                    fillOpacity={0.7}
                    isAnimationActive={false}
                    onClick={handleScatterClick}
                    cursor="pointer"
                  />
                )}
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="mt-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
          * Spread Over calculado para IPCA (vs NTN-B correspondente) e Pré-Fixados (vs Curva DI B3) em bps. Para DI+, taxa adicional anual (% a.a.) sobre o CDI; para %DI, percentual da taxa CDI contratada. Duration calculada na convenção DU/252 com cupons semestrais.
        </div>
      </div>

      {/* HISTOGRAM */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
        <h2 className="font-bold text-slate-900 text-lg mb-4">
          Distribuição de Duration (Prazo Médio em Anos)
        </h2>
        <ResponsiveContainer width="100%" height={320}>
          <BarChart data={histogramData}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis dataKey="name" stroke="#64748b" fontSize={12} />
            <YAxis allowDecimals={false} stroke="#64748b" fontSize={12} />
            <Tooltip />
            <Bar dataKey="value" fill="#3b82f6" radius={[6, 6, 0, 0]}>
              <LabelList dataKey="value" position="top" fill="#64748b" fontSize={11} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* LISTA DE ATIVOS FILTRADOS COMPLETA */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-4">
          <div>
            <h2 className="font-bold text-slate-900 text-lg">
              Tabela Completa de Ativos ({displayTableAssets.length.toLocaleString('pt-BR')} de {filteredAssets.length.toLocaleString('pt-BR')})
            </h2>
            <p className="text-xs text-slate-500">
              Detalhamento de taxas de emissão vs mercado atual, PUs, debêntures 12.431, ratings e spreads. Clique nos cabeçalhos para ordenar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              placeholder="Buscar ticker, emissor, setor, ISIN..."
              value={tableSearch}
              onChange={e => setTableSearch(e.target.value)}
              className="border border-slate-200 rounded-xl px-3 py-1.5 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-100 outline-none w-64"
            />
            <button
              onClick={() => {
                if (!filteredAssets.length) return
                if (!isConfigured || user) {
                  downloadCSV(filteredAssets)
                } else {
                  setShowCsvModal(true)
                }
              }}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer"
              title="Baixar arquivo estruturado com todos os 27 campos para análise em Excel ou Python (login gratuito)"
            >
              <span>Baixar CSV Completo ({filteredAssets.length.toLocaleString('pt-BR')})</span>
            </button>
          </div>
        </div>

        <div className="border border-slate-200 rounded-xl overflow-x-auto overflow-y-auto max-h-[500px]">
          <table className="w-full text-xs text-left">
            <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider whitespace-nowrap">
              <tr>
                {renderSortTh('Ticker', 'ticker')}
                {renderSortTh('Tipo', 'tipo')}
                {renderSortTh('Incentivada', 'incentivada')}
                {renderSortTh('Emissor / Devedor', 'issuer')}
                {renderSortTh('Setor (ANBIMA)', 'setor')}
                {renderSortTh('Indexador', 'indexador')}
                {renderSortTh('Taxa Emissão', 'taxa_emissao')}
                {renderSortTh('Taxa Mercado (10DU)', 'taxa_mercado', 'left', 'Taxa de Mercado apurada na B3 (últimos 10 dias úteis, média ponderada dos últimos até 5 negócios)')}
                {renderSortTh('Spread Over Mercado', 'spread_mercado', 'right', 'Spread Over calculado sobre a Taxa Ponderada de Mercado')}
                {renderSortTh('Taxa ANBIMA', 'taxa_indicativa_anbima', 'left', 'Taxa indicativa oficial apurada pela ANBIMA')}
                {renderSortTh('Spread Over ANBIMA', 'spread_anbima', 'right', 'Spread Over calculado sobre a Taxa Indicativa da ANBIMA')}
                {renderSortTh('Cotações ANBIMA (Bid / Ask)', 'taxa_compra', 'left', 'Taxas indicativas de Compra (Bid) e Venda (Ask) apuradas pela ANBIMA')}
                {renderSortTh('Spread Prioritário', 'spread', 'right', 'Spread Over consolidado com prioridade máxima para Mercado B3 e fallback ANBIMA')}
                {renderSortTh('Duration (anos)', 'duration', 'right')}
                {renderSortTh('PU Mercado', 'pu', 'right')}
                {renderSortTh('Último Negócio B3', 'data_ultimo_negocio')}
                {renderSortTh('Dias Negoc. (30D)', 'dias_negociados_30d', 'center')}
                {renderSortTh('Rating Normalizado', 'rating_normalizado')}
                {renderSortTh('Rating Original', 'rating_original')}
                {renderSortTh('Vencimento', 'vencimento')}
                {renderSortTh('ISIN', 'isin')}
                {renderSortTh('Fonte Precificação', 'fonte_precificacao')}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 whitespace-nowrap">
              {displayTableAssets.slice(0, 300).map((a, idx) => {
                const normIdx = getAssetNormalizedIndexador(a) || a.indexador || ''
                const spMercadoDisplay = getCustomSpreadDisplay(normIdx, a.taxa_mercado, a.spread_mercado, a.taxa_ntnb)
                const spAnbimaDisplay = getCustomSpreadDisplay(normIdx, a.taxa_indicativa_anbima, a.spread_anbima, a.taxa_ntnb)
                const spreadDisplay = getAssetSpreadDisplay(a)
                const durVal = parseFloat(a.duration || '')
                const normRating = a.rating_normalizado || normalizeRating(a.rating)
                const puNum = parseFloat(a.pu_mercado || a.pu || '')

                return (
                  <tr key={`${a.ticker}_${a.isin || a.issuer || idx}`} className="hover:bg-slate-50 transition">
                    <td className="p-2.5 font-mono font-bold text-blue-600">
                      <Link to={assetPath(a.ticker)} className="hover:underline">
                        {a.ticker}
                      </Link>
                    </td>
                    <td className="p-2.5 text-slate-600">{a.tipo || '-'}</td>
                    <td className="p-2.5">
                      {a.incentivada === 'Sim' ? (
                        <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 rounded text-[10px] font-bold">
                          Sim (12.431/Isento)
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10px] font-medium">
                          Não (Comum)
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-medium text-slate-800 truncate max-w-[200px]" title={a.issuer}>
                      {(() => {
                        const rCnpj = resolveRaioXCnpj(raioxIndex, {
                          issuer: a.issuer,
                          cnpj: a.cnpj_emissor,
                          tipo: a.tipo
                        })
                        if (rCnpj) {
                          return (
                            <Link
                              to={`/raiox-devedor?cnpj=${rCnpj}`}
                              className="hover:text-blue-600 hover:underline transition font-bold"
                              title="Ver análise completa no Raio-X do Devedor"
                            >
                              {(a.issuer || '-').toUpperCase()}
                            </Link>
                          )
                        }
                        return (
                          <span className="font-semibold text-slate-700">
                            {(a.issuer || '-').toUpperCase()}
                          </span>
                        )
                      })()}
                      {a.em_recuperacao_judicial === 'Sim' && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-extrabold" title="Emissor em Recuperação Judicial / Falência">
                          ⚠️ Em RJ
                        </span>
                      )}
                      {a.grupo_slug && a.grupo_economico && a.grupo_economico.trim().toUpperCase() !== 'PULVERIZADO' &&
                        a.grupo_economico.toLowerCase() !== String(a.issuer || '').trim().toLowerCase() && (
                          <div className="mt-0.5">
                            <Link
                              to={`/grupo/${a.grupo_slug}/`}
                              className="text-[10px] text-indigo-600 hover:underline font-semibold"
                            >
                              Grupo: {a.grupo_economico}
                            </Link>
                          </div>
                        )}
                    </td>
                    <td className="p-2.5 text-slate-700 max-w-[180px]" title={a.setor}>
                      <div className="inline-flex items-center gap-1 max-w-full">
                        <span className="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[11px] font-medium truncate">
                          {a.setor || 'Sem Setor Definido'}
                        </span>
                        <SectorOriginTooltip
                          origem={a.origem_setor}
                          confianca={a.confianca_setor}
                          setor={a.setor}
                          variant="light"
                        />
                      </div>
                    </td>
                    <td className="p-2.5 font-semibold text-slate-700">{getAssetNormalizedIndexador(a) || a.indexador || '-'}</td>
                    <td className="p-2.5 text-slate-600 font-mono">{a.taxa_emissao || '-'}</td>
                    <td className="p-2.5 font-mono font-bold text-blue-700">
                      {a.taxa_mercado ? (
                        <span title="Taxa ponderada dos últimos até 5 negócios nos últimos 10 dias úteis">{a.taxa_mercado}%</span>
                      ) : (
                        <span className="text-slate-300 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold">
                      {spMercadoDisplay.label !== '-' ? (
                        <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[11px]">
                          {spMercadoDisplay.label}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-purple-700 font-semibold">
                      {a.taxa_indicativa_anbima ? (
                        <span title="Taxa indicativa oficial ANBIMA">{a.taxa_indicativa_anbima}%</span>
                      ) : (
                        <span className="text-slate-300 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono font-semibold">
                      {spAnbimaDisplay.label !== '-' ? (
                        <span className="text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded text-[11px]">
                          {spAnbimaDisplay.label}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 font-mono text-[11px]">
                      {a.taxa_compra || a.taxa_venda ? (
                        <div className="flex items-center gap-1">
                          {a.taxa_compra ? (
                            <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1 py-0.5 rounded font-bold" title="Taxa Bid (Compra)">
                              C: {a.taxa_compra}%
                            </span>
                          ) : (
                            <span className="text-slate-300">C: -</span>
                          )}
                          {a.taxa_venda ? (
                            <span className="text-blue-700 bg-blue-50 border border-blue-200 px-1 py-0.5 rounded font-bold" title="Taxa Ask (Venda)">
                              V: {a.taxa_venda}%
                            </span>
                          ) : (
                            <span className="text-slate-300">V: -</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-right font-mono font-bold text-slate-900">
                      {spreadDisplay.label}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {isNaN(durVal) ? '-' : durVal.toFixed(2)}
                    </td>
                    <td className="p-2.5 text-right font-mono text-slate-700">
                      {!isNaN(puNum) && puNum > 0 ? `R$ ${puNum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'}
                    </td>
                    <td className="p-2.5 font-mono text-slate-700">
                      {a.data_ultimo_negocio ? (
                        <div className="flex items-center gap-1.5">
                          <span>{formatDateBr(a.data_ultimo_negocio)}</span>
                          {a.data_ultimo_negocio === maxAvailableTradeDate && (
                            <span className="bg-emerald-100 text-emerald-800 text-[9px] font-extrabold px-1.5 py-0.5 rounded">
                              Último
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 font-normal">-</span>
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      {(a.dias_negociados_30d || 0) > 0 ? (
                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                          (a.dias_negociados_30d || 0) >= 15
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : (a.dias_negociados_30d || 0) >= 5
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {a.dias_negociados_30d}d / 30
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10px] font-medium">-</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] border ${getRatingBadgeClass(normRating)}`}>
                        {normRating}
                      </span>
                    </td>
                    <td className="p-2.5 text-slate-500 font-mono text-[11px]">
                      {a.rating_original ? `${a.rating_original} (${a.rating_agencia || a.agencia || ''})` : '-'}
                    </td>
                    <td className="p-2.5 text-slate-600 font-mono">{a.vencimento || '-'}</td>
                    <td className="p-2.5 text-slate-400 font-mono text-[11px]">{a.isin || '-'}</td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        (a.fonte_precificacao || '').includes('Mercado B3')
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : (a.fonte_precificacao || '').includes('ANBIMA')
                          ? 'bg-purple-50 text-purple-700 border border-purple-200'
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {a.fonte_precificacao || 'Calculada'}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* TOAST FLUTUANTE DE COPIA DO TICKER */}
      {copiedTicker && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-blue-500/50 flex items-center gap-3 transition-all animate-bounce">
          <CheckCircle2 size={18} className="text-emerald-400" />
          <span className="text-xs">
            Ticker <strong className="text-blue-300 font-mono text-sm">{copiedTicker}</strong> copiado para a área de transferência!
          </span>
        </div>
      )}

      <CsvLoginModal
        isOpen={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        onSuccessDownload={() => downloadCSV(filteredAssets)}
        featureOrigin="charts_full_csv"
        title="Exportar Base Completa em .CSV"
        subtitle={`Faça login gratuito com o Google para baixar os ${filteredAssets.length.toLocaleString('pt-BR')} ativos filtrados em .CSV estruturado automaticamente.`}
      />
    </div>
  )
}

export default CreditDashboard
