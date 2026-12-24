# Google Sheet izvoz (Izvozi > Excel > Ustvari Google Sheet)

Gumb pošlje trenutni Excel strežniku (`/api/google-sheet`, samo admin), ta ga prek računa storitve naloži v Drive in ga Google pretvori v pravi Google Sheet (formule in barve ostanejo). Ključ je samo v nastavitvah Netlify.

## Nastavitev (enkrat)
1. console.cloud.google.com: nov projekt, vklopi **Google Drive API**.
2. IAM in skrbnik > Računi storitve > Ustvari račun; nato Ključi > Dodaj ključ > JSON (datoteka se prenese).
3. V Google Drive odpri skupno mapo (ali skupni pogon) > Deli > dodaj e-naslov računa storitve (`...@...iam.gserviceaccount.com`) z vlogo **Urejevalec** (pri skupnem pogonu **Upravljavec vsebine**).
4. ID mape je zadnji del naslova mape (`drive.google.com/drive/folders/<ID>`).
5. Netlify > Site configuration > Environment variables:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = celotna vsebina JSON datoteke
   - `GOOGLE_DRIVE_FOLDER_ID` = ID mape
6. Ponovno objavi (Deploy). Gumb postane aktiven.
