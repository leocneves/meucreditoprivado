import os
import re
import sys
import json
import math
import shutil
import sqlite3
import pandas as pd
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "scripts"))
from prerender_hubs import (
    slugify,
    esc,
    shared_navbar_html,
    shared_footer_html,
    load_b3_summary_stats,
    build_seo_hubs_registry,
    write_hub_manifest,
    render_all_hub_pages,
    build_rich_static_page_body,
    compute_inventory_stats,
    build_datacatalog_faq_jsonld,
    safe_float,
    GOOGLE_NEWS_SWG_SNIPPET,
)

BASE_URL = "https://fixdatabrasil.com.br"
DB_PATH = "/home/home/airflow/src/data/credito_privado.db"
CSV_PATH = "public/data/assets_master.csv"
OUTPUT_DIR = "public/asset"
DOCS_OUTPUT_DIR = "docs/asset"

def is_valid_ticker(ticker: str) -> bool:
    if not ticker:
        return False
    t = str(ticker).strip()
    if t.lower() in ('nan', 'none', 'n/a', 'null', '', '-', '0'):
        return False
    # Rejeita ISINs estruturados (ISO 6166 de 12 caracteres: ex: BRBRAMDBS001, BRCEDBCRI002)
    # Preserva debêntures e ativos legítimos cujo código comece com 'BR' (ex: BRFS31, BRKP28, BRAM11)
    if len(t) == 12 and re.match(r'^BR[A-Z0-9]{4}(DBS|DBC|DBN|CRI|CRA|NC0|CTF|LFI)[A-Z0-9]{2}\d$', t):
        return False
    # Rejeita prefixos sintéticos gerados por crawlers
    if t.startswith(('CRI_', 'CRA_', 'DEB_')):
        return False
    # Rejeita puramente numérico ou caracteres inválidos para rota URL
    if t.isdigit() or ' ' in t or '/' in t or '\\' in t:
        return False
    return True

def format_currency(val) -> str:
    try:
        num = float(val)
        if num >= 1e9:
            return f"R$ {num / 1e9:.2f} Bi"
        if num >= 1e6:
            return f"R$ {num / 1e6:.2f} Mi"
        if num >= 1e3:
            return f"R$ {num / 1e3:.2f} Mil"
        return f"R$ {num:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
    except:
        return "R$ 0,00"

def normalize_rating(val):
    if not val or not isinstance(val, str):
        return None
    r = val.strip()
    if r.lower() in ('nan', 'none', 'n/a', '', '-'):
        return None

    r = r.replace('–', '-').replace('—', '-').replace('−', '-')
    
    if '/' in r:
        parts = r.split('/')
        for p in reversed(parts):
            p_norm = normalize_rating(p)
            if p_norm:
                return p_norm

    if '(' in r and ')' not in r:
        r = re.sub(r'\(.*', '', r)

    r = re.sub(r'\s*\([^)]*\)', '', r, flags=re.IGNORECASE)
    r = re.sub(r'^(br\.|br|br\s+)', '', r, flags=re.IGNORECASE)
    r = re.sub(r'(AAA|AA\+|AA-|AA|A\+|A-|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|CCC\+|CCC-|CCC|CC|C|D)\s*sf\b', r'\1', r, flags=re.IGNORECASE)
    r = re.sub(r'\b(sf|exp|oe|sr)\b', '', r, flags=re.IGNORECASE)
    r = re.sub(r'SR$', '', r, flags=re.IGNORECASE)
    r = re.sub(r'(\.br|-br|\s+br)$', '', r, flags=re.IGNORECASE)
    r = r.strip(' .-_')
    r_up = r.upper()

    moodys_map = {
        'AAA': 'AAA', 'AA1': 'AA+', 'AA2': 'AA', 'AA3': 'AA-',
        'A1': 'A+', 'A2': 'A', 'A3': 'A-', 'BAA1': 'BBB+', 'BAA2': 'BBB',
        'BAA3': 'BBB-', 'BA1': 'BB+', 'BA2': 'BB', 'BA3': 'BB-',
        'B1': 'B+', 'B2': 'B', 'B3': 'B-', 'CAA1': 'CCC+', 'CAA2': 'CCC',
        'CAA3': 'CCC-', 'CA': 'CC', 'C': 'C', 'D': 'D'
    }
    if r_up in moodys_map:
        return moodys_map[r_up]

    m = re.match(r'^(AAA|AA\+|AA-|AA|A\+|A-|A|BBB\+|BBB-|BBB|BB\+|BB-|BB|B\+|B-|B|CCC\+|CCC-|CCC|CC|C|D)\b', r_up)
    if m:
        return m.group(1)

    return r_up if r_up else None

SECURITIZADORA_TERMS = (
    'securitizadora', 'securitizacao', 'securitização', 'securitzadora',
    'virgo', 'opea', 'true sec', 'habitasec', 'fortesec', 'cibrasec',
    'bari sec', 'octante', 'brazilian securities', 'b.sec', 'ecoagro',
    'eco. sec', 'eco sec', 'riza sec', 'canalsec', 'planeta sec', 'ceres sec'
)

def is_securitizadora_name(name: str, setor: str = '') -> bool:
    s = f"{name or ''} {setor or ''}".lower()
    return any(t in s for t in SECURITIZADORA_TERMS)

def norm_company_key(val: str) -> str:
    if not val or pd.isna(val):
        return ""
    s = str(val).upper().strip()
    s = re.sub(r'\s*-\s*EM\s+(RECUPERA[CÇ][AÃ]O\s+JUDICIAL|LIQUIDA[CÇ][AÃ]O.*)$', '', s)
    s = re.sub(r'\bEM\s+RECUPERA[CÇ][AÃ]O\s+JUDICIAL\b', '', s)
    s = re.sub(r'[\.\,\-\/\(\)]', ' ', s)
    s = re.sub(r'\b(S\s+A|S\/A|SA|LTDA|CIA|COMPANHIA)\b', ' ', s)
    return " ".join(s.split()).lower()

def clean_cnpj14(val) -> str:
    if not val or pd.isna(val):
        return ""
    digits = re.sub(r'\D', '', str(val))
    if not digits:
        return ""
    digits = digits.zfill(14) if len(digits) >= 11 else digits
    return digits if len(digits) == 14 else ""

def get_emitters_map():
    emitters_file = "public/data/emitters_master.csv"
    if not os.path.exists(emitters_file):
        emitters_file = "/home/home/airflow/src/cp_site/data/emitters_master.csv"
    
    if not os.path.exists(emitters_file):
        return {}
    
    try:
        df_e = pd.read_csv(emitters_file, dtype={'cnpj': str, 'raiz_cnpj': str, 'cd_cvm': str})
        e_dict = {}
        for _, row in df_e.iterrows():
            cnpj_14 = clean_cnpj14(row.get('cnpj', ''))
            rs_raw = str(row.get('razao_social', '')).strip()
            nf_raw = str(row.get('nome_fantasia', '')).strip()
            rs = rs_raw.lower()
            nf = nf_raw.lower()
            setor_str = str(row.get('setor', '')).strip()
            tipo_emissor_str = str(row.get('tipo_emissor', '')).strip()
            cd_cvm_val = str(row.get('cd_cvm', '')).split('.')[0].strip() if pd.notna(row.get('cd_cvm')) else ''
            if cd_cvm_val.lower() in ('nan', 'none', '0'):
                cd_cvm_val = ''
            aliases_val = str(row.get('aliases', '')).strip() if pd.notna(row.get('aliases')) else ''
            item = {
                'cnpj': cnpj_14 or str(row.get('cnpj', '')).strip(),
                'cnpj_formatado': str(row.get('cnpj_formatado', '')).strip(),
                'raiz_cnpj': cnpj_14[:8] if cnpj_14 else '',
                'cd_cvm': cd_cvm_val,
                'aliases': aliases_val,
                'razao_social': rs_raw,
                'nome_fantasia': nf_raw if nf_raw and nf_raw.lower() not in ('nan', 'none', '') else rs_raw,
                'setor': setor_str,
                'tipo_emissor': tipo_emissor_str if tipo_emissor_str and tipo_emissor_str.lower() not in ('nan', 'none', '') else 'Emissor / Devedor',
                'categoria_cvm': str(row.get('categoria_cvm', '')).strip(),
                'situacao_cvm': str(row.get('situacao_cvm', '')).strip(),
                'site_ri': str(row.get('site_ri', '')).strip() if pd.notna(row.get('site_ri')) else None,
                'municipio': str(row.get('municipio', '')).strip() if pd.notna(row.get('municipio')) else None,
                'uf': str(row.get('uf', '')).strip() if pd.notna(row.get('uf')) else None,
                'descricao': str(row.get('descricao', '')).strip() if pd.notna(row.get('descricao')) else None
            }
            is_sec = is_securitizadora_name(rs_raw, setor_str) or tipo_emissor_str == 'Securitizadora'
            if cnpj_14:
                e_dict[f"cnpj:{cnpj_14}"] = item
                if not is_sec and f"cnpj8:{cnpj_14[:8]}" not in e_dict:
                    e_dict[f"cnpj8:{cnpj_14[:8]}"] = item
            if cd_cvm_val and not is_sec and f"cdcvm:{cd_cvm_val}" not in e_dict:
                e_dict[f"cdcvm:{cd_cvm_val}"] = item
            if rs and rs not in ('nan', 'none', ''):
                e_dict[rs] = item
                nk = norm_company_key(rs_raw)
                if nk:
                    e_dict[f"norm:{nk}"] = item
            if nf and nf not in ('nan', 'none', ''):
                e_dict[nf] = item
                nk_nf = norm_company_key(nf_raw)
                if nk_nf and f"norm:{nk_nf}" not in e_dict:
                    e_dict[f"norm:{nk_nf}"] = item
            if aliases_val and not is_sec:
                for al in aliases_val.split('|'):
                    al_s = al.strip()
                    if len(al_s) >= 3:
                        nk_al = norm_company_key(al_s)
                        if nk_al and f"norm:{nk_al}" not in e_dict:
                            e_dict[f"norm:{nk_al}"] = item
        return e_dict
    except Exception as err:
        print(f"Erro ao carregar mapa de emissores: {err}")
        return {}

def get_raiox_devedores_map():
    raiox_file = "public/data/devedores_resumo.json"
    if not os.path.exists(raiox_file):
        raiox_file = "/home/home/airflow/src/cp_site/data/devedores_resumo.json"
    if not os.path.exists(raiox_file):
        return {}
    try:
        with open(raiox_file, "r", encoding="utf-8") as f:
            data = json.load(f)
        devs = data.get("devedores", [])
        r_map = {}
        for d in devs:
            c14 = clean_cnpj14(d.get("cnpj", ""))
            if not c14:
                continue
            rs_raw = str(d.get("razao_social", "")).strip()
            nf_raw = str(d.get("nome_fantasia", "")).strip()
            setor_str = str(d.get("setor", "")).strip()
            is_sec = is_securitizadora_name(rs_raw, setor_str)
            r_map[f"cnpj:{c14}"] = {"cnpj": c14, "is_sec": is_sec, "razao_social": rs_raw}
            if not is_sec and f"cnpj8:{c14[:8]}" not in r_map:
                r_map[f"cnpj8:{c14[:8]}"] = {"cnpj": c14, "is_sec": False, "razao_social": rs_raw}
            if rs_raw:
                r_map[rs_raw.lower()] = {"cnpj": c14, "is_sec": is_sec, "razao_social": rs_raw}
                nk = norm_company_key(rs_raw)
                if nk:
                    r_map[f"norm:{nk}"] = {"cnpj": c14, "is_sec": is_sec, "razao_social": rs_raw}
            if nf_raw and nf_raw.lower() not in ('nan', 'none', ''):
                r_map[nf_raw.lower()] = {"cnpj": c14, "is_sec": is_sec, "razao_social": rs_raw}
                nk_nf = norm_company_key(nf_raw)
                if nk_nf and f"norm:{nk_nf}" not in r_map:
                    r_map[f"norm:{nk_nf}"] = {"cnpj": c14, "is_sec": is_sec, "razao_social": rs_raw}
        return r_map
    except Exception as err:
        print(f"Erro ao carregar mapa do Raio-X: {err}")
        return {}

def resolve_raiox_cnpj(issuer: str, cnpj_raw: str, tipo: str, emitter_info: dict = None) -> str:
    if not RAIOX_MAP:
        return None
    iss_clean = (issuer or '').strip()
    iss_low = iss_clean.lower()
    if not iss_clean or 'pulverizad' in iss_low or iss_low in ('nan', 'none', '-', 'emissor privado', 'não informado'):
        return None

    is_cricra = str(tipo or '').strip().upper() in ('CRI', 'CRA')
    iss_is_sec = is_securitizadora_name(iss_clean)

    # 1. Tenta pelo nome do devedor (especialmente prioritário para CRI/CRA onde cnpj_emissor pode ser da securitizadora)
    for k in (iss_low, f"norm:{norm_company_key(iss_clean)}"):
        cand = RAIOX_MAP.get(k)
        if cand and (not cand["is_sec"] or iss_is_sec):
            return cand["cnpj"]

    # 2. Tenta pelo CNPJ do ativo ou do emitter_info
    for c_cand in (clean_cnpj14(cnpj_raw), clean_cnpj14(emitter_info.get("cnpj") if emitter_info else "")):
        if not c_cand:
            continue
        m14 = RAIOX_MAP.get(f"cnpj:{c_cand}")
        if m14:
            if is_cricra and m14["is_sec"] and not iss_is_sec:
                continue
            return m14["cnpj"]
        m8 = RAIOX_MAP.get(f"cnpj8:{c_cand[:8]}")
        if m8:
            if is_cricra and m8["is_sec"] and not iss_is_sec:
                continue
            return m8["cnpj"]

    return None

def get_bundle_script():
    # 1. Busca dinamicamente a tag exata gerada no index.html do Vite
    for html_file in ("docs/index.html", "dist/index.html", "index.html"):
        if os.path.exists(html_file):
            try:
                with open(html_file, "r", encoding="utf-8") as f:
                    content = f.read()
                    m = re.search(r'<script\s+type="module"\s+crossorigin\s+src="(/assets/index-[^"]+\.js)"></script>', content)
                    if m:
                        return f'<script type="module" crossorigin src="{m.group(1)}"></script>'
            except Exception:
                pass

    # 2. Fallback: seleciona o index-*.js mais recente pela data de modificação (mtime)
    for d in ("docs/assets", "dist/assets", "public/assets"):
        if os.path.exists(d):
            js_files = [
                f for f in os.listdir(d)
                if f.startswith("index-") and f.endswith(".js")
            ]
            if js_files:
                js_files.sort(key=lambda x: os.path.getmtime(os.path.join(d, x)), reverse=True)
                return f'<script type="module" crossorigin src="/assets/{js_files[0]}"></script>'

    return '<script type="module" crossorigin src="/assets/index-fDOqf6MB.js"></script>'

BUNDLE_SCRIPT_TAG = get_bundle_script()

def get_assets():
    if os.path.exists(CSV_PATH):
        df = pd.read_csv(CSV_PATH, low_memory=False, dtype={'cnpj_emissor': str, 'cd_cvm': str})
        for col in ('cnpj_emissor', 'cd_cvm'):
            if col in df.columns:
                df[col] = df[col].fillna('').astype(str).str.replace(r'\.0+$', '', regex=True).replace({'nan': '', 'None': '', '<NA>': ''})
    elif os.path.exists(DB_PATH):
        conn = sqlite3.connect(DB_PATH)
        df = pd.read_sql_query("SELECT * FROM tb_cadastro_ativos", conn)
        conn.close()
    else:
        raise FileNotFoundError("Base de dados de ativos não encontrada.")
    return df

def get_prices_map():
    prices_file = "public/data/prices.csv"
    if not os.path.exists(prices_file):
        prices_file = "/home/home/airflow/src/cp_site/data/prices.csv"
    if not os.path.exists(prices_file):
        return {}
    try:
        df_p = pd.read_csv(prices_file)
        p_map = {}
        for ticker, group in df_p.groupby('ticker'):
            t_upper = str(ticker).strip().upper()
            all_records = group.to_dict(orient='records')
            recent = all_records[-5:] if len(all_records) > 5 else all_records
            p_map[t_upper] = {
                'total_trades': len(group),
                'recent': recent,
                'all': all_records
            }
        return p_map
    except Exception as err:
        print(f"Erro ao carregar mapa de preços: {err}")
        return {}

def get_payments_map():
    payments_file = "public/data/payment_schedules.csv"
    if not os.path.exists(payments_file):
        payments_file = "/home/home/airflow/src/cp_site/data/payment_schedules.csv"
    if not os.path.exists(payments_file):
        return {}
    try:
        df_pay = pd.read_csv(payments_file)
        pay_map = {}
        for ticker, group in df_pay.groupby('ticker'):
            t_upper = str(ticker).strip().upper()
            pay_map[t_upper] = {
                'total_events': len(group),
                'events': group.to_dict(orient='records')
            }
        return pay_map
    except Exception as err:
        print(f"Erro ao carregar mapa de pagamentos: {err}")
        return {}

def get_docs_map():
    docs_file = "public/data/cricra_documents.csv"
    if not os.path.exists(docs_file):
        docs_file = "/home/home/airflow/src/cp_site/data/cricra_documents.csv"
    if not os.path.exists(docs_file):
        return {}
    try:
        df_docs = pd.read_csv(docs_file, dtype=str).fillna('')
        docs_map = {}
        for ticker, group in df_docs.groupby('ticker'):
            t_upper = str(ticker).strip().upper()
            docs_map[t_upper] = group.to_dict(orient='records')
        if 'isin' in df_docs.columns:
            for isin, group in df_docs.groupby('isin'):
                i_upper = str(isin).strip().upper()
                if i_upper and i_upper not in ('NAN', 'NONE', '', '-') and i_upper not in docs_map:
                    docs_map[i_upper] = group.to_dict(orient='records')
        return docs_map
    except Exception as err:
        print(f"Erro ao carregar mapa de documentos: {err}")
        return {}

EMITTERS_MAP = None
RAIOX_MAP = None
PRICES_MAP = None
PAYMENTS_MAP = None
DOCS_MAP = None
EMITTER_ASSETS_MAP = None
SECTOR_ASSETS_MAP = None
HUBS_REGISTRY = None
B3_SUMMARY_STATS = None

def init_maps(df=None):
    global EMITTERS_MAP, RAIOX_MAP, PRICES_MAP, PAYMENTS_MAP, DOCS_MAP, EMITTER_ASSETS_MAP, SECTOR_ASSETS_MAP, HUBS_REGISTRY, B3_SUMMARY_STATS
    if EMITTERS_MAP is None:
        print("📊 Carregando bases analíticas em memória...")
        EMITTERS_MAP = get_emitters_map()
        RAIOX_MAP = get_raiox_devedores_map()
        PRICES_MAP = get_prices_map()
        PAYMENTS_MAP = get_payments_map()
        DOCS_MAP = get_docs_map()
        B3_SUMMARY_STATS = load_b3_summary_stats()
        
        if df is None:
            df = get_assets()

        print("🏛️ Construindo registro de hubs (setores & emissores ativos)...")
        HUBS_REGISTRY, hubs_manifest = build_seo_hubs_registry(
            df=df,
            emitters_map=EMITTERS_MAP,
            raiox_map=RAIOX_MAP,
            resolve_raiox_fn=resolve_raiox_cnpj,
            norm_company_key_fn=norm_company_key,
            clean_cnpj14_fn=clean_cnpj14,
            is_securitizadora_fn=is_securitizadora_name,
            normalize_rating_fn=normalize_rating,
            is_valid_ticker_fn=is_valid_ticker,
            b3_stats=B3_SUMMARY_STATS,
            max_issuers=1500,
        )
        write_hub_manifest(hubs_manifest)
        
        print("🔗 Construindo índices de interlinking apenas com ativos VIGENTES ordenados por liquidez...")
        EMITTER_ASSETS_MAP = {}
        SECTOR_ASSETS_MAP = {}
        for _, r in df.iterrows():
            if str(r.get('status_ativo', '')).strip() != 'Ativo':
                continue
            t = str(r.get('ticker', '')).strip()
            if not is_valid_ticker(t):
                continue
            iss = str(r.get('issuer', '')).strip()
            iss_key = iss.lower()
            cnpj = str(r.get('cnpj_emissor', '')).strip()
            setor = str(r.get('setor', '')).strip()
            tipo = str(r.get('tipo', 'Título')).strip()
            venc = str(r.get('vencimento', '')).strip()

            b3_info = B3_SUMMARY_STATS.get(t.upper(), {})
            vol_b3 = max(safe_float(r.get('volume_negociado_b3'), 0.0), b3_info.get('vol', 0.0))
            has_anb = 1 if (pd.notna(r.get('taxa_indicativa_anbima')) and str(r.get('taxa_indicativa_anbima')).strip() not in ('', 'nan', 'None')) else 0
            vol_em = safe_float(r.get('volume') or r.get('volume_emissao'), 0.0)
            score = (1 if vol_b3 > 0 else 0, vol_b3, has_anb, vol_em)

            item = {
                'ticker': t,
                'tipo': tipo,
                'issuer': iss,
                'vencimento': venc if venc and venc.lower() not in ('nan', 'none') else '-',
                '_score': score,
            }
            if iss_key and iss_key not in ('nan', 'none', ''):
                EMITTER_ASSETS_MAP.setdefault(iss_key, []).append(item)
            if cnpj and cnpj not in ('nan', 'none', '', '-'):
                EMITTER_ASSETS_MAP.setdefault(cnpj, []).append(item)
            if setor and setor not in ('nan', 'none', '', '-'):
                SECTOR_ASSETS_MAP.setdefault(setor, []).append(item)

        for k in EMITTER_ASSETS_MAP:
            EMITTER_ASSETS_MAP[k].sort(key=lambda x: x['_score'], reverse=True)
        for k in SECTOR_ASSETS_MAP:
            SECTOR_ASSETS_MAP[k].sort(key=lambda x: x['_score'], reverse=True)
                
        print("✅ Bases analíticas e índices de interlinking carregados!")

def generate_asset_html(row):
    if EMITTERS_MAP is None:
        init_maps()
    ticker = str(row.get('ticker', '')).strip()
    if not is_valid_ticker(ticker):
        return None


    tipo = str(row.get('tipo', 'Título')).strip()
    if tipo.lower() in ('nan', 'none', ''):
        tipo = 'Título de Renda Fixa'

    issuer = str(row.get('issuer', '')).strip()
    if issuer.lower() in ('nan', 'none', ''):
        issuer = 'Emissor Privado'

    isin = str(row.get('isin', '')).strip()
    if isin.lower() in ('nan', 'none', ''):
        isin = '-'

    indexador = str(row.get('indexador', '')).strip()
    if indexador.lower() in ('nan', 'none', ''):
        indexador = '-'

    def format_taxa_py(val, idx):
        if val is None or pd.isna(val):
            return None
        s = str(val).strip()
        if s.lower() in ('nan', 'none', '', '-'):
            return None
        try:
            num = float(s.replace('%', '').replace(',', '.').strip())
        except:
            return s
        idx_up = str(idx or '').upper().strip()
        if 'IPCA' in idx_up or 'IGP' in idx_up:
            return f"{idx} + {num:.2f}% a.a."
        if 'DI%' in idx_up or '%CDI' in idx_up or idx_up == '%DI' or '% DI' in idx_up:
            return f"{num:.2f}% do CDI"
        if 'DI+' in idx_up or 'CDI+' in idx_up:
            return f"CDI + {num:.2f}% a.a."
        if 'PRE' in idx_up or 'PRÉ' in idx_up:
            return f"{num:.2f}% a.a. Pré"
        if idx and idx != '-':
            if num > 25 and ('DI' in idx_up or 'CDI' in idx_up):
                return f"{num:.2f}% do CDI"
            return f"{idx} + {num:.2f}%".strip()
        return f"{num:.2f}% a.a."

    def format_pu_py(val, is_par=False):
        if val is None or pd.isna(val):
            return "R$ 1.000,00" if is_par else "-"
        s = str(val).strip()
        if s.lower() in ('nan', 'none', '', '-'):
            return "R$ 1.000,00" if is_par else "-"
        try:
            p = float(s.replace(',', '.').strip())
            if p <= 0:
                return "R$ 1.000,00" if is_par else "-"
            return f"R$ {p:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.')
        except:
            return s

    t_mercado_raw = row.get('taxa_mercado') or row.get('taxa_negocio_b3') or row.get('taxa_indicativa_anbima')
    if not t_mercado_raw and row.get('taxa_ativo') and row.get('taxa_ativo') != row.get('taxa_emissao'):
        t_mercado_raw = row.get('taxa_ativo')
    taxa_mercado = format_taxa_py(t_mercado_raw, indexador) or "Sem cotação"

    t_emissao_raw = row.get('taxa_emissao') or (row.get('taxa_ativo') if not t_mercado_raw else None)
    taxa_emissao = format_taxa_py(t_emissao_raw, indexador) or (indexador if indexador != '-' else "-")

    pu_mercado = format_pu_py(row.get('pu_mercado'), is_par=False)
    pu_emissao = format_pu_py(row.get('pu_emissao') or row.get('pu'), is_par=True)

    rating = str(row.get('rating', '')).strip()
    if rating.lower() in ('nan', 'none', ''):
        rating = '-'

    rating_norm = normalize_rating(rating) or rating
    if rating_norm == '-':
        rating_norm = 'Sem Rating'

    agencia = str(row.get('agencia', '')).strip()
    if agencia.lower() in ('nan', 'none', ''):
        agencia = '-'

    vencimento = str(row.get('vencimento', '')).strip()
    if vencimento.lower() in ('nan', 'none', ''):
        vencimento = '-'

    duration = str(row.get('duration', '')).strip()
    if duration.lower() in ('nan', 'none', ''):
        duration = '-'
    else:
        try:
            duration = f"{float(duration):.2f} anos"
        except:
            pass

    spread = str(row.get('spread', '')).strip()
    if spread.lower() in ('nan', 'none', ''):
        spread = '-'
    else:
        try:
            spread = f"{float(spread)*100:.2f}%"
        except:
            pass

    emissao = str(row.get('emissao', '')).strip()
    if emissao.lower() in ('nan', 'none', ''):
        emissao = '-'
    elif emissao.endswith('.0'):
        emissao = emissao[:-2]

    serie = str(row.get('serie', '')).strip()
    if serie.lower() in ('nan', 'none', ''):
        serie = '-'
    elif serie.endswith('.0'):
        serie = serie[:-2]

    prazo_anos_display = "-"
    if vencimento != '-' and '-' in vencimento:
        try:
            v_dt = datetime.strptime(vencimento[:10], '%Y-%m-%d')
            diff_days = (v_dt - datetime.now()).days
            if diff_days <= 0:
                prazo_anos_display = "Vencido"
            else:
                prazo_anos_display = f"{diff_days / 365.25:.1f} anos ({diff_days} dias corridos)".replace('.', ',')
        except:
            pass

    vol_val = row.get('volume') or row.get('volume_emissao')
    volume_display = "-"
    if vol_val is not None and not pd.isna(vol_val):
        try:
            v_num = float(str(vol_val).replace(',', '.').strip())
            if v_num >= 1e9:
                volume_display = f"R$ {v_num/1e9:.2f} Bi".replace('.', ',')
            elif v_num > 0:
                volume_display = f"R$ {v_num/1e6:.2f} MM".replace('.', ',')
        except:
            volume_display = str(vol_val)

    dt_emissao = str(row.get('data_emissao', '')).strip()
    data_emissao_br = "-"
    if dt_emissao and dt_emissao.lower() not in ('nan', 'none', ''):
        if '-' in dt_emissao and len(dt_emissao.split('-')) == 3:
            p = dt_emissao.split('-')
            data_emissao_br = f"{p[2]}/{p[1]}/{p[0]}"
        else:
            data_emissao_br = dt_emissao

    ntnb_ref = str(row.get('ntnb_referencia', '')).strip()
    taxa_ntnb_val = row.get('taxa_ntnb')
    if ntnb_ref.lower() in ('nan', 'none', ''):
        ntnb_ref_display = "-"
    else:
        if '-' in ntnb_ref and len(ntnb_ref.split('-')) == 3:
            p = ntnb_ref.split('-')
            ntnb_ref_display = f"{p[2]}/{p[1]}/{p[0]}"
        else:
            ntnb_ref_display = ntnb_ref
        if taxa_ntnb_val is not None and not pd.isna(taxa_ntnb_val):
            try:
                ntnb_ref_display += f" ({float(taxa_ntnb_val):.2f}%)"
            except:
                pass

    setor = str(row.get('setor', '')).strip()
    if not setor or setor.lower() in ('nan', 'none', ''):
        setor = 'Sem Setor Definido'

    agente_fiduciario = str(row.get('agente_fiduciario', '')).strip()
    if not agente_fiduciario or agente_fiduciario.lower() in ('nan', 'none', ''):
        agente_fiduciario = '-'

    coordenador_lider = str(row.get('coordenador_lider', '')).strip()
    if not coordenador_lider or coordenador_lider.lower() in ('nan', 'none', ''):
        coordenador_lider = '-'

    tipo_up = tipo.upper()
    incentivada_val = str(row.get('incentivada', '')).strip().lower()
    if tipo_up in ('CRI', 'CRA'):
        regime_fiduciario = 'Patrimônio Separado (Sim)'
    elif incentivada_val in ('sim', 'true', '1'):
        regime_fiduciario = 'Incentivada (Lei 12.431)'
    else:
        regime_fiduciario = 'Padrão'

    idx_upper = str(indexador or '').upper()
    is_ipca = ('IPCA' in idx_upper)

    if spread and spread != '-':
        if is_ipca:
            spread_badge = f"{spread} vs NTN-B" if spread.startswith(("-", "+")) else f"+{spread} vs NTN-B"
        elif 'DI' in idx_upper:
            spread_badge = f"{spread} sobre DI"
        else:
            spread_badge = f"Spread {spread}"
    else:
        spread_badge = "Preço Fechamento"

    publico_alvo_val = str(row.get('publico_alvo') or '').strip()
    publico_alvo = publico_alvo_val if publico_alvo_val and publico_alvo_val.lower() not in ('nan', 'none', '') else 'Não Informado'

    periodicidade_cupom_val = str(row.get('periodicidade_cupom') or '').strip()
    periodicidade_cupom = periodicidade_cupom_val if periodicidade_cupom_val and periodicidade_cupom_val.lower() not in ('nan', 'none', '') else 'Não Informado'

    dt_prox_cupom = str(row.get('data_proximo_cupom') or '').strip()[:10]
    periodicidade_lower = str(periodicidade_cupom or '').lower()
    if dt_prox_cupom and '-' in dt_prox_cupom and len(dt_prox_cupom.split('-')) == 3:
        p = dt_prox_cupom.split('-')
        dt_prox_cupom_display = f"{p[2]}/{p[1]}/{p[0]}"
    elif 'bullet' in periodicidade_lower or 'vencimento' in periodicidade_lower:
        v_br = vencimento
        if '-' in vencimento and len(vencimento.split('-')) == 3:
            vp = vencimento.split('-')
            v_br = f"{vp[2]}/{vp[1]}/{vp[0]}"
        dt_prox_cupom_display = f"No Vencimento ({v_br})" if v_br != '-' else 'No Vencimento'
    else:
        dt_prox_cupom_display = '-'

    def safe_fmt_pu(v):
        if pd.isna(v) or v is None: return "-"
        s = str(v).replace(',', '.').strip()
        try:
            flt = float(s)
            return f"R$ {flt:,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.') if flt > 0 else "-"
        except:
            return "-"

    vna_display = safe_fmt_pu(row.get('vna'))
    pu_par_display = safe_fmt_pu(row.get('pu_par'))

    # Procurar emissor cadastrado (CNPJ 14 dígitos -> nome exato -> nome normalizado, sem substring frouxa)
    issuer_key = issuer.strip().lower()
    cnpj_raw_asset = str(row.get('cnpj_emissor') or '').strip()
    cnpj_14_asset = clean_cnpj14(cnpj_raw_asset)
    is_cricra_asset = tipo.upper() in ('CRI', 'CRA')
    issuer_is_sec = is_securitizadora_name(issuer)

    emitter_info = None
    # 1. Para CRI/CRA cujo issuer é o devedor (não securitizadora), prioriza nome do devedor para não puxar a securitizadora pelo CNPJ de emissão
    if is_cricra_asset and not issuer_is_sec:
        emitter_info = EMITTERS_MAP.get(issuer_key) or EMITTERS_MAP.get(f"norm:{norm_company_key(issuer)}")
        if emitter_info and is_securitizadora_name(emitter_info.get('razao_social', ''), emitter_info.get('setor', '')):
            emitter_info = None

    # 2. Busca por CNPJ de 14 dígitos
    if not emitter_info and cnpj_14_asset:
        cand_cnpj = EMITTERS_MAP.get(f"cnpj:{cnpj_14_asset}")
        if cand_cnpj:
            cand_is_sec = is_securitizadora_name(cand_cnpj.get('razao_social', ''), cand_cnpj.get('setor', ''))
            if not (is_cricra_asset and cand_is_sec and not issuer_is_sec):
                emitter_info = cand_cnpj

    # 3. Busca por nome exato ou normalizado
    if not emitter_info and issuer_key and issuer_key not in ('nan', 'none', '-', 'emissor privado') and 'pulverizad' not in issuer_key:
        emitter_info = EMITTERS_MAP.get(issuer_key) or EMITTERS_MAP.get(f"norm:{norm_company_key(issuer)}")

    # 4. Busca por raiz de CNPJ (8 dígitos) para filiais do mesmo grupo econômico (exceto securitizadoras)
    if not emitter_info and cnpj_14_asset:
        cand_c8 = EMITTERS_MAP.get(f"cnpj8:{cnpj_14_asset[:8]}")
        if cand_c8 and not (is_cricra_asset and not issuer_is_sec and is_securitizadora_name(cand_c8.get('razao_social', ''))):
            emitter_info = cand_c8

    # 5. Busca por cd_cvm propagado no cadastro de ativos
    cd_cvm_asset = str(row.get('cd_cvm') or '').split('.')[0].strip()
    if not emitter_info and cd_cvm_asset and cd_cvm_asset.lower() not in ('nan', 'none', '0', ''):
        emitter_info = EMITTERS_MAP.get(f"cdcvm:{cd_cvm_asset}")

    raiox_cnpj = resolve_raiox_cnpj(issuer, cnpj_raw_asset, tipo, emitter_info)

    page_url = f"{BASE_URL}/asset/{ticker.lower()}/"
    
    # Prefix para evitar repetição como "CRA CRA02300JG5"
    tipo_prefix = "" if ticker.upper().startswith(tipo.upper()) else f"{tipo} "
    
    # Nome oficial do emissor/devedor consistente com o topo da página
    issuer_display = emitter_info.get('razao_social') if emitter_info and emitter_info.get('razao_social') else issuer
    if len(issuer_display) > 28:
        issuer_display = issuer_display[:26].strip() + "…"

    # Ano ou data de vencimento
    vcto_display = ""
    if vencimento and vencimento != '-':
        if len(vencimento) >= 4 and vencimento[:4].isdigit():
            vcto_display = f"Vcto {vencimento[:4]}"
        else:
            vcto_display = f"Vcto {vencimento}"

    # Destaque de métricas estruturais (em vez de taxa diária volátil)
    features = []
    if indexador and indexador != '-':
        features.append(indexador)
    if vcto_display:
        features.append(vcto_display)
    
    if rating_norm and rating_norm != 'Sem Rating':
        features.append(f"Rating {rating_norm}")
    elif spread and spread != '-' and is_ipca:
        features.append("Spread NTN-B")
    elif taxa_mercado and taxa_mercado != 'Sem cotação':
        features.append("Mercado Secundário")
    else:
        features.append("Histórico B3")

    features_str = ", ".join(features)
    title = f"{tipo_prefix}{ticker} ({issuer_display}) — {features_str} | FIXDATA"
    
    cnpj_desc = f" (CNPJ: {emitter_info['cnpj_formatado']})" if emitter_info and emitter_info.get('cnpj_formatado') else ""
    
    vcto_br = vencimento
    if '-' in vencimento and len(vencimento.split('-')) == 3:
        p = vencimento.split('-')
        vcto_br = f"{p[2]}/{p[1]}/{p[0]}"

    rating_phrase = f", rating {rating_norm}" if (rating_norm and rating_norm != 'Sem Rating') else ""
    spread_phrase = f", spread de {spread}" if (spread and spread != '-') else ""
    duration_phrase = f", duration de {duration}" if (duration and duration != '-') else ""

    if ticker.upper().startswith(tipo.upper()):
        asset_label = f"{ticker} ({tipo} emitido por {issuer}{cnpj_desc})"
    elif tipo.lower().startswith('deb'):
        asset_label = f"da debênture {ticker} emitida por {issuer}{cnpj_desc}"
    else:
        asset_label = f"do {tipo} {ticker} emitido por {issuer}{cnpj_desc}"

    lead_article = "" if asset_label.startswith(("da ", "do ")) else "do "
    description = (
        f"Consulte dados de mercado {lead_article}{asset_label}. "
        f"Indexador {indexador}, vencimento em {vcto_br}{rating_phrase}{spread_phrase}{duration_phrase}. "
        f"Acompanhe histórico de negociações ANBIMA, gráficos e fluxo de pagamentos no FIXDATA."
    )

    b3_info = (B3_SUMMARY_STATS or {}).get(ticker.upper()) or {}
    b3_last_dt = str(b3_info.get('last_dt') or '').strip()[:10]
    mod_candidates = [
        d for d in (
            b3_last_dt,
            str(row.get('data_ultimo_negocio') or '').strip()[:10],
            str(row.get('data_anbima') or '').strip()[:10],
            str(row.get('data_emissao') or '').strip()[:10],
        )
        if re.match(r"^\d{4}-\d{2}-\d{2}$", d)
    ]
    asset_lastmod_iso = max(mod_candidates) if mod_candidates else datetime.now().strftime('%Y-%m-%d')
    lastmod_br = f"{asset_lastmod_iso[8:10]}/{asset_lastmod_iso[5:7]}/{asset_lastmod_iso[:4]}"

    # ─── RESUMO EXECUTIVO PARA IA & ANALISTAS (GEO / LLMs) ─────────
    taxa_emissao_str = f"com taxa de emissão de {taxa_emissao}" if taxa_emissao and taxa_emissao != '-' else f"indexado ao {indexador}"
    status_raw = str(row.get('status_ativo', '') or row.get('status', '')).strip()
    status_str = f"encontra-se {status_raw.lower()}" if status_raw and status_raw.lower() not in ('nan', 'none', '') else "está ativo"
    incentivada_str = "incentivado (isenção fiscal Lei 12.431/11)" if str(row.get('incentivada', '')).strip().lower() in ('sim', 'true', '1') else "comum"
    volume_emissao_val = safe_fmt_pu(row.get('volume_emissao') or row.get('volume'))
    vol_str = f", com volume emitido de {volume_emissao_val}" if volume_emissao_val != '-' else ""
    if spread and spread != '-':
        if is_ipca:
            spread_str = f" e spread indicativo de {spread} sobre a NTN-B soberana"
        elif 'DI' in idx_upper:
            spread_str = f" com prêmio de {spread} sobre o CDI"
        else:
            spread_str = ""
    else:
        spread_str = ""
    duration_str = f" (duration modificada de {duration})" if duration and duration != '-' else ""
    rating_str = f", avaliado com rating {rating_norm} em escala nacional" if rating_norm and rating_norm != 'Sem Rating' else ""
    taxa_mkt_phrase = f"registra taxa indicativa de {taxa_mercado} e PU de {pu_mercado}" if taxa_mercado and taxa_mercado != 'Sem cotação' else "não possui cotação indicativa recente no secundário"

    ai_executive_summary = (
        f"Em {lastmod_br}, o título {tipo_prefix}{ticker} emitido por {issuer}{cnpj_desc} ({incentivada_str}) "
        f"{taxa_mkt_phrase} (emissão {taxa_emissao_str}), com vencimento em {vcto_br}. O ativo {status_str}{rating_str}{duration_str}{spread_str}{vol_str}. "
        f"Dados consolidados de ANBIMA, B3 e CVM no FIXDATA."
    )

    provider_data = {
        "@type": "Organization",
        "name": issuer
    }
    if emitter_info:
        if emitter_info.get('cnpj_formatado'):
            provider_data["taxID"] = emitter_info['cnpj_formatado']
        if emitter_info.get('site_ri'):
            provider_data["url"] = emitter_info['site_ri']

    is_active_asset = str(row.get('status_ativo', '')).strip() == 'Ativo'
    robots_content = "index, follow" if is_active_asset else "noindex, follow"

    cat_hub_path = "/debentures/" if "deb" in tipo.lower() else ("/cri/" if tipo.upper() == "CRI" else ("/cra/" if tipo.upper() == "CRA" else "/"))
    cat_hub_url = f"{BASE_URL}{cat_hub_path}"

    resolved_issuer_slug = None
    resolved_sector_slug = None
    if HUBS_REGISTRY:
        resolved_sector_slug = HUBS_REGISTRY["sector_slugs"].get(setor)
        cand_name = (emitter_info.get("razao_social") if emitter_info and emitter_info.get("razao_social") else issuer).strip()
        resolved_issuer_slug = (
            HUBS_REGISTRY["issuer_slug_by_raw"].get(issuer_key)
            or HUBS_REGISTRY["issuer_slug_by_canon"].get(norm_company_key(cand_name))
            or HUBS_REGISTRY["issuer_slug_by_canon"].get(norm_company_key(issuer))
            or (HUBS_REGISTRY["issuer_slug_by_cnpj"].get(cnpj_14_asset) if not is_cricra_asset else None)
        )

    if resolved_issuer_slug:
        if provider_data.get("url"):
            provider_data["sameAs"] = provider_data["url"]
        provider_data["url"] = f"{BASE_URL}/emissor/{resolved_issuer_slug}/"

    is_incent_bool = str(row.get('incentivada', '')).strip().lower() in ('sim', 'true', '1')
    additional_props = []
    if indexador and indexador != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Indexador", "value": indexador})
    if taxa_mercado and taxa_mercado != 'Sem cotação':
        additional_props.append({"@type": "PropertyValue", "name": "Taxa Secundário", "value": taxa_mercado})
    if taxa_emissao and taxa_emissao != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Taxa de Emissão", "value": taxa_emissao})
    if pu_mercado and pu_mercado != '-':
        additional_props.append({"@type": "PropertyValue", "name": "PU Mercado", "value": pu_mercado})
    if spread and spread != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Spread", "value": spread})
    if duration and duration != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Duration", "value": duration})
    if rating_norm and rating_norm != 'Sem Rating' and rating_norm != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Rating Nacional", "value": rating_norm})
    if vcto_br and vcto_br != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Vencimento", "value": vcto_br})
    if setor and setor != '-':
        additional_props.append({"@type": "PropertyValue", "name": "Setor ANBIMA", "value": setor})
    additional_props.append({"@type": "PropertyValue", "name": "Lei 12.431/11 (Isento PF)", "value": "Sim" if is_incent_bool else "Não"})

    b3_last_br = f"{b3_last_dt[8:10]}/{b3_last_dt[5:7]}/{b3_last_dt[:4]}" if re.match(r"^\d{4}-\d{2}-\d{2}$", b3_last_dt) else ""
    b3_vol_val = b3_info.get('vol') or 0.0
    b3_qtd_val = b3_info.get('qtd') or 0
    b3_faq_extra = (
        f" Na B3, o papel acumula {b3_qtd_val} negócios registrados (último pregão em {b3_last_br})."
        if b3_last_br and b3_qtd_val > 0 else ""
    )

    if tipo.upper() in ('CRI', 'CRA'):
        ir_faq_ans = f"Sim. Por se tratar de um {tipo.upper()}, os rendimentos distribuídos a investidores Pessoa Física são isentos de Imposto de Renda conforme a legislação vigente."
    elif is_incent_bool:
        ir_faq_ans = f"Sim. A debênture {ticker} é incentivada pela Lei 12.431/11, contando com isenção de Imposto de Renda para Pessoa Física."
    else:
        ir_faq_ans = f"Não. O título {tipo_prefix}{ticker} segue a tabela regressiva de Imposto de Renda da renda fixa (de 22,5% até 15,0% conforme o prazo)."

    faq_items = [
        (
            f"Qual a taxa indicativa e o PU atual de {tipo_prefix}{ticker}?",
            f"Em {lastmod_br}, {tipo_prefix}{ticker} ({issuer}) {taxa_mkt_phrase}. A taxa de emissão na escritura é {taxa_emissao} (PU de emissão {pu_emissao}).{b3_faq_extra}"
        ),
        (
            f"Quando vence e qual a duration de {tipo_prefix}{ticker}?",
            f"O vencimento contratual de {tipo_prefix}{ticker} ocorre em {vcto_br} (prazo restante: {prazo_anos_display}), com duration de {duration} (DU/252) e periodicidade de cupons '{periodicidade_cupom}' (próximo evento: {dt_prox_cupom_display})."
        ),
        (
            f"{tipo_prefix}{ticker} é isento de Imposto de Renda para Pessoa Física?",
            ir_faq_ans
        ),
        (
            f"Qual o emissor, rating e volume emitido de {tipo_prefix}{ticker}?",
            f"O título foi emitido por {issuer}{cnpj_desc}, setor '{setor}', com volume total emitido de {volume_display} e rating de crédito {rating_norm} ({agencia})."
        ),
    ]

    schema_json = json.dumps({
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebSite",
                "name": "FIXDATA",
                "alternateName": ["FixData", "Meu Crédito Privado"],
                "url": f"{BASE_URL}/"
            },
            {
                "@type": "WebPage",
                "url": page_url,
                "name": title,
                "dateModified": asset_lastmod_iso,
                "inLanguage": "pt-BR"
            },
            {
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {
                        "@type": "ListItem",
                        "position": 1,
                        "name": "FIXDATA",
                        "item": f"{BASE_URL}/"
                    },
                    {
                        "@type": "ListItem",
                        "position": 2,
                        "name": f"{tipo}s",
                        "item": cat_hub_url
                    },
                    {
                        "@type": "ListItem",
                        "position": 3,
                        "name": ticker,
                        "item": page_url
                    }
                ]
            },
            {
                "@type": "FinancialProduct",
                "name": f"{tipo_prefix}{ticker} ({issuer_display})",
                "identifier": ticker,
                "isin": isin,
                "description": description,
                "abstract": ai_executive_summary,
                "dateModified": asset_lastmod_iso,
                "additionalProperty": additional_props,
                "url": page_url,
                "category": tipo,
                "provider": provider_data
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": q,
                        "acceptedAnswer": {"@type": "Answer", "text": a}
                    }
                    for q, a in faq_items
                ]
            }
        ]
    }, ensure_ascii=False)

    # ─── PAYLOAD ESTRUTURADO PARA HYDRATION INSTANTÂNEO & ROTA SPA ────
    asset_dict = {}
    for k, v in row.items():
        if pd.isna(v) or v is None:
            asset_dict[k] = None
        elif isinstance(v, (int, float, str, bool)):
            asset_dict[k] = v
        else:
            asset_dict[k] = str(v)

    price_info = PRICES_MAP.get(ticker.upper()) or {}
    asset_prices = price_info.get('all', [])
    if not asset_prices and isin and isin != '-':
        asset_prices = (PRICES_MAP.get(isin.upper()) or {}).get('all', [])

    is_resgatado_asset = str(row.get('flag_resgatado', '')).strip() in ('1', '1.0') or status_raw == 'Resgatado'
    is_inadimplente_asset = status_raw == 'Inadimplente'
    data_resgate_raw = str(row.get('data_resgate', '') or '').strip()
    if data_resgate_raw.lower() in ('nan', 'none', 'null', '-', ''):
        data_resgate_raw = ''
    fonte_resgate_raw = str(row.get('fonte_resgate', '') or '').strip()
    if fonte_resgate_raw.lower() in ('nan', 'none', 'null', '-', ''):
        fonte_resgate_raw = ''

    payment_info = PAYMENTS_MAP.get(ticker.upper()) or {}
    asset_payments = payment_info.get('events', [])
    if not asset_payments and isin and isin != '-':
        asset_payments = (PAYMENTS_MAP.get(isin.upper()) or {}).get('events', [])
    if (is_resgatado_asset or is_inadimplente_asset) and asset_payments:
        today_iso_ssr = datetime.now().strftime('%Y-%m-%d')
        asset_payments = [
            ev for ev in asset_payments
            if not (str(ev.get('status', '')) == 'Previsto' and str(ev.get('data_evento', '')) >= today_iso_ssr)
        ]

    asset_docs = DOCS_MAP.get(ticker.upper(), [])
    if not asset_docs and isin and isin != '-':
        asset_docs = DOCS_MAP.get(isin.upper(), [])

    # Bloco de Títulos Relacionados (Internal Linking & Crawl Graph - Somente Ativos Vigentes)
    related_same_issuer = []
    iss_key = issuer.lower().strip()
    cnpj = str(row.get('cnpj_emissor', '')).strip()
    seen_rel = {ticker.upper()}

    candidates_issuer = []
    if EMITTER_ASSETS_MAP:
        if iss_key in EMITTER_ASSETS_MAP:
            candidates_issuer.extend(EMITTER_ASSETS_MAP[iss_key])
        if cnpj and cnpj in EMITTER_ASSETS_MAP:
            candidates_issuer.extend(EMITTER_ASSETS_MAP[cnpj])

    for item in candidates_issuer:
        tk = item['ticker'].upper()
        if tk not in seen_rel:
            seen_rel.add(tk)
            related_same_issuer.append({k: v for k, v in item.items() if k != '_score'})
            if len(related_same_issuer) >= 4:
                break

    related_same_sector = []
    if SECTOR_ASSETS_MAP and setor and setor in SECTOR_ASSETS_MAP:
        for item in SECTOR_ASSETS_MAP[setor]:
            tk = item['ticker'].upper()
            if tk not in seen_rel:
                seen_rel.add(tk)
                related_same_sector.append({k: v for k, v in item.items() if k != '_score'})
                if len(related_same_sector) >= 4:
                    break

    payload = {
        "asset": asset_dict,
        "prices": asset_prices,
        "emitter": emitter_info,
        "raiox_cnpj": raiox_cnpj,
        "paymentEvents": asset_payments,
        "documents": asset_docs,
        "aiSummary": ai_executive_summary,
        "relatedIssuer": related_same_issuer,
        "relatedSector": related_same_sector,
        "issuerSlug": resolved_issuer_slug,
        "sectorSlug": resolved_sector_slug,
    }

    payload = sanitize_json_nan(payload)
    payload_json = json.dumps(payload, ensure_ascii=False, default=str, allow_nan=False)
    payload_json_safe = payload_json.replace("</script>", "<\\/script>")

    emitter_section_html = ""
    effective_emitter = emitter_info
    if not effective_emitter and issuer and issuer.lower() not in ('nan', 'none', '-', '', 'emissor privado') and 'pulverizad' not in issuer.lower() and not is_securitizadora_name(issuer):
        cnpj_fmt_fb = (
            f"{cnpj_14_asset[0:2]}.{cnpj_14_asset[2:5]}.{cnpj_14_asset[5:8]}/{cnpj_14_asset[8:12]}-{cnpj_14_asset[12:14]}"
            if len(cnpj_14_asset) == 14 else "-"
        )
        effective_emitter = {
            "razao_social": issuer,
            "nome_fantasia": issuer,
            "cnpj_formatado": cnpj_fmt_fb,
            "cd_cvm": cd_cvm_asset if cd_cvm_asset and cd_cvm_asset.lower() not in ('nan', 'none', '0') else "",
            "setor": setor if setor and setor != '-' else "Crédito Privado",
            "situacao_cvm": "Empresa Fechada / Lastro" if is_cricra_asset else "Emissor Privado",
            "site_ri": None,
            "municipio": None,
            "uf": None,
            "descricao": f"{issuer} é o devedor/emissor vinculado à série {ticker}.",
        }
    if effective_emitter:
        ri_button = f'<a href="{effective_emitter["site_ri"]}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-lg border border-blue-200">Portal de RI &rarr;</a>' if effective_emitter.get("site_ri") else ""
        issuer_hub_button = f'<a href="/emissor/{resolved_issuer_slug}/" class="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-bold rounded-lg border border-slate-200">Todos os títulos do emissor &rarr;</a>' if resolved_issuer_slug else ""
        grupo_nome_row = str(row.get("grupo_economico") or "").strip()
        grupo_slug_row = str(row.get("grupo_slug") or "").strip()
        grupo_button = (
            f'<a href="/grupo/{esc(grupo_slug_row)}/" class="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-50 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-xs font-bold rounded-lg border border-slate-200">Grupo: {esc(grupo_nome_row)} &rarr;</a>'
            if grupo_slug_row and grupo_nome_row and grupo_nome_row.upper() not in ("PULVERIZADO", "NAN", "NONE")
            else ""
        )
        raiox_button = f'<a href="/raiox-devedor/?cnpj={raiox_cnpj}" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold rounded-lg transition shadow-xs">Ir para análise do devedor &rarr;</a>' if raiox_cnpj else ""
        primary_emitter_title = effective_emitter.get("razao_social") or issuer
        fantasia_sub = f'<p class="text-xs text-slate-500 font-medium">{esc(effective_emitter["nome_fantasia"])}</p>' if effective_emitter.get("nome_fantasia") and effective_emitter.get("nome_fantasia") != primary_emitter_title else ""
        desc_box = f'<p class="text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-100 mt-3">{esc(effective_emitter["descricao"])}</p>' if effective_emitter.get("descricao") else ""
        sede = f'{effective_emitter.get("municipio") or ""} / {effective_emitter.get("uf") or ""}'.strip(' /') or 'Brasil'
        cd_cvm_badge = f' • CVM {esc(effective_emitter["cd_cvm"])}' if effective_emitter.get("cd_cvm") else ""
        emitter_section_html = f"""
        <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <span class="text-xs font-bold text-blue-600 uppercase tracking-wider">Perfil do Emissor / Devedor CVM</span>
              <h2 class="text-xl font-extrabold text-slate-900 mt-0.5">{esc(primary_emitter_title)}</h2>
              {fantasia_sub}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              {raiox_button}
              {grupo_button}
              {issuer_hub_button}
              {ri_button}
            </div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div class="p-2.5 bg-slate-50 rounded-lg"><span class="text-slate-400 font-bold block mb-0.5">CNPJ</span><strong class="text-slate-800 font-mono text-sm">{esc(effective_emitter.get('cnpj_formatado') or '-')}</strong></div>
            <div class="p-2.5 bg-slate-50 rounded-lg"><span class="text-slate-400 font-bold block mb-0.5">Setor</span><strong class="text-slate-800">{esc(effective_emitter.get('setor') or '-')}</strong></div>
            <div class="p-2.5 bg-slate-50 rounded-lg"><span class="text-slate-400 font-bold block mb-0.5">Registro CVM</span><strong class="text-emerald-700">{esc(effective_emitter.get('situacao_cvm') or 'Ativo')}{cd_cvm_badge}</strong></div>
            <div class="p-2.5 bg-slate-50 rounded-lg"><span class="text-slate-400 font-bold block mb-0.5">Sede</span><strong class="text-slate-800">{esc(sede)}</strong></div>
          </div>
          {desc_box}
        </div>
        """

    resgate_banner_html = ""
    if is_resgatado_asset:
        dt_r_fmt = f"{data_resgate_raw[8:10]}/{data_resgate_raw[5:7]}/{data_resgate_raw[:4]}" if len(data_resgate_raw) >= 10 and '-' in data_resgate_raw else data_resgate_raw
        dt_txt = f" em {esc(dt_r_fmt)}" if dt_r_fmt else ""
        ft_txt = f" (Fonte: {esc(fonte_resgate_raw)})" if fonte_resgate_raw else ""
        resgate_banner_html = f"""
          <div class="p-3.5 sm:p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm">
            <span class="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-200/80 text-amber-950 font-black text-[11px] uppercase tracking-wide mr-2">Resgate Antecipado Confirmado</span>
            <span>Liquidação antecipada confirmada{dt_txt}{ft_txt}. Pagamentos futuros foram encerrados e removidos da agenda.</span>
          </div>"""
    elif is_inadimplente_asset:
        resgate_banner_html = """
          <div class="p-3.5 sm:p-4 rounded-2xl bg-red-50 border border-red-200 text-red-950 text-xs sm:text-sm">
            <span class="inline-flex items-center px-2 py-0.5 rounded-md bg-red-200/80 text-red-950 font-black text-[11px] uppercase tracking-wide mr-2">Inadimplente / Vencimento Antecipado</span>
            <span>Operação marcada como inadimplente ou com vencimento antecipado declarado pela securitizadora. Pagamentos futuros foram suspensos da agenda.</span>
          </div>"""

    pay_events_for_html = asset_payments
    payments_section_html = ""
    if pay_events_for_html:
        pay_rows = ""
        for ev in pay_events_for_html[:8]:
            dt = str(ev.get('data_evento', ''))
            dt_fmt = f"{dt.split('-')[2]}/{dt.split('-')[1]}/{dt.split('-')[0]}" if '-' in dt else dt
            tipo_ev = str(ev.get('tipo_evento', 'Pagamento'))
            val_real = ev.get('valor_real')
            val_str = f"R$ {float(val_real):,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.') if pd.notna(val_real) and str(val_real).lower() != 'nan' else "-"
            st = str(ev.get('status', 'Previsto'))
            fonte_ev = str(ev.get('fonte', 'Cronograma Contratual'))
            pay_rows += f"""
            <tr class="border-b border-slate-100 text-xs">
              <td class="px-3 py-2 font-semibold text-slate-800">{dt_fmt}</td>
              <td class="px-3 py-2"><span class="px-2 py-0.5 bg-blue-50 text-blue-700 rounded font-medium">{tipo_ev}</span></td>
              <td class="px-3 py-2 text-right font-bold text-slate-900">{val_str}</td>
              <td class="px-3 py-2 text-center"><span class="px-2 py-0.5 bg-slate-100 text-slate-700 rounded font-semibold">{st}</span></td>
              <td class="px-3 py-2 text-slate-400">{fonte_ev}</td>
            </tr>
            """
        payments_section_html = f"""
        <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <span class="text-xs font-bold text-blue-600 uppercase tracking-wider">Cronograma & Fluxo de Pagamentos</span>
              <h2 class="text-xl font-extrabold text-slate-900 mt-0.5">Agenda de Cupons e Amortizações ({ticker})</h2>
            </div>
            <span class="text-xs text-slate-500 font-medium">{len(pay_events_for_html)} eventos registrados</span>
          </div>
          <div class="overflow-x-auto max-h-72 overflow-y-auto rounded-xl border border-slate-200">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 text-slate-700 font-bold sticky top-0">
                <tr>
                  <th class="px-3 py-2">Data</th>
                  <th class="px-3 py-2">Evento</th>
                  <th class="px-3 py-2 text-right">Valor Pago (R$)</th>
                  <th class="px-3 py-2 text-center">Status</th>
                  <th class="px-3 py-2">Fonte</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 bg-white">
                {pay_rows}
              </tbody>
            </table>
          </div>
        </div>
        """

    prices_info = PRICES_MAP.get(ticker.upper())
    if prices_info and prices_info.get('recent'):
        recent_items = prices_info['recent']
        grid_items = ""
        for item in reversed(recent_items):
            dt = str(item.get('date', ''))
            dt_fmt = f"{dt.split('-')[2]}/{dt.split('-')[1]}/{dt.split('-')[0]}" if '-' in dt else dt
            yield_val = item.get('yield')
            price_val = item.get('price')
            yield_str = f"{float(yield_val):.4f}% a.a." if pd.notna(yield_val) and str(yield_val).lower() != 'nan' else "-"
            price_str = f"R$ {float(price_val):,.2f}".replace(',', 'X').replace('.', ',').replace('X', '.') if pd.notna(price_val) and str(price_val).lower() != 'nan' else "-"
            grid_items += f"""
            <div class="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs">
              <span class="text-[11px] text-slate-400 font-semibold block">{dt_fmt}</span>
              <p class="font-bold text-blue-700 mt-0.5">{yield_str}</p>
              <p class="text-[11px] text-slate-600 font-medium">{price_str}</p>
            </div>
            """
        prices_section_html = f"""
        <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <span class="text-xs font-bold text-blue-600 uppercase tracking-wider">Histórico de Mercado Secundário</span>
              <h2 class="text-xl font-extrabold text-slate-900 mt-0.5">Cotações e Taxas Indicativas ({ticker})</h2>
            </div>
            <span class="text-xs text-slate-500 font-medium">{prices_info['total_trades']} sessões registradas</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {grid_items}
          </div>
        </div>
        """
    else:
        prices_section_html = f"""
        <div class="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm text-center space-y-3">
          <div class="p-3 bg-slate-50 text-slate-400 rounded-full w-12 h-12 mx-auto flex items-center justify-center">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-slate-400"><rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>
          </div>
          <h4 class="text-base font-bold text-slate-800">Histórico de Mercado Secundário</h4>
          <p class="text-sm text-slate-500 max-w-md mx-auto">
            Este ativo não registrou negociações no mercado secundário da ANBIMA/B3 nos últimos 180 dias. As métricas apresentadas baseiam-se nas condições contratuais de emissão.
          </p>
        </div>
        """

    related_issuer_cards = ""
    if related_same_issuer:
        cards_html = "".join([
            f"""<a href="/asset/{it['ticker'].lower()}/" class="p-3.5 bg-slate-50 hover:bg-blue-50/70 rounded-2xl border border-slate-200/80 hover:border-blue-300 transition-all flex flex-col justify-between group">
              <div>
                <div class="flex items-center justify-between mb-1">
                  <span class="font-black text-slate-900 group-hover:text-blue-600 text-sm">{it['ticker']}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">{it['tipo']}</span>
                </div>
                <p class="text-xs text-slate-500 font-medium line-clamp-1">{it['issuer']}</p>
              </div>
              <div class="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-600">
                <span>Venc: <strong class="text-slate-800">{it['vencimento']}</strong></span>
                <span class="text-blue-600 font-bold group-hover:translate-x-0.5 transition-transform">Ver ativo →</span>
              </div>
            </a>""" for it in related_same_issuer
        ])
        related_issuer_cards = f"""
        <div class="space-y-2.5">
          <h4 class="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
            <span>Outros Títulos Emitidos por {issuer}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-semibold">{len(related_same_issuer)} papéis</span>
          </h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {cards_html}
          </div>
        </div>
        """

    related_sector_cards = ""
    if related_same_sector:
        cards_html = "".join([
            f"""<a href="/asset/{it['ticker'].lower()}/" class="p-3.5 bg-slate-50 hover:bg-emerald-50/70 rounded-2xl border border-slate-200/80 hover:border-emerald-300 transition-all flex flex-col justify-between group">
              <div>
                <div class="flex items-center justify-between mb-1">
                  <span class="font-black text-slate-900 group-hover:text-emerald-700 text-sm">{it['ticker']}</span>
                  <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">{it['tipo']}</span>
                </div>
                <p class="text-xs text-slate-500 font-medium line-clamp-1">{it['issuer']}</p>
              </div>
              <div class="mt-2.5 pt-2 border-t border-slate-200/60 flex items-center justify-between text-[11px] text-slate-600">
                <span>Venc: <strong class="text-slate-800">{it['vencimento']}</strong></span>
                <span class="text-emerald-700 font-bold group-hover:translate-x-0.5 transition-transform">Ver ativo →</span>
              </div>
            </a>""" for it in related_same_sector
        ])
        related_sector_cards = f"""
        <div class="space-y-2.5">
          <h4 class="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-2">
            <span>Títulos Semelhantes no Setor ({setor})</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 font-semibold">{len(related_same_sector)} papéis</span>
          </h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {cards_html}
          </div>
        </div>
        """

    related_sector_link = f'<a href="/setores/{resolved_sector_slug}/" class="text-xs font-bold text-emerald-700 hover:underline">Ver setor completo →</a>' if resolved_sector_slug else ""
    related_issuer_link = f'<a href="/emissor/{resolved_issuer_slug}/" class="text-xs font-bold text-blue-600 hover:underline">Ver página do emissor →</a>' if resolved_issuer_slug else ""
    setor_spec_html = f'<a href="/setores/{resolved_sector_slug}/" class="font-semibold text-blue-300 hover:underline">{setor}</a>' if resolved_sector_slug else f'<p class="font-semibold text-slate-100">{setor}</p>'
    navbar_html = shared_navbar_html()
    footer_html = shared_footer_html()

    if related_issuer_cards:
        related_issuer_cards = related_issuer_cards.replace(
            f'<span>Outros Títulos Emitidos por {issuer}</span>',
            f'<span>Outros Títulos Ativos de {issuer}</span>'
        )
        if related_issuer_link:
            related_issuer_cards = related_issuer_cards.replace(
                '</h4>',
                f'</h4>\n          {related_issuer_link}',
                1
            )

    if related_sector_cards:
        related_sector_cards = related_sector_cards.replace(
            f'<span>Títulos Semelhantes no Setor ({setor})</span>',
            f'<span>Títulos Ativos no Setor ({setor})</span>'
        )
        if related_sector_link:
            related_sector_cards = related_sector_cards.replace(
                '</h4>',
                f'</h4>\n          {related_sector_link}',
                1
            )

    related_assets_section_html = f"""
    <div class="bg-white p-6 sm:p-8 rounded-3xl shadow-sm border border-slate-200 space-y-6">
      <div class="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 class="text-lg font-black text-slate-900">Títulos Relacionados & Mercado Secundário</h3>
          <p class="text-xs text-slate-500">Explore emissões ativas da mesma companhia e oportunidades comparáveis no mesmo setor econômico.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <a href="{cat_hub_path}" class="text-blue-600 hover:underline">{tipo}s</a>
          <span class="text-slate-300">•</span>
          <a href="/negocios/" class="text-blue-600 hover:underline">Negócios B3</a>
          <span class="text-slate-300">•</span>
          <a href="/comparar/" class="text-blue-600 hover:underline">Comparador</a>
          <span class="text-slate-300">•</span>
          <a href="/metodologia/" class="text-blue-600 hover:underline">Metodologia</a>
        </div>
      </div>
      {related_issuer_cards}
      {related_sector_cards}
      <div class="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <a href="/" class="text-blue-600 font-bold hover:underline flex items-center gap-1">
          <span>← Voltar à Página Inicial / Buscar Mais Ativos</span>
        </a>
        <div class="flex items-center gap-3">
          <a href="/emissores/" class="hover:text-blue-600 transition">Emissores</a>
          <span>•</span>
          <a href="/ntnb/" class="hover:text-blue-600 transition">Curva NTN-B</a>
          <span>•</span>
          <a href="/raiox-devedor/" class="hover:text-blue-600 transition">Raio-X de Emissores</a>
          <span>•</span>
          <a href="/sobre/" class="hover:text-blue-600 transition">Sobre o FIXDATA</a>
        </div>
      </div>
    </div>
    """

    html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192x192.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="shortcut icon" href="/favicon.ico" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    
    <!-- Primary Meta Tags -->
    <title>{title}</title>
    <meta name="title" content="{title}" />
    <meta name="description" content="{description}" />
    <meta name="keywords" content="{ticker}, {issuer}, {tipo}, {isin}, debênture, CRI, CRA, renda fixa, taxa {indexador}, rating {rating}, spread de crédito, FIXDATA" />
    <meta name="robots" content="{robots_content}" />
    <meta name="msvalidate.01" content="129a651889904b9ab04b2df8015f64f7" />
    <link rel="canonical" href="{page_url}" />
    <link rel="alternate" type="application/rss+xml" title="FIXDATA — Feed RSS de Mercado Secundário" href="{BASE_URL}/feed.xml" />

    <!-- Open Graph / Facebook / WhatsApp -->
    <meta property="og:type" content="website" />
    <meta property="og:url" content="{page_url}" />
    <meta property="og:title" content="{title}" />
    <meta property="og:description" content="{description}" />
    <meta property="og:site_name" content="FIXDATA" />
    <meta property="og:image" content="{BASE_URL}/icon-512x512.png" />

    <!-- Twitter -->
    <meta property="twitter:card" content="summary_large_image" />
    <meta property="twitter:url" content="{page_url}" />
    <meta property="twitter:title" content="{title}" />
    <meta property="twitter:description" content="{description}" />
    <meta property="twitter:image" content="{BASE_URL}/icon-512x512.png" />

    <!-- Structured Data (JSON-LD) for Google Rich Snippets -->
    <script id="fixdata-asset-ldjson" type="application/ld+json">
{schema_json}
    </script>

    <!-- GitHub Pages Single Page Apps Routing Handler -->
    <script type="text/javascript">
      (function(l) {{
        if (l.search[1] === '/' ) {{
          var decoded = l.search.slice(1).split('&').map(function(s) {{ 
            return s.replace(/~and~/g, '&')
          }}).join('?');
          window.history.replaceState(null, null,
              l.pathname.slice(0, -1) + decoded + l.hash
          );
        }}
      }}(window.location))
    </script>

{GOOGLE_NEWS_SWG_SNIPPET}
    <link rel="stylesheet" href="/index.css">
  </head>
  <body class="bg-slate-50 text-slate-800 antialiased min-h-screen font-sans">
    <div id="root">
{navbar_html}

      <main class="container mx-auto px-4 py-8 space-y-6 max-w-7xl">
        <div class="text-sm text-slate-500 flex items-center gap-1.5">
          <a href="/" class="hover:underline">Início</a> &gt;
          <a href="{cat_hub_path}" class="hover:underline">{tipo}s</a> &gt;
          <span class="text-slate-800 font-bold">{ticker}</span>
        </div>

        <div class="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-6">
          {resgate_banner_html}
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div class="space-y-1">
              <span class="text-xs font-mono font-bold text-slate-400 uppercase tracking-widest block">{isin}</span>
              <h1 class="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight">{esc(tipo_prefix)}{esc(ticker)} <span class="text-lg sm:text-xl font-bold text-slate-500 block sm:inline sm:ml-1">({esc(issuer_display)})</span></h1>
              <p class="text-lg text-slate-600 font-semibold">{esc(issuer)}</p>
            </div>
            <div class="w-full sm:w-auto min-w-[320px] sm:min-w-[480px]">
              <div class="bg-slate-50/80 border border-slate-200 rounded-2xl p-4 sm:p-5">
                <div class="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 gap-4 sm:gap-6">
                  <div class="flex flex-col justify-between space-y-2 sm:pr-2">
                    <div>
                      <div class="flex items-center justify-between mb-1">
                        <span class="text-xs font-bold text-slate-600 uppercase tracking-wider">Mercado Secundário</span>
                        <span class="px-2 py-0.5 bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold rounded-md">ANBIMA / B3</span>
                      </div>
                      <p class="text-2xl sm:text-3xl font-black text-slate-900 font-mono tracking-tight my-1">{taxa_mercado}</p>
                    </div>
                    <div class="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                      <span class="text-slate-500 font-medium">PU Mercado: <strong class="font-mono text-slate-900">{pu_mercado}</strong></span>
                      <span class="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">{spread_badge}</span>
                    </div>
                  </div>

                  <div class="flex flex-col justify-between space-y-2 pt-3 sm:pt-0 sm:pl-6">
                    <div>
                      <div class="flex items-center justify-between mb-1">
                        <span class="text-xs font-bold text-slate-600 uppercase tracking-wider">Taxa de Emissão</span>
                        <span class="px-2 py-0.5 bg-white border border-slate-200 text-slate-600 text-[10px] font-semibold rounded-md">Escritura</span>
                      </div>
                      <p class="text-2xl sm:text-3xl font-black text-slate-900 font-mono tracking-tight my-1">{taxa_emissao}</p>
                    </div>
                    <div class="pt-2 border-t border-slate-200 flex items-center justify-between text-xs">
                      <span class="text-slate-500 font-medium">PU Emissão: <strong class="font-mono text-slate-900">{pu_emissao}</strong></span>
                      <span class="text-[11px] text-slate-400 font-medium">Originação</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p class="text-sm text-slate-600 leading-relaxed bg-slate-50/90 border border-slate-200/80 rounded-2xl px-4 py-3">
            {esc(ai_executive_summary)}
          </p>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-4 border-t border-slate-100">
            <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
              <span class="text-[11px] font-bold text-slate-400 uppercase block mb-1">Indexador</span>
              <p class="text-base font-extrabold text-slate-900">{indexador}</p>
              <span class="text-[11px] text-slate-400 font-medium">Contratual</span>
            </div>
            <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
              <span class="text-[11px] font-bold text-slate-400 uppercase block mb-1">Duration</span>
              <p class="text-base font-extrabold text-slate-900">{duration}</p>
              <span class="text-[11px] text-indigo-600 font-semibold">DU / 252</span>
            </div>
            <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
              <span class="text-[11px] font-bold text-slate-400 uppercase block mb-1">Vencimento</span>
              <p class="text-base font-extrabold text-slate-900">{vcto_br}</p>
              <span class="text-[11px] text-emerald-700 font-bold">Prazo: {prazo_anos_display}</span>
            </div>
            <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
              <span class="text-[11px] font-bold text-slate-400 uppercase block mb-1">Volume Total</span>
              <p class="text-base font-extrabold text-slate-900">{volume_display}</p>
              <span class="text-[11px] text-slate-400 font-medium">Série Emitida</span>
            </div>
          </div>
        </div>

        <div class="bg-slate-900 text-white p-6 sm:p-8 rounded-3xl shadow-xl space-y-6 border border-slate-800">
          <div class="border-b border-slate-800 pb-4">
            <h3 class="text-lg sm:text-xl font-black text-white">Especificações Técnicas da Emissão</h3>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs sm:text-sm">
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Instrumento</span><p class="font-bold text-blue-400 text-sm">{tipo}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Rating de Crédito</span><div class="flex items-center gap-1.5"><span class="px-2 py-0.5 rounded text-xs font-black bg-emerald-600 text-white">{rating_norm}</span><span class="text-slate-300 text-xs">({agencia})</span></div><span class="text-[10px] text-slate-400 block mt-0.5">Normalizado nacional</span></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Código ISIN</span><p class="font-mono text-sm font-bold text-blue-300">{isin}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Emissão / Série</span><p class="font-semibold text-slate-100">{emissao}ª Emissão / {serie}ª Série</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Data de Emissão</span><p class="font-semibold text-slate-100">{data_emissao_br}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Ref. NTN-B (Benchmark)</span><p class="font-semibold text-slate-100">{ntnb_ref_display}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Público-Alvo (CVM)</span><p class="font-semibold text-blue-200 text-sm">{publico_alvo}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Periodicidade de Cupons</span><p class="font-semibold text-slate-100">{periodicidade_cupom}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Próximo Cupom</span><p class="font-semibold text-emerald-400">{dt_prox_cupom_display}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">VNA / PU Par</span><p class="font-mono text-xs font-bold text-slate-100">VNA: {vna_display}<br /><span class="text-indigo-300">Par: {pu_par_display}</span></p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Setor Econômico (ANBIMA)</span>{setor_spec_html}</div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Agente Fiduciário</span><p class="font-semibold text-slate-100 truncate">{agente_fiduciario}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Coordenador Líder</span><p class="font-semibold text-slate-100 truncate">{coordenador_lider}</p></div>
            <div class="p-3.5 bg-slate-800/80 rounded-xl border border-slate-700/70"><span class="text-slate-400 text-xs font-bold uppercase block mb-1">Prazo até Vencimento</span><p class="font-semibold text-emerald-400">{prazo_anos_display}</p></div>
          </div>
        </div>

        {emitter_section_html}

        {prices_section_html}

        {payments_section_html}

        {related_assets_section_html}

        <section class="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <h2 class="text-lg font-black text-slate-900">Perguntas Frequentes sobre {esc(tipo_prefix)}{esc(ticker)}</h2>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            {"".join(f'<div class="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-1"><h3 class="text-sm font-bold text-slate-900">{esc(q)}</h3><p class="text-xs text-slate-600 leading-relaxed">{esc(a)}</p></div>' for q, a in faq_items)}
          </div>
        </section>

        <p class="text-xs text-slate-400 text-center">
          Dados fornecidos por ANBIMA, CVM e B3 através do FIXDATA. Cotações e preços históricos sujeitos à liquidez do mercado secundário.
        </p>
      </main>
{footer_html}
    </div>
    
    <script id="__PRELOADED_ASSET__" type="application/json">
{payload_json_safe}
    </script>
    {BUNDLE_SCRIPT_TAG}
  </body>
</html>"""
    return ticker, html_content, payload

ASSETS_JSON_DIR = "public/data/assets"
DOCS_ASSETS_JSON_DIR = "docs/data/assets"


def sanitize_json_nan(obj):
    """Substitui recursivamente NaN/Inf (float, numpy, pandas NA) por None para gerar JSON estritamente válido."""
    if isinstance(obj, dict):
        return {k: sanitize_json_nan(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_json_nan(v) for v in obj]
    if isinstance(obj, float):
        return None if (math.isnan(obj) or math.isinf(obj)) else obj
    if obj is None or isinstance(obj, (str, bool, int)):
        return obj
    try:
        if pd.isna(obj):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(obj, 'item'):
        try:
            return sanitize_json_nan(obj.item())
        except Exception:
            pass
    return obj

def write_asset(args):
    ticker, html_content, payload = args
    if not is_valid_ticker(ticker):
        return

    # 1. Grava páginas HTML pré-renderizadas
    if html_content:
        for out_dir in (OUTPUT_DIR, DOCS_OUTPUT_DIR):
            target_dir = os.path.join(out_dir, ticker.lower())
            os.makedirs(target_dir, exist_ok=True)
            file_path = os.path.join(target_dir, "index.html")
            with open(file_path, "w", encoding="utf-8") as f:
                f.write(html_content)

    # 2. Grava JSON individual do ativo para rotas SPA instantâneas
    if payload:
        clean_ticker = ticker.replace(' ', '').replace('-', '').upper()
        isin = str(payload.get('asset', {}).get('isin', '')).strip().upper()
        payload_str = json.dumps(sanitize_json_nan(payload), ensure_ascii=False, default=str, allow_nan=False)

        def safe_write_json(base_dir, name):
            if not name or name in ('-', 'NONE', 'NAN'):
                return
            full_path = os.path.join(base_dir, f"{name}.json")
            os.makedirs(os.path.dirname(full_path), exist_ok=True)
            with open(full_path, "w", encoding="utf-8") as f:
                f.write(payload_str)
            if '/' in name:
                safe_name = name.replace('/', '_')
                safe_path = os.path.join(base_dir, f"{safe_name}.json")
                with open(safe_path, "w", encoding="utf-8") as f:
                    f.write(payload_str)

        for d_dir in (ASSETS_JSON_DIR, DOCS_ASSETS_JSON_DIR):
            safe_write_json(d_dir, ticker)
            if clean_ticker and clean_ticker != ticker:
                safe_write_json(d_dir, clean_ticker)
            if isin and isin != '-' and len(isin) == 12:
                safe_write_json(d_dir, isin)

STATIC_PAGES_META = [
    {
        "slug": "negocios",
        "title": "Negócios B3 — Mercado Secundário de Crédito Privado | FIXDATA",
        "description": "Acompanhe os negócios secundários de Debêntures, CRIs e CRAs na B3 com volume financeiro, taxa média ponderada (VWAP), PU e quantidade negociada.",
        "keywords": "negócios B3, debêntures secundário, mercado secundário, trades crédito privado, volume b3, vwap debentures",
        "h1": "Negócios B3 — Mercado Secundário",
        "lead": "Monitoramento diário de negociações no mercado secundário de renda fixa corporativa brasileira.",
    },
    {
        "slug": "charts",
        "title": "Dashboard Secundário & Download CSV de Debêntures, CRIs e CRAs | FIXDATA",
        "description": "Gráficos interativos de spreads sobre a curva NTN-B, dispersão de PU, duration e download gratuito da base completa em .CSV (27 colunas para Excel e Python) sobre mais de 15.800 séries mapeadas.",
        "keywords": "download csv credito privado, exportar debentures cri cra csv, spreads anbima, dispersão de taxas, ntn-b spread, duration crédito privado, gráficos de renda fixa",
        "h1": "Dashboard Secundário & Download da Base (.CSV)",
        "lead": "Análise quantitativa de taxas indicativas ANBIMA, spreads NTN-B e exportação gratuita da planilha completa em .CSV.",
    },
    {
        "slug": "ntnb",
        "title": "Curva de Juros Real NTN-B e Estrutura a Termo | FIXDATA",
        "description": "Estrutura a termo da curva soberana NTN-B (IPCA+), parâmetros Svensson e benchmarks para cálculo de spread de crédito privado.",
        "keywords": "curva ntn-b, juros real brasil, taxa ipca+, curva soberana, parâmetros ntnb",
        "h1": "Estrutura a Termo da Curva NTN-B",
        "lead": "Curva soberana de juros reais e prêmios de inflação para marcação a mercado e benchmark de spreads.",
    },
    {
        "slug": "primary",
        "title": "Emissões Primárias de Debêntures, CRIs e CRAs | FIXDATA",
        "description": "Radar de ofertas públicas e emissões primárias de crédito privado registradas na CVM e ANBIMA com prazos, taxas e garantias.",
        "keywords": "emissões primárias, ofertas públicas cvm, ipo de debêntures, novas emissões cri cra",
        "h1": "Emissões Primárias de Renda Fixa",
        "lead": "Acompanhamento de novas ofertas públicas de dívida corporativa registradas na CVM.",
    },
    {
        "slug": "fundos",
        "title": "Movimento dos Fundos de Crédito Privado — Carteiras CVM, Compras e Vendas | FIXDATA",
        "description": "Acompanhe os maiores fundos de crédito privado no Brasil (CVM CDA), exposição histórica em % do PL, carteiras abertas de Debêntures, CRIs e CRAs e o ranking dos papéis mais comprados e vendidos pelos gestores.",
        "keywords": "fundos de crédito privado, carteira fundos cvm cda, debêntures mais compradas por fundos, cri cra fundos, movimento dos fundos renda fixa, exposição crédito privado, fluxo fundos crédito privado",
        "h1": "Movimento dos Fundos de Crédito Privado",
        "lead": "Acompanhamento mensal de carteiras abertas (CVM CDA), exposição em crédito privado e papéis mais comprados e vendidos pelos maiores fundos do Brasil.",
    },
    {
        "slug": "raiox-devedor",
        "title": "Raio-X do Devedor e Solvência de Emissores CVM | FIXDATA",
        "description": "Dossiê executivo e solvência de mais de 800 companhias emissoras com modelo Altman Z'', índice de cobertura de juros (ICR), ratings e dívidas.",
        "keywords": "raio-x devedor, solvência empresas cvm, altman z score, icr cobertura de juros, dívida líquida ebitda, rating devedor",
        "h1": "Raio-X e Solvência do Devedor",
        "lead": "Análise fundamentalista de solvência contábil, alavancagem financeira e histórico de notas de crédito.",
    },
    {
        "slug": "calculadora",
        "title": "Calculadora de Equivalência e Gross-up de Renda Fixa | FIXDATA",
        "description": "Calcule a equivalência de taxas isentas de IR (CRIs, CRAs, Debêntures Incentivadas Lei 12.431) contra títulos tributados e CDI.",
        "keywords": "calculadora renda fixa, gross up debentures incentivadas, equivalencia cri cra cdi, isenção ir renda fixa",
        "h1": "Calculadora de Gross-up e Equivalência",
        "lead": "Ferramenta analítica para comparar a rentabilidade real de papéis incentivados isentos contra ativos tributados.",
    },
    {
        "slug": "contact",
        "title": "Contato, Parcerias e Apoio ao Projeto | FIXDATA",
        "description": "Entre em contato com Leonardo Contador Neves, Idealizador e Desenvolvedor do FIXDATA, para sugestões, dados adicionais, parcerias ou apoio ao projeto.",
        "keywords": "contato fixdata, feedback, apoio projeto, dados renda fixa brasil",
        "h1": "Contato e Apoio ao Projeto",
        "lead": "Canal oficial para dúvidas, sugestões analíticas e parcerias.",
    },
    {
        "slug": "agenda",
        "title": "Agenda de Pagamentos e Proventos de Crédito Privado | FIXDATA",
        "description": "Cronograma de liquidação de juros, amortizações e prêmios de Debêntures, CRIs e CRAs no Brasil para os próximos 90 dias e 12 meses.",
        "keywords": "agenda de pagamentos debêntures, proventos crédito privado, cronograma amortização cri cra, juros debêntures, fluxo de caixa renda fixa",
        "h1": "Agenda de Pagamentos Futuros de Crédito Privado",
        "lead": "Cronograma contratual consolidado de eventos de amortização e juros de debêntures, CRIs e CRAs mapeados no mercado brasileiro.",
    },
    {
        "slug": "comparar",
        "title": "Comparador de Debêntures, CRIs e CRAs | FIXDATA",
        "description": "Compare dois títulos de crédito privado lado a lado em taxas indicativas, spreads sobre NTN-B, ratings, duration, isenção fiscal (Lei 12.431) e liquidez B3.",
        "keywords": "comparador de debêntures, comparar renda fixa, debênture vs cri, spread ntn-b comparador, simulador crédito privado",
        "h1": "Comparador de Ativos de Crédito Privado",
        "lead": "Análise quantitativa direta entre dois papéis de renda fixa corporativa para tomada de decisão técnica fundamentada.",
    },
    {
        "slug": "metodologia",
        "title": "Metodologia, Fontes de Dados e Rigor Quantitativo | FIXDATA",
        "description": "Metodologia matemática, convenção DU/252, curva NTN-B, solvência Altman Z'' e ICR, higienização de 4,56 milhões de negócios B3 e separação estrita entre títulos vigentes e séries históricas.",
        "keywords": "metodologia renda fixa, du 252 anbima, modelo svensson ntn-b, altman z score credito privado, icr cobertura de juros, fontes dados cvm b3",
        "h1": "Metodologia & Transparência de Dados",
        "lead": "Fundamentos quantitativos, convenções financeiras e governança de dados oficiais do FIXDATA para análise de crédito privado brasileiro.",
    },
    {
        "slug": "sobre",
        "title": "Sobre o FIXDATA | Maior Base Aberta de Crédito Privado do Brasil",
        "description": "Conheça o FIXDATA: maior base aberta de crédito privado no Brasil com mais de 15.800 séries mapeadas de CRIs, Debêntures e CRAs, 4,56 milhões de negócios B3 higienizados, balanços CVM e download em .CSV.",
        "keywords": "sobre fixdata, quem somos, leonardo contador neves, crédito privado brasil, governança de dados, base dados debentures cri cra",
        "h1": "Sobre o FIXDATA",
        "lead": "Infraestrutura analítica independente com cobertura integral do mercado de Debêntures, CRIs e CRAs no Brasil.",
    },
    {
        "slug": "termos",
        "title": "Termos de Serviço e Uso da Plataforma | FIXDATA",
        "description": "Termos de serviço, condições de acesso, política de uso e disclaimer de investimento da plataforma analítica FIXDATA.",
        "keywords": "termos de serviço, termos de uso, disclaimer investimento, aviso legal renda fixa, fixdata termos",
        "h1": "Termos de Serviço & Uso",
        "lead": "Condições gerais de navegação, isenção de responsabilidade e regras de uso da plataforma FIXDATA.",
    },
    {
        "slug": "privacidade",
        "title": "Política de Privacidade e Proteção de Dados (LGPD) | FIXDATA",
        "description": "Política de privacidade, conformidade com a LGPD (Lei 13.709/2018), tratamento de dados de navegação e autenticação Google no FIXDATA.",
        "keywords": "politica de privacidade, lgpd fixdata, proteção de dados, privacidade renda fixa, direitos do titular",
        "h1": "Política de Privacidade & LGPD",
        "lead": "Compromisso com a proteção de dados pessoais, transparência no tratamento e conformidade com a legislação brasileira.",
    },
]

def render_static_pages(df_active_count: int = 7515, inv: dict | None = None):
    print("📄 Gerando páginas estáticas institucionais enriquecidas para SEO/GEO...")
    if inv is None:
        inv = HUBS_REGISTRY.get("inventory") if HUBS_REGISTRY else compute_inventory_stats()
    bundle_tag = get_bundle_script()
    navbar_html = shared_navbar_html()
    footer_html = shared_footer_html()
    for p in STATIC_PAGES_META:
        slug = p["slug"]
        page_url = f"{BASE_URL}/{slug}/"
        body_main_html, extra_ld = build_rich_static_page_body(slug, df_active_count, format_currency, inv=inv)
        html = f"""<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192x192.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="shortcut icon" href="/favicon.ico" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    
    <!-- Primary Meta Tags -->
    <title>{p['title']}</title>
    <meta name="title" content="{p['title']}" />
    <meta name="description" content="{p['description']}" />
    <meta name="keywords" content="{p['keywords']}" />
    <meta name="robots" content="index, follow" />
    <meta name="msvalidate.01" content="129a651889904b9ab04b2df8015f64f7" />
    <link rel="canonical" href="{page_url}" />
    <link rel="alternate" type="application/rss+xml" title="FIXDATA — Feed RSS de Mercado Secundário" href="{BASE_URL}/feed.xml" />

    <!-- Open Graph / Facebook / WhatsApp -->
    <meta property="og:type" content="website" />
    <meta property="og:url" content="{page_url}" />
    <meta property="og:title" content="{p['title']}" />
    <meta property="og:description" content="{p['description']}" />
    <meta property="og:site_name" content="FIXDATA" />
    <meta property="og:image" content="{BASE_URL}/icon-512x512.png" />

    <!-- Twitter -->
    <meta property="twitter:card" content="summary_large_image" />
    <meta property="twitter:url" content="{page_url}" />
    <meta property="twitter:title" content="{p['title']}" />
    <meta property="twitter:description" content="{p['description']}" />
    <meta property="twitter:image" content="{BASE_URL}/icon-512x512.png" />
    {extra_ld}

{GOOGLE_NEWS_SWG_SNIPPET}
    <link rel="stylesheet" href="/index.css">
    {bundle_tag}
  </head>
  <body class="bg-slate-50 text-slate-800 antialiased min-h-screen font-sans">
    <div id="root">
{navbar_html}
{body_main_html}
{footer_html}
    </div>
  </body>
</html>"""
        for base_dir in ("public", "docs"):
            target_dir = os.path.join(base_dir, slug)
            os.makedirs(target_dir, exist_ok=True)
            with open(os.path.join(target_dir, "index.html"), "w", encoding="utf-8") as f:
                f.write(html)
        print(f"   ✅ /{slug}/ gerada em public/ e docs/", flush=True)

def render_home_page(total_count: int = None, active_count: int = None):
    print("🏠 Gerando Home Page pré-renderizada com links estáticos dos 50 ativos mais líquidos...", flush=True)
    # 1. Carrega dados de mercado
    market_kpis_file = "public/data/b3_market_kpis.json"
    kpis = {}
    if os.path.exists(market_kpis_file):
        try:
            with open(market_kpis_file, "r", encoding="utf-8") as f:
                kpis = json.load(f)
        except Exception as e:
            print(f"Aviso ao carregar market KPIs: {e}")

    ult = kpis.get("ultimo_pregao", {})
    vol_dia = format_currency(ult.get("volume_financeiro", 0))
    trades_dia = f"{ult.get('total_trades', 0):,}".replace(",", ".")
    ativos_dia = f"{ult.get('ativos_negociados', 0):,}".replace(",", ".")
    dt_dia = ult.get("data", "")

    inv = HUBS_REGISTRY.get("inventory") if HUBS_REGISTRY else None
    if inv is None or total_count is None or active_count is None:
        try:
            df_tmp = HUBS_REGISTRY.get("all_df") if HUBS_REGISTRY and HUBS_REGISTRY.get("all_df") is not None else get_assets()
            inv = compute_inventory_stats(df_tmp)
        except Exception:
            inv = compute_inventory_stats()
        if total_count is None:
            total_count = inv["total"]
        if active_count is None:
            active_count = inv["active"]
    total_count_fmt = f"{total_count:,}".replace(",", ".")
    active_count_fmt = f"{active_count:,}".replace(",", ".")
    hist_count_fmt = f"{inv['historical']:,}".replace(",", ".")
    cri_total_fmt = f"{inv['cri_total']:,}".replace(",", ".")
    deb_total_fmt = f"{inv['deb_total']:,}".replace(",", ".")
    cra_total_fmt = f"{inv['cra_total']:,}".replace(",", ".")
    b3_clean_fmt = f"{inv['b3_trades_clean']:,}".replace(",", ".")
    home_extra_ld = build_datacatalog_faq_jsonld(inv)
    home_meta_desc = (
        f"Maior base aberta de crédito privado do Brasil: {total_count_fmt} séries de CRIs ({cri_total_fmt}), "
        f"Debêntures ({deb_total_fmt}) e CRAs ({cra_total_fmt}) — {active_count_fmt} títulos vigentes em circulação e "
        f"{hist_count_fmt} séries históricas — com {b3_clean_fmt} negócios B3 higienizados, spreads NTN-B, solvência CVM e download gratuito em .CSV no Dashboard Secundário."
    )
    
    # 2. Carrega Top 50 ativos mais negociados na B3
    top_50 = []
    trades_recent_file = "public/data/b3_trades_recent.csv"
    if os.path.exists(trades_recent_file):
        try:
            df_rec = pd.read_csv(trades_recent_file)
            top_df = df_rec.groupby(['ticker', 'tipo', 'devedor']).agg({
                'volume_financeiro': 'sum',
                'qtd_negocios': 'sum',
                'data_negocio': 'max'
            }).reset_index().sort_values(by='volume_financeiro', ascending=False).head(50)
            top_50 = top_df.to_dict(orient='records')
        except Exception as e:
            print(f"Aviso ao carregar top trades: {e}")

    if not top_50:
        top_50 = ult.get("top_ativos", [])

    rows_html = []
    top3_tickers = []
    for it in top_50:
        tk = str(it.get('ticker', '')).strip()
        if not is_valid_ticker(tk):
            continue
        if len(top3_tickers) < 3:
            top3_tickers.append(tk)
        tipo = str(it.get('tipo', 'Título')).strip()
        devedor = str(it.get('devedor', '')).strip()
        vol = format_currency(it.get('volume_financeiro', 0))
        qtd = it.get('qtd_negocios', 1)
        
        tipo_badge_class = "bg-blue-100 text-blue-800" if "deb" in tipo.lower() else "bg-emerald-100 text-emerald-800"
        
        rows_html.append(f"""
        <tr class="border-b border-slate-100 hover:bg-slate-50/80 transition-colors">
          <td class="py-3 px-4 font-mono font-black text-sm">
            <a href="/asset/{tk.lower()}/" class="text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1.5">
              <span>{tk}</span>
            </a>
          </td>
          <td class="py-3 px-4">
            <span class="inline-block px-2 py-0.5 rounded-full text-xs font-semibold {tipo_badge_class}">
              {tipo}
            </span>
          </td>
          <td class="py-3 px-4 text-xs font-medium text-slate-700 max-w-xs truncate" title="{devedor}">
            {devedor}
          </td>
          <td class="py-3 px-4 text-right font-mono font-bold text-slate-900 text-xs sm:text-sm">
            {vol}
          </td>
          <td class="py-3 px-4 text-right font-mono text-xs text-slate-500">
            {qtd}
          </td>
          <td class="py-3 px-4 text-center">
            <a href="/asset/{tk.lower()}/" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 transition">
              Raio-X →
            </a>
          </td>
        </tr>""")

    table_rows = "".join(rows_html)
    dt_dia_br = f"{dt_dia[8:10]}/{dt_dia[5:7]}/{dt_dia[:4]}" if len(dt_dia) >= 10 and dt_dia[4] == "-" else dt_dia
    top3_links = ", ".join(f'<a href="/asset/{tk.lower()}/" class="font-mono font-bold text-blue-600 hover:underline">{tk}</a>' for tk in top3_tickers)
    navbar_html = shared_navbar_html()
    footer_html = shared_footer_html()

    home_body_html = f"""
{navbar_html}

      <main class="container mx-auto px-4 py-8 space-y-10">
        <!-- Hero Section Institucional -->
        <div class="relative overflow-hidden bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 rounded-3xl p-8 md:p-12 text-white shadow-xl border border-slate-800">
          <div class="relative z-10 max-w-3xl space-y-4">
            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30 text-xs font-semibold uppercase tracking-wider">
              Plataforma Aberta de Renda Fixa e Mercado Secundário
            </div>
            <h1 class="text-3xl md:text-5xl font-black tracking-tight text-white leading-tight">
              Inteligência de Mercado para Debêntures, CRIs e CRAs
            </h1>
            <p class="text-slate-300 text-base md:text-lg leading-relaxed font-normal">
              Acompanhe cotações, taxas indicativas ANBIMA, spreads sobre a curva NTN-B, volume diário da B3, ratings e solvência de {total_count_fmt} séries mapeadas ({cri_total_fmt} CRIs, {deb_total_fmt} Debêntures e {cra_total_fmt} CRAs) — sendo {active_count_fmt} títulos vigentes em circulação e {hist_count_fmt} séries históricas.
            </p>
          </div>
        </div>

        <!-- KPIs de Mercado -->
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
            <span class="text-xs font-bold text-slate-400 uppercase">Volume B3 (Último Pregão)</span>
            <p class="text-2xl font-black text-slate-900">{vol_dia}</p>
            <span class="text-[11px] text-slate-500">Data de referência: {dt_dia}</span>
          </div>
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
            <span class="text-xs font-bold text-slate-400 uppercase">Total de Negócios</span>
            <p class="text-2xl font-black text-blue-600">{trades_dia}</p>
            <span class="text-[11px] text-slate-500">Operações secundárias registradas</span>
          </div>
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
            <span class="text-xs font-bold text-slate-400 uppercase">Ativos Negociados</span>
            <p class="text-2xl font-black text-emerald-600">{ativos_dia}</p>
            <span class="text-[11px] text-slate-500">Títulos com liquidez no pregão</span>
          </div>
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-1">
            <span class="text-xs font-bold text-slate-400 uppercase">Ativos Vigentes</span>
            <p class="text-2xl font-black text-purple-600">{active_count_fmt}</p>
            <span class="text-[11px] text-slate-500">{total_count_fmt} séries totais no cadastro CVM</span>
          </div>
        </div>

        <!-- Panorama Diário Citável (GEO / LLMs) -->
        <section class="bg-gradient-to-r from-blue-50/70 via-slate-50 to-indigo-50/50 border border-blue-100 rounded-2xl p-5 sm:p-6 text-slate-800 text-xs sm:text-sm leading-relaxed shadow-xs">
          <div class="flex items-center gap-2 mb-1.5">
            <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-blue-600 text-white">Panorama Diário B3 &amp; ANBIMA</span>
            <span class="text-[11px] font-semibold text-slate-500">Atualizado em {dt_dia_br}</span>
          </div>
          <p class="text-slate-700">
            Em <strong>{dt_dia_br}</strong>, o mercado secundário brasileiro de crédito privado movimentou <strong>{vol_dia}</strong> em <strong>{trades_dia} negócios</strong> registrados na B3 sobre <strong>{ativos_dia} ativos</strong>. Ao todo, o FIXDATA consolida <strong>{total_count_fmt} séries mapeadas</strong> ({cri_total_fmt} CRIs, {deb_total_fmt} Debêntures e {cra_total_fmt} CRAs — sendo <strong>{active_count_fmt} títulos vigentes</strong> em circulação e <strong>{hist_count_fmt} séries históricas</strong>), <strong>{b3_clean_fmt} negócios B3</strong> higienizados e balanços CVM. Entre os papéis mais líquidos estão {top3_links}.
          </p>
        </section>

        <!-- Explorar por Categoria, Setores & Emissores -->
        <section class="space-y-3">
          <div class="flex items-center justify-between">
            <h2 class="text-lg sm:text-xl font-black text-slate-900">Explorar por Categoria, Setores &amp; Emissores</h2>
            <a href="/emissores/" class="text-xs font-bold text-blue-600 hover:underline">Diretório de Emissores →</a>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <a href="/debentures/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-blue-400 transition group">
              <span class="text-[10px] font-bold text-blue-600 uppercase">Instrumento</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-blue-600">Debêntures</h3>
              <p class="text-[11px] text-slate-500">Papéis ativos &amp; B3</p>
            </a>
            <a href="/debentures-incentivadas/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-emerald-400 transition group">
              <span class="text-[10px] font-bold text-emerald-600 uppercase">Isento de IR</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-emerald-700">Lei 12.431/11</h3>
              <p class="text-[11px] text-slate-500">Incentivadas IPCA+</p>
            </a>
            <a href="/cri/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-violet-400 transition group">
              <span class="text-[10px] font-bold text-violet-600 uppercase">Imobiliário</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-violet-700">CRIs Ativos</h3>
              <p class="text-[11px] text-slate-500">Recebíveis imobiliários</p>
            </a>
            <a href="/cra/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-teal-400 transition group">
              <span class="text-[10px] font-bold text-teal-600 uppercase">Agronegócio</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-teal-700">CRAs Ativos</h3>
              <p class="text-[11px] text-slate-500">Recebíveis do agro</p>
            </a>
            <a href="/setores/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-indigo-400 transition group">
              <span class="text-[10px] font-bold text-indigo-600 uppercase">ANBIMA</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-indigo-700">Setores</h3>
              <p class="text-[11px] text-slate-500">Energia, saneamento e mais</p>
            </a>
            <a href="/emissores/" class="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs hover:border-amber-400 transition group">
              <span class="text-[10px] font-bold text-amber-600 uppercase">Companhias</span>
              <h3 class="text-sm font-black text-slate-900 group-hover:text-amber-700">Emissores</h3>
              <p class="text-[11px] text-slate-500">Top 500 devedores</p>
            </a>
          </div>
        </section>

        <!-- Tabela Estática com Top 50 Ativos Mais Negociados -->
        <section class="bg-white rounded-3xl border border-slate-200 p-6 md:p-8 shadow-sm space-y-4">
          <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-4">
            <div>
              <h2 class="text-xl md:text-2xl font-black text-slate-900">Títulos Mais Negociados no Mercado Secundário B3</h2>
              <p class="text-xs sm:text-sm text-slate-500">Papéis com maior volume financeiro e liquidez transacionados no mercado secundário brasileiro.</p>
            </div>
            <a href="/negocios/" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition">
              Ver Todos os Negócios B3 →
            </a>
          </div>

          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-slate-200 text-[11px] font-bold text-slate-400 uppercase">
                  <th class="py-2.5 px-4">Ticker</th>
                  <th class="py-2.5 px-4">Tipo</th>
                  <th class="py-2.5 px-4">Devedor / Emissor</th>
                  <th class="py-2.5 px-4 text-right">Volume B3</th>
                  <th class="py-2.5 px-4 text-right">Negócios</th>
                  <th class="py-2.5 px-4 text-center">Ação</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100">
                {table_rows}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Seções Analíticas e Ferramentas -->
        <section class="space-y-4">
          <h2 class="text-xl md:text-2xl font-black text-slate-900">Módulos Analíticos do FIXDATA</h2>
          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            <a href="/negocios/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 1</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Mercado Secundário B3</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Acompanhe negócios diários, taxa média ponderada (VWAP), dispersão de PU e volume transacionado.</p>
            </a>
            <a href="/ntnb/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 2</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Estrutura a Termo da NTN-B</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Curva de juros real do Tesouro IPCA+, modelo Nelson-Siegel-Svensson e spreads de crédito privado.</p>
            </a>
            <a href="/raiox-devedor/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 3</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Raio-X de Solvência CVM</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Demonstrações contábeis DFP/ITR, modelo Altman Z'', índice de cobertura de juros (ICR) e alavancagem.</p>
            </a>
            <a href="/agenda/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 4</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Agenda de Proventos & Cupons</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Cronograma consolidado de pagamentos de juros, prêmios e amortizações para os próximos 12 meses.</p>
            </a>
            <a href="/fundos/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 5</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Movimento dos Fundos (CVM CDA)</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Maiores fundos de crédito privado, exposição em % do PL, carteiras abertas e papéis mais comprados e vendidos.</p>
            </a>
            <a href="/calculadora/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 6</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Calculadora de Equivalência</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Simulação de gross-up e equivalência fiscal de títulos isentos (Lei 12.431) contra CDI e tributados.</p>
            </a>
            <a href="/metodologia/" class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:border-blue-400 hover:shadow-md transition group space-y-2">
              <span class="text-xs font-bold text-blue-600 uppercase">Módulo 7</span>
              <h3 class="text-base font-bold text-slate-900 group-hover:text-blue-600 transition">Metodologia & Governança</h3>
              <p class="text-xs text-slate-500 leading-relaxed">Convenções de contagem DU/252, modelos econométricos e fontes de dados oficiais ANBIMA, B3 e CVM.</p>
            </a>
          </div>
        </section>

        <div class="flex justify-center pt-2">
          <a href="/charts/" class="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-blue-400 text-slate-700 hover:text-blue-700 text-xs sm:text-sm font-semibold shadow-xs transition">
            <span>Base Completa disponível para Download em .CSV gratuitamente após o login</span>
          </a>
        </div>
      </main>

{footer_html}
    """

    # 3. Gera template HTML determinístico e limpo para index.html, docs/index.html e public/index.html
    bundle_tag = get_bundle_script()
    source_script_tag = '<script type="module" src="/src/main.tsx"></script>'

    def build_clean_home_doc(script_tag_to_inject: str, include_static_css: bool) -> str:
        css_link = '<link rel="stylesheet" href="/index.css">' if include_static_css else ''
        return f"""<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png" />
    <link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/favicon-192x192.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
    <link rel="shortcut icon" href="/favicon.ico" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    
    <!-- SEO Primary Tags -->
    <title>FIXDATA — Inteligência e Dados de Renda Fixa e Mercado Secundário</title>
    <meta name="title" content="FIXDATA — Inteligência e Dados de Renda Fixa e Mercado Secundário" />
    <meta name="description" content="{home_meta_desc}" />
    <meta name="keywords" content="FIXDATA, renda fixa, debêntures, CRI, CRA, mercado secundário, taxas indicativas, ANBIMA, NTN-B, spread de crédito, ratings, inteligência de renda fixa, download csv credito privado" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://fixdatabrasil.com.br/" />
    <link rel="alternate" type="application/rss+xml" title="FIXDATA — Feed RSS de Mercado Secundário" href="https://fixdatabrasil.com.br/feed.xml" />
    <meta name="msvalidate.01" content="129a651889904b9ab04b2df8015f64f7" />
    
    <!-- Open Graph / Facebook / WhatsApp -->
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://fixdatabrasil.com.br/" />
    <meta property="og:title" content="FIXDATA — Inteligência e Dados de Renda Fixa e Mercado Secundário" />
    <meta property="og:description" content="{home_meta_desc}" />
    <meta property="og:site_name" content="FIXDATA" />
    <meta property="og:image" content="https://fixdatabrasil.com.br/icon-512x512.png" />
    
    <!-- Twitter -->
    <meta property="twitter:card" content="summary_large_image" />
    <meta property="twitter:title" content="FIXDATA — Inteligência e Dados de Renda Fixa" />
    <meta property="twitter:description" content="{home_meta_desc}" />
    <meta property="twitter:image" content="https://fixdatabrasil.com.br/icon-512x512.png" />

    <!-- Google Search Structured Data (Site Name & Organization) -->
    <script type="application/ld+json">
    {{
      "@context": "https://schema.org",
      "@type": "WebSite",
      "name": "FIXDATA",
      "alternateName": ["FixData", "Meu Crédito Privado"],
      "url": "https://fixdatabrasil.com.br/"
    }}
    </script>
    <script type="application/ld+json">
    {{
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "FIXDATA",
      "url": "https://fixdatabrasil.com.br/",
      "logo": "https://fixdatabrasil.com.br/icon-512x512.png"
    }}
    </script>
    {home_extra_ld}

    <!-- GitHub Pages Single Page Apps Routing Handler -->
    <script type="text/javascript">
      (function(l) {{
        if (l.search[1] === '/' ) {{
          var decoded = l.search.slice(1).split('&').map(function(s) {{ 
            return s.replace(/~and~/g, '&')
          }}).join('?');
          window.history.replaceState(null, null,
              l.pathname.slice(0, -1) + decoded + l.hash
          );
        }}
      }}(window.location))
    </script>

{GOOGLE_NEWS_SWG_SNIPPET}
    {css_link}
    {script_tag_to_inject}
  </head>
  <body class="bg-slate-50 text-slate-900">
    <div id="root">{home_body_html}</div>
  </body>
</html>
"""

    docs_html = build_clean_home_doc(bundle_tag, include_static_css=True)
    for out_p in ("docs/index.html", "public/index.html"):
        os.makedirs(os.path.dirname(out_p), exist_ok=True)
        with open(out_p, "w", encoding="utf-8") as f:
            f.write(docs_html)

    root_html = build_clean_home_doc(source_script_tag, include_static_css=False)
    with open("index.html", "w", encoding="utf-8") as f:
        f.write(root_html)

    print("   ✅ Home Page estática gerada com sucesso em index.html, docs/index.html e public/index.html!", flush=True)

def prune_orphaned_assets(valid_tickers: set, valid_json_names: set = None):
    print("🧹 Verificando e podando diretórios órfãos e inválidos...")
    for out_dir in (OUTPUT_DIR, DOCS_OUTPUT_DIR):
        if not os.path.exists(out_dir):
            continue
        try:
            subdirs = os.listdir(out_dir)
        except Exception as e:
            print(f"Erro ao listar {out_dir}: {e}")
            continue

        removed_count = 0
        for name in subdirs:
            full_path = os.path.join(out_dir, name)
            if not os.path.isdir(full_path):
                continue
            # Remove se for maiúsculo (órfão legado de 14/10), se for inválido ou não fizer parte dos tickers válidos
            if name != name.lower() or not is_valid_ticker(name) or name.lower() not in valid_tickers:
                try:
                    shutil.rmtree(full_path)
                    removed_count += 1
                except Exception as e:
                    print(f"Erro ao remover {full_path}: {e}")
        if removed_count > 0:
            print(f"🗑️ Removidos {removed_count} diretórios órfãos/inválidos de {out_dir}")

    # Limpeza de JSONs órfãos em public/data/assets e docs/data/assets
    for j_dir in (ASSETS_JSON_DIR, DOCS_ASSETS_JSON_DIR):
        if not os.path.exists(j_dir):
            continue
        try:
            removed_j = 0
            for f in os.listdir(j_dir):
                if not f.endswith('.json'):
                    continue
                if valid_json_names is not None:
                    if f not in valid_json_names:
                        try:
                            os.remove(os.path.join(j_dir, f))
                            removed_j += 1
                        except Exception:
                            pass
                elif f.startswith(('CRI_', 'CRA_', 'DEB_', 'SÉRIE', 'SERIE')) or ' ' in f:
                    try:
                        os.remove(os.path.join(j_dir, f))
                        removed_j += 1
                    except Exception:
                        pass
            if removed_j > 0:
                print(f"🗑️ Removidos {removed_j} JSONs órfãos de {j_dir}")
        except Exception:
            pass

def main():
    print("Iniciando pré-renderização estática de HTMLs para SEO...")

    df = get_assets()
    init_maps(df)
    active_count = len(HUBS_REGISTRY["active_df"]) if HUBS_REGISTRY else len(df)

    # Gera imediatamente páginas institucionais enriquecidas com canonical e SEO próprio
    render_static_pages(df_active_count=active_count)

    # Gera Home Page estática com os 50 ativos mais líquidos da B3 + Panorama + Hubs
    render_home_page(total_count=len(df), active_count=active_count)

    # Gera hubs puramente estáticos (Categorias, Setores ANBIMA, Top 500 Emissores)
    render_all_hub_pages(HUBS_REGISTRY, B3_SUMMARY_STATS, format_currency, normalize_rating, is_valid_ticker)

    rows = [row for _, row in df.iterrows()]
    print(f"Processando {len(rows)} ativos...")

    tasks = []
    valid_tickers = set()
    valid_json_names = set()
    for r in rows:
        res = generate_asset_html(r)
        if res:
            tasks.append(res)
            tk = res[0]
            valid_tickers.add(tk.lower())
            valid_json_names.add(f"{tk}.json")
            clean_tk = tk.replace(' ', '').replace('-', '').upper()
            if clean_tk:
                valid_json_names.add(f"{clean_tk}.json")
            isin_val = str(res[2].get('asset', {}).get('isin', '')).strip().upper()
            if isin_val and isin_val != '-' and len(isin_val) == 12:
                valid_json_names.add(f"{isin_val}.json")

    print(f"Gravando {len(tasks)} páginas HTML estáticas...")
    with ThreadPoolExecutor(max_workers=16) as executor:
        list(executor.map(write_asset, tasks))

    print(f"Pré-renderização concluída com sucesso para {len(tasks)} ativos!")

    # Pruna páginas órfãs antigas
    prune_orphaned_assets(valid_tickers, valid_json_names)


if __name__ == "__main__":
    main()


