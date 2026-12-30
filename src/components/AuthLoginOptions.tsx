import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, Loader2, Mail, ArrowRight } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { posthog } from '../utils/posthog';

interface AuthLoginOptionsProps {
  origin: string;
  onGoogleSuccess?: (user: User) => void;
  onEmailLinkSent?: (email: string) => void;
  compact?: boolean;
}

export const AuthLoginOptions: React.FC<AuthLoginOptionsProps> = ({
  origin,
  onGoogleSuccess,
  onEmailLinkSent,
  compact = false,
}) => {
  const { loginWithGoogle, sendEmailSignInLink } = useAuth();
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [isSendingLink, setIsSendingLink] = useState(false);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setIsGoogleLoading(true);
    posthog.capture('auth_google_clicked', { origin });
    try {
      const loggedUser = await loginWithGoogle(origin);
      if (loggedUser && onGoogleSuccess) {
        onGoogleSuccess(loggedUser);
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleSendEmailLink = async (e?: React.FormEvent, overrideEmail?: string) => {
    if (e) e.preventDefault();
    const targetEmail = (overrideEmail ?? email).trim().toLowerCase();
    setErrorMsg(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    setIsSendingLink(true);
    try {
      const res = await sendEmailSignInLink(targetEmail, origin);
      if (!res.ok) {
        setErrorMsg(res.error || 'Não foi possível enviar o link de acesso.');
        return;
      }
      setSentToEmail(targetEmail);
      if (onEmailLinkSent) {
        onEmailLinkSent(targetEmail);
      }
    } finally {
      setIsSendingLink(false);
    }
  };

  const busy = isGoogleLoading || isSendingLink;

  return (
    <div className="w-full space-y-3">
      {/* Opção 1: Google */}
      <button
        type="button"
        onClick={handleGoogleLogin}
        disabled={busy}
        className={`w-full flex items-center justify-center gap-3 bg-white hover:bg-slate-50 text-slate-800 font-bold ${
          compact ? 'py-2.5 px-4' : 'py-3 px-5'
        } rounded-xl border-2 border-slate-300 hover:border-blue-400 shadow-sm hover:shadow transition-all duration-150 active:scale-[0.99] disabled:opacity-60 cursor-pointer`}
      >
        {isGoogleLoading ? (
          <Loader2 className="animate-spin text-blue-600" size={18} />
        ) : (
          <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
        )}
        <span className="text-sm sm:text-base">Continuar com o Google</span>
      </button>

      {/* Divisor */}
      <div className="relative flex items-center py-0.5">
        <div className="flex-grow border-t border-slate-200" />
        <span className="shrink-0 mx-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          ou entrar por e-mail
        </span>
        <div className="flex-grow border-t border-slate-200" />
      </div>

      {/* Opção 2: Link Mágico por E-mail */}
      {sentToEmail ? (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-left space-y-2">
          <div className="flex items-start gap-2">
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-950 leading-relaxed">
              <p className="font-bold">Link enviado para {sentToEmail}</p>
              <p className="text-emerald-800 mt-0.5">
                Abra seu e-mail e clique no link para entrar. Confira também a pasta de spam.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 pl-6 text-[11px] font-semibold">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSendEmailLink(undefined, sentToEmail)}
              className="text-emerald-700 hover:text-emerald-900 underline cursor-pointer disabled:opacity-50"
            >
              {isSendingLink ? 'Reenviando...' : 'Reenviar'}
            </button>
            <span className="text-emerald-300">•</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSentToEmail(null);
                setErrorMsg(null);
              }}
              className="text-slate-600 hover:text-slate-900 underline cursor-pointer disabled:opacity-50"
            >
              Usar outro e-mail
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSendEmailLink} className="space-y-2" noValidate>
          <div className="relative">
            <Mail
              size={16}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              disabled={busy}
              placeholder="seu@email.com.br"
              aria-label="Seu endereço de e-mail"
              className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-500 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-blue-500/20 transition"
            />
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-rose-600 text-left px-1">{errorMsg}</p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-xl text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer"
          >
            {isSendingLink ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>Enviando link...</span>
              </>
            ) : (
              <>
                <span>Enviar link de acesso</span>
                <ArrowRight size={15} />
              </>
            )}
          </button>
        </form>
      )}
    </div>
  );
};
