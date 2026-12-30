import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  type User,
  type ActionCodeSettings,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { CheckCircle2 } from 'lucide-react';
import { auth, googleProvider, isFirebaseConfigured } from '../utils/firebase';
import { posthog, syncPostHogDistinctId } from '../utils/posthog';
import { syncAuthCache } from '../utils/authCache';
import { recordUserLead } from '../utils/authLead';
import { trackGoogleLoginConversion } from '../utils/googleAds';
import { LoginModal } from '../components/LoginModal';

export interface LoginModalOptions {
  origin?: string;
  title?: string;
  subtitle?: string;
  onSuccess?: (user: User) => void;
}

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isConfigured: boolean;
  loginWithGoogle: (origin?: string) => Promise<User | null>;
  sendEmailSignInLink: (email: string, origin?: string) => Promise<{ ok: boolean; error?: string }>;
  openLoginModal: (options?: LoginModalOptions) => void;
  closeLoginModal: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  isConfigured: false,
  loginWithGoogle: async () => null,
  sendEmailSignInLink: async () => ({ ok: false, error: 'Auth não inicializado.' }),
  openLoginModal: () => {},
  closeLoginModal: () => {},
  logout: async () => {},
});

const ADMIN_EMAILS = ['neves.leonardoc@gmail.com'];
const EMAIL_LINK_STORAGE_KEY = 'fixdata_email_link_pending';
const EMAIL_LINK_ORIGIN_KEY = 'fixdata_email_link_origin';

const checkAndHandleAdmin = (user: User | null): boolean => {
  if (!user?.email) return false;
  const isAdm = ADMIN_EMAILS.includes(user.email.toLowerCase().trim());
  if (isAdm) {
    try {
      localStorage.setItem('fixdata_is_admin', 'true');
      posthog.opt_out_capturing();
    } catch (_) {}
    return true;
  }
  return false;
};

function cleanEmailLinkUrlParams(): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    for (const param of ['apiKey', 'oobCode', 'mode', 'lang', 'continueUrl', 'tenantId']) {
      url.searchParams.delete(param);
    }
    const cleanSearch = url.searchParams.toString();
    const nextUrl = `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${url.hash}`;
    window.history.replaceState({}, document.title, nextUrl);
  } catch (_) {}
}

function buildActionCodeUrl(): string {
  const url = new URL(window.location.href);
  for (const param of ['apiKey', 'oobCode', 'mode', 'lang', 'continueUrl', 'tenantId']) {
    url.searchParams.delete(param);
  }
  return url.toString();
}

function mapFirebaseEmailLinkError(code: string): string {
  switch (code) {
    case 'auth/invalid-email':
      return 'Endereço de e-mail inválido. Verifique e tente novamente.';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return 'Muitas solicitações em sequência. Aguarde alguns instantes e tente novamente.';
    case 'auth/operation-not-allowed':
      return 'Login por link de e-mail não está habilitado no projeto Firebase.';
    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
      return 'Domínio não autorizado no Firebase para redirecionamento.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'Este link expirou ou já foi utilizado. Solicite um novo link abaixo.';
    default:
      return 'Não foi possível concluir o acesso por e-mail. Tente novamente ou use o Google.';
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const emailLinkHandledRef = useRef(false);

  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    mode: 'sign_in' | 'confirm_email_link';
    origin: string;
    title?: string;
    subtitle?: string;
    initialError?: string | null;
    onSuccess?: (user: User) => void;
    pendingEmailLinkHref?: string;
  }>({
    isOpen: false,
    mode: 'sign_in',
    origin: 'navbar',
  });

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const finalizeLogin = useCallback(async (loggedUser: User, origin: string, method: 'popup' | 'redirect' | 'email_link') => {
    syncAuthCache(loggedUser);
    try {
      await recordUserLead(loggedUser, origin);
    } catch (err) {
      console.warn('Falha ao gravar lead:', err);
    }
    try {
      trackGoogleLoginConversion(origin);
    } catch (_) {}

    setUser(loggedUser);
    const isAdmin = checkAndHandleAdmin(loggedUser);
    if (!isAdmin) {
      syncPostHogDistinctId(loggedUser.uid);
      posthog.identify(loggedUser.uid, {
        email: loggedUser.email,
        name: loggedUser.displayName,
        origin,
      });
      posthog.capture('user_logged_in', { origin, method });
    }
  }, []);

  const completeEmailLinkSignIn = useCallback(
    async (targetEmail: string, href: string, origin: string): Promise<{ ok: boolean; error?: string }> => {
      if (!auth) return { ok: false, error: 'Firebase não inicializado.' };
      try {
        const result = await signInWithEmailLink(auth, targetEmail, href);
        try {
          localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
          localStorage.removeItem(EMAIL_LINK_ORIGIN_KEY);
        } catch (_) {}
        cleanEmailLinkUrlParams();
        if (result.user) {
          await finalizeLogin(result.user, origin, 'email_link');
        }
        setModalState((prev) => ({ ...prev, isOpen: false, pendingEmailLinkHref: undefined, initialError: null }));
        showToast('Acesso confirmado! Você entrou com sucesso.');
        return { ok: true };
      } catch (err: any) {
        const code = err?.code || 'unknown';
        posthog.capture('email_link_error', { origin, code });
        if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
          try {
            localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
            localStorage.removeItem(EMAIL_LINK_ORIGIN_KEY);
          } catch (_) {}
          cleanEmailLinkUrlParams();
          const msg = mapFirebaseEmailLinkError(code);
          setModalState({
            isOpen: true,
            mode: 'sign_in',
            origin,
            title: 'Link expirado ou já usado',
            subtitle: 'Solicite um novo link abaixo ou entre com sua conta Google.',
            initialError: msg,
          });
          return { ok: false, error: msg };
        }
        return { ok: false, error: mapFirebaseEmailLinkError(code) };
      }
    },
    [finalizeLogin, showToast]
  );

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setLoading(false);
      return;
    }

    // 1. Retorno de Link Mágico por E-mail
    if (!emailLinkHandledRef.current && typeof window !== 'undefined' && isSignInWithEmailLink(auth, window.location.href)) {
      emailLinkHandledRef.current = true;
      const href = window.location.href;
      let savedEmail: string | null = null;
      let savedOrigin = 'email_link';
      try {
        savedEmail = localStorage.getItem(EMAIL_LINK_STORAGE_KEY);
        savedOrigin = localStorage.getItem(EMAIL_LINK_ORIGIN_KEY) || 'email_link';
      } catch (_) {}

      if (savedEmail) {
        void completeEmailLinkSignIn(savedEmail, href, savedOrigin);
      } else {
        setModalState({
          isOpen: true,
          mode: 'confirm_email_link',
          origin: savedOrigin,
          pendingEmailLinkHref: href,
        });
      }
    }

    // 2. Retorno de Redirect Google (mobile / popup bloqueado)
    getRedirectResult(auth)
      .then(async (result) => {
        const loggedUser = result?.user;
        if (!loggedUser) return;
        let origin = 'mobile_redirect';
        try {
          origin = sessionStorage.getItem('fixdata_login_origin') || 'mobile_redirect';
          sessionStorage.removeItem('fixdata_login_origin');
        } catch (_) {}
        await finalizeLogin(loggedUser, origin, 'redirect');
      })
      .catch((error) => {
        console.error('Erro no retorno de redirect Google:', error);
      });

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      syncAuthCache(currentUser);
      setUser(currentUser);
      setLoading(false);

      if (currentUser) {
        const isAdmin = checkAndHandleAdmin(currentUser);
        if (!isAdmin) {
          syncPostHogDistinctId(currentUser.uid);
          posthog.identify(currentUser.uid, {
            email: currentUser.email,
            name: currentUser.displayName,
          });
        }
      }
    });

    return () => unsubscribe();
  }, [completeEmailLinkSignIn, finalizeLogin]);

  const loginWithGoogle = async (origin = 'geral'): Promise<User | null> => {
    if (!auth || !googleProvider) {
      alert('Configuração do Firebase não encontrada. Verifique as variáveis de ambiente.');
      return null;
    }

    try {
      setLoading(true);
      const result = await signInWithPopup(auth, googleProvider);
      const loggedUser = result.user;

      if (loggedUser) {
        await finalizeLogin(loggedUser, origin, 'popup');
      }
      return loggedUser;
    } catch (error: any) {
      const code = error?.code || 'unknown';
      posthog.capture('user_login_error', { origin, code });
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          sessionStorage.setItem('fixdata_login_origin', origin);
          await signInWithRedirect(auth, googleProvider);
          return null;
        } catch (redirErr) {
          console.error('Erro no redirect Google:', redirErr);
          alert('Não foi possível abrir o login Google neste navegador. Use o login por e-mail ou abra no Chrome/Safari.');
          return null;
        }
      }
      if (code !== 'auth/popup-closed-by-user') {
        console.error('Erro ao fazer login com Google:', error);
      }
      return null;
    } finally {
      setLoading(false);
    }
  };

  const sendEmailSignInLink = async (
    rawEmail: string,
    origin = 'geral'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!auth) {
      return { ok: false, error: 'Configuração do Firebase não encontrada.' };
    }
    const email = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, error: 'Informe um endereço de e-mail válido.' };
    }

    const actionCodeSettings: ActionCodeSettings = {
      url: buildActionCodeUrl(),
      handleCodeInApp: true,
    };

    try {
      await sendSignInLinkToEmail(auth, email, actionCodeSettings);
      try {
        localStorage.setItem(EMAIL_LINK_STORAGE_KEY, email);
        localStorage.setItem(EMAIL_LINK_ORIGIN_KEY, origin);
      } catch (_) {}
      posthog.capture('email_link_sent', { origin });
      return { ok: true };
    } catch (err: any) {
      const code = err?.code || 'unknown';
      console.error('Erro ao enviar link de acesso por e-mail:', err);
      posthog.capture('email_link_send_error', { origin, code });
      return { ok: false, error: mapFirebaseEmailLinkError(code) };
    }
  };

  const openLoginModal = useCallback((options?: LoginModalOptions) => {
    setModalState({
      isOpen: true,
      mode: 'sign_in',
      origin: options?.origin || 'navbar',
      title: options?.title,
      subtitle: options?.subtitle,
      initialError: null,
      onSuccess: options?.onSuccess,
    });
  }, []);

  const closeLoginModal = useCallback(() => {
    setModalState((prev) => ({ ...prev, isOpen: false, initialError: null }));
  }, []);

  const logout = async () => {
    if (!auth) return;
    try {
      await signOut(auth);
      posthog.reset();
      try {
        const nextDid = typeof posthog.get_distinct_id === 'function' ? posthog.get_distinct_id() : null;
        syncPostHogDistinctId(nextDid);
      } catch (_) {}
      syncAuthCache(null);
      setUser(null);
    } catch (err) {
      console.error('Erro ao sair:', err);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isConfigured: isFirebaseConfigured,
        loginWithGoogle,
        sendEmailSignInLink,
        openLoginModal,
        closeLoginModal,
        logout,
      }}
    >
      {children}

      <LoginModal
        isOpen={modalState.isOpen}
        mode={modalState.mode}
        origin={modalState.origin}
        title={modalState.title}
        subtitle={modalState.subtitle}
        initialError={modalState.initialError}
        onClose={closeLoginModal}
        onGoogleSuccess={modalState.onSuccess}
        onConfirmEmailLink={(email) =>
          completeEmailLinkSignIn(
            email,
            modalState.pendingEmailLinkHref || window.location.href,
            modalState.origin
          )
        }
      />

      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[170] flex items-center gap-2.5 px-4 py-3 rounded-xl bg-slate-900 text-white text-xs sm:text-sm font-semibold shadow-xl border border-slate-700"
        >
          <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
