import React, { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  KeyRound,
  LogIn,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

interface KeyStatus {
  has_key: boolean;
  key_prefix: string | null;
  created_at: string | null;
  last_used_at: string | null;
  total_calls: number;
  used_today: number;
  daily_limit: number | null;
  remaining_today: number | null;
  is_admin: boolean;
}

const API_BASE =
  (import.meta.env.VITE_CHAT_API_URL as string | undefined)?.replace(/\/+$/, '') || '';

const ENDPOINTS_TABLE = [
  {
    id: 'cadastro',
    url: '/api/v1/cadastro',
    format: 'CSV',
    desc: 'Base cadastral de Debêntures, CRIs e CRAs com indexador, taxa, duration, spread, rating e status.',
  },
  {
    id: 'emissores',
    url: '/api/v1/emissores',
    format: 'CSV',
    desc: 'Emissores e devedores consolidados com CNPJ e código CVM.',
  },
  {
    id: 'negocios-b3',
    url: '/api/v1/negocios-b3',
    format: 'CSV',
    desc: 'Negócios secundários recentes na B3 por pregão e ticker (preço, taxa e volume).',
  },
  {
    id: 'mercado-primario',
    url: '/api/v1/mercado-primario',
    format: 'JSON',
    desc: 'Ofertas públicas CVM 160 em bookbuilding, concedidas e encerradas.',
  },
  {
    id: 'agenda',
    url: '/api/v1/agenda',
    format: 'JSON',
    desc: 'Agenda de próximos pagamentos de juros, amortizações e vencimentos.',
  },
  {
    id: 'curva-di',
    url: '/api/v1/curva-di',
    format: 'JSON',
    desc: 'Vértices atuais da curva DI Futuro / ETTJ ANBIMA.',
  },
  {
    id: 'ntnb',
    url: '/api/v1/ntnb',
    format: 'CSV',
    desc: 'Histórico de taxas indicativas dos títulos públicos NTN-B.',
  },
  {
    id: 'devedores-resumo',
    url: '/api/v1/devedores-resumo',
    format: 'JSON',
    desc: 'Indicadores financeiros CVM, alavancagem e rating dos devedores.',
  },
  {
    id: 'grupos-economicos',
    url: '/api/v1/grupos-economicos',
    format: 'JSON',
    desc: 'Consolidação de grupos econômicos (CVM 175 / controle societário FRE, QSA e BACEN) com estoque vivo e emissoras.',
  },
  {
    id: 'ativo-individual',
    url: '/api/v1/ativos/{ticker}',
    format: 'JSON',
    desc: 'Ficha completa, histórico de preços, fluxo futuro e documentos de um papel específico.',
  },
];

const CADASTRO_COLS = [
  'ticker',
  'tipo',
  'issuer',
  'grupo_economico',
  'grupo_slug',
  'indexador',
  'taxa_emissao',
  'taxa_mercado',
  'taxa_indicativa_anbima',
  'spread_mercado',
  'duration',
  'vencimento',
  'volume_emissao',
  'isin',
  'cnpj_emissor',
  'setor',
  'rating_atual',
  'status_ativo',
];

const PYTHON_CADASTRO_SNIPPET = `import io
import pandas as pd
import requests

API_KEY = "fxd_live_sua_chave_aqui"

resp = requests.get(
    "https://fixdatabrasil.com.br/api/v1/cadastro",
    headers={"X-API-Key": API_KEY},
    timeout=30,
)
resp.raise_for_status()

df = pd.read_csv(io.StringIO(resp.text))

# Exemplo: debêntures ativas em IPCA com duration entre 3 e 6 anos
filtro = df[
    (df["tipo"] == "Debênture")
    & (df["status_ativo"] == "Ativo")
    & (df["indexador"] == "IPCA")
    & (df["duration"].between(3, 6))
]
print(filtro[["ticker", "issuer", "taxa_emissao", "taxa_mercado", "duration", "rating_atual"]].head(15))`;

const PYTHON_B3_PRIMARIO_SNIPPET = `import io
import pandas as pd
import requests

HEADERS = {"X-API-Key": "fxd_live_sua_chave_aqui"}

# 1) Negócios B3 recentes (CSV)
r_b3 = requests.get("https://fixdatabrasil.com.br/api/v1/negocios-b3", headers=HEADERS, timeout=30)
r_b3.raise_for_status()
df_b3 = pd.read_csv(io.StringIO(r_b3.text))
print("Último pregão B3:", df_b3["data_negocio"].max(), "| linhas:", len(df_b3))

# 2) Ofertas do mercado primário CVM 160 (JSON)
r_prim = requests.get("https://fixdatabrasil.com.br/api/v1/mercado-primario", headers=HEADERS, timeout=30)
r_prim.raise_for_status()
ofertas = r_prim.json()
print("Ofertas carregadas:", len(ofertas.get("ofertas", ofertas)))`;

const PYTHON_ATIVO_CURL_SNIPPET = `# Python — consulta individual por ticker
import requests

r = requests.get(
    "https://fixdatabrasil.com.br/api/v1/ativos/VALEC1",
    headers={"X-API-Key": "fxd_live_sua_chave_aqui"},
    timeout=20,
)
r.raise_for_status()
ativo = r.json()
print(ativo.get("cadastro", {}).get("devedor"), ativo.get("cadastro", {}).get("dt_vencimento"))

# cURL (importante usar -L para seguir o redirect 302 até o arquivo)
# curl -L -H "X-API-Key: fxd_live_sua_chave_aqui" \\
#   https://fixdatabrasil.com.br/api/v1/cadastro -o cadastro_fixdata.csv`;

const Developers: React.FC = () => {
  const { user, openLoginModal, isConfigured } = useAuth();
  const [statusData, setStatusData] = useState<KeyStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'cadastro' | 'b3' | 'ativo'>('cadastro');

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch (_) {}
  };

  const fetchKeyStatus = async () => {
    if (!user) return;
    setLoadingStatus(true);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(`${API_BASE}/api/dev/key`, {
        headers: {
          Authorization: `Bearer ${token}`,
          skip_zrok_interstitial: 'true',
        },
      });
      if (!resp.ok) {
        throw new Error(`Erro ${resp.status} ao consultar chave.`);
      }
      const data = (await resp.json()) as KeyStatus;
      setStatusData(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Não foi possível carregar o status da chave agora.');
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchKeyStatus();
    } else {
      setStatusData(null);
      setRevealedKey(null);
    }
  }, [user]);

  const handleGenerateKey = async () => {
    if (!user || mutating) return;
    setMutating(true);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(`${API_BASE}/api/dev/key`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          skip_zrok_interstitial: 'true',
        },
      });
      if (!resp.ok) {
        throw new Error(`Erro ${resp.status} ao gerar chave.`);
      }
      const data = await resp.json();
      setRevealedKey(data.api_key || null);
      await fetchKeyStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao gerar chave.');
    } finally {
      setMutating(false);
    }
  };

  const handleRevokeKey = async () => {
    if (!user || mutating) return;
    setMutating(true);
    setErrorMsg(null);
    try {
      const token = await user.getIdToken();
      const resp = await fetch(`${API_BASE}/api/dev/key`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          skip_zrok_interstitial: 'true',
        },
      });
      if (!resp.ok) {
        throw new Error(`Erro ${resp.status} ao revogar chave.`);
      }
      setRevealedKey(null);
      await fetchKeyStatus();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Falha ao revogar chave.');
    } finally {
      setMutating(false);
    }
  };

  const activeSnippet =
    activeTab === 'cadastro'
      ? PYTHON_CADASTRO_SNIPPET
      : activeTab === 'b3'
        ? PYTHON_B3_PRIMARIO_SNIPPET
        : PYTHON_ATIVO_CURL_SNIPPET;

  return (
    <div className="bg-slate-50 min-h-screen text-slate-800 pb-20">
      <div className="bg-slate-900 text-white py-10 border-b border-slate-800">
        <div className="container mx-auto px-4 max-w-5xl">
          <div className="flex items-center gap-2 text-blue-400 text-xs font-bold uppercase tracking-wider mb-2">
            <Code2 size={15} />
            <span>API FixData v1</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
            Acesso via API para Desenvolvedores
          </h1>
          <p className="text-slate-300 text-sm mt-2 max-w-2xl leading-relaxed">
            Consuma as bases do FixData direto em Python, planilhas ou scripts internos usando uma chave pessoal.
            Os arquivos são os mesmos exibidos no site, atualizados diariamente após o fechamento do mercado.
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4 max-w-5xl -mt-5 space-y-6">
        {/* Bloco da Chave */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <KeyRound size={18} className="text-blue-600" />
                Sua chave de acesso
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Cada conta pode manter uma chave ativa por vez, com cota de 30 consultas por dia.
              </p>
            </div>
            {user && statusData && (
              <div className="text-xs font-semibold bg-slate-100 text-slate-700 px-3 py-1.5 rounded-lg self-start sm:self-auto">
                Uso hoje:{' '}
                <span className="font-mono font-bold text-slate-900">
                  {statusData.daily_limit === null
                    ? `${statusData.used_today} (ilimitado)`
                    : `${statusData.used_today} / ${statusData.daily_limit}`}
                </span>
              </div>
            )}
          </div>

          {!user ? (
            <div className="pt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-sm text-slate-600">
                Entre com sua conta Google ou por e-mail para gerar ou consultar sua chave de API.
              </p>
              {isConfigured && (
                <button
                  type="button"
                  onClick={() =>
                    openLoginModal({
                      origin: 'developers_api',
                      title: 'Entrar para gerar chave de API',
                      subtitle: 'Use sua conta Google ou receba um link de acesso por e-mail.',
                    })
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition cursor-pointer shrink-0"
                >
                  <LogIn size={16} />
                  Entrar
                </button>
              )}
            </div>
          ) : (
            <div className="pt-5 space-y-4">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <ShieldAlert size={15} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {revealedKey && (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="text-xs font-bold text-emerald-800">
                    Chave gerada — copie e guarde agora. Por segurança, ela não será exibida completa novamente.
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-white border border-emerald-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 overflow-x-auto">
                      {revealedKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(revealedKey, 'revealed-key')}
                      className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copiedId === 'revealed-key' ? <Check size={14} /> : <Copy size={14} />}
                      {copiedId === 'revealed-key' ? 'Copiado' : 'Copiar'}
                    </button>
                  </div>
                </div>
              )}

              {loadingStatus && !statusData ? (
                <div className="text-xs text-slate-500 py-2">Carregando informações da chave...</div>
              ) : statusData?.has_key ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <div className="space-y-1 text-xs">
                    <div>
                      <span className="text-slate-500">Chave ativa:</span>{' '}
                      <code className="font-mono font-bold text-slate-900">{statusData.key_prefix}</code>
                    </div>
                    <div className="text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                      <span>Criada em: {statusData.created_at || '-'}</span>
                      <span>Último uso: {statusData.last_used_at || 'Nunca usada'}</span>
                      <span>Total de chamadas: {statusData.total_calls}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={handleGenerateKey}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      <RefreshCw size={13} />
                      Gerar nova chave
                    </button>
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={handleRevokeKey}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-rose-600 text-xs font-bold rounded-lg transition cursor-pointer"
                    >
                      <Trash2 size={13} />
                      Revogar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-600">
                    Você ainda não tem nenhuma chave ativa.
                  </p>
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={handleGenerateKey}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg transition cursor-pointer shrink-0"
                  >
                    <KeyRound size={14} />
                    {mutating ? 'Gerando...' : 'Gerar chave'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Como funciona */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Como funciona</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Envie sua chave no header <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs font-mono text-slate-800">X-API-Key</code>{' '}
            (ou <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs font-mono text-slate-800">Authorization: Bearer ...</code>).
            A API valida a chave e responde com um redirecionamento <code className="bg-slate-100 px-1.5 py-0.5 rounded text-xs font-mono text-slate-800">302</code>{' '}
            para uma URL temporária (válida por 90 segundos) direto no CDN. Bibliotecas como <code className="font-mono text-xs">requests</code> em Python já seguem esse redirecionamento automaticamente; no <code className="font-mono text-xs">curl</code>, basta passar <code className="font-mono text-xs">-L</code>.
          </p>
          <p className="text-xs text-slate-500">
            Se preferir receber a URL temporária em JSON em vez do redirecionamento direto, adicione <code className="font-mono">?format=url</code> ao endpoint.
          </p>
        </div>

        {/* Endpoints */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Endpoints disponíveis</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <th className="py-2.5 pr-4">Endpoint</th>
                  <th className="py-2.5 pr-4">Formato</th>
                  <th className="py-2.5 pr-4">Conteúdo</th>
                  <th className="py-2.5 text-right">URL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ENDPOINTS_TABLE.map((ep) => {
                  const fullUrl = `https://fixdatabrasil.com.br${ep.url}`;
                  return (
                    <tr key={ep.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {ep.url}
                      </td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-semibold text-[11px]">
                          {ep.format}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{ep.desc}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => copyText(fullUrl, `ep-${ep.id}`)}
                          className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-semibold cursor-pointer"
                        >
                          {copiedId === `ep-${ep.id}` ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedId === `ep-${ep.id}` ? 'Copiado' : 'Copiar'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <div className="text-xs font-bold text-slate-700 mb-2">
              Principais colunas de <code className="font-mono">/api/v1/cadastro</code>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {CADASTRO_COLS.map((c) => (
                <code
                  key={c}
                  className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]"
                >
                  {c}
                </code>
              ))}
            </div>
          </div>
        </div>

        {/* Exemplos em Python */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">Exemplos de uso</h2>
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setActiveTab('cadastro')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'cadastro' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Python (Cadastro)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('b3')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'b3' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                B3 e Primário
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ativo')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  activeTab === 'ativo' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Ativo e cURL
              </button>
            </div>
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => copyText(activeSnippet, 'code-snippet')}
              className="absolute right-3 top-3 px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedId === 'code-snippet' ? <Check size={13} /> : <Copy size={13} />}
              {copiedId === 'code-snippet' ? 'Copiado' : 'Copiar'}
            </button>
            <pre className="bg-slate-950 text-slate-100 rounded-xl p-4 pt-12 sm:pt-4 overflow-x-auto text-xs font-mono leading-relaxed">
              <code>{activeSnippet}</code>
            </pre>
          </div>
        </div>

        {/* Respostas HTTP */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Códigos de resposta</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="font-mono font-bold text-emerald-700">302 / 200</span> — Requisição válida; redireciona para o arquivo assinado (ou retorna a URL se <code className="font-mono">?format=url</code>).
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="font-mono font-bold text-amber-700">401</span> — Chave ausente, inválida ou revogada.
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="font-mono font-bold text-slate-700">404</span> — Dataset ou ticker não encontrado.
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="font-mono font-bold text-rose-700">429</span> — Limite de 30 requisições/minuto ou cota diária atingida.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Developers;
