import React, { useState, useMemo, useEffect, useRef } from 'react';
import Fuse from 'fuse.js';
import { Link, useNavigate } from 'react-router-dom';
import { Asset } from '../utils/csv';
import { assetPath } from '../utils/urls';
import { captureEvent } from '../utils/posthog';
import { Search, X } from 'lucide-react';

interface SearchBarProps {
  assets: Asset[];
}

const stripAccents = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const SearchBar: React.FC<SearchBarProps> = ({ assets }) => {
  const [query, setQuery] = useState('');
  const lastTrackedQueryRef = useRef('');
  const navigate = useNavigate();

  const indexedAssets = useMemo(
    () =>
      assets.map((a) => ({
        ...a,
        _issuerNorm: stripAccents(String(a.issuer || '')),
        _cnpjNorm: String(a.cnpj_emissor || '').replace(/\D/g, ''),
      })),
    [assets]
  );

  const fuse = useMemo(
    () =>
      new Fuse(indexedAssets, {
        keys: [
          { name: 'ticker', weight: 0.45 },
          { name: '_issuerNorm', weight: 0.35 },
          { name: '_cnpjNorm', weight: 0.12 },
          { name: 'tipo', weight: 0.08 },
        ],
        threshold: 0.3,
        includeScore: true,
      }),
    [indexedAssets]
  );

  const results = useMemo(() => {
    const clean = stripAccents(query.trim());
    if (!clean) return [];
    const raw = fuse.search(clean).slice(0, 30);
    raw.sort((a, b) => {
      const aActive =
        a.item.status_ativo === 'Ativo' ||
        (String(a.item.flag_vencido) !== '1' && String(a.item.flag_resgatado) !== '1');
      const bActive =
        b.item.status_ativo === 'Ativo' ||
        (String(b.item.flag_vencido) !== '1' && String(b.item.flag_resgatado) !== '1');
      if (aActive !== bActive) return aActive ? -1 : 1;

      const aB3 = String(a.item.flag_b3) === '1' ? 1 : 0;
      const bB3 = String(b.item.flag_b3) === '1' ? 1 : 0;
      if (aB3 !== bB3) return bB3 - aB3;

      return (a.score ?? 1) - (b.score ?? 1);
    });
    return raw.slice(0, 6);
  }, [fuse, query]);

  useEffect(() => {
    const clean = query.trim();
    if (clean.length < 3) return;
    const timer = window.setTimeout(() => {
      if (lastTrackedQueryRef.current === clean) return;
      lastTrackedQueryRef.current = clean;
      captureEvent('search_performed', {
        query: clean,
        results_count: results.length,
        location: 'home_searchbar',
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [query, results.length]);

  const handleSelect = (item: Asset) => {
    captureEvent('search_asset_selected', {
      ticker: item.ticker,
      tipo: item.tipo || '',
      indexador: item.indexador || '',
      query: query.trim(),
    });
    setQuery('');
    navigate(assetPath(item.ticker));
  };

  return (
    <div className="relative w-full max-w-xl mx-auto">

      <div className="relative">
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          aria-label="Pesquisar ativo por ticker, emissor, CNPJ ou tipo"
          className="w-full px-4 py-3 pl-12 pr-10 bg-white border border-slate-200 rounded-xl shadow-sm
                     focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all text-sm sm:text-base"
          placeholder="Ticker, emissor ou CNPJ (ex: PETR27, Petrobras)..."
          value={query}
          onChange={e => setQuery(e.target.value)}
        />

        <Search
          className="absolute left-4 top-3.5 text-slate-400"
          size={20}
        />

        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Limpar busca"
            className="absolute right-3 top-3 p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {results.length === 0 && !query.trim() && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-2.5 text-xs">
          <span className="text-slate-400 font-medium hidden sm:inline">Populares:</span>
          {['PETR27', 'VBBR18', 'VALE'].map((tk) => (
            <button
              key={tk}
              type="button"
              onClick={() => setQuery(tk)}
              className="px-2.5 py-1 rounded-full bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 font-semibold border border-slate-200/80 transition cursor-pointer"
            >
              {tk}
            </button>
          ))}
          <Link
            to="/negocios/"
            className="px-2.5 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold border border-blue-200/80 transition"
          >
            Negócios B3 hoje →
          </Link>
        </div>
      )}

      {results.length > 0 && (
        <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[60vh] overflow-y-auto">

          {results.map(({ item }) => {
            const isInactive =
              item.status_ativo === 'Vencido' ||
              item.status_ativo === 'Resgatado' ||
              String(item.flag_vencido) === '1' ||
              String(item.flag_resgatado) === '1';
            return (
              <button
                key={item.ticker}
                type="button"
                className="w-full px-4 py-3 text-left hover:bg-slate-50 flex flex-col transition-colors border-b last:border-0 border-slate-100 cursor-pointer"
                onClick={() => handleSelect(item)}
              >
                {/* Linha principal */}
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 truncate">
                    {item.ticker} — {item.issuer}
                  </span>
                  {isInactive && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold uppercase">
                      {item.status_ativo === 'Resgatado' || String(item.flag_resgatado) === '1' ? 'Resgatado' : 'Vencido'}
                    </span>
                  )}
                </div>

              {/* Linha secundária */}
              <div className="text-sm text-slate-500 flex flex-col gap-0.5">

              <span>
                {item.tipo}
                {item.indexador && ` | ${item.indexador}`}
                {item.rating && ` | ${item.rating}`}
              </span>

              {item.isin && (
                <span className="text-xs text-slate-400 tracking-wide">
                  ISIN {item.isin}
                </span>
              )}

              </div>
              </button>
            );
          })}

        </div>
      )}

    </div>
  );
};

export default SearchBar;
