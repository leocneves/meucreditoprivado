import React from 'react';
import { Info } from 'lucide-react';

interface SectorOriginTooltipProps {
  origem?: string | null;
  confianca?: string | number | null;
  setor?: string | null;
  variant?: 'light' | 'dark';
  showBadge?: boolean;
}

export const getSectorOriginMessage = (
  origem?: string | null,
  confianca?: string | number | null,
  setor?: string | null
): { text: string; isIA: boolean; badgeLabel?: string } => {
  const s = (setor || '').trim();
  const o = (origem || '').trim();

  if (s === 'Sem Setor Definido' || o === 'Não Definido') {
    return {
      text: 'Sem setor definido: ativo sem classificação oficial ANBIMA e sem documentos suficientes para inferência automática com alta confiança.',
      isIA: false,
    };
  }

  const confNum = confianca !== undefined && confianca !== null && confianca !== '' ? Number(confianca) : NaN;
  const confStr = !isNaN(confNum) && confNum > 0 && confNum < 1 ? ` (confiança ${Math.round(confNum * 100)}%)` : '';

  if (o === 'Modelo IA' || o === 'Agente IA') {
    return {
      text: `Setor inferido via modelo de IA a partir dos documentos oficiais da empresa/emissão${confStr}.`,
      isIA: true,
      badgeLabel: 'IA',
    };
  }

  if (o === 'Raiz CNPJ') {
    return {
      text: 'Setor herdado do grupo econômico (mesma raiz de CNPJ com classificação oficial única na ANBIMA/CVM).',
      isIA: false,
    };
  }

  if (o === 'CVM') {
    return {
      text: 'Classificação setorial oficial registrada na CVM e padronizada para o padrão ANBIMA.',
      isIA: false,
    };
  }

  if (o === 'Curadoria') {
    return {
      text: 'Classificação setorial validada por curadoria cadastral no padrão ANBIMA.',
      isIA: false,
    };
  }

  return {
    text: 'Classificação setorial oficial da ANBIMA.',
    isIA: false,
  };
};

const SectorOriginTooltip: React.FC<SectorOriginTooltipProps> = ({
  origem,
  confianca,
  setor,
  variant = 'light',
  showBadge = false,
}) => {
  const info = getSectorOriginMessage(origem, confianca, setor);
  const isDark = variant === 'dark';

  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {showBadge && info.isIA && (
        <span
          className={
            isDark
              ? 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/40'
              : 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200'
          }
        >
          {info.badgeLabel}
        </span>
      )}
      <span className="relative group inline-flex items-center cursor-help">
        <Info
          size={13}
          className={
            isDark
              ? 'text-slate-400 group-hover:text-blue-300 transition-colors'
              : 'text-slate-400 group-hover:text-blue-600 transition-colors'
          }
        />
        <span
          className={
            isDark
              ? 'pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 w-64 sm:w-72 p-2.5 text-xs font-normal text-slate-100 bg-slate-800/98 backdrop-blur-md rounded-xl shadow-2xl border border-slate-600/90 leading-relaxed text-left normal-case whitespace-normal'
              : 'pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 hidden group-hover:block z-50 w-64 sm:w-72 p-2.5 text-xs font-normal text-white bg-slate-900/95 backdrop-blur-md rounded-xl shadow-2xl border border-slate-700/80 leading-relaxed text-left normal-case whitespace-normal'
          }
        >
          {info.text}
          <span
            className={
              isDark
                ? 'absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800'
                : 'absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900'
            }
          />
        </span>
      </span>
    </span>
  );
};

export default SectorOriginTooltip;
