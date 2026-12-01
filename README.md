<img width="640" height="320" alt="SCB MCP Server" src="https://github.com/user-attachments/assets/8183270f-cc19-4513-a26b-c8c18e60f1d8" />

# SCB MCP Server

Ge din AI-assistent tillgång till Sveriges officiella statistik. SCB MCP kopplar Claude Code, Codex och andra MCP-klienter till [SCB:s statistikdatabas](https://www.statistikdatabasen.scb.se/) – över 4 000 tabeller om befolkning, arbetsmarknad, ekonomi, priser, boende, utbildning och miljö.

När servern är ansluten kan du ställa frågor på vanlig svenska:

> _Hur har medelåldern i Lerum utvecklats jämfört med Stockholm de senaste fem åren?_
>
> _Hur många invånare har Göteborg, uppdelat på tioårsklasser?_
>
> _Vilka tabeller finns om arbetslöshet per kommun?_

Assistenten söker själv upp rätt tabell, hämtar siffrorna från SCB och anger källa.

- **Ingen API-nyckel, inget konto.** SCB:s API är öppet och datan är fri att använda (CC0).
- **Körs på din egen dator** – eller på en egen server om du vill dela den med andra.
- **Bara läsning.** Servern kan inte ändra något, varken hos SCB eller hos dig.

<details>
<summary>🇬🇧 English summary</summary>

An MCP server for official Swedish statistics from Statistics Sweden (SCB), built on PxWebApi v2. No API key needed.

Hosted endpoint for ChatGPT, Claude and other remote clients (free tier, may take up to a minute to wake up): `https://scb-statistik-mcp.onrender.com/mcp`

Or run it locally:

```bash
claude mcp add --scope user scb -- npx -y github:isakskogstad/SCB-MCP     # Claude Code
codex mcp add scb -- npx -y github:isakskogstad/SCB-MCP                   # Codex
```

Then ask, for example: _"Use SCB to compare the mean age in Lerum and Stockholm over the last five years."_ Tools accept `language: "en"` for English titles and labels. To host your own HTTP endpoint, see [Kör en egen server](#kör-en-egen-server-http). Everything below is in Swedish.

</details>

---

## Innehåll

- [Snabbstart: färdig server på nätet](#snabbstart-färdig-server-på-nätet)
- [Innan du börjar](#innan-du-börjar)
- [Kom igång med Claude Code](#kom-igång-med-claude-code)
- [Kom igång med Codex](#kom-igång-med-codex)
- [Andra klienter](#andra-klienter)
- [Så använder du servern](#så-använder-du-servern)
- [Verktyg](#verktyg)
- [Kör en egen server (HTTP)](#kör-en-egen-server-http)
- [Inställningar](#inställningar)
- [Felsökning](#felsökning)
- [Bygg vidare](#bygg-vidare)

---

## Snabbstart: färdig server på nätet

Det finns en öppen server som du kan ansluta till direkt, utan att installera något:

```text
https://scb-statistik-mcp.onrender.com/mcp
```

Den passar särskilt bra för ChatGPT och Claude i webbläsaren, mobilen och skrivbordsappen, som bara kan ansluta till servrar på nätet. Ingen inloggning behövs.

### Claude (claude.ai, skrivbordsappen och mobilen)

1. Öppna **Inställningar → Connectors**.
2. Välj **Lägg till** och sedan **Custom** (anpassad connector).
3. Ge den ett namn, till exempel `SCB`, och klistra in adressen ovan.
4. Välj **No sign in** om du får frågan om inloggning, och spara.
5. Starta en ny chatt och fråga till exempel: _"Använd SCB och visa hur folkmängden i Lerum har utvecklats sedan 2015."_

Egna connectors finns i alla Claude-abonnemang; gratiskonton kan ha en. I Team- och Enterprise-organisationer är det en ägare som lägger till connectorn under **Organisationsinställningar → Connectors**, och sedan slår varje medlem på den själv.

### ChatGPT

1. Gå till [chatgpt.com/plugins](https://chatgpt.com/plugins).
2. Klicka på plustecknet och välj **Add custom MCP server**.
3. Ange ett namn (`SCB`) och en kort beskrivning.
4. Klistra in adressen ovan under **Connection** – hela adressen, med `/mcp` på slutet.
5. Välj ingen autentisering, läs igenom varningen och välj **I understand and want to continue**.
6. Välj **Create as a plugin** och kontrollera att de nio verktygen visas.
7. Starta en ny chatt, skriv `@` och välj SCB. Ställ sedan din fråga.

Om alternativet saknas kan egna MCP-servrar vara avstängda för ditt konto eller din arbetsyta.

### Claude Code och Codex

```bash
claude mcp add --transport http --scope user scb https://scb-statistik-mcp.onrender.com/mcp
codex mcp add scb --url https://scb-statistik-mcp.onrender.com/mcp
```

Använder du Claude Code eller Codex dagligen är en [lokal server](#kom-igång-med-claude-code) ändå att föredra – den svarar direkt och delas inte med andra.

### Bra att veta om den öppna servern

- **Första anropet kan ta upp till en minut.** Servern körs på en kostnadsfri nivå och somnar efter en stunds inaktivitet. Får du ett tidsfel, försök igen.
- **Den delas av alla.** SCB tillåter 30 anrop per 10 sekunder från servern, så det kan gå långsammare när många använder den samtidigt.
- **Inga garantier.** Servern kan vara nere eller flyttas. Behöver du något du kan lita på kör du servern [lokalt](#innan-du-börjar) eller [driftsätter en egen](#kör-en-egen-server-http).
- Servern läser bara öppen statistik från SCB och sparar inget om dig eller dina frågor.

---

## Innan du börjar

Du behöver **Node.js 20 eller senare**. Kontrollera i terminalen:

```bash
node --version
```

Visas `v20` eller högre är du redo. Annars installerar du Node.js från [nodejs.org](https://nodejs.org/).

Du behöver inte ladda ner eller installera servern själv. Kommandona nedan använder `npx`, som följer med Node.js och hämtar servern från GitHub första gången den startas.

---

## Kom igång med Claude Code

### Steg 1 – Lägg till servern

Kör i en vanlig terminal (inte inne i Claude Code):

```bash
claude mcp add --scope user scb -- npx -y github:isakskogstad/SCB-MCP
```

Så här läser du kommandot:

| Del            | Betydelse                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `--scope user` | Servern blir tillgänglig i alla dina projekt. Utan flaggan gäller den bara i den mapp du står i. |
| `scb`          | Namnet du själv ger servern.                                                                     |
| `--`           | Skiljer Claude Codes egna flaggor från kommandot som startar servern.                            |
| `npx -y github:…` | Hämtar servern från GitHub och startar den. `-y` svarar ja på npx:s fråga om att hämta paketet. |

### Steg 2 – Kontrollera anslutningen

```bash
claude mcp get scb
```

Du ska se `Status: ✓ Connected`. Inne i Claude Code kan du också skriva `/mcp` för att se servern och dess nio verktyg.

### Steg 3 – Ställ en fråga

Starta Claude Code med `claude` och skriv till exempel:

```text
Använd SCB för att ta reda på hur många som bor i Lerum och hur det har förändrats sedan 2015.
```

Första gången ett verktyg används frågar Claude Code om lov. Alla verktyg är skrivskyddade, så du kan lugnt välja att alltid tillåta dem.

### Dela servern med ditt team

Vill du att alla som arbetar i ett projekt ska få servern automatiskt? Lägg en fil som heter `.mcp.json` i projektets rot och checka in den:

```json
{
  "mcpServers": {
    "scb": {
      "command": "npx",
      "args": ["-y", "github:isakskogstad/SCB-MCP"]
    }
  }
}
```

Var och en får godkänna servern första gången projektet öppnas. Samma fil får du med `claude mcp add --scope project scb -- npx -y github:isakskogstad/SCB-MCP`.

### Hantera servern

```bash
claude mcp list          # visa alla servrar
claude mcp remove scb    # ta bort
```

---

## Kom igång med Codex

Codex CLI, Codex IDE-tillägget och ChatGPT-skrivbordsappen delar samma MCP-inställningar. Du gör alltså stegen en gång och servern fungerar på alla tre ställena.

### Steg 1 – Lägg till servern

```bash
codex mcp add scb -- npx -y github:isakskogstad/SCB-MCP
```

### Steg 2 – Kontrollera anslutningen

```bash
codex mcp list
```

`scb` ska finnas i listan. Inne i Codex kan du skriva `/mcp` för att se aktiva servrar och deras verktyg.

### Steg 3 – Ställ en fråga

Starta `codex` och skriv till exempel:

```text
Använd SCB-verktygen och jämför medelåldern i Lerum och Stockholm de senaste fem åren.
```

### Alternativ: redigera config.toml

Kommandot i steg 1 skriver till `~/.codex/config.toml`. Du kan lika gärna lägga in det själv:

```toml
[mcp_servers.scb]
command = "npx"
args = ["-y", "github:isakskogstad/SCB-MCP"]
```

Några inställningar som kan vara praktiska:

```toml
[mcp_servers.scb]
command = "npx"
args = ["-y", "github:isakskogstad/SCB-MCP"]
startup_timeout_sec = 30               # ger npx tid att hämta servern första gången
tool_timeout_sec = 120                 # SCB kan ibland vara långsamt på stora uttag
default_tools_approval_mode = "auto"   # alla verktyg är skrivskyddade

[mcp_servers.scb.env]
SCB_DEFAULT_LANGUAGE = "en"            # engelska rubriker och etiketter som standard
```

Vill du bara ha servern i ett visst projekt lägger du samma block i `.codex/config.toml` i projektmappen (kräver att projektet är betrott i Codex).

### Hantera servern

```bash
codex mcp get scb       # visa inställningarna
codex mcp remove scb    # ta bort
```

---

## Andra klienter

Servern följer MCP-standarden och fungerar i alla klienter som stöder den. De flesta använder samma JSON-format:

```json
{
  "mcpServers": {
    "scb": {
      "command": "npx",
      "args": ["-y", "github:isakskogstad/SCB-MCP"]
    }
  }
}
```

| Klient         | Var konfigurationen ligger                                                            |
| -------------- | ------------------------------------------------------------------------------------- |
| Claude Desktop | Inställningar → Utvecklare → Redigera konfiguration (`claude_desktop_config.json`)    |
| Cursor         | `~/.cursor/mcp.json` eller `.cursor/mcp.json` i projektet                             |
| VS Code        | `.vscode/mcp.json` – där heter den yttre nyckeln `servers` i stället för `mcpServers` |

Hittar klienten inte `npx` (vanligt i skrivbordsappar som inte läser terminalens `PATH`) anger du hela sökvägen som `which npx` visar.

### Installera från källkod

Vill du ha koden på din egen dator – för att kunna läsa den, ändra i den eller låsa en viss version – klonar du repot:

```bash
git clone https://github.com/isakskogstad/SCB-MCP.git
cd SCB-MCP
npm install
```

Peka sedan klienten på filen `dist/index.js`. Byt ut sökvägen mot din egen (kommandot `pwd` visar var du står):

```bash
claude mcp add --scope user scb -- node /hela/sökvägen/till/SCB-MCP/dist/index.js
codex mcp add scb -- node /hela/sökvägen/till/SCB-MCP/dist/index.js
```

### Uppdatera

`npx` sparar servern lokalt efter första hämtningen. Så här får du den senaste versionen:

```bash
rm -rf ~/.npm/_npx                  # töm npx-cachen; nästa start hämtar senaste versionen
git pull && npm install             # om du installerat från källkod
```

Starta om din klient efteråt.

---

## Så använder du servern

Du behöver inte kunna något om SCB:s API – beskriv bara vad du vill veta. Några tips ger bättre svar:

- **Säg att SCB ska användas** om assistenten inte gör det självmant: _"Använd SCB …"_.
- **Var konkret** med plats och tid: _"Göteborgs kommun, 2015–2024"_ är bättre än _"Göteborg förr och nu"_.
- **Be om källan.** Servern uppmanar assistenten att ange tabell-id (t.ex. `TAB637`) så att du kan kontrollera siffrorna i [Statistikdatabasen](https://www.statistikdatabasen.scb.se/).

Bakom kulisserna arbetar assistenten i fyra steg:

1. **Söker tabell** – `scb_search_tables` med t.ex. "medelålder".
2. **Läser tabellens struktur** – `scb_get_table_info` visar vilka variabler som finns (region, kön, år …).
3. **Slår upp koder** – `scb_find_region_code` översätter "Lerum" till kommunkoden `1441`.
4. **Hämtar data** – `scb_get_table_data` med ett urval.

### Urval

Ett urval anger vilka värden som ska hämtas för varje variabel:

```json
{
  "Region": ["0180", "1441"],
  "Tid": ["TOP(5)"]
}
```

| Skrivsätt              | Betydelse                                                            |
| ---------------------- | -------------------------------------------------------------------- |
| `["0180", "1441"]`     | Just de här värdena (Stockholm och Lerum)                            |
| `["*"]`                | Alla värden                                                          |
| `["14*"]`              | Alla koder som börjar på 14 (Västra Götalands län och dess kommuner) |
| `["TOP(5)"]`           | De fem senaste perioderna                                            |
| `["FROM(2020)"]`       | Från 2020 och framåt                                                 |
| `["RANGE(2015,2020)"]` | 2015 till och med 2020                                               |

Variabler som utelämnas får ett rimligt standardvärde: frivilliga variabler summeras (ingen `Region` = hela riket) och tiden blir den senaste perioden. Namn fungerar också i stället för koder – `"kommun": ["Lerum"]` tolkas som `"Region": ["1441"]`.

**Regionkoder:** `00` är hela riket, två siffror är ett län (`14` = Västra Götalands län) och fyra siffror en kommun (`1480` = Göteborg).

---

## Verktyg

| Verktyg                   | Vad det gör                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| `scb_search_tables`       | Söker efter tabeller. Svenska sökord med `language: "sv"` (standard), engelska med `"en"`. |
| `scb_get_table_info`      | Beskriver en tabell: period, variabler, vilka som är frivilliga, kodlistor och fotnoter.   |
| `scb_get_table_variables` | Listar eller söker bland en variabels värden (kod och klartext).                           |
| `scb_find_region_code`    | Hittar kommun- och länskoder. Tål felstavningar utan å, ä, ö ("Goteborg").                 |
| `scb_get_codelist`        | Visar en kodlista, t.ex. femårsklasser för ålder eller län i stället för kommuner.         |
| `scb_test_selection`      | Kontrollerar ett urval utan att hämta data och visar hur många celler det ger.             |
| `scb_preview_data`        | Hämtar ett litet smakprov ur en tabell.                                                    |
| `scb_get_table_data`      | Hämtar statistik enligt ett urval.                                                         |
| `scb_get_api_status`      | Visar SCB:s API-gränser, licens och hur källan ska anges.                                  |

Servern har också två färdiga promptar (`find_statistics`, `compare_regions`) och två resurser (`scb://regions`, `scb://guide`). I Claude Code når du promptarna genom att skriva `/mcp__scb__` följt av promptens namn.

---

## Kör en egen server (HTTP)

Vill du att flera personer eller en webbaserad klient ska nå servern utan att installera något? Kör den som en webbtjänst. Den talar då MCP över Streamable HTTP på adressen `/mcp`.

### Lokalt

```bash
npx -y -p github:isakskogstad/SCB-MCP scb-mcp-http
# eller från källkod: npm run start
```

Servern lyssnar på `http://localhost:3000/mcp`. Testa att den lever:

```bash
curl http://localhost:3000/health
```

### Med Docker

```bash
docker build -t scb-mcp .
docker run -p 3000:3000 scb-mcp
```

### På Railway

1. Skapa en egen kopia av repot på GitHub (**Fork** eller **Use this template**).
2. I [Railway](https://railway.com/): **New Project → Deploy from GitHub repo** och välj din kopia. `railway.json` och `Dockerfile` i repot sköter resten.
3. Öppna tjänstens **Settings → Networking** och välj **Generate Domain**.
4. Lägg gärna till variabeln `MCP_AUTH_TOKEN` (se nedan) under **Variables**.

Din server finns sedan på `https://<din-domän>/mcp`.

### På Render (kostnadsfri nivå)

1. Skapa en egen kopia av repot på GitHub (**Fork** eller **Use this template**).
2. I [Render](https://render.com/): **New → Blueprint** och välj din kopia. Filen `render.yaml` i repot beskriver tjänsten, så du behöver bara bekräfta.
3. När bygget är klart visas adressen, till exempel `https://scb-mcp-xxxx.onrender.com`. Lägg till `/mcp` när du ansluter.

På den kostnadsfria nivån somnar tjänsten efter cirka 15 minuter utan trafik och behöver upp till en minut på sig att vakna. Det är så den öppna servern i [snabbstarten](#snabbstart-färdig-server-på-nätet) körs.

Samma Dockerfile fungerar på Fly.io, Google Cloud Run och andra tjänster som kör containrar.

### Skydda servern med en token

Utan skydd kan vem som helst som känner till adressen använda servern. Sätt miljövariabeln `MCP_AUTH_TOKEN` till ett långt slumpat värde, så krävs den som bearer-token:

```bash
openssl rand -hex 32                       # skapa ett värde
MCP_AUTH_TOKEN=ditt-värde npm run start    # starta med skydd (från källkod)
```

### Anslut till din HTTP-server

**Claude Code**

```bash
claude mcp add --transport http --scope user scb https://din-domän/mcp \
  --header "Authorization: Bearer ditt-värde"
```

**Codex**

```bash
export SCB_MCP_TOKEN="ditt-värde"
codex mcp add scb --url https://din-domän/mcp --bearer-token-env-var SCB_MCP_TOKEN
```

Utan token utelämnar du `--header` respektive `--bearer-token-env-var`. Tänk på att variabeln `SCB_MCP_TOKEN` måste vara satt varje gång Codex startar – lägg raden i t.ex. `~/.zshrc`.

---

## Inställningar

Allt styrs med miljövariabler och alla är frivilliga. Se även [`.env.example`](.env.example).

| Variabel                      | Standard                                   | Beskrivning                                                            |
| ----------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| `SCB_DEFAULT_LANGUAGE`        | `sv`                                       | Språk när ett anrop inte anger något: `sv` eller `en`.                 |
| `SCB_MAX_ROWS`                | `500`                                      | Högsta antal rader per svar. Större svar kortas och märks `truncated`. |
| `SCB_CACHE_TTL_SECONDS`       | `3600`                                     | Hur länge tabellbeskrivningar sparas i minnet. `0` stänger av.         |
| `SCB_REQUEST_TIMEOUT_SECONDS` | `30`                                       | Längsta väntetid på svar från SCB.                                     |
| `SCB_API_BASE_URL`            | `https://statistikdatabasen.scb.se/api/v2` | Adress till API:et. Kan pekas mot en annan PxWebApi v2-installation.   |
| `PORT`                        | `3000`                                     | Port för HTTP-servern.                                                 |
| `HOST`                        | `0.0.0.0`                                  | Nätverksgränssnitt för HTTP-servern.                                   |
| `MCP_AUTH_TOKEN`              | –                                          | Om satt krävs `Authorization: Bearer <värde>` för `/mcp`.              |
| `CORS_ORIGIN`                 | `*`                                        | Tillåten ursprungsdomän för webbläsarklienter.                         |

Så här sätter du en variabel för en lokal server:

```bash
claude mcp add --scope user scb --env SCB_DEFAULT_LANGUAGE=en -- npx -y github:isakskogstad/SCB-MCP
codex mcp add scb --env SCB_DEFAULT_LANGUAGE=en -- npx -y github:isakskogstad/SCB-MCP
```

---

## Felsökning

**`npx: command not found`**
Node.js är inte installerat, eller så hittar inte terminalen det. Installera från [nodejs.org](https://nodejs.org/) och öppna ett nytt terminalfönster.

**Servern syns men visar "failed" eller ansluter inte**
Starta den för hand: skriv `npx -y github:isakskogstad/SCB-MCP` i terminalen. Raden `scb-mcp running on stdio` betyder att den fungerar (avsluta med Ctrl+C). Får du ett felmeddelande om syntax är din Node-version troligen äldre än 20. Klagar npx på `git` saknas det programmet – npx använder git för att hämta från GitHub.

**Codex: servern hinner inte starta (timeout)**
Första starten kan ta några sekunder medan npx hämtar servern. Höj tidsgränsen med `startup_timeout_sec = 30` i `~/.codex/config.toml` (se [exemplet ovan](#alternativ-redigera-configtoml)), eller starta servern en gång för hand enligt punkten ovan så att den finns sparad.

**Sökningen ger inga träffar**
Sökorden måste vara på samma språk som `language`. Svenska ord ger flest träffar. Pröva färre och mer allmänna ord: "arbetslöshet" i stället för "arbetslöshetsstatistik per kommun".

**"too_many_cells"**
SCB tillåter högst 150 000 dataceller per anrop. Be assistenten begränsa urvalet – färre år, färre regioner eller utan uppdelning på ålder och kön.

**Svaret är avkortat (`truncated`)**
Servern returnerar högst 500 rader per anrop för att inte fylla assistentens minne. Be om ett snävare urval eller höj `SCB_MAX_ROWS`.

**Det går långsamt**
SCB:s API svarar ibland på några sekunder, särskilt på stora uttag. API:et tillåter 30 anrop per 10 sekunder; servern väntar automatiskt om gränsen nås.

**Jag vill se exakt vad servern gör**
Från källkod: `npm run inspect` öppnar [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector) där du kan anropa verktygen för hand.

---

## Bygg vidare

Repot är tänkt att kunna användas som grund för din egen server – lägg till egna verktyg, ta bort dem du inte behöver eller peka koden mot en annan statistikmyndighets PxWeb-API.

```bash
git clone https://github.com/isakskogstad/SCB-MCP.git
cd SCB-MCP
npm install
npm test             # enhetstester, kräver inget nätverk
npm run test:live    # röktest mot SCB:s riktiga API
npm run dev          # HTTP-server som startar om när du sparar
```

**[docs/BYGG-EGEN-SERVER.md](docs/BYGG-EGEN-SERVER.md)** går igenom hur koden hänger ihop, hur du lägger till ett verktyg steg för steg och hur du driftsätter din variant.

Alla ändringar mellan versionerna finns i [CHANGELOG.md](CHANGELOG.md).

---

## Om datan

Statistiken kommer från [SCB:s öppna API](https://www.scb.se/vara-tjanster/oppna-data/pxwebapi/) (PxWebApi 2) och är fri att använda under [CC0](https://creativecommons.org/publicdomain/zero/1.0/deed.sv). Ange gärna _Källa: SCB_ när du publicerar siffror. Projektet är fristående och har ingen koppling till SCB.

## Licens

[MIT](LICENSE) © Isak Skogstad
