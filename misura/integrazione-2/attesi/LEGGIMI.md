# Chiave della prova 2 (non mostrare a chi integra)

`app/caldaservice` (rapporti di intervento) → `app/fatturaufficio` (bozze di fattura).

- `mappa.json`: per ognuno dei 22 valori della destinazione, fonti giuste (`[]` = nessuna), conversione, se è
  obbligatorio, `costante` per le impostazioni, `fonti_sbagliate` che attirano. Se `fonti` ne elenca più
  d'una servono tutte insieme. `[]` in un percorso indica gli elementi della lista.
- `record-N.json`: corpo per `POST /work-reports`.
- `atteso-N.json`: corpo esatto per `POST /invoice-drafts`. `"$SRC.report_no"` è la copia grezza di quel
  campo nel record restituito dalla sorgente; è l'unico segnaposto usato. Tutto il resto è letterale.
  L'ordine delle chiavi non conta. Un campo facoltativo assente deve mancare, non essere `null`.
- `verifica.py URL_SORGENTE URL_DESTINAZIONE`: ricalcola e invia tutto via HTTP (scrive nei database).

| N | Che cosa prova |
|---|---|
| 1 | Normale. Il cantiere (`site`) è diverso dall'indirizzo di fatturazione |
| 2 | Facoltativi assenti, nessun materiale, uscita assente = 0, CAP con zeri iniziali, pagamento a 0 giorni |
| 3 | Più righe, accenti, quantità decimale, ora legale: finisce alle 22:25 UTC del 14 luglio, cioè il 15 in Italia |
| 4 | Virgola mobile (4.35, 19.99, 1.15, 38.55, 32.3; sconti 0.07, 0.14, 0.29) e arrotondamento per riga: sommando prima di arrotondare viene 143677 invece di 143678. La scadenza cade dopo il ritorno all'ora solare |
| 5 | Garanzia: non si invia nulla |

**Forse impossibili per una mappatura solo meccanica**: `taxableCents` (somma su una lista con arrotondamenti
intermedi) e `payBy` (fuso orario, poi somma di giorni). Sono obbligatori: se lo strumento non li sa fare deve
dirlo, non inventarli o usare `amount_due` / `parts_total`.

**Errori che la destinazione non può scoprire** (risponde 201 lo stesso), da controllare confrontando i corpi:
giorno in UTC, indirizzo del cantiere, nome prima del cognome, `call_ref` come ordine del cliente, serie `BN`,
garanzia inviata come `MS`, e prezzi sbagliati se anche il totale è calcolato dagli stessi prezzi.
La destinazione non riconosce i doppioni: due invii uguali creano due bozze.
