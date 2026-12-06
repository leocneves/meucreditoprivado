
import React from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom';
import Home from './pages/Home';
import AssetPage from './pages/Asset';
const Charts = React.lazy(() => import('./pages/Charts'));
const NtnbDashboard = React.lazy(() => import('./pages/NtnbDashboard'));
const Primary = React.lazy(() => import('./pages/Primary'));
const Contact = React.lazy(() => import('./pages/Contact'));
const Trades = React.lazy(() => import('./pages/Trades'));
const DebtorRadar = React.lazy(() => import('./pages/DebtorRadar'));
const CalculatorPage = React.lazy(() => import('./pages/Calculator'));
const AgendaPage = React.lazy(() => import('./pages/Agenda'));
const ComparatorPage = React.lazy(() => import('./pages/Comparator'));
const MethodologyPage = React.lazy(() => import('./pages/Methodology'));
const AboutPage = React.lazy(() => import('./pages/About'));
const TermsPage = React.lazy(() => import('./pages/Terms'));
const PrivacyPage = React.lazy(() => import('./pages/Privacy'));
import { 
  LayoutDashboard, LineChart, Files, Tag, Menu, X, Landmark, Coffee, 
  ArrowLeftRight, Building2, Calculator, LogOut, User as UserIcon, 
  ChevronDown, TrendingUp, Sparkles, Calendar, Scale, MoreHorizontal 
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { LeadGate } from './components/LeadGate';

interface SubNavItem {
  path: string;
  label: string;
  desc: string;
  icon: React.ReactNode;
}

interface NavGroup {
  id: string;
  label: string;
  icon: React.ReactNode;
  items: SubNavItem[];
}

const Navbar = () => {
  const location = useLocation();
  const [isOpen, setIsOpen] = React.useState(false);
  const [openDropdown, setOpenDropdown] = React.useState<string | null>(null);
  const [mobileExpandedGroup, setMobileExpandedGroup] = React.useState<string | null>(null);
  const navContainerRef = React.useRef<HTMLDivElement | null>(null);
  const timeoutRef = React.useRef<NodeJS.Timeout | null>(null);
  const hoverOpenedAtRef = React.useRef<{ id: string; ts: number } | null>(null);
  const { user, loginWithGoogle, logout, isConfigured } = useAuth();

  const navGroups: NavGroup[] = [
    {
      id: 'mercados',
      label: 'Mercados',
      icon: <TrendingUp size={16} />,
      items: [
        {
          path: '/negocios/',
          label: 'Negócios B3',
          desc: 'Negócios secundários, volume diário e VWAP',
          icon: <ArrowLeftRight size={17} className="text-blue-600" />,
        },
        {
          path: '/charts/',
          label: 'Dashboard Secundário',
          desc: 'Spreads ANBIMA, dispersão de PU e taxas indicativas',
          icon: <LineChart size={17} className="text-emerald-600" />,
        },
        {
          path: '/ntnb/',
          label: 'Curva NTN-B',
          desc: 'Estrutura a termo do juro real e prêmios de risco',
          icon: <Landmark size={17} className="text-amber-600" />,
        },
        {
          path: '/primary/',
          label: 'Mercado Primário',
          desc: 'Ofertas públicas CVM 160 e emissões em andamento',
          icon: <Tag size={17} className="text-purple-600" />,
        },
        {
          path: '/agenda/',
          label: 'Agenda de Pagamentos',
          desc: 'Cronograma de amortizações e cupons futuros',
          icon: <Calendar size={17} className="text-cyan-600" />,
        },
      ],
    },
    {
      id: 'ferramentas',
      label: 'Ferramentas',
      icon: <Calculator size={16} />,
      items: [
        {
          path: '/raiox-devedor/',
          label: 'Raio-X do Devedor',
          desc: 'Demonstrações CVM, solvência, ratings e dívida',
          icon: <Building2 size={17} className="text-indigo-600" />,
        },
        {
          path: '/calculadora/',
          label: 'Calculadora de Renda Fixa',
          desc: 'Simulador de Duration, PU, cupom e equivalência',
          icon: <Calculator size={17} className="text-teal-600" />,
        },
        {
          path: '/comparar/',
          label: 'Comparador de Ativos',
          desc: 'Comparação direta de taxas, spread e rating',
          icon: <Scale size={17} className="text-amber-500" />,
        },
      ],
    },
  ];

  const isPathActive = (path: string) => {
    const cleanCurrent = location.pathname.replace(/\/+$/, '') || '/';
    const cleanTarget = path.replace(/\/+$/, '') || '/';
    if (cleanTarget === '/') return cleanCurrent === '/';
    if (cleanTarget === '/negocios') return cleanCurrent === '/negocios' || cleanCurrent === '/trades';
    if (cleanTarget === '/charts') return cleanCurrent === '/charts';
    if (cleanTarget === '/ntnb') return cleanCurrent === '/ntnb' || cleanCurrent === '/dashboard-ntnb';
    if (cleanTarget === '/primary') return cleanCurrent === '/primary' || cleanCurrent === '/primario' || cleanCurrent === '/mercado-primario';
    if (cleanTarget === '/agenda') return cleanCurrent === '/agenda' || cleanCurrent === '/agenda-pagamentos';
    if (cleanTarget === '/raiox-devedor') return cleanCurrent === '/raiox-devedor' || cleanCurrent === '/devedor';
    if (cleanTarget === '/calculadora') return cleanCurrent === '/calculadora' || cleanCurrent === '/calculator' || cleanCurrent === '/grossup';
    if (cleanTarget === '/comparar') return cleanCurrent === '/comparar' || cleanCurrent === '/comparator';
    if (cleanTarget === '/metodologia') return cleanCurrent === '/metodologia' || cleanCurrent === '/methodology';
    if (cleanTarget === '/sobre') return cleanCurrent === '/sobre' || cleanCurrent === '/about';
    if (cleanTarget === '/termos') return cleanCurrent === '/termos' || cleanCurrent === '/terms';
    if (cleanTarget === '/privacidade') return cleanCurrent === '/privacidade' || cleanCurrent === '/privacy';
    if (cleanTarget === '/contact') return cleanCurrent === '/contact' || cleanCurrent === '/apoiar';
    return cleanCurrent === cleanTarget || cleanCurrent.startsWith(cleanTarget + '/');
  };

  const isGroupActive = (group: NavGroup) => {
    return group.items.some(it => isPathActive(it.path));
  };

  const handleMouseEnter = (id: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (openDropdown !== id) {
      hoverOpenedAtRef.current = { id, ts: Date.now() };
    }
    setOpenDropdown(id);
  };

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setOpenDropdown(null);
    }, 150);
  };

  // Fecha dropdowns em mudanças de rota
  React.useEffect(() => {
    setOpenDropdown(null);
    setIsOpen(false);
    setMobileExpandedGroup(null);
  }, [location.pathname]);

  // Fecha dropdown ao clicar fora
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(event.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <nav className="bg-white border-b border-slate-200 sticky top-0 z-[100]">
      <div className="container mx-auto px-4">
        <div className="flex justify-between items-center h-16">
          {/* Logo Brand */}
          <Link to="/" className="flex items-center shrink-0" title="FIXDATA — Página Inicial">
            <div className="px-3 py-1 bg-blue-600 rounded-lg flex items-center justify-center text-white font-black tracking-wider text-sm sm:text-base shadow-xs hover:bg-blue-700 transition">
              FIX<span className="text-blue-200 font-extrabold">DATA</span>
            </div>
          </Link>

          {/* Mobile Top Actions: Compact Auth + Hamburger */}
          <div className="flex md:hidden items-center gap-2">
            {isConfigured && (
              user ? (
                <button
                  type="button"
                  onClick={() => setIsOpen(!isOpen)}
                  aria-label="Conta conectada"
                  className="flex items-center p-0.5 rounded-full border border-slate-200 shadow-2xs cursor-pointer"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Usuário'}
                      className="w-7 h-7 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                      {(user.displayName || user.email || 'U')[0].toUpperCase()}
                    </span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => loginWithGoogle('navbar_mobile_top')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Entrar</span>
                </button>
              )
            )}
            <button
              type="button"
              className="p-2 text-slate-600 hover:text-slate-900 rounded-lg transition cursor-pointer"
              onClick={() => setIsOpen(!isOpen)}
              aria-label="Abrir menu de navegação"
            >
              {isOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>

          {/* Desktop Nav Organizada */}
          <div ref={navContainerRef} className="hidden md:flex items-center gap-1 lg:gap-1.5">
            {/* Link Direto: Início */}
            <Link
              to="/"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs lg:text-sm whitespace-nowrap transition-all ${
                isPathActive('/')
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <LayoutDashboard size={17} />
              <span>Início</span>
            </Link>

            {/* Menus Expansíveis (Dropdowns) */}
            {navGroups.map(group => {
              const active = isGroupActive(group);
              const isOpenMenu = openDropdown === group.id;

              return (
                <div
                  key={group.id}
                  className="relative"
                  onMouseEnter={() => handleMouseEnter(group.id)}
                  onMouseLeave={handleMouseLeave}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const openedViaHoverRecently =
                        hoverOpenedAtRef.current?.id === group.id &&
                        Date.now() - hoverOpenedAtRef.current.ts < 500;
                      if (openedViaHoverRecently && isOpenMenu) {
                        return;
                      }
                      setOpenDropdown(isOpenMenu ? null : group.id);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs lg:text-sm whitespace-nowrap transition-all cursor-pointer ${
                      active || isOpenMenu
                        ? 'bg-blue-50 text-blue-600 shadow-xs'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                    aria-expanded={isOpenMenu}
                  >
                    {group.icon}
                    <span>{group.label}</span>
                    <ChevronDown
                      size={14}
                      className={`transition-transform duration-200 ${
                        isOpenMenu ? 'rotate-180 text-blue-600' : 'text-slate-400'
                      }`}
                    />
                  </button>

                  {/* Dropdown Panel com Hover Bridge */}
                  {isOpenMenu && (
                    <div className="absolute top-full left-0 pt-1.5 z-[110]">
                      <div className="w-80 lg:w-88 bg-white rounded-2xl shadow-xl border border-slate-100 p-2 ring-1 ring-slate-900/5 animate-in fade-in slide-in-from-top-1 duration-150">
                        <div className="space-y-1">
                          {group.items.map(sub => {
                            const itemActive = isPathActive(sub.path);
                            return (
                              <Link
                                key={sub.path}
                                to={sub.path}
                                onClick={() => setOpenDropdown(null)}
                                className={`flex items-start gap-3 p-2.5 rounded-xl transition-all group/item ${
                                  itemActive
                                    ? 'bg-blue-50/80 text-blue-900'
                                    : 'hover:bg-slate-50 text-slate-700'
                                }`}
                              >
                                <div
                                  className={`p-2 rounded-lg shrink-0 transition-colors ${
                                    itemActive
                                      ? 'bg-blue-600 text-white shadow-xs'
                                      : 'bg-slate-100 text-slate-600 group-hover/item:bg-blue-50 group-hover/item:text-blue-600'
                                  }`}
                                >
                                  {sub.icon}
                                </div>
                                <div className="flex-1 min-w-0">
                                  <span
                                    className={`text-xs lg:text-sm font-bold block ${
                                      itemActive
                                        ? 'text-blue-600'
                                        : 'text-slate-800 group-hover/item:text-blue-600 transition-colors'
                                    }`}
                                  >
                                    {sub.label}
                                  </span>
                                  <p className="text-[11px] text-slate-400 group-hover/item:text-slate-500 leading-snug line-clamp-1 mt-0.5">
                                    {sub.desc}
                                  </p>
                                </div>
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Link Direto: Contato & Apoio (mantido como exceção) */}
            <Link
              to="/contact/"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold text-xs lg:text-sm whitespace-nowrap transition-all ${
                isPathActive('/contact/')
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Coffee size={17} className="text-amber-500" />
              <span>Contato & Apoio</span>
            </Link>

            {/* Auth Button Desktop */}
            {isConfigured && (
              <div className="ml-2 pl-2 border-l border-slate-200 flex items-center">
                {user ? (
                  <div className="flex items-center gap-2">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Usuário'}
                        className="w-7 h-7 rounded-full border border-slate-300 object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-center">
                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                      </div>
                    )}
                    <span className="text-xs font-semibold text-slate-700 hidden lg:inline max-w-[100px] truncate">
                      {user.displayName?.split(' ')[0] || user.email?.split('@')[0]}
                    </span>
                    <button
                      onClick={() => logout()}
                      title="Sair da conta"
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition"
                    >
                      <LogOut size={16} />
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => loginWithGoogle('navbar')}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                    </svg>
                    <span>Entrar</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Nav Accordions */}
      {isOpen && (
        <div className="md:hidden bg-white border-t border-slate-100 p-4 space-y-2 shadow-lg animate-in fade-in duration-150">
          {/* Auth Card Mobile */}
          {isConfigured && (
            <div className="pb-3 mb-2 border-b border-slate-100">
              {user ? (
                <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                  <div className="flex items-center gap-3">
                    {user.photoURL ? (
                      <img
                        src={user.photoURL}
                        alt={user.displayName || 'Usuário'}
                        className="w-8 h-8 rounded-full border border-slate-300 object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 font-bold text-sm flex items-center justify-center">
                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-bold text-slate-800">{user.displayName || 'Usuário'}</p>
                      <p className="text-[11px] text-slate-400 truncate max-w-[180px]">{user.email}</p>
                    </div>
                  </div>
                  <button
                    onClick={() => { logout(); setIsOpen(false); }}
                    className="p-2 text-slate-400 hover:text-red-500 rounded-lg"
                  >
                    <LogOut size={18} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => { loginWithGoogle('navbar_mobile'); setIsOpen(false); }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold shadow-xs"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
                  </svg>
                  <span>Entrar com o Google</span>
                </button>
              )}
            </div>
          )}

          {/* Link Direto: Início Mobile */}
          <Link
            to="/"
            onClick={() => setIsOpen(false)}
            className={`flex items-center gap-3 p-3 rounded-xl font-bold transition-all ${
              isPathActive('/')
                ? 'bg-blue-50 text-blue-600'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <LayoutDashboard size={18} />
            <span>Início</span>
          </Link>

          {/* Sanfonas Expansíveis Mobile */}
          {navGroups.map(group => {
            const isExpanded = mobileExpandedGroup === group.id;
            const active = isGroupActive(group);

            return (
              <div key={group.id} className="border border-slate-100 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setMobileExpandedGroup(isExpanded ? null : group.id)}
                  className={`w-full flex items-center justify-between p-3 font-bold transition-colors ${
                    active || isExpanded
                      ? 'bg-blue-50/60 text-blue-600'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {group.icon}
                    <span>{group.label}</span>
                  </div>
                  <ChevronDown
                    size={16}
                    className={`transition-transform duration-200 ${
                      isExpanded ? 'rotate-180 text-blue-600' : 'text-slate-400'
                    }`}
                  />
                </button>

                {isExpanded && (
                  <div className="bg-slate-50/60 p-2 space-y-1 border-t border-slate-100">
                    {group.items.map(sub => {
                      const itemActive = isPathActive(sub.path);
                      return (
                        <Link
                          key={sub.path}
                          to={sub.path}
                          onClick={() => setIsOpen(false)}
                          className={`flex items-center justify-between p-2.5 rounded-lg text-xs font-bold transition-all ${
                            itemActive
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'text-slate-700 hover:bg-white hover:text-blue-600'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span className={itemActive ? 'text-white' : ''}>{sub.icon}</span>
                            <span>{sub.label}</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* Link Direto: Contato & Apoio Mobile */}
          <Link
            to="/contact/"
            onClick={() => setIsOpen(false)}
            className={`flex items-center gap-3 p-3 rounded-xl font-bold transition-all ${
              isPathActive('/contact/')
                ? 'bg-blue-50 text-blue-600'
                : 'text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Coffee size={18} className="text-amber-500" />
            <span>Contato & Apoio</span>
          </Link>
        </div>
      )}
    </nav>
  );
};

const MobileBottomNav: React.FC = () => {
  const location = useLocation();
  const [moreOpen, setMoreOpen] = React.useState(false);

  const isActive = (path: string) => {
    const cur = location.pathname.replace(/\/+$/, '') || '/';
    const tgt = path.replace(/\/+$/, '') || '/';
    if (tgt === '/') return cur === '/';
    return cur === tgt || cur.startsWith(tgt + '/');
  };

  React.useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  const primaryTabs = [
    { path: '/', label: 'Início', icon: <LayoutDashboard size={19} /> },
    { path: '/negocios/', label: 'Negócios', icon: <ArrowLeftRight size={19} /> },
    { path: '/raiox-devedor/', label: 'Raio-X', icon: <Building2 size={19} /> },
    { path: '/calculadora/', label: 'Calc.', icon: <Calculator size={19} /> },
  ];

  const moreLinks = [
    { path: '/charts/', label: 'Dashboard Secundário', icon: <LineChart size={17} className="text-emerald-600" /> },
    { path: '/primary/', label: 'Mercado Primário CVM 160', icon: <Tag size={17} className="text-purple-600" /> },
    { path: '/comparar/', label: 'Comparador de Ativos', icon: <Scale size={17} className="text-amber-500" /> },
    { path: '/agenda/', label: 'Agenda de Pagamentos', icon: <Calendar size={17} className="text-cyan-600" /> },
    { path: '/ntnb/', label: 'Curva NTN-B & Spreads', icon: <Landmark size={17} className="text-amber-600" /> },
    { path: '/sobre/', label: 'Sobre o FIXDATA', icon: <Files size={17} className="text-slate-500" /> },
    { path: '/contact/', label: 'Contato & Apoio', icon: <Coffee size={17} className="text-amber-600" /> },
  ];

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-[94] bg-slate-900/40 backdrop-blur-2xs"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="absolute bottom-16 inset-x-0 bg-white rounded-t-2xl border-t border-slate-200 shadow-2xl p-4 pb-5 space-y-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 mb-1 border-b border-slate-100">
              <span className="text-xs font-extrabold text-slate-500 uppercase tracking-wider">Mais Ferramentas</span>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                aria-label="Fechar menu"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1 max-h-[55vh] overflow-y-auto">
              {moreLinks.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMoreOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition ${
                    isActive(item.path)
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Navegação rápida mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-[95] bg-white/95 backdrop-blur border-t border-slate-200 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-15">
          {primaryTabs.map((tab) => {
            const active = isActive(tab.path);
            return (
              <Link
                key={tab.path}
                to={tab.path}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition ${
                  active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition cursor-pointer ${
              moreOpen ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <MoreHorizontal size={19} />
            <span>Mais</span>
          </button>
        </div>
      </nav>
    </>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <Router basename="/">
        <div className="min-h-screen flex flex-col font-sans">
          <Navbar />
          <main className="flex-1">
            <React.Suspense fallback={<div className="py-24 text-center text-sm text-slate-500 font-medium">Carregando...</div>}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route
                path="/raiox-devedor"
                element={
                  <LeadGate
                    title="Raio-X do Devedor Completo"
                    subtitle="Consulte indicadores contábeis, endividamento, cronograma de amortizações e riscos de emissores de crédito privado."
                    featureOrigin="raiox_devedor"
                  >
                    <DebtorRadar />
                  </LeadGate>
                }
              />
              <Route
                path="/devedor"
                element={
                  <LeadGate
                    title="Raio-X do Devedor Completo"
                    subtitle="Consulte indicadores contábeis, endividamento, cronograma de amortizações e riscos de emissores de crédito privado."
                    featureOrigin="raiox_devedor"
                  >
                    <DebtorRadar />
                  </LeadGate>
                }
              />
              <Route
                path="/calculadora"
                element={
                  <LeadGate
                    title="Calculadora de Renda Fixa & Gross-Up"
                    subtitle="Simule PU, Duration, fluxo de pagamentos e equivalência entre títulos isentos e tributados."
                    featureOrigin="calculadora"
                  >
                    <CalculatorPage />
                  </LeadGate>
                }
              />
              <Route
                path="/calculator"
                element={
                  <LeadGate
                    title="Calculadora de Renda Fixa & Gross-Up"
                    subtitle="Simule PU, Duration, fluxo de pagamentos e equivalência entre títulos isentos e tributados."
                    featureOrigin="calculadora"
                  >
                    <CalculatorPage />
                  </LeadGate>
                }
              />
              <Route
                path="/grossup"
                element={
                  <LeadGate
                    title="Calculadora de Renda Fixa & Gross-Up"
                    subtitle="Simule PU, Duration, fluxo de pagamentos e equivalência entre títulos isentos e tributados."
                    featureOrigin="calculadora"
                  >
                    <CalculatorPage />
                  </LeadGate>
                }
              />
              <Route
                path="/negocios"
                element={
                  <LeadGate
                    title="Negócios Secundários na B3"
                    subtitle="Acompanhe os negócios fechados no mercado secundário da B3, volumes diários, VWAP e taxas negociadas."
                    featureOrigin="negocios_b3"
                  >
                    <Trades />
                  </LeadGate>
                }
              />
              <Route
                path="/trades"
                element={
                  <LeadGate
                    title="Negócios Secundários na B3"
                    subtitle="Acompanhe os negócios fechados no mercado secundário da B3, volumes diários, VWAP e taxas negociadas."
                    featureOrigin="negocios_b3"
                  >
                    <Trades />
                  </LeadGate>
                }
              />
              <Route path="/asset/:ticker" element={<AssetPage />} />
              <Route
                path="/charts"
                element={
                  <LeadGate
                    title="Painel Analítico de Crédito Privado"
                    subtitle="Gráficos avançados de taxas ANBIMA, dispersão de PU e comportamento de mercado secundário."
                    featureOrigin="charts_dashboard"
                  >
                    <Charts />
                  </LeadGate>
                }
              />
              <Route
                path="/ntnb"
                element={
                  <LeadGate
                    title="Curva NTN-B & Spreads de Crédito"
                    subtitle="Acesse a estrutura a termo da taxa de juros real, prêmios de risco e histórico de spreads."
                    featureOrigin="ntnb_dashboard"
                  >
                    <NtnbDashboard />
                  </LeadGate>
                }
              />
              <Route
                path="/dashboard-ntnb"
                element={
                  <LeadGate
                    title="Curva NTN-B & Spreads de Crédito"
                    subtitle="Acesse a estrutura a termo da taxa de juros real, prêmios de risco e histórico de spreads."
                    featureOrigin="ntnb_dashboard"
                  >
                    <NtnbDashboard />
                  </LeadGate>
                }
              />
              <Route
                path="/primary"
                element={
                  <LeadGate
                    title="Mercado Primário & Ofertas CVM 160"
                    subtitle="Acompanhe emissões em andamento, volumes, coordenadores líderes, taxas e documentos oficiais CVM."
                    featureOrigin="mercado_primario"
                  >
                    <Primary />
                  </LeadGate>
                }
              />
              <Route
                path="/primario"
                element={
                  <LeadGate
                    title="Mercado Primário & Ofertas CVM 160"
                    subtitle="Acompanhe emissões em andamento, volumes, coordenadores líderes, taxas e documentos oficiais CVM."
                    featureOrigin="mercado_primario"
                  >
                    <Primary />
                  </LeadGate>
                }
              />
              <Route
                path="/mercado-primario"
                element={
                  <LeadGate
                    title="Mercado Primário & Ofertas CVM 160"
                    subtitle="Acompanhe emissões em andamento, volumes, coordenadores líderes, taxas e documentos oficiais CVM."
                    featureOrigin="mercado_primario"
                  >
                    <Primary />
                  </LeadGate>
                }
              />
              <Route
                path="/agenda"
                element={
                  <LeadGate
                    title="Agenda de Pagamentos & Amortizações"
                    subtitle="Consulte o calendário consolidado de cupons, amortizações programadas e vencimentos dos próximos 90 dias."
                    featureOrigin="agenda_pagamentos"
                  >
                    <AgendaPage />
                  </LeadGate>
                }
              />
              <Route
                path="/agenda-pagamentos"
                element={
                  <LeadGate
                    title="Agenda de Pagamentos & Amortizações"
                    subtitle="Consulte o calendário consolidado de cupons, amortizações programadas e vencimentos dos próximos 90 dias."
                    featureOrigin="agenda_pagamentos"
                  >
                    <AgendaPage />
                  </LeadGate>
                }
              />
              <Route
                path="/comparar"
                element={
                  <LeadGate
                    title="Comparador de Títulos de Crédito Privado"
                    subtitle="Compare lado a lado taxas indicativas ANBIMA, spreads sobre NTN-B, duration, ratings e vencimentos."
                    featureOrigin="comparador_ativos"
                  >
                    <ComparatorPage />
                  </LeadGate>
                }
              />
              <Route
                path="/comparator"
                element={
                  <LeadGate
                    title="Comparador de Títulos de Crédito Privado"
                    subtitle="Compare lado a lado taxas indicativas ANBIMA, spreads sobre NTN-B, duration, ratings e vencimentos."
                    featureOrigin="comparador_ativos"
                  >
                    <ComparatorPage />
                  </LeadGate>
                }
              />
              <Route path="/metodologia" element={<MethodologyPage />} />
              <Route path="/methodology" element={<MethodologyPage />} />
              <Route path="/sobre" element={<AboutPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/termos" element={<TermsPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacidade" element={<PrivacyPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/apoiar" element={<Contact />} />
            </Routes>
            </React.Suspense>
          </main>
          <MobileBottomNav />
          <footer className="bg-white border-t border-slate-200 pt-10 pb-24 md:pb-10 mt-20">
            <div className="container mx-auto px-4 text-center space-y-3">
              <div className="flex items-center justify-center gap-3 sm:gap-5 text-xs font-semibold text-slate-600 mb-2 flex-wrap">
                <a href="/debentures/" className="hover:text-blue-600 transition">Debêntures</a>
                <span>•</span>
                <a href="/debentures-incentivadas/" className="hover:text-blue-600 transition">Debêntures Incentivadas</a>
                <span>•</span>
                <a href="/cri/" className="hover:text-blue-600 transition">CRIs</a>
                <span>•</span>
                <a href="/cra/" className="hover:text-blue-600 transition">CRAs</a>
                <span>•</span>
                <a href="/emissores/" className="hover:text-blue-600 transition">Emissores</a>
                <span>•</span>
                <a href="/setores/" className="hover:text-blue-600 transition">Setores ANBIMA</a>
                <span>•</span>
                <a href="/rankings/" className="hover:text-blue-600 transition">Rankings</a>
              </div>
              <div className="flex items-center justify-center gap-4 sm:gap-6 text-xs font-semibold text-slate-500 mb-2 flex-wrap">
                <Link to="/metodologia/" className="hover:text-blue-600 transition">Metodologia</Link>
                <span>•</span>
                <Link to="/sobre/" className="hover:text-blue-600 transition">Sobre o FIXDATA</Link>
                <span>•</span>
                <Link to="/termos/" className="hover:text-blue-600 transition">Termos de Uso</Link>
                <span>•</span>
                <Link to="/privacidade/" className="hover:text-blue-600 transition">Privacidade (LGPD)</Link>
                <span>•</span>
                <Link to="/negocios/" className="hover:text-blue-600 transition">Negócios B3</Link>
                <span>•</span>
                <Link to="/ntnb/" className="hover:text-blue-600 transition">Curva NTN-B</Link>
                <span>•</span>
                <a href="/noticias/" className="hover:text-blue-600 transition">Boletins de Mercado</a>
                <span>•</span>
                <Link to="/contact/" className="hover:text-blue-600 transition">Contato & Apoio</Link>
              </div>
              <p className="text-slate-500 text-sm font-semibold">
                &copy; {new Date().getFullYear()} FIXDATA — Inteligência e Dados de Renda Fixa e Mercado Secundário.
              </p>
              <p className="text-slate-400 text-xs font-medium flex items-center justify-center gap-2 flex-wrap">
                <span>Desenvolvido por{' '}
                <a
                  href="https://www.linkedin.com/in/leonardo-contador-neves-096312119/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-500 hover:text-blue-600 transition-colors font-bold"
                >
                  Leonardo Contador Neves
                </a></span>
                <span>•</span>
                <Link to="/contact/" className="text-amber-600 hover:text-amber-700 font-bold flex items-center gap-1">
                  <Coffee size={14} />
                  <span>Buy Me a Coffee / Contato</span>
                </Link>
              </p>
              <p className="text-slate-300 text-[10px] uppercase tracking-widest">
                Base de dados CVM, ANBIMA e B3
              </p>
            </div>
          </footer>
        </div>
      </Router>
    </AuthProvider>
  );
};


export default App;
