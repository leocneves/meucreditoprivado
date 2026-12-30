import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Sparkles,
  X,
  Send,
  Settings,
  ThumbsUp,
  ThumbsDown,
  Copy,
  Check,
  KeyRound,
  LogIn,
  AlertCircle,
  Loader2,
  Trash2,
  ExternalLink,
  Database,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { captureEvent } from '../utils/posthog';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  requestId?: string;
  toolsUsed?: string[];
  modelUsed?: string;
  usedByok?: boolean;
  feedback?: 1 | -1 | null;
  error?: boolean;
}

interface QuotaInfo {
  is_admin: boolean;
  used_today: number;
  limit_today: number | null;
  remaining_today: number | null;
}

type ByokProvider = 'gemini' | 'groq' | 'openai';

const BYOK_PROVIDER_KEY = 'fixdata_byok_provider';
const BYOK_SECRET_KEY = 'fixdata_byok_key';

const API_BASE =
  (import.meta.env.VITE_CHAT_API_URL as string | undefined)?.replace(/\/+$/, '') || '';

const TOOL_LABELS: Record<string, string> = {
  buscar_ativos: 'Screener de Ativos',
  detalhes_ativo: 'Ficha do Ativo',
  consultar_devedor: 'Raio-X CVM',
  listar_documentos_metadados: 'Documentos Oficiais',
  consultar_novidades_ativo: 'Novidades do Papel',
  resumir_documento: 'Resumo de Documento',
  consultar_agenda_pagamentos: 'Agenda Futura',
  consultar_mercado_primario: 'CVM 160 Primário',
  consultar_negocios_b3: 'Negócios B3',
  estatisticas_mercado: 'Estatísticas',
};

const normalizeInternalHref = (href: string): string => {
  const clean = href.trim();
  if (clean === '/asset' || clean === '/asset/') return '/';
  return clean;
};

const renderInlineMarkdown = (
  text: string,
  onInternalNav: () => void,
  keyPrefix: string,
  depth = 0
): React.ReactNode[] => {
  if (!text || depth > 4) return text ? [text] : [];
  const nodes: React.ReactNode[] = [];
  // Sem lookbehind para compatibilidade total com Safari iOS
  const tokenRegex =
    /(<br\s*\/?>|\[[^\]]+\]\([^)\s]+\)|`[^`\n]+`|\*\*\*[\s\S]+?\*\*\*|\*\*[\s\S]+?\*\*|~~[\s\S]+?~~|\*[^*\n]+?\*|_[^_\n]+?_|https?:\/\/[^\s<)]+)/gi;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    const tok = match[0];
    const start = match.index;

    // Evitar falso positivo de * ou _ no meio de palavras/expressões (ex: snake_case ou 2 * 3)
    if (
      (tok.startsWith('*') && !tok.startsWith('**')) ||
      tok.startsWith('_')
    ) {
      const inner = tok.slice(1, -1);
      const prevChar = start > 0 ? text[start - 1] : ' ';
      const nextChar = start + tok.length < text.length ? text[start + tok.length] : ' ';
      const hasEdgeSpace = /^\s|\s$/.test(inner);
      const isWordSnake = tok.startsWith('_') && (/[a-zA-Z0-9]/.test(prevChar) || /[a-zA-Z0-9]/.test(nextChar));
      if (!inner || hasEdgeSpace || isWordSnake) {
        continue;
      }
    }

    if (start > lastIdx) {
      nodes.push(text.slice(lastIdx, start));
    }

    if (/^<br\s*\/?>$/i.test(tok)) {
      nodes.push(<br key={`${keyPrefix}-br-${i++}`} />);
    } else if (tok.startsWith('[')) {
      const m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(tok);
      if (m) {
        const [, rawLabel, rawHref] = m;
        const labelNodes = renderInlineMarkdown(rawLabel, onInternalNav, `${keyPrefix}-lbl-${i}`, depth + 1);
        const href = normalizeInternalHref(rawHref);
        if (href.startsWith('/')) {
          nodes.push(
            <Link
              key={`${keyPrefix}-lnk-${i++}`}
              to={href}
              onClick={onInternalNav}
              className="text-violet-700 hover:text-violet-900 font-semibold underline decoration-violet-300 underline-offset-2"
            >
              {labelNodes}
            </Link>
          );
        } else if (/^https?:\/\//i.test(href)) {
          nodes.push(
            <a
              key={`${keyPrefix}-ext-${i++}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-violet-700 hover:text-violet-900 font-semibold underline decoration-violet-300 underline-offset-2"
            >
              <span>{labelNodes}</span>
              <ExternalLink size={11} className="inline shrink-0" />
            </a>
          );
        } else {
          nodes.push(...labelNodes);
        }
      }
    } else if (tok.startsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i++}`}
          className="px-1 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    } else if (tok.startsWith('***')) {
      nodes.push(
        <strong key={`${keyPrefix}-bi-${i++}`} className="font-bold italic text-slate-900">
          {renderInlineMarkdown(tok.slice(3, -3), onInternalNav, `${keyPrefix}-bii-${i}`, depth + 1)}
        </strong>
      );
    } else if (tok.startsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${i++}`} className="font-bold text-slate-900">
          {renderInlineMarkdown(tok.slice(2, -2), onInternalNav, `${keyPrefix}-bi-${i}`, depth + 1)}
        </strong>
      );
    } else if (tok.startsWith('~~')) {
      nodes.push(
        <del key={`${keyPrefix}-del-${i++}`} className="text-slate-400 line-through">
          {renderInlineMarkdown(tok.slice(2, -2), onInternalNav, `${keyPrefix}-deli-${i}`, depth + 1)}
        </del>
      );
    } else if (tok.startsWith('*') || tok.startsWith('_')) {
      nodes.push(
        <em key={`${keyPrefix}-em-${i++}`} className="italic text-slate-600">
          {renderInlineMarkdown(tok.slice(1, -1), onInternalNav, `${keyPrefix}-emi-${i}`, depth + 1)}
        </em>
      );
    } else if (/^https?:\/\//i.test(tok)) {
      const cleanUrl = tok.replace(/[.,;:!?]+$/, '');
      const trailing = tok.slice(cleanUrl.length);
      nodes.push(
        <a
          key={`${keyPrefix}-url-${i++}`}
          href={cleanUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 text-violet-700 hover:text-violet-900 underline decoration-violet-300 underline-offset-2 break-all"
        >
          <span>{cleanUrl}</span>
          <ExternalLink size={11} className="inline shrink-0" />
        </a>
      );
      if (trailing) nodes.push(trailing);
    }

    lastIdx = start + tok.length;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }
  return nodes;
};

const parseTableRow = (rawLine: string): string[] =>
  rawLine
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const parseTableAlign = (sepLine: string): Array<'left' | 'center' | 'right'> =>
  parseTableRow(sepLine).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });

const MarkdownContent: React.FC<{ content: string; onInternalNav: () => void }> = ({
  content,
  onInternalNav,
}) => {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      idx++;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx++;
      }
      if (idx < lines.length) idx++;
      elements.push(
        <pre
          key={`pre-${idx}`}
          className="bg-slate-900 text-slate-100 rounded-xl p-2.5 overflow-x-auto text-[11px] font-mono my-1.5"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      elements.push(<hr key={`hr-${idx}`} className="my-2 border-slate-200" />);
      idx++;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes('|') &&
      idx + 1 < lines.length &&
      /^\|?[\s:|-]+\|/.test(lines[idx + 1].trim()) &&
      lines[idx + 1].includes('-')
    ) {
      const headerCells = parseTableRow(trimmed);
      const alignments = parseTableAlign(lines[idx + 1]);
      idx += 2;
      const bodyRows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().includes('|') && lines[idx].trim().startsWith('|')) {
        bodyRows.push(parseTableRow(lines[idx]));
        idx++;
      }
      const alignCls = (ci: number) =>
        alignments[ci] === 'center'
          ? 'text-center'
          : alignments[ci] === 'right'
          ? 'text-right'
          : 'text-left';

      elements.push(
        <div key={`tbl-${idx}`} className="overflow-x-auto my-2 rounded-xl border border-slate-200">
          <table className="w-full text-[11.5px] border-collapse">
            <thead className="bg-slate-50 text-slate-600 font-bold">
              <tr>
                {headerCells.map((h, hi) => (
                  <th
                    key={hi}
                    className={`px-2.5 py-1.5 border-b border-slate-200 whitespace-nowrap ${alignCls(hi)}`}
                  >
                    {renderInlineMarkdown(h, onInternalNav, `th-${idx}-${hi}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-50/70">
                  {row.map((cell, ci) => (
                    <td
                      key={ci}
                      className={`px-2.5 py-1.5 text-slate-700 align-top ${alignCls(ci)}`}
                    >
                      {renderInlineMarkdown(cell, onInternalNav, `td-${idx}-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (idx < lines.length && /^>\s?/.test(lines[idx].trim())) {
        quoteLines.push(lines[idx].trim().replace(/^>\s?/, ''));
        idx++;
      }
      elements.push(
        <blockquote
          key={`bq-${idx}`}
          className="border-l-2 border-violet-300 pl-2.5 py-0.5 my-1.5 text-slate-600 italic"
        >
          {renderInlineMarkdown(quoteLines.join(' '), onInternalNav, `bq-${idx}`)}
        </blockquote>
      );
      continue;
    }

    // Headings
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      elements.push(
        <h4 key={`h-${idx}`} className="font-bold text-slate-900 text-[13px] mt-2 mb-1">
          {renderInlineMarkdown(hMatch[2], onInternalNav, `h-${idx}`)}
        </h4>
      );
      idx++;
      continue;
    }

    // Unordered list (suporta sub-itens indentados)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: Array<{ text: string; sub: boolean }> = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        const rawL = lines[idx];
        const indent = rawL.length - rawL.trimStart().length;
        items.push({
          text: rawL.trim().replace(/^[-*•]\s+/, ''),
          sub: indent >= 2,
        });
        idx++;
      }
      elements.push(
        <ul key={`ul-${idx}`} className="list-disc pl-4 space-y-1 my-1.5 text-slate-700">
          {items.map((it, li) => (
            <li key={li} className={it.sub ? 'ml-4 list-[circle]' : ''}>
              {renderInlineMarkdown(it.text, onInternalNav, `li-${idx}-${li}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (permite sub-bullets indentados logo abaixo de cada item numerado)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: Array<{ text: string; subBullets: string[] }> = [];
      while (idx < lines.length) {
        const tCur = lines[idx].trim();
        if (/^\d+\.\s+/.test(tCur)) {
          items.push({ text: tCur.replace(/^\d+\.\s+/, ''), subBullets: [] });
          idx++;
        } else if (items.length > 0 && /^[-*•]\s+/.test(tCur) && (lines[idx].length - lines[idx].trimStart().length) >= 2) {
          items[items.length - 1].subBullets.push(tCur.replace(/^[-*•]\s+/, ''));
          idx++;
        } else {
          break;
        }
      }
      elements.push(
        <ol key={`ol-${idx}`} className="list-decimal pl-4 space-y-1.5 my-1.5 text-slate-700">
          {items.map((it, li) => (
            <li key={li}>
              <div>{renderInlineMarkdown(it.text, onInternalNav, `oli-${idx}-${li}`)}</div>
              {it.subBullets.length > 0 && (
                <ul className="list-disc pl-4 mt-1 space-y-0.5 text-slate-600">
                  {it.subBullets.map((sb, si) => (
                    <li key={si}>{renderInlineMarkdown(sb, onInternalNav, `ols-${idx}-${li}-${si}`)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph
    elements.push(
      <p key={`p-${idx}`} className="text-slate-700 leading-relaxed my-1">
        {renderInlineMarkdown(trimmed, onInternalNav, `p-${idx}`)}
      </p>
    );
    idx++;
  }

  return <div className="text-[13px] space-y-1 break-words">{elements}</div>;
};

export const AiAssistantWidget: React.FC = () => {
  const { user, openLoginModal } = useAuth();
  const location = useLocation();

  const [isOpen, setIsOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [byokProvider, setByokProvider] = useState<ByokProvider>(() => {
    try {
      const saved = localStorage.getItem(BYOK_PROVIDER_KEY);
      if (saved === 'gemini' || saved === 'groq' || saved === 'openai') return saved;
    } catch (_) {}
    return 'gemini';
  });
  const [byokKey, setByokKey] = useState<string>(() => {
    try {
      return localStorage.getItem(BYOK_SECRET_KEY) || '';
    } catch (_) {}
    return '';
  });
  const [draftKey, setDraftKey] = useState(byokKey);

  const sessionIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sess-${Date.now()}`
  );
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const contextTicker = useMemo(() => {
    const m = /^\/asset\/([^/]+)/i.exec(location.pathname);
    return m ? decodeURIComponent(m[1]).toUpperCase() : undefined;
  }, [location.pathname]);

  const quickPrompts = useMemo(() => {
    if (contextTicker) {
      return [
        `Faça um resumo completo de ${contextTicker}`,
        `Liste os documentos mais recentes de ${contextTicker}`,
        `Qual a situação financeira do devedor de ${contextTicker}?`,
      ];
    }
    return [
      'Debêntures incentivadas IPCA+ acima de 7,5% com liquidez B3',
      'Quais os maiores emissores com alavancagem controlada?',
      'Próximos pagamentos de agenda nos próximos 15 dias',
    ];
  }, [contextTicker]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);

    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
    const prevOverflow = document.body.style.overflow;
    if (isMobile) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (isMobile) {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !user) return;
    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const resp = await fetch(`${API_BASE}/api/chat/quota`, {
          headers: {
            Authorization: `Bearer ${token}`,
            skip_zrok_interstitial: 'true',
          },
        });
        if (!resp.ok) return;
        const data = await resp.json();
        if (!cancelled) {
          setQuota({
            is_admin: Boolean(data.is_admin),
            used_today: Number(data.used_today || 0),
            limit_today: data.limit_today ?? null,
            remaining_today: data.remaining_today ?? null,
          });
        }
      } catch (_) {}
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, user]);

  const handleToggleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next) {
      captureEvent('ai_chat_opened', {
        page_path: location.pathname,
        context_ticker: contextTicker || null,
        logged_in: Boolean(user),
      });
    }
  };

  const handleSaveByok = () => {
    const clean = draftKey.trim();
    try {
      localStorage.setItem(BYOK_PROVIDER_KEY, byokProvider);
      if (clean) {
        localStorage.setItem(BYOK_SECRET_KEY, clean);
      } else {
        localStorage.removeItem(BYOK_SECRET_KEY);
      }
    } catch (_) {}
    setByokKey(clean);
    setShowSettings(false);
    captureEvent('ai_chat_byok_configured', {
      provider: byokProvider,
      has_key: Boolean(clean),
    });
  };

  const handleRemoveByok = () => {
    try {
      localStorage.removeItem(BYOK_SECRET_KEY);
    } catch (_) {}
    setByokKey('');
    setDraftKey('');
  };

  const handleSend = async (customText?: string) => {
    const q = (customText ?? input).trim();
    if (!q || loading) return;

    if (!user) {
      openLoginModal({
        origin: 'ai_assistant',
        title: 'Entrar para usar a FixData IA',
        subtitle: 'Acesso grátis com Google ou link por e-mail (3 perguntas por dia).',
      });
      return;
    }

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: q,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!customText) setInput('');
    setLoading(true);

    captureEvent('ai_chat_question_sent', {
      page_path: location.pathname,
      context_ticker: contextTicker || null,
      used_byok: Boolean(byokKey),
    });

    try {
      const token = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        skip_zrok_interstitial: 'true',
      };
      if (byokKey.trim()) {
        headers['X-User-LLM-Key'] = byokKey.trim();
        headers['X-User-LLM-Provider'] = byokProvider;
      }

      // Mantém apenas pares limpos user -> assistant (sem mensagens de erro) para não quebrar continuidade
      const validMessages = messages.filter((m) => !m.error && m.content.trim().length > 0);
      const cleanHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      for (const m of validMessages) {
        if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].role === m.role) {
          cleanHistory[cleanHistory.length - 1] = { role: m.role, content: m.content };
        } else {
          cleanHistory.push({ role: m.role, content: m.content });
        }
      }
      if (cleanHistory.length > 0 && cleanHistory[cleanHistory.length - 1].role === 'user') {
        cleanHistory.pop();
      }
      const historyPayload = cleanHistory.slice(-6);

      const requestBody = JSON.stringify({
        question: q,
        session_id: sessionIdRef.current,
        page_path: location.pathname,
        context_ticker: contextTicker || null,
        history: historyPayload,
      });

      const fetchAskOnce = async (timeoutMs = 58000) => {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          return await fetch(`${API_BASE}/api/chat/ask`, {
            method: 'POST',
            headers,
            body: requestBody,
            signal: ctrl.signal,
          });
        } finally {
          window.clearTimeout(timer);
        }
      };

      let resp: Response | null = null;
      let lastFetchErr: any = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const candidate = await fetchAskOnce(58000);
          const ct = candidate.headers.get('content-type') || '';
          const isJsonResp = ct.includes('application/json');
          const isTransientTunnel = !isJsonResp || candidate.status === 502 || candidate.status === 503 || candidate.status === 504;
          if (isTransientTunnel && attempt === 0) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          resp = candidate;
          break;
        } catch (fetchErr: any) {
          lastFetchErr = fetchErr;
          if (attempt === 0 && fetchErr?.name !== 'AbortError') {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          throw fetchErr;
        }
      }
      if (!resp) {
        throw lastFetchErr || new Error('Conexão instável com o servidor de IA.');
      }

      const isJson = (resp.headers.get('content-type') || '').includes('application/json');
      const data = isJson ? await resp.json().catch(() => ({})) : {};

      if (!isJson) {
        captureEvent('ai_chat_error', {
          status: resp.status,
          reason: 'non_json_tunnel_response',
          has_history: historyPayload.length > 0,
        });
        throw new Error('Conexão instável com o servidor de IA (túnel reiniciando). Tente novamente em alguns segundos.');
      }

      if (resp.status === 429 && data?.code === 'QUOTA_EXCEEDED') {
        setQuota({
          is_admin: false,
          used_today: Number(data.used_today ?? 3),
          limit_today: Number(data.limit_today ?? 3),
          remaining_today: 0,
        });
        captureEvent('ai_chat_quota_reached', { used_today: data.used_today });
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content:
              data.detail ||
              'Você atingiu o limite de 3 perguntas gratuitas de hoje. Configure sua própria chave gratuita (Gemini ou Groq) no ícone de engrenagem acima para continuar sem limites.',
            error: true,
          },
        ]);
        return;
      }

      if (!resp.ok) {
        throw new Error(data?.detail || `Erro HTTP ${resp.status}`);
      }

      if (data?.quota) {
        setQuota(data.quota);
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.answer || 'Sem resposta.',
        requestId: data.request_id,
        toolsUsed: Array.isArray(data.tools_used) ? data.tools_used : [],
        modelUsed: data.model_used,
        usedByok: Boolean(data.used_byok),
        feedback: null,
      };
      setMessages((prev) => [...prev, assistantMsg]);

      captureEvent('ai_chat_answer_received', {
        intent_tag: data.intent_tag,
        model_used: data.model_used,
        latency_ms: data.latency_ms,
      });
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      const rawMsg = String(err?.message || '');
      const msg = isAbort
        ? 'A consulta demorou mais que o esperado. Tente refinar a pergunta ou enviar novamente.'
        : rawMsg && !rawMsg.includes('Failed to fetch')
        ? rawMsg
        : 'Assistente temporariamente indisponível. Verifique sua conexão ou tente novamente em instantes.';
      captureEvent('ai_chat_error', {
        reason: isAbort ? 'timeout_45s' : rawMsg.slice(0, 80) || 'network_error',
        has_history: messages.some((m) => !m.error),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: msg,
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleFeedback = async (msg: ChatMessage, rating: 1 | -1) => {
    if (!user || !msg.requestId || msg.feedback === rating) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === msg.id ? { ...m, feedback: rating } : m))
    );
    captureEvent('ai_chat_feedback', { rating, request_id: msg.requestId });
    try {
      const token = await user.getIdToken();
      await fetch(`${API_BASE}/api/chat/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          skip_zrok_interstitial: 'true',
        },
        body: JSON.stringify({ request_id: msg.requestId, rating }),
      });
    } catch (_) {}
  };

  const handleCopy = (msg: ChatMessage) => {
    navigator.clipboard?.writeText(msg.content).then(() => {
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 1800);
    });
  };

  const closeOnMobileNav = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      setIsOpen(false);
    }
  };

  const quotaLabel = useMemo(() => {
    if (!user) return 'Login Google';
    if (byokKey.trim()) return `Chave Própria (${byokProvider.toUpperCase()})`;
    if (quota?.is_admin) return 'Admin • Ilimitado';
    if (quota && quota.limit_today !== null) {
      const rem = quota.remaining_today ?? Math.max(0, quota.limit_today - quota.used_today);
      return `${rem}/${quota.limit_today} grátis hoje`;
    }
    return '3 grátis/dia';
  }, [user, byokKey, byokProvider, quota]);

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          onClick={handleToggleOpen}
          title="FixData IA"
          aria-label="Abrir FixData IA"
          className="fixed bottom-[84px] right-4 md:bottom-6 md:right-6 z-40 w-14 h-14 rounded-full flex items-center justify-center bg-gradient-to-br from-violet-600 via-purple-600 to-fuchsia-600 text-white ring-2 ring-white/90 shadow-[0_10px_28px_-4px_rgba(124,58,237,0.55)] hover:shadow-[0_14px_32px_-4px_rgba(124,58,237,0.75)] hover:scale-105 active:scale-95 transition-all cursor-pointer"
        >
          <Sparkles size={24} className="text-white" />
          <span className="absolute top-0.5 right-0.5 flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-400 ring-2 ring-purple-700" />
          </span>
        </button>
      )}

      {isOpen && (
        <>
          <div
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
            className="sm:hidden fixed inset-0 z-[120] bg-slate-900/45 backdrop-blur-[1px]"
          />
          <div
            className="fixed inset-x-2 bottom-2 sm:inset-auto sm:bottom-6 sm:right-6 z-[130] w-auto sm:w-[420px] h-[75dvh] max-h-[calc(100dvh-5rem)] sm:h-[620px] sm:max-h-[85vh] bg-white rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
            role="dialog"
            aria-label="Assistente FixData IA"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-950 via-violet-950 to-purple-900 text-white px-4 pt-2 pb-3 sm:py-3 flex flex-col gap-1.5 shrink-0">
              <div className="sm:hidden flex justify-center">
                <span className="w-10 h-1 rounded-full bg-white/30" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-violet-500/25 border border-violet-400/40 flex items-center justify-center shrink-0">
                    <Sparkles size={16} className="text-fuchsia-200" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm tracking-tight">FixData IA</span>
                      <span className="px-1.5 py-0.5 rounded-full bg-violet-400/20 text-[10px] font-semibold text-violet-100 truncate">
                        {quotaLabel}
                      </span>
                    </div>
                    {contextTicker && (
                      <p className="text-[11px] text-slate-300 truncate">
                        Contexto: {contextTicker}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {user && (
                    <button
                      type="button"
                      onClick={() => setShowSettings((v) => !v)}
                      title="Configurar chave própria (BYOK)"
                      className={`p-2 sm:p-1.5 rounded-xl sm:rounded-lg transition cursor-pointer ${
                        showSettings
                          ? 'bg-white/25 text-white'
                          : 'text-slate-200 hover:text-white hover:bg-white/15'
                      }`}
                    >
                      <Settings size={17} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    aria-label="Fechar FixData IA"
                    className="p-2 sm:p-1.5 rounded-xl sm:rounded-lg bg-white/15 sm:bg-transparent hover:bg-white/25 text-white transition cursor-pointer"
                  >
                    <X size={20} className="sm:w-[18px] sm:h-[18px]" />
                  </button>
                </div>
              </div>
            </div>

          {/* BYOK Settings Drawer */}
          {showSettings && user && (
            <div className="bg-slate-50 border-b border-slate-200 p-3.5 space-y-2.5 text-xs shrink-0">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 flex items-center gap-1.5">
                  <KeyRound size={14} className="text-violet-600" />
                  Usar minha própria chave (ilimitado)
                </span>
                <a
                  href="https://aistudio.google.com/apikey"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-violet-600 hover:underline font-semibold flex items-center gap-1"
                >
                  Criar chave Gemini grátis <ExternalLink size={11} />
                </a>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['gemini', 'groq', 'openai'] as ByokProvider[]).map((prov) => (
                  <button
                    key={prov}
                    type="button"
                    onClick={() => setByokProvider(prov)}
                    className={`py-1.5 px-2 rounded-lg font-bold border text-[11px] uppercase cursor-pointer transition ${
                      byokProvider === prov
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {prov}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="password"
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder={`Cole sua API Key (${byokProvider.toUpperCase()})`}
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
                <button
                  type="button"
                  onClick={handleSaveByok}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-bold hover:bg-violet-700 cursor-pointer"
                >
                  Salvar
                </button>
                {byokKey && (
                  <button
                    type="button"
                    onClick={handleRemoveByok}
                    title="Remover chave"
                    className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <p className="text-[10.5px] text-slate-500 leading-snug">
                Sua chave fica salva apenas no navegador (localStorage) e nunca é gravada nos logs do servidor.
              </p>
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/60">
            {!user ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-sm">
                <div className="flex items-start gap-2.5">
                  <Sparkles size={18} className="text-violet-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h3 className="font-bold text-slate-900 text-sm">
                      Pesquise crédito privado conversando com a base
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Filtre debêntures, CRIs e CRAs por taxa, duration e setor, consulte o Raio-X dos devedores e liste documentos oficiais com links.
                    </p>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Exemplos (entre para testar grátis — 3/dia):
                  </p>
                  {quickPrompts.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        openLoginModal({
                          origin: 'ai_assistant',
                          title: 'Entrar para usar a FixData IA',
                          subtitle: 'Acesso grátis com Google ou link por e-mail (3 perguntas por dia).',
                        })
                      }
                      className="w-full text-left text-xs px-3 py-2 rounded-xl bg-slate-50 hover:bg-violet-50 border border-slate-200 hover:border-violet-200 text-slate-700 transition cursor-pointer"
                    >
                      “{p}”
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openLoginModal({
                      origin: 'ai_assistant',
                      title: 'Entrar para usar a FixData IA',
                      subtitle: 'Acesso grátis com Google ou link por e-mail (3 perguntas por dia).',
                    })
                  }
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <LogIn size={15} />
                  <span>Entrar para conversar</span>
                </button>
              </div>
            ) : (
              <>
                {messages.length === 0 && (
                  <div className="space-y-2.5">
                    <div className="bg-white rounded-2xl border border-slate-200 p-3.5 text-xs text-slate-600 leading-relaxed shadow-sm space-y-1">
                      <p>
                        Olá, <strong className="text-slate-900">{user.displayName?.split(' ')[0] || 'investidor'}</strong>! Consulto diretamente as tabelas do FIXDATA (ativos, preços ANBIMA/B3, Raio-X CVM, agenda e metadados de documentos).
                      </p>
                      <p className="text-[11px] font-semibold text-violet-700">
                        {byokKey.trim()
                          ? 'Chave própria ativa — uso ilimitado. Clique em uma sugestão ou digite abaixo:'
                          : quota?.is_admin
                          ? 'Modo Admin ilimitado — clique em uma sugestão ou digite abaixo:'
                          : `Você tem ${quota?.remaining_today ?? 3} pergunta(s) grátis hoje (sem precisar configurar chave) — clique em uma sugestão ou digite abaixo:`}
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 px-1">
                        Sugestões rápidas
                      </span>
                      {quickPrompts.map((p, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSend(p)}
                          className="w-full text-left text-xs px-3 py-2 rounded-xl bg-white hover:bg-violet-50 border border-slate-200 hover:border-violet-300 text-slate-700 transition cursor-pointer shadow-xs"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 shadow-xs ${
                        m.role === 'user'
                          ? 'bg-gradient-to-r from-violet-600 to-purple-600 text-white text-[13px]'
                          : m.error
                          ? 'bg-amber-50 border border-amber-200 text-amber-950 w-full'
                          : 'bg-white border border-slate-200 text-slate-800 w-full'
                      }`}
                    >
                      {m.role === 'user' ? (
                        <p className="whitespace-pre-wrap leading-relaxed">{m.content}</p>
                      ) : m.error ? (
                        <div className="space-y-2 text-xs">
                          <div className="flex items-start gap-2">
                            <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                            <span>{m.content}</span>
                          </div>
                          {quota?.remaining_today === 0 && !byokKey && (
                            <button
                              type="button"
                              onClick={() => setShowSettings(true)}
                              className="px-2.5 py-1 rounded-lg bg-amber-200/80 hover:bg-amber-300 text-amber-950 font-bold text-[11px] cursor-pointer"
                            >
                              Configurar minha chave grátis (BYOK)
                            </button>
                          )}
                        </div>
                      ) : (
                        <MarkdownContent content={m.content} onInternalNav={closeOnMobileNav} />
                      )}
                    </div>

                    {m.role === 'assistant' && !m.error && (
                      <div className="flex items-center justify-between w-full mt-1 px-1 text-[10.5px] text-slate-400">
                        <div className="flex items-center gap-1.5 truncate">
                          {m.toolsUsed && m.toolsUsed.length > 0 && (
                            <span className="inline-flex items-center gap-1 truncate">
                              <Database size={10} />
                              {Array.from(new Set(m.toolsUsed.map((t) => TOOL_LABELS[t] || t))).join(', ')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopy(m)}
                            title="Copiar resposta"
                            className="p-1 rounded hover:bg-slate-200/60 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            {copiedId === m.id ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                          </button>
                          {m.requestId && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleFeedback(m, 1)}
                                title="Resposta útil"
                                className={`p-1 rounded hover:bg-slate-200/60 cursor-pointer ${
                                  m.feedback === 1 ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-700'
                                }`}
                              >
                                <ThumbsUp size={12} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFeedback(m, -1)}
                                title="Resposta imprecisa"
                                className={`p-1 rounded hover:bg-slate-200/60 cursor-pointer ${
                                  m.feedback === -1 ? 'text-red-600' : 'text-slate-400 hover:text-slate-700'
                                }`}
                              >
                                <ThumbsDown size={12} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}

                {loading && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 bg-white border border-slate-200 rounded-2xl px-3.5 py-2.5 w-fit shadow-xs">
                    <Loader2 size={14} className="animate-spin text-violet-600" />
                    <span>Consultando base FIXDATA...</span>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}
          </div>

          {/* Input + Compliance footer */}
          <div className="bg-white border-t border-slate-200 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-1.5 shrink-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={loading}
                placeholder={
                  user
                    ? 'Pergunte sobre taxas, ativos, devedores...'
                    : 'Entre com Google para enviar perguntas'
                }
                className="flex-1 px-3 py-2 text-base sm:text-sm rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500 text-slate-800"
              />
              <button
                type="submit"
                disabled={loading || (Boolean(user) && !input.trim())}
                aria-label="Enviar pergunta"
                className="p-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 text-white transition cursor-pointer shrink-0"
              >
                <Send size={16} />
              </button>
            </form>
            <p className="text-[10px] text-slate-400 text-center">
              Conteúdo informativo baseado em dados CVM, ANBIMA e B3. Não constitui recomendação de investimento.
            </p>
          </div>
        </div>
        </>
      )}
    </>
  );
};
