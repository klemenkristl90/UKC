# Google Sheet izvoz (Izvozi > Excel > Ustvari Google Sheet)

Gumb pošlje trenutni Excel strežniku (`/api/google-sheet`, samo admin), ta ga naloži v Drive mapo in ga Google pretvori v pravi Google Sheet (formule in barve ostanejo). Ključi so samo v nastavitvah Netlify.

Račun storitve nima lastnega prostora na Driveu, zato v navadni mapi (osebni Gmail) pade s storageQuotaExceeded; deluje le na skupnem pogonu Google Workspace. Za osebni Drive zato uporabimo prijavo z osebnim Google računom (OAuth).

## A) Osebni Google račun (priporočeno za osebni Gmail)
1. console.cloud.google.com: nov projekt, vklopi **Google Drive API**.
2. APIs & Services > OAuth consent screen: External, ime aplikacije, dodaj sebe kot testnega uporabnika, nato **Publish app** (»In production«). Brez tega refresh token poteče po 7 dneh. Opozorilo »app not verified« ob prijavi je za lastno rabo v redu.
3. Credentials > Create credentials > OAuth client ID > tip **Web application**; kot Authorized redirect URI dodaj `https://developers.google.com/oauthplayground`. Zapiši Client ID in Client secret.
4. Odpri developers.google.com/oauthplayground > zobnik > »Use your own OAuth credentials« > vnesi ID in secret. V Step 1 vpiši scope `https://www.googleapis.com/auth/drive`, Authorize APIs, prijavi se z računom, katerega Drive se uporablja, nato Exchange authorization code for tokens in kopiraj **Refresh token**.
5. V Drive ustvari mapo za urnike (deli jo, s kom želiš); ID je zadnji del naslova (`drive.google.com/drive/folders/<ID>`).
6. Netlify > Site configuration > Environment variables: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID`. Nato ponovna objava.

Datoteke so v lasti tega računa.

## B) Račun storitve (samo skupni pogon Google Workspace)
`GOOGLE_SERVICE_ACCOUNT_JSON` (vsebina JSON ključa) + `GOOGLE_DRIVE_FOLDER_ID` (mapa na skupnem pogonu); račun storitve dodaj kot člana skupnega pogona z vlogo Upravljavec vsebine.
