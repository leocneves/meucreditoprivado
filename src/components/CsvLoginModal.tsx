import React, { useEffect } from 'react';
import { Lock, CheckCircle2, X, Download } from 'lucide-react';
import { captureEvent } from '../utils/posthog';
import { AuthLoginOptions } from './AuthLoginOptions';

interface CsvLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccessDownload: () => void;
  featureOrigin: string;
  title?: string;
  subtitle?: string;
}

/**
 * Contextual modal prompting free authentication (Google or email link) right before exporting CSV files.
 * Triggers the queued CSV download immediately after Google sign-in completes.
 */
export const CsvLoginModal: React.FC<CsvLoginModalProps> = ({
  isOpen,
  onClose,
  onSuccessDownload,
  featureOrigin,
  title = 'Exportação Gratuita em .CSV',
  subtitle = 'Entre com Google ou receba um link no seu e-mail para liberar o download em .CSV.'
}) => {
  useEffect(() => {
    if (!isOpen) return;
    captureEvent('lead_gate_viewed', {
      feature: featureOrigin,
      title,
      gate_type: 'csv_modal'
    });

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, featureOrigin, title, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-login-modal-title"
    >
      <div
        className="relative max-w-md w-full bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 sm:p-8 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar janela de login"
          className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold mb-4 border border-emerald-200 shadow-xs">
          <CheckCircle2 size={14} className="text-emerald-600" />
          <span>100% GRATUITO • DOWNLOAD AUTOMÁTICO</span>
        </div>

        <div className="mx-auto w-12 h-12 bg-gradient-to-tr from-blue-600 to-indigo-600 text-white rounded-xl flex items-center justify-center shadow-md shadow-blue-500/20 mb-3">
          <Download size={22} />
        </div>

        <h3 id="csv-login-modal-title" className="text-xl font-black text-slate-900 tracking-tight mb-2">
          {title}
        </h3>
        <p className="text-sm text-slate-600 mb-4 leading-relaxed">
          {subtitle}
        </p>

        <div className="text-left space-y-2 mb-6 bg-slate-50 rounded-xl p-3.5 border border-slate-100 text-xs text-slate-700">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-blue-600 shrink-0" />
            <span>Download imediato em <strong>.CSV</strong> compatível com Excel e Python</span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-blue-600 shrink-0" />
            <span>Libera também <strong>Raio-X do Devedor</strong>, <strong>Dashboard</strong> e <strong>Curva NTN-B</strong></span>
          </div>
          <div className="flex items-center gap-2">
            <Lock size={14} className="text-emerald-600 shrink-0" />
            <span>Zero assinaturas ou cobranças — acesso livre com Google ou e-mail</span>
          </div>
        </div>

        <AuthLoginOptions
          origin={featureOrigin}
          compact
          onGoogleSuccess={() => {
            onClose();
            onSuccessDownload();
          }}
        />
      </div>
    </div>
  );
};
