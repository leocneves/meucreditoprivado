import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, Loader2, Lock, Mail, X } from 'lucide-react';
import { AuthLoginOptions } from './AuthLoginOptions';

export interface LoginModalProps {
  isOpen: boolean;
  mode: 'sign_in' | 'confirm_email_link';
  origin: string;
  title?: string;
  subtitle?: string;
  initialError?: string | null;
  onClose: () => void;
  onGoogleSuccess?: (user: User) => void;
  onConfirmEmailLink: (email: string) => Promise<{ ok: boolean; error?: string }>;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  mode,
  origin,
  title = 'Entrar no FIXDATA',
  subtitle = 'Acesso 100% gratuito com sua conta Google ou link por e-mail.',
  initialError = null,
  onClose,
  onGoogleSuccess,
  onConfirmEmailLink,
}) => {
  const [confirmEmail, setConfirmEmail] = useState('');
  const [confirmError, setConfirmError] = useState<string | null>(initialError);
  const [isConfirming, setIsConfirming] = useState(false);

  useEffect(() => {
    setConfirmError(initialError);
  }, [initialError, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !isConfirming) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isConfirming, onClose]);

  if (!isOpen) return null;

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = confirmEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setConfirmError('Informe o mesmo endereço de e-mail que recebeu o link.');
      return;
    }
    setConfirmError(null);
    setIsConfirming(true);
    try {
      const res = await onConfirmEmailLink(cleaned);
      if (!res.ok) {
        setConfirmError(res.error || 'Não foi possível validar o link para este e-mail.');
      }
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={() => {
        if (!isConfirming) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="fixdata-login-modal-title"
    >
      <div
        className="relative max-w-md w-full bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 sm:p-8 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          disabled={isConfirming}
          aria-label="Fechar janela de login"
          className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition cursor-pointer disabled:opacity-40"
        >
          <X size={18} />
        </button>

        {mode === 'confirm_email_link' ? (
          <>
            <div className="mx-auto w-12 h-12 bg-gradient-to-tr from-blue-600 to-indigo-600 text-white rounded-xl flex items-center justify-center shadow-md shadow-blue-500/20 mb-3">
              <Mail size={22} />
            </div>
            <h3 id="fixdata-login-modal-title" className="text-xl font-black text-slate-900 tracking-tight mb-2">
              Confirme seu e-mail
            </h3>
            <p className="text-sm text-slate-600 mb-5 leading-relaxed">
              Como você abriu o link em outro navegador ou aparelho, informe seu e-mail para concluir o acesso com segurança.
            </p>

            <form onSubmit={handleConfirmSubmit} className="space-y-3 text-left" noValidate>
              <div className="relative">
                <Mail
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="email"
                  autoComplete="email"
                  autoFocus
                  value={confirmEmail}
                  onChange={(e) => {
                    setConfirmEmail(e.target.value);
                    if (confirmError) setConfirmError(null);
                  }}
                  disabled={isConfirming}
                  placeholder="seu@email.com.br"
                  aria-label="Confirme seu endereço de e-mail"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-xl text-sm text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20 transition"
                />
              </div>

              {confirmError && (
                <p className="text-xs font-medium text-rose-600 px-1">{confirmError}</p>
              )}

              <button
                type="submit"
                disabled={isConfirming}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold shadow-xs transition cursor-pointer"
              >
                {isConfirming ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>Confirmando...</span>
                  </>
                ) : (
                  <span>Confirmar e entrar</span>
                )}
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-extrabold mb-4 border border-emerald-200 shadow-xs">
              <CheckCircle2 size={14} className="text-emerald-600" />
              <span>100% GRATUITO • SEM SENHA</span>
            </div>

            <div className="mx-auto w-11 h-11 bg-gradient-to-tr from-blue-600 to-indigo-600 text-white rounded-xl flex items-center justify-center shadow-md shadow-blue-500/20 mb-3">
              <Lock size={20} />
            </div>

            <h3 id="fixdata-login-modal-title" className="text-xl font-black text-slate-900 tracking-tight mb-1.5">
              {title}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 mb-5 leading-relaxed">
              {subtitle}
            </p>

            {initialError && (
              <div className="mb-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs text-left">
                {initialError}
              </div>
            )}

            <AuthLoginOptions
              origin={origin}
              onGoogleSuccess={(u) => {
                onClose();
                if (onGoogleSuccess) onGoogleSuccess(u);
              }}
            />

            <p className="text-[11px] text-slate-400 mt-4">
              Liberação instantânea • Sem cartão de crédito e sem spam.
            </p>
          </>
        )}
      </div>
    </div>
  );
};
