import React, { useEffect, useMemo, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Lock, CheckCircle2, Loader2, ExternalLink } from 'lucide-react';
import { posthog } from '../utils/posthog';
import { AuthLoginOptions } from './AuthLoginOptions';

interface LeadGateProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  featureOrigin?: string;
}

export const LeadGate: React.FC<LeadGateProps> = ({
  children,
  title = 'Desbloqueie o Conteúdo Completo',
  subtitle = 'Acesso 100% gratuito com Google ou link por e-mail.',
  featureOrigin = 'lead_gate'
}) => {
  const { user, loading, isConfigured } = useAuth();
  const trackedViewRef = useRef(false);

  const isInAppBrowser = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /LinkedInApp|FBAN|FBAV|Instagram|WhatsApp/i.test(navigator.userAgent || '');
  }, []);

  useEffect(() => {
    if (!loading && !user && isConfigured && !trackedViewRef.current) {
      trackedViewRef.current = true;
      posthog.capture('lead_gate_viewed', {
        feature: featureOrigin,
        title
      });
    }
  }, [loading, user, isConfigured, featureOrigin, title]);

  // Se o Firebase não estiver configurado no ambiente de dev, permite ver sem quebrar
  if (!isConfigured) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <Loader2 className="animate-spin mb-3 text-blue-600" size={32} />
        <p className="text-sm font-medium">Verificando acesso...</p>
      </div>
    );
  }

  if (user) {
    return <>{children}</>;
  }

  return (
    <div className="relative my-2 sm:my-4 min-h-[520px] sm:min-h-[540px]">
      {/* Conteúdo com efeito teaser/blur por baixo */}
      <div className="relative min-h-[520px] sm:min-h-[540px] max-h-[600px] overflow-hidden select-none pointer-events-none filter blur-[4px] opacity-30 transition-all">
        {children}
      </div>

      {/* Card de Conversão / Login flutuante por cima */}
      <div className="absolute inset-0 flex items-start sm:items-center justify-center p-3 sm:p-4 pt-6 sm:pt-4 bg-gradient-to-t from-slate-50/95 via-slate-50/70 to-transparent">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-2xl border border-slate-200/80 p-5 sm:p-8 text-center backdrop-blur-md">
          {/* Badge */}
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-[11px] sm:text-xs font-extrabold mb-3 sm:mb-4 border border-emerald-200 shadow-xs">
            <CheckCircle2 size={14} className="text-emerald-600" />
            <span>100% GRATUITO • SEM PLANOS PAGOS</span>
          </div>

          {/* Ícone */}
          <div className="mx-auto w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-tr from-blue-600 to-indigo-600 text-white rounded-xl flex items-center justify-center shadow-md shadow-blue-500/20 mb-2.5 sm:mb-3">
            <Lock size={20} className="sm:w-[22px] sm:h-[22px]" />
          </div>

          {/* Título & Subtítulo */}
          <h3 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight mb-1.5 sm:mb-2">
            {title}
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 mb-4 leading-relaxed">
            {subtitle}
          </p>

          {/* Opções de Login (Google + Link por E-mail) */}
          <div className="mb-3">
            <AuthLoginOptions origin={featureOrigin} />
          </div>

          {isInAppBrowser && (
            <div className="mb-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium flex items-start gap-1.5 text-left">
              <ExternalLink size={14} className="shrink-0 mt-0.5 text-amber-600" />
              <span>
                No app do LinkedIn/Instagram? Use o <strong>link por e-mail</strong> acima ou toque em <strong>⋯ → Abrir no Chrome/Safari</strong> para entrar com o Google.
              </span>
            </div>
          )}

          {/* Benefícios compactos abaixo do CTA */}
          <div className="text-left space-y-1.5 mb-3 bg-slate-50/80 rounded-xl p-3 border border-slate-100 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={14} className="text-blue-600 shrink-0" />
              <span><strong>Raio-X de Devedores</strong> completo (balanços CVM e solvência)</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 size={14} className="text-blue-600 shrink-0" />
              <span><strong>Exportação CSV</strong> na Calculadora, Negócios B3 e Spreads</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
              <span><strong>FixData IA</strong>: 3 perguntas grátis por dia para consultar a base</span>
            </div>
          </div>

          <p className="text-[11px] text-slate-400">
            Liberação instantânea • Sem cartão de crédito e sem spam.
          </p>
        </div>
      </div>
    </div>
  );
};
