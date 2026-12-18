"""
Construye data.js para el dashboard de diagnóstico macroeconómico (metodología IMF MDSx).

Todas las series se descargan de fuentes oficiales:
  - BCRA: API de Estadísticas v4 (api.bcra.gob.ar) y planilla ITCRM (bcra.gob.ar)
  - INDEC / Ministerio de Economía: API de Series de Tiempo (datos.gob.ar)
  - Secretaría de Finanzas: Datos trimestrales de la deuda pública (argentina.gob.ar)
  - Recaudación tributaria (ARCA: DGI, DGA y Seguridad Social), serie publicada por la
    Secretaría de Hacienda en datos.gob.ar

Los únicos cálculos propios (marcados "calc" en cada serie) son transformaciones
estándar del curso: variaciones, deflactación por IPC, contribuciones al crecimiento,
filtro Hodrick-Prescott, ratios sobre PIB e impulso fiscal.

Uso:  python build_data.py            (descarga todo en ./raw y escribe ./data.js)
"""
import csv, io, json, os, ssl, subprocess, sys, datetime as dt
from collections import defaultdict
import numpy as np
import openpyxl
import time

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
os.makedirs(RAW, exist_ok=True)

def get(url, name, insecure=False):
    path = os.path.join(RAW, name)
    if not os.path.exists(path) or "--refresh" in sys.argv:
        cmd = ["curl", "-s", "-L", "-m", "120", "-A", "Mozilla/5.0", "-o", path, url]
        if insecure:
            cmd.insert(1, "-k")
        subprocess.run(cmd, check=True)
    return path

SSPM = "https://infra.datos.gob.ar/catalog/sspm/dataset"
SERIES_API = "https://apis.datos.gob.ar/series/api/series/"
BCRA = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/{}?desde=2016-01-01&hasta=" + dt.date.today().isoformat() + "&limit=3000"

def read_csv(path):
    with open(path, encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    return rows

def fnum(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None

def bcra(i):
    # La API del BCRA a veces responde con error 500 o con la serie vacía: se reintenta antes de abandonar.
    for intento in range(5):
        p = get(BCRA.format(i), f"bcra_{i}.json", insecure=True)
        try:
            d = json.load(open(p, encoding="utf-8"))["results"][0]["detalle"]
        except (ValueError, KeyError, IndexError):
            d = []
        if d:
            return sorted((r["fecha"], float(r["valor"])) for r in d)
        if intento < 4:
            time.sleep(5 * (intento + 1))
            os.remove(p)
    sys.exit(f"ERROR: la API del BCRA no devolvió datos de la variable {i}. No se publica nada; el sitio conserva la última versión.")

def monthly(daily, how="mean"):
    g = defaultdict(list)
    for d, v in daily:
        g[d[:7]].append(v)
    out = []
    for m in sorted(g):
        vals = g[m]
        out.append((m + "-01", sum(vals) / len(vals) if how == "mean" else vals[-1]))
    return out

def yoy(series, lag):
    out = []
    for i in range(lag, len(series)):
        d, v = series[i]
        p = series[i - lag][1]
        if v is not None and p:
            out.append((d, (v / p - 1) * 100))
    return out

def r(x, n=2):
    return None if x is None else round(x, n)

S = {}
def add(key, label, unit, freq, source, url, data, module, calc=None, note=None, nd=2):
    data = [(d, r(v, nd)) for d, v in data if v is not None]
    S[key] = dict(label=label, unit=unit, freq=freq, source=source, url=url,
                  module=module, calc=calc, note=note,
                  last=data[-1][0] if data else None, data=data)

SRC_INDEC = "INDEC (vía API Series de Tiempo, datos.gob.ar)"
SRC_BCRA = "BCRA – API de Estadísticas v4"
SRC_HAC = "Secretaría de Hacienda, Min. Economía (datos.gob.ar)"
SRC_FIN = "Secretaría de Finanzas, Min. Economía"
SRC_ARCA = "ARCA (DGI, DGA, Seg. Social) – serie de Secretaría de Hacienda (datos.gob.ar)"

# ---------------------------------------------------------------- Monthly INDEC series
ids = ["143.3_NO_PR_2004_A_31", "148.3_INIVELNAL_DICI_M_26", "148.3_INUCLEONAL_DICI_M_19",
       "148.3_IREGULANAL_DICI_M_22", "77.3_IET_0_A_25", "78.3_IIT_0_A_25"]
p = get(SERIES_API + "?ids=" + ",".join(ids) + "&start_date=2004-01-01&limit=1000&format=csv", "indec_mensual.csv")
rows = read_csv(p)
col = lambda c: [(x["indice_tiempo"], fnum(x[c])) for x in rows if fnum(x[c]) is not None]
emae = col("emae_desestacionalizada")
ipc = col("ipc_nivel_general_nacional")
nucleo = col("ipc_nucleo_nacional")
regul = col("ipc_regulados_nacional")
expo = col("ica_exportaciones_totales")
impo = col("ica_importaciones_totales")

# BCRA inflation (published from INDEC) extends the INDEC index when datos.gob.ar lags
inf_m = [(d[:8] + "01", v) for d, v in bcra(27)]
inf_a = [(d[:8] + "01", v) for d, v in bcra(28)]
rem = [(d[:8] + "01", v) for d, v in bcra(29)]
ipc_ext = list(ipc)
last = ipc_ext[-1][0]
for d, v in inf_m:
    if d > last:
        ipc_ext.append((d, ipc_ext[-1][1] * (1 + v / 100)))
IPC = dict(ipc_ext)

def real(series):
    """Deflacta a pesos del último mes con IPC disponible."""
    base = ipc_ext[-1][1]
    return [(d, v * base / IPC[d]) for d, v in series if d in IPC]

URL_IPC = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-5-31"
add("ipc_m", "IPC nacional – variación mensual", "%", "M", "INDEC (publicado por BCRA)", "https://www.bcra.gob.ar/PublicacionesEstadisticas/Principales_variables.asp",
    [x for x in inf_m if x[0] >= "2017-01-01"], "inflacion")
add("ipc_a", "IPC nacional – variación interanual", "%", "M", "INDEC (publicado por BCRA)", "https://www.bcra.gob.ar/PublicacionesEstadisticas/Principales_variables.asp",
    [x for x in inf_a if x[0] >= "2017-12-01"], "inflacion")
add("nucleo_a", "IPC núcleo – variación interanual", "%", "M", SRC_INDEC, URL_IPC, yoy(nucleo, 12), "inflacion", calc="Variación interanual del índice")
add("regul_a", "IPC regulados – variación interanual", "%", "M", SRC_INDEC, URL_IPC, yoy(regul, 12), "inflacion", calc="Variación interanual del índice")
add("rem12", "Expectativa de inflación 12 meses (REM, mediana)", "%", "M", SRC_BCRA, "https://www.bcra.gob.ar/PublicacionesEstadisticas/Relevamiento_Expectativas_de_Mercado.asp", rem, "inflacion")

# ---------------------------------------------------------------- Output gap (HP filter, Module 2)
def hp(y, lam):
    n = len(y)
    D = np.zeros((n - 2, n))
    for i in range(n - 2):
        D[i, i:i + 3] = [1, -2, 1]
    return np.linalg.solve(np.eye(n) + lam * D.T @ D, y)

ly = np.log([v for _, v in emae])
trend = hp(ly, 129600)
add("emae", "EMAE desestacionalizado (índice 2004=100)", "índice", "M", SRC_INDEC,
    "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-48", emae, "producto", nd=1)
add("emae_trend", "Producto potencial (tendencia HP, λ=129.600)", "índice", "M", "Cálculo propio sobre EMAE (INDEC)",
    "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-48", [(d, float(np.exp(t))) for (d, _), t in zip(emae, trend)],
    "producto", calc="Filtro Hodrick-Prescott sobre log(EMAE s.e.), λ=129.600 (mensual) – Módulo 2 MDSx",
    note="El filtro HP tiene sesgo de punta: los últimos 12–18 meses se revisan al llegar datos nuevos.", nd=1)
add("gap", "Brecha de producto (EMAE vs. tendencia HP)", "% del potencial", "M", "Cálculo propio sobre EMAE (INDEC)",
    "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-48", [(d, float((a - t) * 100)) for (d, _), a, t in zip(emae, ly, trend)],
    "producto", calc="100 × (log EMAE − log tendencia HP)", note="Sesgo de punta del filtro HP.")
tg = [(emae[i][0], float((trend[i] - trend[i - 12]) * 100)) for i in range(12, len(emae))]
add("pot_g", "Crecimiento potencial (tendencia HP, i.a.)", "%", "M", "Cálculo propio sobre EMAE (INDEC)",
    "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-48", tg, "producto", calc="Variación interanual de la tendencia HP")

# ---------------------------------------------------------------- GDP and demand (Modules 1–3)
p = get(f"{SSPM}/4/distribution/4.2/download/oferta-demanda-globales-precios-2004-valores-trimestrales-base-2004.csv", "od2004.csv")
od = read_csv(p)
def q(c):
    return [(x["indice_tiempo"], fnum(x[c])) for x in od]
pib = q("oferta_global_pib")
comp = {
    "c": ("Consumo privado", q("manda_global_consumo_priv"), 1),
    "g": ("Consumo público", q("demanda_global_consumo_publico"), 1),
    "i": ("Inversión (IBIF)", q("demanda_global_ibif_total"), 1),
    "x": ("Exportaciones", q("demanda_global_exportacion"), 1),
    "m": ("Importaciones", q("oferta_global_importacion"), -1),
}
URL_CN = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-9-47"
add("pib_yoy", "PIB real – variación interanual", "%", "Q", SRC_INDEC, URL_CN, yoy(pib, 4), "demanda", calc="Variación interanual, precios de 2004")
contrib_rows = []
for i in range(4, len(pib)):
    d = pib[i][0]
    base = pib[i - 4][1]
    row = {"d": d, "pib": (pib[i][1] / base - 1) * 100}
    tot = 0
    for k, (lab, s, sg) in comp.items():
        v = sg * (s[i][1] - s[i - 4][1]) / base * 100
        row[k] = round(v, 2)
        tot += v
    row["o"] = round(row["pib"] - tot, 2)  # existencias + discrepancia + objetos valiosos
    row["pib"] = round(row["pib"], 2)
    contrib_rows.append(row)
ibif_parts = {
    "constr": ("Construcción", q("demanda_global_ibif_construccion")),
    "eq_nac": ("Equipo durable nacional", q("demanda_global_ibif_equipo_durable_produccion_nacional")),
    "eq_imp": ("Equipo durable importado", q("demanda_global_ibif_equipo_durable_produccion_importado")),
}
ibif_rows = []
ibif = comp["i"][1]
for i in range(4, len(pib)):
    row = {"d": pib[i][0]}
    for k, (lab, s) in ibif_parts.items():
        row[k] = round((s[i][1] - s[i - 4][1]) / ibif[i - 4][1] * 100, 2)
    row["tot"] = round((ibif[i][1] / ibif[i - 4][1] - 1) * 100, 2)
    ibif_rows.append(row)
inv_rate = [(pib[i][0], ibif[i][1] / pib[i][1] * 100) for i in range(len(pib))]
add("inv_rate", "Tasa de inversión (IBIF / PIB, precios 2004)", "% del PIB", "Q", SRC_INDEC, URL_CN, inv_rate, "producto", calc="IBIF / PIB a precios constantes")

# Nominal GDP (annual) for ratios
p = get(f"{SSPM}/166/distribution/166.2/download/ingreso-ahorro-nacional-prestamo-neto-millones-pesos-precios-corrientes.csv", "ingahorro.csv")
ia = read_csv(p)
pibn = defaultdict(list)
for x in ia:
    if fnum(x["pib"]):
        pibn[x["indice_tiempo"][:4]].append(fnum(x["pib"]))
# INDEC publica el PIB nominal trimestral en valores anualizados: el anual es el promedio de los 4 trimestres
PIBN = {y: sum(v) / 4 for y, v in pibn.items() if len(v) == 4}

# ---------------------------------------------------------------- Monetary & financial (Modules 5–6)
URL_BCRA = "https://www.bcra.gob.ar/PublicacionesEstadisticas/Principales_variables.asp"
tamar = monthly([x for x in bcra(44) if x[0] >= "2017-01-01"])
tamar_tea = monthly(bcra(45))
badlar = monthly([x for x in bcra(7) if x[0] >= "2017-01-01"])
add("badlar", "Tasa BADLAR bancos privados (TNA)", "% TNA", "M", SRC_BCRA, URL_BCRA, badlar, "monetaria", calc="Promedio mensual de datos diarios")
add("tamar", "Tasa TAMAR bancos privados (TNA)", "% TNA", "M", SRC_BCRA, URL_BCRA, tamar, "monetaria", calc="Promedio mensual de datos diarios")
REM = dict(rem)
rr = [(d, ((1 + v / 100) / (1 + REM[d] / 100) - 1) * 100) for d, v in tamar_tea if d in REM]
add("real_rate", "Tasa real ex ante (TAMAR TEA vs. inflación esperada REM 12m)", "%", "M", "Cálculo propio: BCRA (TAMAR, REM)", URL_BCRA, rr, "monetaria",
    calc="(1+TAMAR efectiva anual)/(1+expectativa REM 12m) − 1")
for key, idv, lab in [("bm", 15, "Base monetaria"), ("m2", 1239, "M2 privado"), ("prest", 26, "Préstamos al sector privado"), ("dep", 1526, "Depósitos del sector privado en pesos")]:
    m = monthly(bcra(idv))
    add(key + "_real", f"{lab} – variación real interanual", "%", "M", "Cálculo propio: BCRA deflactado por IPC (INDEC)", URL_BCRA,
        yoy(real(m), 12), "monetaria" if key in ("bm", "m2") else "macrofin", calc="Promedio mensual, deflactado por IPC nacional, variación i.a.")

# ---------------------------------------------------------------- Exchange rate & reserves (Modules 10–11)
a3500 = bcra(5)
add("tc_m", "Tipo de cambio mayorista A3500 (promedio mensual)", "$/US$", "M", SRC_BCRA, URL_BCRA, monthly([x for x in a3500 if x[0] >= "2017-01-01"]), "tcr", calc="Promedio mensual")
band_lo, band_hi = dict(bcra(1187)), dict(bcra(1188))
daily = [(d, v, band_lo.get(d), band_hi.get(d)) for d, v in a3500 if d >= "2025-04-14"]
fx_band = [[d, r(v), r(lo), r(hi)] for d, v, lo, hi in daily if lo and hi]
res = bcra(1)
add("reservas", "Reservas internacionales brutas (fin de mes)", "US$ millones", "M", SRC_BCRA, URL_BCRA, monthly(res, "last"), "externa_sost", nd=0)

p = get("https://www.bcra.gob.ar/Pdfs/PublicacionesEstadisticas/ITCRMSerie.xlsx", "itcrm.xlsx")
ws = openpyxl.load_workbook(p, read_only=True, data_only=True)["ITCRM y bilaterales prom. mens."]
rows_x = list(ws.iter_rows(values_only=True))
hdr = [str(h).strip() if h else "" for h in rows_x[1]]
URL_TCR = "https://www.bcra.gob.ar/PublicacionesEstadisticas/Indice_tipo_cambio_real_multilateral.asp"
for key, name in [("itcrm", "ITCRM"), ("itcr_br", "ITCRB Brasil"), ("itcr_us", "ITCRB Estados Unidos"), ("itcr_cn", "ITCRB China"), ("itcr_eu", "ITCRB Zona Euro")]:
    j = hdr.index(name)
    ser = [(x[0].strftime("%Y-%m-01"), x[j]) for x in rows_x[2:] if isinstance(x[0], dt.datetime) and isinstance(x[j], (int, float))]
    lab = "ITCRM – multilateral" if key == "itcrm" else "ITCR bilateral " + name.replace("ITCRB ", "")
    add(key, lab + " (17-12-15=100)", "índice", "M", "BCRA – Índice de Tipo de Cambio Real", URL_TCR, [s for s in ser if s[0] >= "2004-01-01"], "tcr", nd=1,
        note="Suba = depreciación real (ganancia de competitividad-precio). Datos provisorios.")

# ---------------------------------------------------------------- External position (Module 9)
p = get(f"{SSPM}/160/distribution/160.2/download/estimacion-palance-pagos-mbp6-trimestral.csv", "bop.csv")
bop = read_csv(p)
bk = {"cc": "total_cuenta_corriente", "bienes": "cuenta_corriente_bienes_servicios_total_bienes",
      "serv": "cuenta_corriente_bienes_servicios_total_servicios", "ip": "cuenta_corriente_total_ingresos_primarios",
      "is": "cuenta_corriente_ingresos_secundarios", "cf": "total_cuenta_financiera", "ide": "cuenta_financiera_total_inversion_directa",
      "cart": "cuenta_financiera_total_inversion_cartera", "otra": "cuenta_financiera_total_otra_inversion", "resv": "activos_reserva"}
bop_rows = []
for x in bop:
    if x["indice_tiempo"] < "2016-01-01":
        continue
    row = {"d": x["indice_tiempo"]}
    for k, c in bk.items():
        row[k] = r(fnum(x[c]), 0)
    bop_rows.append(row)
saldo = [(d, e - i) for (d, e), (_, i) in zip(expo, impo)]
add("expo", "Exportaciones de bienes (ICA)", "US$ millones", "M", SRC_INDEC, "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-2-40", [x for x in expo if x[0] >= "2016-01-01"], "externa", nd=0)
add("impo", "Importaciones de bienes (ICA)", "US$ millones", "M", SRC_INDEC, "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-2-40", [x for x in impo if x[0] >= "2016-01-01"], "externa", nd=0)
add("saldo", "Saldo comercial de bienes (ICA)", "US$ millones", "M", SRC_INDEC, "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-2-40", [x for x in saldo if x[0] >= "2016-01-01"], "externa", nd=0, calc="Exportaciones − importaciones")

# ---------------------------------------------------------------- Fiscal (Module 7)
p = get(f"{SSPM}/452/distribution/452.3/download/imig-mensual.csv", "imig.csv")
im = read_csv(p)
cols = list(im[0].keys())
inc_cols = cols[cols.index("iva_neto_reintegros"):cols.index("ingresos_capital") + 1]
tax_groups = {
    "IVA": ["iva_neto_reintegros"], "Ganancias": ["ganancias"], "Seguridad social": ["aportes_contribuciones_seguridad_social"],
    "Débitos y créditos": ["debitos_creditos"], "Derechos de exportación": ["derechos_exportacion"], "Derechos de importación": ["derechos_importacion"],
    "Otros tributarios": ["bienes_personales", "impuestos_internos", "combustibles", "resto_tributarios"],
    "No tributarios y otros": [c for c in inc_cols if c not in ("iva_neto_reintegros", "ganancias", "aportes_contribuciones_seguridad_social", "debitos_creditos",
                                                                 "derechos_exportacion", "derechos_importacion", "bienes_personales", "impuestos_internos", "combustibles", "resto_tributarios")],
}
sp_cols = cols[cols.index("jubilaciones_pensiones_contributivas"):cols.index("fondo_federal_solidario") + 1]
sp_groups = {
    "Jubilaciones y pensiones": ["jubilaciones_pensiones_contributivas"],
    "Asignaciones y AUH": ["asignacion_familiares_hijo"],
    "Pensiones no contributivas": ["pensiones_no_contributivas"],
    "PAMI y otros programas": ["prestaciones_inssjp", "otros_programas"],
    "Subsidios energía y transporte": ["energia", "transporte", "otras_funciones"],
    "Salarios y funcionamiento": ["salarios", "otros_gastos_funcionamiento"],
    "Transferencias a provincias": [c for c in sp_cols if c.startswith("transferencias_corrientes_provincias")] + ["fondo_federal_solidario"],
    "Universidades, empresas y otros": ["otros_corrientes_transferencias_universidades", "otros_corrientes_deficit_operativo_empresas_publicas", "otros_corrientes_resto"],
    "Gasto de capital": [c for c in sp_cols if c.startswith("capital_")],
}
fis_m = []
for x in im:
    d = x["indice_tiempo"]
    v = {c: fnum(x[c]) or 0.0 for c in cols if c != "indice_tiempo"}
    ing = sum(v[c] for c in inc_cols)
    rp = v["resultado_primario"]
    fis_m.append(dict(d=d, ing=ing, gp=ing - rp, rp=rp, int=v["intereses_netos"], rf=v["resultado_financiero"],
                      tax={k: sum(v[c] for c in cs) for k, cs in tax_groups.items()},
                      sp={k: sum(v[c] for c in cs) for k, cs in sp_groups.items()}))
# check: groups add up
chk = max(abs(sum(m["sp"].values()) - m["gp"]) for m in fis_m)
print("control gasto primario (máx. diferencia, millones $):", round(chk, 1))
fis_annual = []
years = sorted({m["d"][:4] for m in fis_m})
for y in years:
    ms = [m for m in fis_m if m["d"][:4] == y]
    if len(ms) != 12:
        continue
    row = {"y": y}
    for k in ("ing", "gp", "rp", "int", "rf"):
        row[k] = sum(m[k] for m in ms)
    row["tax"] = {k: sum(m["tax"][k] for m in ms) for k in tax_groups}
    row["sp"] = {k: sum(m["sp"][k] for m in ms) for k in sp_groups}
    if y in PIBN:
        pb = PIBN[y]
        out = {"y": y, "pib": True}
        for k in ("ing", "gp", "rp", "int", "rf"):
            out[k] = round(row[k] / pb * 100, 2)
        out["tax"] = {k: round(v / pb * 100, 2) for k, v in row["tax"].items()}
        out["sp"] = {k: round(v / pb * 100, 2) for k, v in row["sp"].items()}
        fis_annual.append(out)
for i in range(1, len(fis_annual)):
    fis_annual[i]["imp"] = round(-(fis_annual[i]["rp"] - fis_annual[i - 1]["rp"]), 2)
# Módulo 7: resultado primario ajustado por el ciclo (elasticidad de ingresos = 1, gasto primario no cíclico).
# Con esas elasticidades: ingresos/PIB potencial = ingresos/PIB; gasto/PIB potencial = gasto/PIB × (PIB/potencial).
gap_y = defaultdict(list)
for (d, _), a, t in zip(emae, ly, trend):
    gap_y[d[:4]].append(float((a - t) * 100))
for row in fis_annual:
    g = gap_y.get(row["y"])
    if g and len(g) == 12:
        gy = sum(g) / 12
        row["gap"] = round(gy, 2)
        row["capb"] = round(row["ing"] - row["gp"] * float(np.exp(gy / 100)), 2)
for i in range(1, len(fis_annual)):
    a, b = fis_annual[i - 1].get("capb"), fis_annual[i].get("capb")
    if a is not None and b is not None:
        fis_annual[i]["imp_aj"] = round(-(b - a), 2)
# 12-month rolling, real pesos of last month
fis_roll = []
for i in range(11, len(fis_m)):
    w = fis_m[i - 11:i + 1]
    if not all(m["d"] in IPC for m in w):
        continue
    def rs(k): return sum(m[k] * ipc_ext[-1][1] / IPC[m["d"]] for m in w) / 1e6  # billones
    fis_roll.append({"d": fis_m[i]["d"], "ing": r(rs("ing")), "gp": r(rs("gp")), "rp": r(rs("rp")), "int": r(rs("int")), "rf": r(rs("rf"))})
# monthly real (for drill-down) last 36 months
fis_month = []
for m in fis_m:
    if m["d"] in IPC and m["d"] >= "2023-01-01":
        k = ipc_ext[-1][1] / IPC[m["d"]] / 1e6
        fis_month.append({"d": m["d"], "rp": r(m["rp"] * k, 3), "rf": r(m["rf"] * k, 3), "ing": r(m["ing"] * k, 3), "gp": r(m["gp"] * k, 3)})

p = get(f"{SSPM}/172/distribution/172.3/download/recaudacion-tributaria-datos-mensuales.csv", "recaud.csv")
rc = read_csv(p)
for key, c, lab in [("rec_tot", "total_recaudacion", "Recaudación total"), ("rec_dgi", "subtotal_dgi", "Recaudación DGI (impositiva)"),
                    ("rec_dga", "subtotal_dga", "Recaudación DGA (aduana)"), ("rec_ss", "seguridad_social", "Recaudación Seguridad Social")]:
    s = [(x["indice_tiempo"], fnum(x[c])) for x in rc if fnum(x[c])]
    add(key, lab + " – variación real interanual", "%", "M", SRC_ARCA, "https://www.afip.gob.ar/institucional/estudios/recaudacion/", yoy(real(s), 12), "fiscal",
        calc="Deflactada por IPC nacional, variación i.a.")

# ---------------------------------------------------------------- Debt sustainability (Module 8)
# Último cuadro trimestral de deuda publicado por la Secretaría de Finanzas (se busca en su página; si falla, se usa el último conocido)
def ultimo_cuadro_deuda():
    import re
    try:
        html = subprocess.run(["curl", "-s", "-L", "-m", "60", "-A", "Mozilla/5.0", "https://www.argentina.gob.ar/economia/finanzas/datos-trimestrales-de-la-deuda"],
                              capture_output=True, check=True).stdout.decode("utf-8", "ignore")
        full = re.findall(r'https://www\.argentina\.gob\.ar/sites/default/files/deuda_publica_\d{2}-\d{2}-\d{4}[^"]*?\.xlsx', html)
        if full:
            return max(full, key=lambda u: tuple(reversed(re.search(r"(\d{2})-(\d{2})-(\d{4})", u).groups())))
    except Exception as e:
        print("Aviso: no se pudo leer la página de deuda:", e)
    return "https://www.argentina.gob.ar/sites/default/files/deuda_publica_30-06-2026_0.xlsx"
URL_DEUDA_XLSX = ultimo_cuadro_deuda()
print("Cuadro de deuda:", URL_DEUDA_XLSX)
p = get(URL_DEUDA_XLSX, "deuda.xlsx")
ws = openpyxl.load_workbook(p, read_only=True, data_only=True)["A.4.7"]
rws = list(ws.iter_rows(values_only=True))
yrs = [str(c).split(" (")[0].strip() for c in rws[7][3:] if c is not None]
def drow(i, scale=100):
    vals = rws[i][3:3 + len(yrs)]
    return [(y, v * scale) for y, v in zip(yrs, vals) if isinstance(v, (int, float))]
URL_DEU = "https://www.argentina.gob.ar/economia/finanzas/datos-trimestrales-de-la-deuda"
debt = {
    "deuda_pib": ("Deuda bruta Adm. Central", "% del PIB", drow(9)),
    "deuda_ext_pib": ("Deuda externa Adm. Central", "% del PIB", drow(10)),
    "int_pib": ("Intereses pagados", "% del PIB", drow(11)),
    "deuda_me": ("Deuda en moneda extranjera", "% de la deuda bruta", drow(13)),
    "deuda_cer": ("Deuda ajustable por CER", "% de la deuda bruta", drow(14)),
    "vida": ("Vida promedio de la deuda bruta", "años", drow(20, 1)),
    "me_res": ("Deuda en moneda extranjera / reservas", "% de reservas", drow(22)),
    "me_x": ("Deuda en moneda extranjera / exportaciones", "% de exportaciones", drow(25)),
}
for k, (lab, unit, ser) in debt.items():
    add(k, lab, unit, "A", SRC_FIN, URL_DEU, ser, "sostenibilidad",
        note="Último dato: II trim. 2026 (ratios trimestrales sobre PIB de 4 trimestres). Excluye deuda elegible no presentada al canje, salvo el ratio de deuda bruta." if k == "deuda_pib" else None)

# ---------------------------------------------------------------- Módulo 4: traspaso del tipo de cambio a precios
# Regresión por MCO en ventanas móviles de 48 meses:
#   inflación_t = c + b0·dep_t + b1·dep_t-1 + b2·dep_t-2 + a·inflación_t-1
# dep = variación mensual del A3500 promedio. Traspaso a 3 meses = b0+b1+b2; de largo plazo = (b0+b1+b2)/(1−a).
ipc_mm = dict((d, v) for d, v in S["ipc_m"]["data"])
tcm = S["tc_m"]["data"]
dep = {tcm[i][0]: (tcm[i][1] / tcm[i - 1][1] - 1) * 100 for i in range(1, len(tcm))}
pt_d = sorted(set(ipc_mm) & set(dep))
PT_W = 48
pt_sr, pt_lr = [], []
for j in range(PT_W, len(pt_d) + 1):
    w = pt_d[j - PT_W:j]
    X = np.array([[1, dep[w[t]], dep[w[t - 1]], dep[w[t - 2]], ipc_mm[w[t - 1]]] for t in range(3, len(w))])
    Y = np.array([ipc_mm[w[t]] for t in range(3, len(w))])
    b = np.linalg.lstsq(X, Y, rcond=None)[0]
    sr = float(b[1:4].sum())
    pt_sr.append((w[-1], sr * 100))
    if b[4] < 0.95:
        pt_lr.append((w[-1], sr / (1 - float(b[4])) * 100))
PT_CALC = ("MCO en ventanas móviles de 48 meses: inflación mensual (IPC) sobre la variación mensual del dólar mayorista "
           "(mes actual y dos anteriores) y la inflación del mes previo. Cada punto usa los 48 meses que terminan en esa fecha.")
add("pt_sr", "Traspaso a 3 meses (de cada 100% de suba del dólar)", "%", "M", "Cálculo propio: IPC (INDEC) y A3500 (BCRA)", URL_BCRA,
    pt_sr, "inflacion", calc=PT_CALC, nd=0)
add("pt_lr", "Traspaso de largo plazo (de cada 100% de suba del dólar)", "%", "M", "Cálculo propio: IPC (INDEC) y A3500 (BCRA)", URL_BCRA,
    pt_lr, "inflacion", calc=PT_CALC + " Largo plazo = efecto a 3 meses ÷ (1 − persistencia de la inflación).",
    note="Estimación estadística simple: no separa el efecto del dólar de otros shocks del mismo mes (tarifas, cosechas, controles de precios).", nd=0)

# ---------------------------------------------------------------- Profundización fiscal
# Acumulado del año en curso vs. mismos meses del año anterior, en pesos constantes (billones)
yl = fis_m[-1]["d"][:4]
nm = int(fis_m[-1]["d"][5:7])
def ytd(y):
    ms = [m for m in fis_m if m["d"][:4] == y and int(m["d"][5:7]) <= nm and m["d"] in IPC]
    k = lambda m: ipc_ext[-1][1] / IPC[m["d"]] / 1e6
    o = {key: r(sum(m[key] * k(m) for m in ms), 2) for key in ("ing", "gp", "rp", "int", "rf")}
    o["tax"] = {g: r(sum(m["tax"][g] * k(m) for m in ms), 2) for g in tax_groups}
    o["sp"] = {g: r(sum(m["sp"][g] * k(m) for m in ms), 2) for g in sp_groups}
    return o
fis_ytd = {"year": yl, "months": nm, "base": ipc_ext[-1][0], "cur": ytd(yl), "prev": ytd(str(int(yl) - 1))}

# ---------------------------------------------------------------- Profundización deuda (Secretaría de Finanzas)
wbd = openpyxl.load_workbook(p, read_only=True, data_only=True)
def sheet_rows(name):
    return [[c for c in rw] for rw in wbd[name].iter_rows(values_only=True)]
def find(rows, label, start=0):
    for i in range(start, len(rows)):
        t = next((c for c in rows[i] if isinstance(c, str) and c.strip()), None)
        if t and t.strip().upper().startswith(label.upper()):
            return i
    raise KeyError(label)
def nums(row):
    return [c for c in row if isinstance(c, (int, float))]
a21 = sheet_rows("A.2.1")
hdr_i = find(a21, "Saldo al")
dates21 = [c.replace("Saldo al ", "") for c in a21[hdr_i] if isinstance(c, str) and c.startswith("Saldo")]
def v21(label, start=0):
    return [x / 1e6 for x in nums(a21[find(a21, label, start)])]  # miles de US$ -> miles de millones
lp = find(a21, "III- MEDIANO")
cp = find(a21, "IV- CORTO")
oi = v21("ORGANISMOS INTERNACIONALES", lp)
fmi = v21("- FMI", lp)
debt_by = {
    "dates": dates21,
    "rows": [
        ["Bonos en pesos", v21("- Moneda nacional", lp)],
        ["Bonos en moneda extranjera", v21("- Moneda extranjera", lp)],
        ["Letras del Tesoro", [a + b for a, b in zip(v21("LETRAS DEL TESORO", lp), v21("LETRAS DEL TESORO", cp))]],
        ["FMI", fmi],
        ["Otros organismos internacionales (BID, Banco Mundial, CAF…)", [a - b for a, b in zip(oi, fmi)]],
        ["Adelantos transitorios del BCRA", [a + b for a, b in zip(v21("ADELANTOS TRANSITORIOS BCRA", lp), v21("ADELANTOS TRANSITORIOS BCRA", cp))]],
    ],
    "total": v21("II- DEUDA BRUTA"),
}
debt_by["rows"].append(["Otros (bonos de corto plazo, avales, bancos…)", [t - sum(rw[1][i] for rw in debt_by["rows"]) for i, t in enumerate(debt_by["total"])]])
debt_by["rows"] = [[l, [round(x, 2) for x in v]] for l, v in debt_by["rows"]]
debt_by["total"] = [round(x, 2) for x in debt_by["total"]]

a14 = sheet_rows("A.1.4")
def v14(label):
    return nums(a14[find(a14, label)])[4] / 1e6  # columna "Total deuda bruta" en miles de US$
debt_cur = [["Pesos ajustables por inflación (CER)", v14("Deuda ajustable por CER")], ["Pesos sin ajuste (tasa fija o variable)", v14("Deuda no ajustable por CER")],
            ["Dólares", v14("Deuda en dólares")], ["DEG (préstamos del FMI)", v14("Deuda en Derechos")], ["Euros", v14("Deuda en Euros")],
            ["Yenes y otras", v14("Deuda en Yenes") + v14("Deuda en otras monedas")]]
debt_cur = [[l, round(v, 2)] for l, v in debt_cur]

a36 = sheet_rows("A.3.6")
yi = find(a36, "TIPO DE ACREEDOR")
mat_years = [c for c in a36[yi] if isinstance(c, int)]
ti = find(a36, "TOTAL", yi + 1)
cap = nums(a36[find(a36, "CAPITAL", ti)])[:len(mat_years)]
inte = nums(a36[find(a36, "INTERÉS", ti)])[:len(mat_years)]
mat_note = next((c for c in a36[find(a36, "(En miles")] if isinstance(c, str)), "")
maturities = {"years": mat_years[:10], "cap": [round(x / 1e6, 2) for x in cap[:10]], "int": [round(x / 1e6, 2) for x in inte[:10]], "fx": mat_note.strip("() ")}
add("int_rec", "Intereses pagados como % de la recaudación", "% de recursos tributarios", "A", SRC_FIN, URL_DEU, drow(28), "sostenibilidad")

# ---------------------------------------------------------------- Profundización externa
p = get(f"{SSPM}/74/distribution/74.3/download/intercambio-comercial-argentino-mensual.csv", "ica.csv")
ica = [x for x in read_csv(p) if x["indice_tiempo"] >= "2015-01-01"]
EXP = {"Productos primarios": "ica_exportacion_productos_primarios", "Manufacturas de origen agropecuario (MOA)": "ica_exportacion_manufacturas_origen_agropecuario",
       "Manufacturas de origen industrial (MOI)": "ica_exportacion_manufacturas_origen_industrial", "Combustibles y energía": "ica_exportacion_combustible_energia"}
IMP = {"Bienes intermedios": "ica_importaciones_bienes_intermedios", "Piezas y accesorios para bienes de capital": "ica_importaciones_piezas_accesorios_bienes_capital",
       "Bienes de capital": "ica_importaciones_bienes_capital", "Bienes de consumo": "ica_importaciones_bienes_consumo",
       "Combustibles y lubricantes": "ica_importaciones_combustibles_lubricantes", "Vehículos de pasajeros": "ica_importaciones_vehiculos_automotores_pasajeros",
       "Resto": "ica_importaciones_resto"}
def by_year(rows, cols):
    last = max(x["indice_tiempo"] for x in rows if fnum(x[list(cols.values())[0]]) is not None)
    ly, lm = last[:4], int(last[5:7])
    out = []
    for y in sorted({x["indice_tiempo"][:4] for x in rows}):
        ms = [x for x in rows if x["indice_tiempo"][:4] == y and fnum(x[list(cols.values())[0]]) is not None]
        if len(ms) == 12:
            out.append({"y": y, "v": {k: round(sum(fnum(x[c]) or 0 for x in ms), 0) for k, c in cols.items()}})
    # últimos 12 meses y mismos 12 meses un año antes
    def roll(endy, endm):
        keys = []
        for i in range(12):
            mm = endm - i; yy = int(endy)
            while mm <= 0: mm += 12; yy -= 1
            keys.append(f"{yy}-{mm:02d}-01")
        ms = [x for x in rows if x["indice_tiempo"] in keys]
        return {k: round(sum(fnum(x[c]) or 0 for x in ms), 0) for k, c in cols.items()}
    return {"years": out, "last": last, "l12": roll(ly, lm), "p12": roll(str(int(ly) - 1), lm)}
trade_x = by_year(ica, EXP)
trade_m = by_year(ica, IMP)

p = get(f"{SSPM}/77/distribution/77.3/download/exportaciones-por-paises-regiones-mensual.csv", "expo_paises.csv")
ep = read_csv(p)
DEST = {"Brasil": "ica_exportaciones_brasil", "China": "ica_exportaciones_china", "Estados Unidos": "ica_exportaciones_estados_unidos", "Chile": "ica_exportaciones_chile",
        "India": "ica_exportaciones_india", "Resto del Mercosur": None, "Total": "ica_exportaciones_totales"}
dest_cols = {k: c for k, c in DEST.items() if c}
dest = by_year([x for x in ep if x["indice_tiempo"] >= "2015-01-01"], dest_cols)
for blk in [dest["l12"], dest["p12"]]:
    blk["Resto del mundo"] = blk["Total"] - sum(v for k, v in blk.items() if k != "Total")

# Cuenta corriente anual como % del PIB en dólares (PIB nominal INDEC / tipo de cambio A3500 promedio)
fx_y = defaultdict(list)
for d, v in a3500:
    fx_y[d[:4]].append(v)
cc_y = defaultdict(list)
for x in bop:
    if fnum(x["total_cuenta_corriente"]) is not None:
        cc_y[x["indice_tiempo"][:4]].append(fnum(x["total_cuenta_corriente"]))
cc_pib = []
for y in sorted(PIBN):
    if y >= "2016" and len(cc_y.get(y, [])) == 4 and fx_y.get(y):
        pib_usd = PIBN[y] / (sum(fx_y[y]) / len(fx_y[y]))  # millones de US$
        cc_pib.append((y, sum(cc_y[y]) / pib_usd * 100))
add("cc_pib", "Cuenta corriente anual", "% del PIB", "A", "Cálculo propio: INDEC (balanza de pagos y PIB) y BCRA (A3500)", "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-35-45",
    cc_pib, "externa", calc="Suma de 4 trimestres / (PIB nominal ÷ tipo de cambio A3500 promedio del año)")
# Reservas en meses de importaciones
impo_d = dict(impo)
res_m = monthly(res, "last")
cov = []
for d, v in res_m:
    ks = sorted(k for k in impo_d if k <= d)[-12:]
    if len(ks) == 12 and (int(d[:4]) * 12 + int(d[5:7])) - (int(ks[-1][:4]) * 12 + int(ks[-1][5:7])) <= 3:
        cov.append((d, v / (sum(impo_d[k] for k in ks) / 12)))
add("res_meses", "Reservas en meses de importaciones", "meses", "M", "Cálculo propio: BCRA (reservas) e INDEC (importaciones)", URL_BCRA, [c for c in cov if c[0] >= "2016-01-01"], "externa_sost",
    calc="Reservas brutas de fin de mes / promedio mensual de importaciones de los últimos 12 meses", nd=1)
# Compras netas de divisas del BCRA
compras = defaultdict(float)
for d, v in bcra(78):
    compras[d[:7] + "-01"] += v
add("compras", "Compras de divisas del BCRA (suma mensual)", "US$ millones", "M", SRC_BCRA, URL_BCRA, sorted(compras.items()), "externa_sost", nd=0,
    calc="Suma mensual de la variación diaria de reservas por compra de divisas")

# ---------------------------------------------------------------- Reservas: brutas y una aproximación parcial a las netas
# Solo componentes que publica el BCRA en su API: encajes de depósitos en dólares (cuentas corrientes en ME en el BCRA, id 1243)
# y depósitos del Tesoro en moneda extranjera en el BCRA (id 1266, en pesos; desde 2024, se pasan a US$ con el A3500).
URL_RES = "https://www.bcra.gob.ar/PublicacionesEstadisticas/Principales_variables.asp"
enc_m = dict(monthly(bcra(1243), "last"))
tes_ars = dict(monthly(bcra(1266), "last"))
fx_last = dict(monthly(a3500, "last"))
res_last = monthly(res, "last")
add("encajes", "Encajes de depósitos en dólares en el BCRA", "US$ millones", "M", SRC_BCRA, URL_RES, [(d, v) for d, v in enc_m.items() if d >= "2016-01-01"], "externa_sost", nd=0,
    calc="Cuentas corrientes en moneda extranjera en el BCRA (variable 1243), último dato de cada mes")
add("res_sin_enc", "Reservas brutas menos encajes en dólares", "US$ millones", "M", "Cálculo propio sobre BCRA – API de Estadísticas v4", URL_RES,
    [(d, v - enc_m[d]) for d, v in res_last if d in enc_m and d >= "2016-01-01"], "externa_sost", nd=0,
    calc="Reservas internacionales (var. 1) − cuentas corrientes en moneda extranjera en el BCRA (var. 1243), fin de mes",
    note="Aproximación parcial: no descuenta el swap con China, pases con bancos del exterior ni otros pasivos de corto plazo que la API del BCRA no publica. No es la definición de reservas netas del programa con el FMI.")
add("res_sin_enc_tes", "Reservas brutas menos encajes y depósitos del Tesoro en dólares", "US$ millones", "M", "Cálculo propio sobre BCRA – API de Estadísticas v4", URL_RES,
    [(d, v - enc_m[d] - tes_ars[d] / fx_last[d]) for d, v in res_last if d in enc_m and d in tes_ars and d in fx_last], "externa_sost", nd=0,
    calc="Además resta los depósitos del gobierno en moneda extranjera en el BCRA (var. 1266, pesos ÷ A3500 de fin de mes). Serie disponible desde 2024.")

# ---------------------------------------------------------------- Empleo, salarios y pobreza (INDEC y Secretaría de Trabajo)
URL_EPH = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-4-31-58"
eph = read_csv(get(f"{SSPM}/42/distribution/42.3/download/evolucion-principales-variables-ocupacionales-eph-continua-valores-trimestrales.csv", "eph.csv"))
for key, c, lab in [("desocup", "eph_continua_desocupacion_total", "Tasa de desocupación"), ("empleo", "eph_continua_empleo_total", "Tasa de empleo"),
                    ("actividad", "eph_continua_actividad_total", "Tasa de actividad"), ("subocup", "eph_continua_subocupacion_total", "Tasa de subocupación")]:
    add(key, lab, "% de la población económicamente activa" if key in ("desocup", "subocup") else "% de la población total", "Q", SRC_INDEC + " – EPH, 31 aglomerados", URL_EPH,
        [(x["indice_tiempo"], fnum(x[c]) * 100) for x in eph if fnum(x[c]) is not None and x["indice_tiempo"] >= "2016-01-01"], "social", nd=1)

URL_SIPA = "https://www.argentina.gob.ar/trabajo/estadisticas"
sipa = read_csv(get(f"{SSPM}/151/distribution/151.1/download/trabajadores-registrados-modalidad-ocupacional-principal-mensual-total-pais-miles-base-2012.csv", "sipa.csv"))
SIPA_C = {"Asalariados privados": "asalariados_priv_sin_estac", "Asalariados públicos": "asalariados_pub_sin_estac", "Casas particulares": "asalariados_casas_particulares_sin_estac",
          "Autónomos": "independientes_autonomos_sin_estac", "Monotributo": "independientes_monotributo_sin_estac", "Monotributo social": "independientes_monotributo_social_sin_estac"}
sipa = [x for x in sipa if x["indice_tiempo"] >= "2016-01-01" and fnum(x["total_sin_estac"]) is not None]
add("sipa_tot", "Trabajadores registrados (total)", "miles de personas", "M", "Secretaría de Trabajo – SIPA (datos.gob.ar)", URL_SIPA,
    [(x["indice_tiempo"], fnum(x["total_sin_estac"])) for x in sipa], "social", nd=0, calc="Serie sin estacionalidad")
add("sipa_priv", "Asalariados registrados del sector privado", "miles de personas", "M", "Secretaría de Trabajo – SIPA (datos.gob.ar)", URL_SIPA,
    [(x["indice_tiempo"], fnum(x["asalariados_priv_sin_estac"])) for x in sipa], "social", nd=0, calc="Serie sin estacionalidad")
sipa_comp = {"last": sipa[-1]["indice_tiempo"], "cats": list(SIPA_C),
             "rows": [{"d": x["indice_tiempo"], **{k: fnum(x[c]) for k, c in SIPA_C.items()}} for x in sipa]}

URL_SAL = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-4-31-61"
sal = read_csv(get(f"{SSPM}/149/distribution/149.1/download/indice-salarios-periodicidad-mensual-base-octubre-2016.csv", "sal.csv"))
SAL_C = [("sal_tot", "indice_salarios", "Total"), ("sal_priv", "indice_salarios_registrado_sector_privado", "Registrados del sector privado"),
         ("sal_pub", "indice_salarios_registrado_sector_publico", "Registrados del sector público"), ("sal_nr", "indice_salarios_no_registrado_sector_privado", "No registrados")]
for key, c, lab in SAL_C:
    s = [(x["indice_tiempo"], fnum(x[c])) for x in sal if fnum(x[c]) is not None and x["indice_tiempo"] in IPC]
    base = sum(v / IPC[d] for d, v in s if d[:4] == "2017") / 12  # índice real, promedio 2017 = 100
    add(key, "Salario real – " + lab, "índice, promedio 2017 = 100", "M", SRC_INDEC + " – Índice de salarios", URL_SAL,
        [(d, v / IPC[d] / base * 100) for d, v in s if d >= "2016-01-01"], "social", nd=1,
        calc="Índice de salarios deflactado por IPC; promedio 2017 = 100",
        note="Según la metodología del INDEC, el índice de asalariados no registrados refleja los salarios con un rezago de 5 meses." if key == "sal_nr" else None)

URL_POB = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-4-46-152"
pob = read_csv(get(f"{SSPM}/64/distribution/64.2/download/poblacion-con-ingresos-por-debajo-linea-pobreza-eph-continua.csv", "pobreza.csv"))
add("pobreza", "Personas bajo la línea de pobreza", "% de las personas", "S", SRC_INDEC + " – EPH, 31 aglomerados urbanos", URL_POB,
    [(x["indice_tiempo"], fnum(x["poblacion_pobre_pct_total_continua"]) * 100) for x in pob if fnum(x["poblacion_pobre_pct_total_continua"]) is not None and x["indice_tiempo"] >= "2016-01-01"],
    "social", nd=1, note="Dato semestral: enero-junio o julio-diciembre. Se toma el archivo CSV del INDEC; la fecha indica el inicio del semestre.")

# ---------------------------------------------------------------- Módulo 11: deuda externa total (INDEC) y métrica ARA del FMI
import xml.etree.ElementTree as ET
p = get("https://www.indec.gob.ar/ftp/cuadros/economia/EXD.XML", "exd.xml")
EXD = {}
for se in ET.parse(p).iter():
    if se.tag.endswith("Series"):
        a = se.attrib
        k = (a["REF_SECTOR"], a["FUNCTIONAL_CAT"], a["INSTR_ASSET"], a["MATURITY"])
        EXD[k] = {o.attrib["TIME_PERIOD"]: float(o.attrib["OBS_VALUE"]) for o in se if o.tag.endswith("Obs") and o.attrib.get("OBS_VALUE")}
qd = lambda t: f"{t[:4]}-{(int(t[-1]) - 1) * 3 + 1:02d}-01"
ext_q = sorted(EXD[("S1", "_T", "F", "_Z")])
EXT_SECT = [("gob", "Gobierno", [("S13", "TXD", "F", "_Z")]), ("bcra", "Banco Central", [("S121", "TXD", "F", "_Z")]),
            ("bancos", "Bancos", [("S122", "TXD", "F", "_Z")]), ("emp", "Empresas y otras financieras", [("S1Z", "TXD", "F", "_Z")]),
            ("grupo", "Deuda con empresas del mismo grupo (inversión directa)", [("S11", "D", "FL", "L")])]
ext_rows = []
for t in ext_q:
    row = {"d": qd(t), "tot": round(EXD[("S1", "_T", "F", "_Z")][t] / 1000, 2)}
    for k, _, keys in EXT_SECT:
        row[k] = round(sum(EXD[x].get(t, 0) for x in keys) / 1000, 2)
    ext_rows.append(row)
chk_ext = max(abs(r["tot"] - sum(r[k] for k, _, _ in EXT_SECT)) for r in ext_rows)
print("control deuda externa por sector (máx. diferencia, miles de M US$):", round(chk_ext, 2))
std = {t: sum(v.get(t, 0) for k, v in EXD.items() if k[1] == "TXD" and k[3] == "S" and k[0] != "S1Z") for t in ext_q}
std_port = {t: sum(v.get(t, 0) for k, v in EXD.items() if k[1] == "P" and k[3] == "S" and k[0] != "S1Z") for t in ext_q}
# Pasivos de inversión de cartera (PII, INDEC) para "otros pasivos" del ARA
p = get(SERIES_API + "?ids=144.2_PVOSINLESC_0_T_38&limit=1000&format=csv", "pii_cartera.csv")
port_liab = {x["indice_tiempo"]: fnum(x["pasivos_inversion_cartera_trimestrales"]) for x in read_csv(p)}
# Exportaciones de bienes y servicios (balanza de pagos, suma de 4 trimestres)
xq = [(x["indice_tiempo"], fnum(x["cuenta_corrientes_bienes_servicios_bienes_exportaciones_fob"]), fnum(x["cuenta_corriente_bienes_servicios_ingresos_servicios"])) for x in bop]
x4 = {xq[i][0]: sum(a + b for _, a, b in xq[i - 3:i + 1]) for i in range(3, len(xq)) if all(a is not None and b is not None for _, a, b in xq[i - 3:i + 1])}
# Agregado monetario amplio (M3 en pesos y dólares, BCRA var. 1623, miles de $) y reservas al cierre del trimestre
m3 = monthly(bcra(1623), "last")
m3m = dict(m3)
resm = dict(monthly(res, "last"))
tcmm = dict(monthly(a3500))
def qend(d):
    y, m = int(d[:4]), int(d[5:7]) + 2
    return f"{y}-{m:02d}-01"
ara = []
for t in ext_q:
    d = qd(t); e = qend(d)
    if d not in x4 or d not in port_liab or e not in m3m or e not in resm or e not in tcmm:
        continue
    X = x4[d]; M2u = m3m[e] * 1000 / tcmm[e] / 1e6; STD = std[t]; OL = max(0.0, port_liab[d] - std_port[t]); R = resm[e]
    fijo = 0.10 * X + 0.10 * M2u + 0.30 * STD + 0.20 * OL
    flot = 0.05 * X + 0.05 * M2u + 0.30 * STD + 0.15 * OL
    ara.append({"d": d, "res": round(R), "x": round(X), "m2": round(M2u), "std": round(STD), "ol": round(OL),
                "fijo": round(fijo), "flot": round(flot), "r_fijo": round(R / fijo * 100, 1), "r_flot": round(R / flot * 100, 1)})
URL_EXD = "https://www.indec.gob.ar/indec/web/Nivel4-Tema-3-35-45"
add("ext_tot", "Deuda externa bruta total (todos los sectores)", "miles de M US$", "Q", "INDEC – Deuda externa (EXD)", URL_EXD,
    [(r["d"], r["tot"]) for r in ext_rows], "externa_sost", nd=1)
add("ext_x", "Deuda externa total / exportaciones de bienes y servicios (12 meses)", "%", "Q", "Cálculo propio: INDEC (deuda externa y balanza de pagos)", URL_EXD,
    [(r["d"], r["tot"] * 1000 / x4[r["d"]] * 100) for r in ext_rows if r["d"] in x4], "externa_sost", nd=0)
add("ara_flot", "Reservas / métrica ARA (tipo de cambio flotante)", "%", "Q", "Cálculo propio: BCRA, INDEC – metodología ARA del FMI", URL_EXD,
    [(a["d"], a["r_flot"]) for a in ara], "externa_sost", nd=0,
    calc="ARA flotante = 5% exportaciones + 5% M3 en US$ + 30% deuda externa de corto plazo + 15% otros pasivos de cartera",
    note="Aproximación: la deuda de corto plazo es por plazo original (el FMI usa plazo residual, que es mayor).")
add("ara_fijo", "Reservas / métrica ARA (tipo de cambio fijo)", "%", "Q", "Cálculo propio: BCRA, INDEC – metodología ARA del FMI", URL_EXD,
    [(a["d"], a["r_fijo"]) for a in ara], "externa_sost", nd=0,
    calc="ARA fijo = 10% exportaciones + 10% M3 en US$ + 30% deuda externa de corto plazo + 20% otros pasivos de cartera")

# ---------------------------------------------------------------- Módulo 4: curva de Phillips (con expectativas)
# Sorpresa inflacionaria = inflación de los últimos 12 meses − lo que el REM esperaba 12 meses antes.
IPA, REX, GAP = dict(S["ipc_a"]["data"]), dict(S["rem12"]["data"]), dict(S["gap"]["data"])
def back12(d): return f"{int(d[:4]) - 1}{d[4:]}"
phil = []
for d in sorted(IPA):
    e = REX.get(back12(d))
    gaps = [GAP.get(f"{int(d[:4]) - (1 if int(d[5:7]) <= k else 0)}-{(int(d[5:7]) - k - 1) % 12 + 1:02d}-01") for k in range(12)]
    if e is None or any(g is None for g in gaps):
        continue
    phil.append({"d": d, "gap": round(sum(gaps) / 12, 2), "sur": round(IPA[d] - e, 1), "pi": IPA[d], "ex": e})
_x = np.array([p["gap"] for p in phil]); _y = np.array([p["sur"] for p in phil])
_b = float(np.polyfit(_x, _y, 1)[0]) if len(phil) > 12 else None
phil_fit = {"slope": round(_b, 2) if _b is not None else None, "icpt": round(float(np.polyfit(_x, _y, 1)[1]), 2) if _b is not None else None,
            "r": round(float(np.corrcoef(_x, _y)[0, 1]), 2) if _b is not None else None, "n": len(phil)}
print("Phillips:", phil_fit)

# ---------------------------------------------------------------- Módulos 1–2: contabilidad del crecimiento (insumos anuales)
# PIB e inversión (IBIF) a precios de 2004 (INDEC) y personas ocupadas (EPH, total aglomerados, INDEC).
p = get(SERIES_API + "?ids=49.2_TAEO_0_0_30&limit=1000&format=csv", "eph_ocupados.csv")
ocq = defaultdict(list)
for x in read_csv(p):
    v = fnum(x["total_aglomerados_eph_ocupados"])
    if v is not None:
        ocq[x["indice_tiempo"][:4]].append(v)
ga_y = defaultdict(lambda: [0.0, 0.0, 0])
for (d, y_), (_, i_) in zip(pib, comp["i"][1]):
    if y_ is not None and i_ is not None:
        a = ga_y[d[:4]]; a[0] += y_; a[1] += i_; a[2] += 1
yrs = sorted(k for k, a in ga_y.items() if a[2] == 4 and int(k) >= 2004)
Lraw = {k: sum(v) / len(v) for k, v in ocq.items() if len(v) == 4}
growth_rows = []
for k in yrs:
    L, interp = Lraw.get(k), False
    if L is None:  # año con trimestres faltantes en la EPH: interpolación geométrica entre años completos
        prev = max((z for z in Lraw if z < k), default=None); nxt = min((z for z in Lraw if z > k), default=None)
        if prev and nxt:
            w = (int(k) - int(prev)) / (int(nxt) - int(prev)); L = Lraw[prev] ** (1 - w) * Lraw[nxt] ** w; interp = True
    if L is None:
        continue
    growth_rows.append({"y": k, "Y": round(ga_y[k][0] / 1000, 1), "I": round(ga_y[k][1] / 1000, 1), "L": round(L, 1), "interp": interp})
print("contabilidad del crecimiento:", growth_rows[0]["y"], "a", growth_rows[-1]["y"], "; años interpolados:", [r["y"] for r in growth_rows if r["interp"]])

# ---------------------------------------------------------------- Módulo 8: sorpresas conjuntas para el abanico de deuda (con tipo de cambio real)
def ann_mean(data, n):
    g = defaultdict(list)
    for d, v in data:
        if v is not None and d[:4].isdigit() and len(d) >= 7:
            g[d[:4]].append(v)
    return {y: sum(v) / len(v) for y, v in g.items() if len(v) == n}
gA = ann_mean(S["pib_yoy"]["data"], 4)
ipA = {d: v for d, v in S["int_pib"]["data"] if d.isdigit()}
rA = {d: ipA[d] / v * 100 for d, v in S["deuda_pib"]["data"] if d.isdigit() and d in ipA and int(d) >= 2004}
spA = {f["y"]: f["rp"] for f in fis_annual}
tcrA = ann_mean(S["itcrm"]["data"], 12)
eA = {y: (tcrA[y] / tcrA[str(int(y) - 1)] - 1) * 100 for y in tcrA if str(int(y) - 1) in tcrA}
FAN_K = [("g", "crecimiento", gA), ("r", "tasa de interés", rA), ("p", "resultado primario", spA), ("e", "tipo de cambio real", eA)]
nk = len(FAN_K); cov = np.zeros((nk, nk)); nobs = np.zeros((nk, nk), int)
for i in range(nk):
    for j in range(nk):
        ys = sorted(set(FAN_K[i][2]) & set(FAN_K[j][2]))
        a = np.array([FAN_K[i][2][y] for y in ys]); b = np.array([FAN_K[j][2][y] for y in ys])
        cov[i, j] = float(np.mean((a - a.mean()) * (b - b.mean())) * len(ys) / (len(ys) - 1)); nobs[i, j] = len(ys)
w, V = np.linalg.eigh(cov); cov_psd = V @ np.diag(np.clip(w, 1e-6, None)) @ V.T  # covarianza por pares, llevada a semidefinida positiva
sdv = np.sqrt(np.diag(cov_psd)); corr = cov_psd / np.outer(sdv, sdv)
fan_cov = {"keys": [k for k, _, _ in FAN_K], "sd": [round(float(x), 3) for x in sdv], "corr": [[round(float(x), 3) for x in row] for row in corr],
           "chol": [[round(float(x), 5) for x in row] for row in np.linalg.cholesky(cov_psd)],
           "range": {k: [min(d), max(d)] for k, _, d in FAN_K}, "nobs": nobs.tolist(),
           "fx_share": next((v for d, v in reversed(S["deuda_me"]["data"])), None), "fx_share_at": S["deuda_me"]["last"]}
print("abanico: desvíos", dict(zip(fan_cov["keys"], fan_cov["sd"])), "corr g-e", fan_cov["corr"][0][3], "corr g-p", fan_cov["corr"][0][2])

# ---------------------------------------------------------------- Módulo 7: multiplicador del gasto estimado con un VAR mensual
# Variables: Δlog gasto primario real (IMIG deflactado por IPC) y Δlog EMAE desestacionalizado. Identificación recursiva
# (Blanchard-Perotti): el gasto no reacciona a la actividad dentro del mismo mes. Exógenas: constante, meses y pandemia (mar–ago 2020).
IPCL, EML = dict(ipc), dict(emae)
vm = [(m["d"], m["gp"] / IPCL[m["d"]]) for m in fis_m if m["d"] in IPCL and m["d"] in EML and m["gp"] > 0]
dts = [d for d, _ in vm][1:]
X2 = np.array([[100 * np.log(vm[i][1] / vm[i - 1][1]), 100 * np.log(EML[vm[i][0]] / EML[vm[i - 1][0]])] for i in range(1, len(vm))])
def var_fit(Y, p, dts):
    T = len(Y); rows, ys = [], []
    for t in range(p, T):
        m = int(dts[t][5:7]); ex = [1.0] + [float(m == k) for k in range(2, 13)] + [float(dts[t] == f"2020-{k:02d}-01") for k in range(3, 9)]
        rows.append(ex + [v for l in range(1, p + 1) for v in Y[t - l]]); ys.append(Y[t])
    Z, YY = np.array(rows), np.array(ys)
    B = np.linalg.lstsq(Z, YY, rcond=None)[0]; U = YY - Z @ B
    return B, U, Z, YY
def aic(p):
    B, U, Z, _ = var_fit(X2[6 - p:], p, dts[6 - p:])  # misma muestra efectiva para todos los rezagos
    Sg = U.T @ U / len(U); return np.log(np.linalg.det(Sg)) + 2 * B.size / len(U)
P_VAR = min(range(1, 7), key=aic)
def irf(B, U, p, H=24):
    nex = B.shape[0] - 2 * p; A = [B[nex + 2 * l: nex + 2 * l + 2].T for l in range(p)]
    Pm = np.linalg.cholesky(U.T @ U / (len(U) - B.shape[0]))
    R = [Pm[:, 0]]
    for h in range(1, H + 1):
        R.append(sum(A[l] @ R[h - 1 - l] for l in range(p) if h - 1 - l >= 0))
    lv = np.cumsum(np.array(R), axis=0)  # respuesta en nivel (log, %)
    return lv
gp_share = np.mean([f["gp"] for f in fis_annual if "2017" <= f["y"]]) / 100
def mult(lv):
    cG, cY = np.cumsum(lv[:, 0]), np.cumsum(lv[:, 1])
    return cY / cG / gp_share
B0, U0, Z0, Y0 = var_fit(X2, P_VAR, dts)
m0 = mult(irf(B0, U0, P_VAR))
rng = np.random.default_rng(20261218); boots = []
for _ in range(1000):  # bootstrap de residuos
    Ub = U0[rng.integers(0, len(U0), len(U0))]
    Yb = list(X2[:P_VAR]); nex = B0.shape[0] - 2 * P_VAR
    for t in range(P_VAR, len(X2)):
        z = Z0[t - P_VAR].copy(); z[nex:] = [v for l in range(1, P_VAR + 1) for v in Yb[t - l]]
        Yb.append(z @ B0 + Ub[t - P_VAR])
    Bb, Ubb, _, _ = var_fit(np.array(Yb), P_VAR, dts); boots.append(mult(irf(Bb, Ubb, P_VAR)))
boots = np.array(boots)
var_mult = {"h": list(range(25)), "m": [round(float(x), 3) for x in m0], "lo": [round(float(x), 3) for x in np.percentile(boots, 16, axis=0)],
            "hi": [round(float(x), 3) for x in np.percentile(boots, 84, axis=0)], "lo90": [round(float(x), 3) for x in np.percentile(boots, 5, axis=0)],
            "hi90": [round(float(x), 3) for x in np.percentile(boots, 95, axis=0)], "p": P_VAR, "n": len(U0), "from": dts[P_VAR], "to": dts[-1], "gp_share": round(float(gp_share) * 100, 1)}
print("VAR: rezagos", P_VAR, "obs", len(U0), "multiplicador 12m", var_mult["m"][12], "banda 68%", var_mult["lo"][12], var_mult["hi"][12])

# ---------------------------------------------------------------- Módulo 2: producto potencial con filtro de Kalman (componentes no observados)
# log PIB trimestral (EMAE desest., promedio del trimestre) = tendencia + ciclo; tendencia con pendiente que cambia lento; ciclo AR(2).
# Parámetros por máxima verosimilitud (Nelder-Mead). 2020-T2 y 2020-T3 se tratan como datos faltantes (pandemia).
qv = defaultdict(list)
for d, v in emae:
    qv[(d[:4], (int(d[5:7]) - 1) // 3)].append(v)
qk = sorted(k for k, v in qv.items() if len(v) == 3)
yq = np.array([100 * np.log(sum(qv[k]) / 3) for k in qk]); qd_ = [f"{k[0]}-{k[1] * 3 + 1:02d}-01" for k in qk]
miss = np.array([d in ("2020-04-01", "2020-07-01") for d in qd_])
def ucm(theta, smooth=False):
    se, sz, sc = np.exp(theta[:3]); r1, r2 = np.tanh(theta[3]), np.tanh(theta[4])
    a1, a2 = r1 * (1 - r2), r2  # AR(2) estacionario por construcción
    Tm = np.array([[1, 1, 0, 0], [0, 1, 0, 0], [0, 0, a1, a2], [0, 0, 1, 0]]); Q = np.diag([se ** 2, sz ** 2, sc ** 2, 0]); Zm = np.array([1, 0, 1, 0])
    a = np.array([yq[0], 0, 0, 0]); P = np.diag([1e6, 1e6, sc ** 2 / max(1e-6, 1 - a1 ** 2 - a2 ** 2), sc ** 2 / max(1e-6, 1 - a1 ** 2 - a2 ** 2)])
    ll, AP, PP, AF, PF = 0.0, [], [], [], []
    for t in range(len(yq)):
        AP.append(a); PP.append(P)
        if not miss[t]:
            v = yq[t] - Zm @ a; F = Zm @ P @ Zm + 1e-8; K = P @ Zm / F
            a = a + K * v; P = P - np.outer(K, Zm @ P)
            if t >= 2: ll += -0.5 * (np.log(2 * np.pi * F) + v * v / F)
        AF.append(a); PF.append(P)
        a = Tm @ a; P = Tm @ P @ Tm.T + Q
    if not smooth:
        return -ll
    aS = [AF[-1]]; PS = PF[-1]
    for t in range(len(yq) - 2, -1, -1):  # suavizado de Rauch-Tung-Striebel
        J = PF[t] @ Tm.T @ np.linalg.pinv(PP[t + 1]); aS.insert(0, AF[t] + J @ (aS[0] - AP[t + 1])); PS = PF[t] + J @ (PS - PP[t + 1]) @ J.T
    return np.array(aS), (a1, a2, se, sz, sc)
def nelder_mead(f, x0, it=3000, tol=1e-9):
    n = len(x0); S_ = [np.array(x0, float)] + [np.array(x0, float) + np.eye(n)[i] * 0.5 for i in range(n)]; F_ = [f(x) for x in S_]
    for _ in range(it):
        o = np.argsort(F_); S_ = [S_[i] for i in o]; F_ = [F_[i] for i in o]
        if abs(F_[-1] - F_[0]) < tol: break
        c = np.mean(S_[:-1], axis=0); xr = c + (c - S_[-1]); fr = f(xr)
        if fr < F_[0]:
            xe = c + 2 * (c - S_[-1]); fe = f(xe); S_[-1], F_[-1] = (xe, fe) if fe < fr else (xr, fr)
        elif fr < F_[-2]: S_[-1], F_[-1] = xr, fr
        else:
            xc = c + 0.5 * (S_[-1] - c); fc = f(xc)
            if fc < F_[-1]: S_[-1], F_[-1] = xc, fc
            else: S_ = [S_[0]] + [S_[0] + 0.5 * (x - S_[0]) for x in S_[1:]]; F_ = [F_[0]] + [f(x) for x in S_[1:]]
    return S_[int(np.argmin(F_))]
# La verosimilitud es casi plana respecto de cuánto cambia la pendiente de la tendencia: se fija ese desvío en tres valores
# (rígida, media, flexible) y el resto de los parámetros se estima por máxima verosimilitud en cada caso.
KAL_SET = [("rigida", "Tendencia rígida", 0.05), ("media", "Tendencia media", 0.1), ("flexible", "Tendencia flexible", 0.2)]
kalman = {"sets": {}, "order": [k for k, _, _ in KAL_SET], "labels": {k: l for k, l, _ in KAL_SET}, "default": "media", "missing": ["2020-04-01", "2020-07-01"]}
for key, lab, sz_ in KAL_SET:
    lz = np.log(sz_); f = lambda th: ucm(np.array([th[0], lz, th[1], th[2], th[3]]))
    cand = [(f(t), t) for t in (nelder_mead(f, s0) for s0 in ([0, 0, 1.5, -0.5], [-1, 0.5, 1.0, 0.0], [0.5, -0.5, 2.0, -1.0], [-3, 0, 1.0, -0.3]))]
    v, th = min(cand, key=lambda c: c[0]); th = np.array([th[0], lz, th[1], th[2], th[3]])
    aS, (ka1, ka2, kse, ksz, ksc) = ucm(th, smooth=True)
    ann = defaultdict(list)
    for d, a_ in zip(qd_, aS): ann[d[:4]].append(a_[0])
    ann = {y: float(np.mean(v_)) for y, v_ in ann.items() if len(v_) == 4}
    kalman["sets"][key] = {"loglik": round(-float(v), 2), "sd_pendiente": sz_, "ar1": round(float(ka1), 3), "ar2": round(float(ka2), 3), "sd_ciclo": round(float(ksc), 3),
        "gap": [[d, round(float(y - a_[0]) if not m else float(a_[2]), 2)] for d, a_, y, m in zip(qd_, aS, yq, miss)],
        "growth": {y: round(float(np.exp((ann[y] - ann[str(int(y) - 1)]) / 100) - 1) * 100, 2) for y in ann if str(int(y) - 1) in ann}}
kd = kalman["sets"]["media"]
add("gap_kalman", "Brecha de producto – filtro de Kalman (componentes no observados, tendencia media)", "%", "Q", "Cálculo propio sobre EMAE (INDEC)", URL_CN,
    [tuple(x) for x in kd["gap"]], "actividad", nd=2, calc="log PIB = tendencia (pendiente variable) + ciclo AR(2); máxima verosimilitud y suavizado de Kalman; 2020-T2/T3 como faltantes")
print("Kalman:", {k: (v_["loglik"], v_["gap"][-1], v_["growth"].get("2025")) for k, v_ in kalman["sets"].items()})

# ---------------------------------------------------------------- Módulo 6: solidez del sistema financiero (BCRA)
FSI = [("irreg", "332.2_SISTEMA_FIADA__53", "Irregularidad de la cartera de préstamos al sector privado", "% de las financiaciones"),
       ("capital", "332.2_SISTEMA_FIAL___49", "Integración de capital (capital regulatorio / activos ponderados por riesgo)", "%"),
       ("cap_exc", "332.2_SISTEMA_FITAL__29", "Posición de capital (integración / exigencia)", "%"),
       ("liq", "332.2_SISTEMA_FILIA__24", "Liquidez amplia (% de los depósitos)", "%")]
p = get(SERIES_API + "?ids=" + ",".join(x[1] for x in FSI) + "&start_date=2016-01-01&limit=1000&format=csv", "bcra_fsi.csv")
fr = read_csv(p)
fcols = [c for c in fr[0].keys() if c != "indice_tiempo"]
URL_FSI = "https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Informe_bancos.asp"
for (k, _, lab, unit), c in zip(FSI, fcols):
    add("fsi_" + k, lab, unit, "M", "BCRA – Indicadores del sistema financiero (datos.gob.ar)", URL_FSI,
        [(x["indice_tiempo"], fnum(x[c])) for x in fr if fnum(x[c]) is not None], "macrofin", nd=1)

out = {
    "generated": dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
    "series": S,
    "contrib": contrib_rows,
    "contrib_labels": {k: v[0] for k, v in comp.items()} | {"o": "Existencias y discrepancia"},
    "ibif": ibif_rows,
    "ibif_labels": {k: v[0] for k, v in ibif_parts.items()},
    "bop": bop_rows,
    "fx_band": fx_band,
    "fis_annual": fis_annual,
    "fis_roll": fis_roll,
    "fis_month": fis_month,
    "pib_nominal_years": sorted(PIBN),
    "fis_ytd": fis_ytd,
    "debt_by": debt_by,
    "debt_cur": debt_cur,
    "maturities": maturities,
    "trade_x": trade_x,
    "trade_m": trade_m,
    "dest": dest,
    "sipa_comp": sipa_comp,
    "ext_rows": ext_rows,
    "ext_labels": {k: l for k, l, _ in EXT_SECT},
    "ara": ara,
    "phil": phil,
    "phil_fit": phil_fit,
    "growth": growth_rows,
    "fan_cov": fan_cov,
    "var_mult": var_mult,
    "kalman": kalman,
}
vacias = [k for k, v in S.items() if not v["data"]]
if vacias:
    sys.exit("ERROR: series sin datos: " + ", ".join(vacias) + ". No se publica nada; el sitio conserva la última versión.")
with open(os.path.join(HERE, "data.js"), "w", encoding="utf-8") as f:
    f.write("// Generado por build_data.py – fuentes oficiales (BCRA, INDEC, Min. Economía, ARCA). No editar a mano.\n")
    f.write("window.MACRO = ")
    json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")
print("ok", len(S), "series;", os.path.getsize(os.path.join(HERE, "data.js")) // 1024, "KB")
for k, v in S.items():
    print(f"  {k:12s} {v['last']}  {v['data'][-1][1]}")
