# Bygg din egen server

Den här guiden är för dig som vill utgå från SCB MCP och göra en egen variant: lägga till verktyg, ta bort verktyg, ändra standardinställningar eller driftsätta en egen instans.

## Förbered

1. Skapa en egen kopia av repot på GitHub med **Fork** eller **Use this template**.
2. Klona din kopia och installera:

   ```bash
   git clone https://github.com/<ditt-konto>/<ditt-repo>.git
   cd <ditt-repo>
   npm install
   npm test
   ```

Du behöver Node.js 20 eller senare. Inga API-nycklar krävs.

## Så hänger koden ihop

```text
src/
├── index.ts            Startpunkt för stdio (lokala klienter)
├── http.ts             Startpunkt för Streamable HTTP (egen server)
├── server.ts           Bygger MCP-servern: instruktioner, verktyg, promptar, resurser
├── config.ts           Namn, version och miljövariabler
├── regions.ts          Alla län och kommuner + sökning
├── scb/
│   ├── client.ts       Pratar med SCB:s API: hastighetsbegränsning, cache, felhantering
│   ├── selection.ts    Tolkar och kontrollerar urval
│   ├── jsonstat.ts     Gör om SCB:s svar (JSON-stat 2) till rader
│   └── types.ts        Scheman för API-svaren
└── tools/
    ├── index.ts        Listan över verktyg som servern erbjuder
    ├── helpers.ts      Gemensamma parametrar och svarsformat
    └── *.ts            Ett eller ett par verktyg per fil
tests/                  Enhetstester (utan nätverk) och live.test.ts (mot SCB)
```

Flödet för ett anrop: klienten anropar ett verktyg → verktyget i `tools/` använder `ScbClient` för att hämta från SCB → svaret görs om till JSON och skickas tillbaka. `server.ts` vet ingenting om hur servern nås; `index.ts` och `http.ts` kopplar samma server till olika transporter.

## Lägg till ett verktyg

Säg att du vill ha ett verktyg som hämtar Sveriges folkmängd med ett enda anrop.

**1. Skapa filen `src/tools/population.ts`:**

```ts
import { z } from "zod";
import { toRecords } from "../scb/jsonstat.js";
import { resolveSelection } from "../scb/selection.js";
import { failFrom, ok, READ_ONLY_API, RegisterTool } from "./helpers.js";

const TABLE_ID = "TAB1267"; // Folkmängden den 1 november efter region, ålder och kön

export const registerPopulation: RegisterTool = (
  server,
  { client, config },
) => {
  server.registerTool(
    "scb_population",
    {
      title: "Population",
      description:
        "Get the population of Sweden, a county or a municipality for the latest years.",
      inputSchema: {
        regionCode: z
          .string()
          .default("00")
          .describe('Region code, "00" for all of Sweden'),
        years: z
          .number()
          .int()
          .min(1)
          .max(20)
          .default(5)
          .describe("Number of years"),
      },
      annotations: READ_ONLY_API,
    },
    async ({ regionCode, years }) => {
      try {
        const metadata = await client.getMetadata(
          TABLE_ID,
          config.defaultLanguage,
        );
        const selection = resolveSelection(metadata, {
          Region: [regionCode],
          Tid: [`TOP(${years})`],
        });
        if (selection.errors.length > 0)
          throw new Error(selection.errors.join("; "));

        const dataset = await client.getData(
          TABLE_ID,
          selection.items,
          config.defaultLanguage,
        );
        return ok({
          table_id: TABLE_ID,
          source: dataset.source,
          ...toRecords(dataset, config.maxRows),
        });
      } catch (error) {
        return failFrom(error, TABLE_ID);
      }
    },
  );
};
```

**2. Registrera verktyget i `src/tools/index.ts`:**

```ts
import { registerPopulation } from "./population.js";

export const TOOLS: RegisterTool[] = [
  // ...befintliga verktyg
  registerPopulation,
];
```

**3. Bygg och prova:**

```bash
npm run build
npm run inspect
```

MCP Inspector öppnas i webbläsaren. Välj **Tools → scb_population** och kör.

### Bra att veta när du skriver verktyg

- **Beskrivningen är viktigast.** Det är den AI-modellen läser för att avgöra när och hur verktyget ska användas. Skriv vad verktyget gör, när det passar och ge ett exempel.
- **`inputSchema`** är ett objekt med [Zod](https://zod.dev/)-scheman. `.describe()` blir parameterns hjälptext. Indata kontrolleras automatiskt innan din funktion körs.
- **Returnera `ok(data)`** för lyckade svar och **`fail(typ, meddelande)`** eller **`failFrom(error)`** för fel. Då markeras felet korrekt (`isError`) och modellen får förslag på hur den ska gå vidare.
- **Använd `orderedCodes()`** när du behöver en variabels värden i ordning. Lita aldrig på ordningen i `Object.keys()` – JavaScript sorterar om koder som `"1441"` och `"0180"`.
- **Skriv aldrig till `console.log` i stdio-läge.** Standard ut är reserverad för protokollet; använd `console.error` för loggning.

## Ta bort eller byta namn på verktyg

Ta bort raden i `src/tools/index.ts`. Färre verktyg gör det lättare för modellen att välja rätt, så behåll bara dem du behöver. Byter du namn på ett verktyg bör du också uppdatera `INSTRUCTIONS` i `src/server.ts`, som nämner verktygen vid namn.

## Ändra instruktioner, promptar och resurser

Allt finns i `src/server.ts`:

- `INSTRUCTIONS` skickas till klienten vid anslutning och fungerar som bruksanvisning för modellen. Håll de första 500 tecknen fristående – vissa klienter läser bara början.
- `server.registerPrompt(...)` definierar färdiga promptar som användaren kan välja.
- `server.registerResource(...)` definierar läsbara resurser.

Byt namn och version i `src/config.ts` (`SERVER_NAME`, `SERVER_VERSION`) och i `package.json`.

## Använd ett annat PxWeb-API

Koden talar PxWebApi v2, samma gränssnitt som flera andra statistikmyndigheter använder. Peka servern mot ett annat API med en miljövariabel:

```bash
SCB_API_BASE_URL=https://exempel.se/api/v2 npm run start
```

Regionlistan i `src/regions.ts` och verktyget `scb_find_region_code` är svenska. Ta bort verktyget eller byt ut listan om du riktar servern mot ett annat land.

## Testa

```bash
npm test              # enhetstester med påhittade API-svar, går på under en sekund
npm run test:live     # röktest mot SCB:s riktiga API
npm run typecheck     # typkontroll utan att bygga
```

`tests/fixtures.ts` innehåller en nedbantad tabell och en `mockFetch()` som låtsas vara SCB. Lägg till test för ditt verktyg i `tests/server.test.ts` – testerna där kör en riktig MCP-klient mot servern i minnet.

GitHub Actions kör bygge och tester på varje push och pull request (`.github/workflows/ci.yml`).

## Driftsätt

Servern är tillståndslös: varje HTTP-anrop hanteras för sig, så den kan startas om och skalas fritt.

| Miljö       | Gör så här                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Railway     | **New Project → Deploy from GitHub repo**. `railway.json` pekar ut Dockerfile och hälsokontroll. |
| Render         | **New → Blueprint** och välj repot. `render.yaml` beskriver tjänsten (kostnadsfri nivå). |
| Docker      | `docker build -t min-scb-mcp . && docker run -p 3000:3000 min-scb-mcp`                           |
| Egen maskin | `npm ci && npm run build && npm run start`                                                       |

Sätt `MCP_AUTH_TOKEN` om servern är nåbar från internet. Hälsokontrollen finns på `/health`.

Tänk på att SCB begränsar antalet anrop per IP-adress (30 per 10 sekunder). Servern köar anrop som överskrider gränsen, men många samtidiga användare på en och samma instans får vänta på varandra.

## Checklista innan du delar din server

- [ ] `npm test` och `npm run test:live` går igenom
- [ ] Namn och version är uppdaterade i `src/config.ts`, `package.json` och `server.json`
- [ ] README beskriver dina verktyg och hur man ansluter
- [ ] `MCP_AUTH_TOKEN` är satt om servern ligger öppet på nätet
