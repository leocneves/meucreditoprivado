import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  Calendar,
  ExternalLink,
  Filter,
  Layers,
  Search,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Asset,
  EconomicGroupMember,
  EconomicGroupRecord,
  fetchCSV,
  fetchEconomicGroups,
  getRatingBadgeClass,
  getTipoBadgeClass,
  normalizeRating,
} from '../utils/csv';
import { assetPath } from '../utils/urls';

const ORIGIN_LABELS: Record<string, string> = {
  FRE_CVM: 'CVM FRE (>50%)',
  QSA_RECEITA: 'Receita Federal (QSA)',
  BACEN_CONGLOMERADO: 'Conglomerado BACEN',
  CURADORIA_HOLDING: 'Controle Societário / RI',
  CURADORIA_FUSAO: 'Incorporação / M&A',
  JV_INDEPENDENTE: 'Joint Venture 50/50',
  INDEPENDENTE_REFERENCIA: 'Companhia Independente',
  AGENTE_RI_IA: 'Fato Relevante / RI',
  FILIAL_RAIZ_CNPJ: 'Raiz CNPJ (8 dígitos)',
  PADRAO_NOME: 'Estrutura SPE',
  INDEPENDENTE_CANONICO: 'Emissor Independente',
  SECURITIZADORA_PROPRIA: 'Securitizadora',
};

const RATING_WORST_RANK: Record<string, number> = {
  AAA: 1, 'AA+': 2, AA: 3, 'AA-': 4,
  'A+': 5, A: 6, 'A-': 7,
  'BBB+': 8, BBB: 9, 'BBB-': 10,
  'BB+': 11, BB: 12, 'BB-': 13,
  'B+': 14, B: 15, 'B-': 16,
  'CCC+': 17, CCC: 18, 'CCC-': 19,
  CC: 20, C: 21, D: 22,
};

const formatCurrencyCompact = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return 'R$ 0';
  if (val >= 1e9) return `R$ ${(val / 1e9).toFixed(2).replace('.', ',')} bi`;
  if (val >= 1e6) return `R$ ${(val / 1e6).toFixed(1).replace('.', ',')} mi`;
  return `R$ ${val.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
};

const formatCnpj = (cnpj?: string | null): string => {
  const d = String(cnpj || '').replace(/\D/g, '');
  if (d.length !== 14) return cnpj || '—';
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
};

const formatTaxa = (val?: string | number | null, idx?: string | null): string => {
  if (val === undefined || val === null || val === '' || String(val).toLowerCase() === 'nan') return '—';
  const n = Number(String(val).replace(',', '.'));
  if (!Number.isFinite(n)) return '—';
  const idxUp = String(idx || '').toUpperCase();
  if (idxUp.includes('%') || idxUp === 'DI%') return `${n.toFixed(1).replace('.', ',')}% DI`;
  if (idxUp.includes('IPCA')) return `IPCA + ${n.toFixed(2).replace('.', ',')}%`;
  if (idxUp.includes('IGP')) return `IGP-M + ${n.toFixed(2).replace('.', ',')}%`;
  if (idxUp.includes('DI+') || idxUp === 'CDI+') return `DI + ${n.toFixed(2).replace('.', ',')}%`;
  if (idxUp.includes('PR')) return `${n.toFixed(2).replace('.', ',')}% a.a.`;
  return `${n.toFixed(2).replace('.', ',')}%`;
};

const EconomicGroup: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const cleanSlug = (slug || '').trim().toLowerCase();

  const [loading, setLoading] = useState(true);
  const [groupRecord, setGroupRecord] = useState<EconomicGroupRecord | null>(null);
  const [groupAssets, setGroupAssets] = useState<Asset[]>([]);

  const [statusFilter, setStatusFilter] = useState<'Ativo' | 'Todos'>('Ativo');
  const [tipoFilter, setTipoFilter] = useState<string>('TODOS');
  const [idxFilter, setIdxFilter] = useState<string>('TODOS');
  const [memberFilter, setMemberFilter] = useState<string>('TODOS');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    Promise.all([
      fetchEconomicGroups().catch(() => [] as EconomicGroupRecord[]),
      fetchCSV<Asset>('/data/assets_master.csv').catch(() => [] as Asset[]),
    ])
      .then(([groups, allAssets]) => {
        if (!mounted) return;
        const matchedAssets = (allAssets || []).filter(
          a => String(a.grupo_slug || '').trim().toLowerCase() === cleanSlug
        );
        const foundGroup = (groups || []).find(
          g => String(g.slug || '').trim().toLowerCase() === cleanSlug
        ) || null;

        setGroupAssets(matchedAssets);
        setGroupRecord(foundGroup);
        if (foundGroup?.nome || matchedAssets[0]?.grupo_economico) {
          document.title = `${foundGroup?.nome || matchedAssets[0]?.grupo_economico} — Grupo Econômico | FIXDATA`;
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [cleanSlug]);

  const activeAssets = useMemo(
    () =>
      groupAssets.filter(
        a =>
          a.status_ativo === 'Ativo' &&
          String(a.flag_vencido) !== '1' &&
          String(a.flag_resgatado) !== '1'
      ),
    [groupAssets]
  );

  // Fallback caso o grupo tenha apenas títulos vencidos/resgatados e não esteja no JSON de ativos vivos
  const effectiveGroup: EconomicGroupRecord | null = useMemo(() => {
    if (groupRecord) return groupRecord;
    if (!groupAssets.length) return null;
    const nome = groupAssets[0].grupo_economico || cleanSlug;
    const totalVol = activeAssets.reduce((s, a) => s + (Number(a.volume) || 0), 0);
    const emMap = new Map<string, EconomicGroupMember>();
    for (const a of groupAssets) {
      const key = a.cnpj_emissor || a.issuer || 'N/D';
      const cur = emMap.get(key) || {
        cnpj: a.cnpj_emissor || '',
        razao_social: a.issuer || 'Emissor Privado',
        nome_curto: a.issuer || 'Emissor Privado',
        cd_cvm: a.cd_cvm || null,
        metodo: 'INDEPENDENTE_CANONICO',
        fonte_detalhe: 'Cadastro Ativos',
        pct_controle: null,
        volume_ativo: 0,
        qtd_ativos_vivos: 0,
      };
      if (a.status_ativo === 'Ativo') {
        cur.volume_ativo += Number(a.volume) || 0;
        cur.qtd_ativos_vivos += 1;
      }
      emMap.set(key, cur);
    }
    return {
      slug: cleanSlug,
      nome,
      setor_principal: groupAssets[0].setor || 'Sem Setor Definido',
      tipo_grupo: 'CORPORATIVO',
      cnpj_lider: groupAssets.find(a => a.cd_cvm)?.cnpj_emissor || null,
      cd_cvm_lider: groupAssets.find(a => a.cd_cvm)?.cd_cvm || null,
      volume_ativo: totalVol,
      qtd_ativos_vivos: activeAssets.length,
      qtd_debentures: activeAssets.filter(a => (a.tipo || '').includes('Deb')).length,
      qtd_cri: activeAssets.filter(a => a.tipo === 'CRI').length,
      qtd_cra: activeAssets.filter(a => a.tipo === 'CRA').length,
      qtd_b3: activeAssets.filter(a => String(a.flag_b3) === '1').length,
      qtd_emissores: emMap.size,
      pior_rating: null,
      melhor_rating: null,
      duration_media_pond: null,
      origens: ['INDEPENDENTE_CANONICO'],
      emissores: Array.from(emMap.values()).sort((a, b) => b.volume_ativo - a.volume_ativo),
    };
  }, [groupRecord, groupAssets, activeAssets, cleanSlug]);

  const maturityWallData = useMemo(() => {
    const byYear: Record<string, { ano: string; debMi: number; criMi: number; craMi: number }> = {};
    for (const a of activeAssets) {
      const yr = String(a.vencimento || '').slice(0, 4);
      if (!/^\d{4}$/.test(yr)) continue;
      if (!byYear[yr]) byYear[yr] = { ano: yr, debMi: 0, criMi: 0, craMi: 0 };
      const volMi = (Number(a.volume) || 0) / 1e6;
      const tUp = (a.tipo || '').toUpperCase();
      if (tUp === 'CRI') byYear[yr].criMi += volMi;
      else if (tUp === 'CRA') byYear[yr].craMi += volMi;
      else byYear[yr].debMi += volMi;
    }
    return Object.values(byYear)
      .sort((a, b) => a.ano.localeCompare(b.ano))
      .map(d => ({
        ano: d.ano,
        Debêntures: Number(d.debMi.toFixed(1)),
        CRI: Number(d.criMi.toFixed(1)),
        CRA: Number(d.craMi.toFixed(1)),
      }));
  }, [activeAssets]);

  const memberOptions = useMemo(() => {
    const s = new Set<string>();
    groupAssets.forEach(a => {
      if (a.issuer) s.add(a.issuer.trim());
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [groupAssets]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groupAssets
      .filter(a => {
        if (statusFilter === 'Ativo' && a.status_ativo !== 'Ativo') return false;
        if (tipoFilter !== 'TODOS' && (a.tipo || '').toUpperCase() !== tipoFilter.toUpperCase()) return false;
        if (idxFilter !== 'TODOS' && (a.indexador || '').toUpperCase() !== idxFilter.toUpperCase()) return false;
        if (memberFilter !== 'TODOS' && (a.issuer || '').trim() !== memberFilter) return false;
        if (q) {
          const tk = (a.ticker || '').toLowerCase();
          const isin = (a.isin || '').toLowerCase();
          const iss = (a.issuer || '').toLowerCase();
          if (!tk.includes(q) && !isin.includes(q) && !iss.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (Number(b.volume) || 0) - (Number(a.volume) || 0));
  }, [groupAssets, statusFilter, tipoFilter, idxFilter, memberFilter, search]);

  const computedWorstRating = useMemo(() => {
    if (effectiveGroup?.pior_rating) return effectiveGroup.pior_rating;
    let worst: string | null = null;
    let worstRank = 0;
    for (const a of activeAssets) {
      const nr = normalizeRating(a.rating_normalizado || a.rating);
      const rk = RATING_WORST_RANK[nr] || 0;
      if (rk > worstRank) {
        worstRank = rk;
        worst = nr;
      }
    }
    return worst || 'Sem Rating';
  }, [effectiveGroup, activeAssets]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto py-16 px-4 text-center text-sm text-slate-500">
        Carregando visão consolidada do grupo econômico...
      </div>
    );
  }

  if (!effectiveGroup) {
    return (
      <div className="max-w-3xl mx-auto py-16 px-4 text-center space-y-4">
        <Building2 size={40} className="mx-auto text-slate-300" />
        <h1 className="text-xl font-bold text-slate-900">Grupo econômico não encontrado</h1>
        <p className="text-sm text-slate-500">
          Não localizamos emissões vinculadas ao identificador <code className="bg-slate-100 px-1.5 py-0.5 rounded">{slug}</code>.
        </p>
        <Link to="/" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700">
          <ArrowLeft size={16} /> Voltar para o início
        </Link>
      </div>
    );
  }

  const totalVolGrupo = effectiveGroup.volume_ativo || 0;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
      {/* Navegação superior */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 hover:text-blue-600 hover:border-blue-300 font-bold text-xs sm:text-sm transition"
        >
          <ArrowLeft size={16} /> Voltar
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/charts/?grupo=${encodeURIComponent(effectiveGroup.nome)}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold transition shadow-xs"
          >
            <TrendingUp size={15} /> Ver no Dashboard de Spreads
          </Link>
          {effectiveGroup.cnpj_lider && effectiveGroup.cd_cvm_lider && (
            <Link
              to={`/raiox-devedor/?cnpj=${effectiveGroup.cnpj_lider}`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs sm:text-sm font-bold transition"
            >
              <Building2 size={15} /> Raio-X CVM da Holding
            </Link>
          )}
        </div>
      </div>

      {/* Cabeçalho Institucional */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold uppercase tracking-wide">
                Grupo Econômico (CVM 175)
              </span>
              {effectiveGroup.setor_principal && (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  {effectiveGroup.setor_principal}
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-4xl font-black text-slate-900 tracking-tight">
              {effectiveGroup.nome}
            </h1>
            <p className="text-sm text-slate-600">
              Consolidação de dívida em mercado de capitais entre <strong>{effectiveGroup.qtd_emissores}</strong>{' '}
              {effectiveGroup.qtd_emissores === 1 ? 'empresa emissora' : 'empresas e SPEs vinculadas'}.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(effectiveGroup.origens || []).map(orig => (
              <span
                key={orig}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700"
              >
                <ShieldCheck size={12} className="text-emerald-600" />
                {ORIGIN_LABELS[orig] || orig}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Estoque Vivo Consolidado</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{formatCurrencyCompact(totalVolGrupo)}</p>
          <p className="text-xs text-slate-500 mt-1">{effectiveGroup.qtd_emissores} CNPJ(s) / emissor(es)</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Títulos Ativos</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{effectiveGroup.qtd_ativos_vivos}</p>
          <p className="text-xs text-slate-500 mt-1">
            {effectiveGroup.qtd_debentures} Debêntures • {effectiveGroup.qtd_cri} CRI • {effectiveGroup.qtd_cra} CRA
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Duration Média Ponderada</p>
          <p className="text-2xl font-black text-slate-900 mt-1">
            {effectiveGroup.duration_media_pond != null ? `${effectiveGroup.duration_media_pond.toFixed(2).replace('.', ',')} anos` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-1">{effectiveGroup.qtd_b3 || 0} papéis negociados na B3</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs">
          <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Pior Rating Vigente</p>
          <div className="mt-1.5 flex items-center gap-2">
            <span className={`px-2.5 py-0.5 rounded-lg border text-sm font-black ${getRatingBadgeClass(computedWorstRating)}`}>
              {computedWorstRating}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1.5">Critério conservador do grupo</p>
        </div>
      </div>

      {/* Parede de Vencimentos + Estrutura de Emissoras */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Maturity Wall */}
        <div className="lg:col-span-5 bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Calendar size={16} className="text-blue-600" />
                Cronograma de Vencimentos
              </h2>
              <p className="text-xs text-slate-500">Volume emitido vivo por ano de vencimento (R$ mi)</p>
            </div>
          </div>
          {maturityWallData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={maturityWallData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="ano" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    formatter={(val: any, name: any) => [`R$ ${Number(val).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`, name]}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Debêntures" stackId="a" fill="#2563eb" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="CRI" stackId="a" fill="#10b981" />
                  <Bar dataKey="CRA" stackId="a" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex items-center justify-center text-xs text-slate-400">
              Sem vencimentos futuros com volume informado.
            </div>
          )}
        </div>

        {/* Empresas Emissoras do Grupo */}
        <div className="lg:col-span-7 bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Layers size={16} className="text-indigo-600" />
              Empresas & SPEs Vinculadas ao Grupo
            </h2>
            <p className="text-xs text-slate-500">Distribuição do estoque vivo e origem do vínculo societário</p>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="bg-slate-50 text-slate-500 font-bold sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-2.5">Emissora / Devedora</th>
                  <th className="py-2 px-2.5">CNPJ</th>
                  <th className="py-2 px-2.5 text-right">Estoque Vivo</th>
                  <th className="py-2 px-2.5 text-right">% Grupo</th>
                  <th className="py-2 px-2.5">Vínculo</th>
                  <th className="py-2 px-2.5 text-right">Raio-X</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(effectiveGroup.emissores || []).map((em, idx) => {
                  const sharePct = totalVolGrupo > 0 ? (em.volume_ativo / totalVolGrupo) * 100 : 0;
                  return (
                    <tr key={`${em.cnpj || em.razao_social}-${idx}`} className="hover:bg-slate-50">
                      <td className="py-2 px-2.5 font-semibold text-slate-800 max-w-[200px] truncate" title={em.razao_social}>
                        {em.razao_social || em.nome_curto}
                        <span className="block text-[10px] text-slate-400 font-normal">
                          {em.qtd_ativos_vivos} {em.qtd_ativos_vivos === 1 ? 'ativo vivo' : 'ativos vivos'}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatCnpj(em.cnpj)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrencyCompact(em.volume_ativo)}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                            <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.min(100, Math.round(sharePct))}%` }} />
                          </div>
                          <span className="font-semibold text-slate-700">{sharePct.toFixed(1)}%</span>
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-[11px] text-slate-600 max-w-[160px] truncate" title={em.fonte_detalhe}>
                        {ORIGIN_LABELS[em.metodo] || em.metodo}
                      </td>
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {em.cd_cvm && em.cnpj ? (
                          <Link
                            to={`/raiox-devedor/?cnpj=${em.cnpj}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-bold text-[11px]"
                          >
                            CVM <ExternalLink size={10} />
                          </Link>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Tabela Completa de Títulos do Grupo */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Títulos Emitidos pelo Grupo ({filteredAssets.length})
            </h2>
            <p className="text-xs text-slate-500">Debêntures, CRIs e CRAs consolidados das empresas do grupo</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              {(['Ativo', 'Todos'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                    statusFilter === st ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'
                  }`}
                >
                  {st === 'Ativo' ? 'Somente Ativos' : 'Incluir Vencidos/Resgatados'}
                </button>
              ))}
            </div>

            <select
              value={tipoFilter}
              onChange={e => setTipoFilter(e.target.value)}
              className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
            >
              <option value="TODOS">Todos os tipos</option>
              <option value="Debênture">Debênture</option>
              <option value="CRI">CRI</option>
              <option value="CRA">CRA</option>
            </select>

            <select
              value={idxFilter}
              onChange={e => setIdxFilter(e.target.value)}
              className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
            >
              <option value="TODOS">Todos indexadores</option>
              <option value="IPCA">IPCA</option>
              <option value="DI+">DI+</option>
              <option value="%DI">%DI</option>
              <option value="Pré">Pré</option>
            </select>

            {memberOptions.length > 1 && (
              <select
                value={memberFilter}
                onChange={e => setMemberFilter(e.target.value)}
                className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 max-w-[200px]"
              >
                <option value="TODOS">Todas as emissoras ({memberOptions.length})</option>
                {memberOptions.map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar ticker ou ISIN..."
                className="pl-7 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none w-44"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Ticker</th>
                <th className="py-2.5 px-3">Tipo</th>
                <th className="py-2.5 px-3">Emissora</th>
                <th className="py-2.5 px-3">Taxa Mercado / Emissão</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-3 text-right">Volume</th>
                <th className="py-2.5 px-3">Vencimento</th>
                <th className="py-2.5 px-3">Rating</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAssets.slice(0, 150).map((a, idx) => {
                const ratNorm = normalizeRating(a.rating_normalizado || a.rating);
                const txDisplay = a.taxa_mercado
                  ? formatTaxa(a.taxa_mercado, a.indexador)
                  : a.taxa_indicativa_anbima
                  ? formatTaxa(a.taxa_indicativa_anbima, a.indexador)
                  : formatTaxa(a.taxa_emissao, a.indexador);
                return (
                  <tr key={`${a.ticker}-${idx}`} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-extrabold">
                      <Link to={assetPath(a.ticker)} className="text-blue-600 hover:underline inline-flex items-center gap-1">
                        {a.ticker}
                        <ArrowUpRight size={11} />
                      </Link>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getTipoBadgeClass(a.tipo)}`}>
                        {a.tipo}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[200px] truncate" title={a.issuer}>
                      {a.issuer}
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                      {txDisplay}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-600">
                      {a.duration && Number(a.duration) > 0 ? `${Number(a.duration).toFixed(2)}a` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-slate-800 whitespace-nowrap">
                      {formatCurrencyCompact(Number(a.volume) || 0)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                      {a.vencimento || '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${getRatingBadgeClass(ratNorm)}`}>
                        {ratNorm}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          a.status_ativo === 'Ativo'
                            ? 'bg-emerald-50 text-emerald-700'
                            : a.status_ativo === 'Inadimplente'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {a.status_ativo || 'Ativo'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {filteredAssets.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    <Filter size={18} className="mx-auto mb-1 opacity-50" />
                    Nenhum título encontrado com os filtros atuais.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default EconomicGroup;
