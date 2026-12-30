import React, { useState, useMemo, useEffect, useRef } from 'react';
import Fuse from 'fuse.js';
import { useNavigate } from 'react-router-dom';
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
        _tickerNorm: String(a.ticker || '').trim().toUpperCase(),
        _isinNorm: String(a.isin || '').trim().toUpperCase(),
        _issuerNorm: stripAccents(String(a.issuer || '')),
        _grupoNorm: stripAccents(String(a.grupo_economico || '')),
        _cnpjNorm: String(a.cnpj_emissor || '').replace(/\D/g, ''),
      })),
    [assets]
  );

  const fuse = useMemo(
    () =>
      new Fuse(indexedAssets, {
        keys: [
          { name: '_tickerNorm', weight: 0.38 },
          { name: '_isinNorm', weight: 0.22 },
          { name: '_issuerNorm', weight: 0.20 },
          { name: '_grupoNorm', weight: 0.12 },
          { name: '_cnpjNorm', weight: 0.05 },
          { name: 'tipo', weight: 0.03 },
        ],
        threshold: 0.3,
        ignoreLocation: true,
        includeScore: true,
      }),
    [indexedAssets]
  );

  const results = useMemo(() => {
    const clean = stripAccents(query.trim());
    if (!clean) return [];
    const qUpper = clean.toUpperCase();
    const qCompact = qUpper.replace(/[\s.\-\/]/g, '');

    const seen = new Set<string>();
    const candidates: Array<{ item: (typeof indexedAssets)[number]; score: number }> = [];

    if (qCompact.length >= 3) {
      for (const item of indexedAssets) {
        if (item._tickerNorm === qCompact || item._isinNorm === qCompact) {
          const key = item._tickerNorm || item.ticker;
          if (!seen.has(key)) {
            seen.add(key);
            candidates.push({ item, score: 0 });
          }
        }
      }
    }

    for (const r of fuse.search(clean).slice(0, 40)) {
      const key = r.item._tickerNorm || r.item.ticker;
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({ item: r.item, score: r.score ?? 1 });
      }
    }

    const getTier = (item: (typeof indexedAssets)[number]): number => {
      if (qCompact.length >= 3 && (item._tickerNorm === qCompact || item._isinNorm === qCompact)) {
        return 0;
      }
      if (
        (qCompact.length >= 3 && item._tickerNorm.startsWith(qCompact)) ||
        (qCompact.length >= 4 && item._isinNorm.startsWith(qCompact)) ||
        (qCompact.length === 14 && item._cnpjNorm === qCompact)
      ) {
        return 1;
      }
      return 2;
    };

    const isActive = (item: (typeof indexedAssets)[number]): boolean =>
      item.status_ativo === 'Ativo' ||
      (item.status_ativo !== 'Inadimplente' &&
        item.status_ativo !== 'Vencido' &&
        item.status_ativo !== 'Resgatado' &&
        String(item.flag_vencido) !== '1' &&
        String(item.flag_resgatado) !== '1');

    candidates.sort((a, b) => {
      const tierDiff = getTier(a.item) - getTier(b.item);
      if (tierDiff !== 0) return tierDiff;

      const aActive = isActive(a.item);
      const bActive = isActive(b.item);
      if (aActive !== bActive) return aActive ? -1 : 1;

      const aB3 = String(a.item.flag_b3) === '1' ? 1 : 0;
      const bB3 = String(b.item.flag_b3) === '1' ? 1 : 0;
      if (aB3 !== bB3) return bB3 - aB3;

      return a.score - b.score;
    });

    return candidates.slice(0, 6);
  }, [fuse, indexedAssets, query]);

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
          aria-label="Pesquisar ativo por ticker, ISIN, emissor, CNPJ ou tipo"
          className="w-full px-4 py-3 pl-12 pr-10 bg-white border border-slate-200 rounded-xl shadow-sm
                     focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none transition-all text-sm sm:text-base"
          placeholder="Ticker, ISIN, emissor ou CNPJ (ex: PETR27, BR..., Petrobras)..."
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

      {results.length > 0 && (
        <div className="absolute z-50 w-full mt-2 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[60vh] overflow-y-auto">

          {results.map(({ item }) => {
            const isInactive =
              item.status_ativo === 'Vencido' ||
              item.status_ativo === 'Resgatado' ||
              item.status_ativo === 'Inadimplente' ||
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
                    <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                      item.status_ativo === 'Inadimplente' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {item.status_ativo === 'Inadimplente'
                        ? 'Inadimplente'
                        : item.status_ativo === 'Resgatado' || String(item.flag_resgatado) === '1'
                        ? 'Resgatado'
                        : 'Vencido'}
                    </span>
                  )}
                </div>

              {/* Linha secundária */}
              <div className="text-sm text-slate-500 flex flex-col gap-0.5">

              <span>
                {item.tipo}
                {item.indexador && ` | ${item.indexador}`}
                {item.rating && ` | ${item.rating}`}
                {item.grupo_economico &&
                  item.grupo_economico.trim().toUpperCase() !== 'PULVERIZADO' &&
                  item.grupo_economico.toLowerCase() !== String(item.issuer || '').trim().toLowerCase() && (
                    <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                      Grupo: {item.grupo_economico}
                    </span>
                  )}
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
