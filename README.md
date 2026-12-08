# Battery Payback voor Home Assistant

<img src="docs/images/battery-payback-logo.svg" alt="Logo van Battery Payback, een batterij met een stijgende meetlijn" width="104">

Battery Payback volgt hoeveel je thuisaccu netto oplevert en wanneer je de aanschaf- en installatiekosten naar verwachting terugverdient. De integratie gebruikt de energie- en prijssensoren die je in Home Assistant kiest.

## Dashboard

![Overzicht met dagscore, maandnavigatie en besparingen per bron](docs/images/jackery-dashboard-overzicht-v0.5.png)

*Voorbeeldgegevens uit versie 0.5.0, toen het dashboard nog Jackery Analyser heette. Het overzicht opent op de huidige maand. Blader met **Vorige maand** en **Volgende maand** door maanden met opgeslagen metingen.*

- **Overzicht** toont de dagscore voor vandaag en de bijdrage van accu en zonnepanelen. Kies **Dag**, **Maand**, **Jaar** of **Sinds begin meting**. De kaarten tonen ook het eerste en laatste gemeten SOC binnen de gekozen periode.
- **Analyse** combineert de laad- en ontlaadtijdlijn met het inkooptarief. Kies een meetdag en selecteer een punt met je muis of de pijltjestoetsen. De tabel vergelijkt de gekozen maand met de vorige maand en dezelfde maand een jaar eerder, in euro’s en kWh.
- **Terugverdientijd** vergelijkt jouw aanschaf- en installatiekosten met het geboekte accuresultaat. Vul de kosten en startdatum in bij de opties van de integratie. Je kunt apart aanvinken dat de prognose ook ontbrekende dagen schat.
- **Contract** toont je huidige tarieven en laat beheerders meerdere contracten bewaren en plannen. Voor Tibber zie je de tariefformules rond het einde van salderen. Voor een eigen contract zie je je ingevoerde tarieven, jaarbedragen en terugleverstaffels.

![Analyse met tijdlijn van de accu, stroomprijs en vergelijking per maand](docs/images/jackery-dashboard-analyse-v0.5.png)

![Terugverdientijd met aanschafkosten, geboekt accuresultaat en optionele historische schatting](docs/images/jackery-dashboard-terugverdientijd-v0.5.png)

### Meetgegevens en schattingen

Voor SOC kies je optioneel een batterijpercentage uit je accu-integratie. Het dashboard toont de eerste en laatste beschikbare meting binnen de periode. Verschilt het laadniveau, dan kan ontladen kWh gedeeld door geladen kWh een vertekend rendement geven. Zonder afzonderlijke PV-laadmeter blijft de bronverdeling bij AC-laden onzeker.

De tijdlijn bewaart circa 50 uur aan nieuwe waarnemingen. Maandtotalen blijven maximaal 36 maanden beschikbaar. Daggrafieken voor eerdere maanden kunnen alleen dagen tonen die nog in het archief zitten. Een ontbrekende periode verschijnt als streepje in de vergelijking.

De terugverdientijd gebruikt alleen accubesparing. De prognose gebruikt het gemiddelde van maximaal 30 dagen met minstens 22 uur bruikbare metingen per dag en verschijnt vanaf zeven zulke dagen. Eventueel vul je zelf een netto opbrengst per dag in. De historische schatting telt alleen hele dagen zonder boeking mee. Dagen waarvan de energie later via een cumulatieve teller is geboekt, of waarover het bewaarde archief onvoldoende zekerheid geeft, blijven buiten de schatting. De optie wijzigt geen eerder opgeslagen meetwaarden of eurototalen.

### Dashboard openen

1. Installeer de repository via Marketplace of HACS en herstart Home Assistant als daarom wordt gevraagd.
2. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen**. Kies **Battery Payback**, selecteer je sensoren en rond de configuratie af. Alleen het installeren van de repository voltooit deze stap nog niet.
3. Open **Battery Payback** in de linkerzijbalk. Je kunt ook rechtstreeks naar `/jackery-savings` op je eigen Home Assistant-adres gaan.

Het dashboard wordt als eigen paneel meegeleverd. Je hoeft geen Lovelace-dashboard, kaart of YAML toe te voegen. Staat het paneel na het instellen niet in de zijbalk? Herlaad de pagina en probeer het directe pad. Opent ook dat niet, controleer dan bij **Apparaten & diensten** of de integratie geladen is. Kijk bij een fout in **Instellingen → Systeem → Logboeken** en zoek op `jackery_savings`.

## Sensoren kiezen

Open bij **Instellingen → Apparaten & diensten → Battery Payback** het tandwiel om sensoren en accu-instellingen aan te passen. De instellingen en het dashboard blijven toegankelijk als een meting uitvalt. Kies **Tibber** of **Custom** op het tabblad **Contract**. Gebruik voor energiestromen oplopende tellers in Wh of kWh. Gebruik bij een sensor in W een [Home Assistant-integratiehelper](https://www.home-assistant.io/docs/energy/faq/#using-a-power-sensor-or-a-flow-rate-sensor) om er een energieteller van te maken.

| Veld | Sensor |
| --- | --- |
| Stroomprijs | Bij Tibber gebruik je **Electricity price** van de officiële Tibber-integratie, in EUR/kWh inclusief belastingen. |
| Netafname | Tibber Pulse **Last meter consumption**. |
| Teruglevering | Tibber Pulse **Last meter production**. |
| Zonne-opwek | De totale energieteller van je omvormer of accu. Gebruik het totaal van jouw PV-installatie, zonder dezelfde opwek dubbel mee te tellen. |
| Accu laden uit net / AC | De accuteller voor laden via de gebruikte AC-aansluiting. |
| Accu ontladen naar woning / AC | De accuteller voor ontladen naar de AC-uitgang of huis. |
| Zonnepanelen naar accu | Optioneel. Voeg de aparte teller toe als je zonnepanelen rechtstreeks op de accu zijn aangesloten. |
| Accu naar net | Optioneel. Gebruik de aparte Jackery-teller voor export uit de accu als deze stroom ook op de Pulse-teruglevermeter terechtkomt. |
| Eigen netto terugleverprijs | Optioneel. Laat leeg bij één Tibber-prijssensor. |
| Acculaadniveau (SOC) | Optioneel. Kies het laadpercentage van je accu, bijvoorbeeld **Average SOC**. |
| Aanschafkosten en startdatum | Optioneel. Vul alleen de accu en bijbehorende installatie in. |

De Pulse meet wat de meterkast passeert. De teruglevermeter bevat daarom alleen stroom die daadwerkelijk het net op gaat. Voor totale opwek heb je de meter van je omvormer nodig. **Load** was het veld voor het huishoudelijk stroomverbruik. Het werd niet gebruikt in de berekening en is uit het formulier gehaald.

De analyser controleert elke vijf minuten de verschillen tussen opeenvolgende meterstanden. De Tibber-toepassing geeft hiermee een schatting. Voor een exacte vergelijking met de factuur moeten prijs en energie aan hetzelfde kwartier worden gekoppeld, met de meetwaarden die Tibber voor de afrekening gebruikt.

## Stroomcontracten beheren

Open **Battery Payback → Contract → Nieuw contract**. Geef het contract een naam en kies **Tibber** of **Custom**. Een bestaand contract verschijnt automatisch in de lijst. Met **Opvolger plannen** maak je een volgend contract aan en kun je het vorige op de dag vóór de start laten eindigen.

De startdatum geldt vanaf middernacht in de tijdzone van Home Assistant. De einddatum telt mee. Zonder einddatum loopt een contract door. Zonder startdatum bewaar je een nieuw contract als concept. Er kan per dag één contract gelden. Geplande contracten gaan automatisch in en verlopen contracten vind je terug in het archief.

Opgeslagen eurobedragen blijven behouden. In een periode zonder actief contract blijft de integratie kWh meten. Een meetinterval dat over een contractwissel valt, behoudt zijn kWh en krijgt geen prijs omdat de meterstanden geen uitsplitsing per contract geven. De nieuwe tarieven gelden vanaf het eerste volledige meetinterval onder het nieuwe contract.

Voor **Custom** kies je een enkeltarief, normaal- en daltarief of een all-in prijssensor. Gebruik tarieven per kWh inclusief energiebelasting en btw. Bij dubbeltarief gelden de ingestelde daluren in de Home Assistant-tijdzone met optioneel het hele weekend als dalperiode. Voor een afwijkende kalender, bijvoorbeeld met aparte feestdagen, kun je een prijssensor gebruiken die dat schema al volgt.

Vul je terugleververgoeding per kWh in of koppel een netto terugleverprijssensor. Een gekoppelde sensor heeft voorrang. Voor vaste terugleverkosten voer je per regel een bovengrens in kWh en een jaarbedrag inclusief btw in, gescheiden door een spatie. Gebruik oplopende bovengrenzen en sluit af met `*` als bovengrens voor de laatste staffel. Voer bijvoorbeeld `1000 40,00` in voor € 40 per jaar tot en met 1.000 kWh.

De staffelindicatie gebruikt het gemeten teruglevervolume onder het actieve contract in het huidige kalenderjaar en toont het jaarbedrag dat bij dat volume hoort. De werkelijke kosten volgen de afrekenperiode van je leverancier. Vaste bedragen, terugleverkosten op basis van staffels en saldering op de factuur vallen buiten de geschatte accu- en zonnebesparing. De ingevoerde tarieven gelden voor nieuwe meetintervallen.

## Uitkomsten

- Accu netto: geschatte waarde van ontladen energie minus geschatte laadkosten per interval. Als zonne-laadenergie en netontlading afzonderlijk zijn gekoppeld, gebruikt de berekening daarvoor de terugleverprijs. Slimme sturing en het tegenfeitelijke jaarresultaat vragen nog aanvullende gegevens.
- Zonnepanelen: de gemeten opwek per interval wordt eerst toegerekend aan gemeten zonnestroom naar de accu en daarna aan teruglevering na aftrek van gemeten accu-export. De resterende opwek telt als direct eigen verbruik tegen de inkoopprijs. Zonne-export en zonnestroom naar de accu krijgen de ingestelde of afgeleide terugleverprijs. De waarde van zonnestroom naar de accu telt ook als laadkosten, zodat die interne overdracht wegvalt in de dagscore. Bij 0 kWh gemeten opwek is de geschatte zonnepaneelwaarde € 0,00.
- Accuverlies (model): ontlaadenergie gedeeld door ingesteld rendement minus ontlaadenergie.
- Laad-ontlaadverschil: gemeten tellerdelta laden minus ontladen. Dit is **geen** zuiver conversieverlies: verandering in state of charge (SOC), meetgrenzen, laadbron en meetonnauwkeurigheid zitten hierin.
- Gemeten netafname, teruglevering en opwek geven aparte energietotalen.

Het totaal sinds de eerste meting blijft behouden bij een update. De dag-, maand- en jaarhistorie begint zodra de nieuwe versie intervallen opslaat. Oudere totalen bevatten onvoldoende informatie om ze te verdelen. Een interval telt mee op het tijdstip van verwerking, in de tijdzone van Home Assistant. Reset van een teller voorkomt negatieve totalen maar kan energieverlies geven als een meter onverwacht terugloopt. De vijfminutenpolling prijst een energieverschil met de prijs die tijdens de poll zichtbaar is. Bij wisselende kwartierprijzen, offline perioden, ontbrekende meetpunten of sensoren die power (W) in plaats van energie (kWh) leveren, wijkt dit af van de factuur. Gebruik energietellers, geen vermogenstellers.

## Nederlandse saldering en Tibber

Met één all-in Tibber-prijssensor schat de integratie zelf de terugleverprijs:

- **Tot en met 31 december 2026** wordt de verkoopvergoeding afgetrokken van de all-in prijs. Dit benadert het maandelijkse voorschot, waarin ook de energiebelasting op teruglevering zit. Tibber noemt €0,0248/kWh in de [salderingsuitleg](https://support.tibber.com/hc/nl/articles/48146861121809-Hoe-werkt-salderen-bij-Tibber) en €0,0180/kWh op de [contractpagina](https://tibber.com/nl/energiecontract). Stel het bedrag van je eigen factuur in. Bij meer teruglevering dan afname corrigeert Tibber over het overschot op jaarbasis. De analyser toont een indicatie voor 2026 op basis van de gemeten jaarvolumes en €0,1108/kWh in de eerste schijf. Die indicatie staat los van de maandtotalen en vervangt de jaarfactuur niet.
- **Vanaf 1 januari 2027** stopt salderen. Tibber beschrijft de terugleverprijs als de actuele kale beursprijs zonder energiebelasting, opslag of verkoopvergoeding. De analyser benadert die prijs door energiebelasting en inkoopvergoeding, beide inclusief btw, van de all-in prijs af te trekken en daarna door 1,21 te delen. De standaardinstellingen zijn €0,1065/kWh energiebelasting voor de eerste 10.000 kWh en €0,0180/kWh als uitgangspunt voor de inkoopvergoeding. Vergelijk die vergoeding met je contract voor 2027. Een negatieve terugleverprijs blijft negatief in de berekening. Een eigen netto terugleverprijssensor heeft voorrang. Voor jaren na 2027 is een eigen tariefsensor nodig tot nieuwe tarieven zijn toegevoegd. [Tibber over 2027](https://support.tibber.com/hc/nl/articles/53156925897233-Salderen-vanaf-2027) · [Tibber-belastingtarieven](https://support.tibber.com/hc/nl/articles/48145998610321-Belastingen-en-netbeheerkosten-op-je-Tibber-factuur)
- **Vaste vermindering energiebelasting** blijft bestaan voor een aansluiting met verblijfsfunctie. Tibber vermeldt €628,96 in 2026 en €628,69 in 2027, inclusief btw. Die vaste korting hangt niet af van de accu of zonnepanelen. De analyser telt hem daarom niet mee als besparing. [Rijksoverheid](https://www.rijksoverheid.nl/themas/economie/bescherming-van-consumenten/vraag-en-antwoord/energie-thuis/opbouw-energierekening) · [Einde salderingsregeling](https://www.rijksoverheid.nl/themas/klimaat-milieu-en-natuur/energie-thuis/salderingsregeling)

Eerder opgeslagen bedragen worden niet opnieuw berekend. De nieuwe tariefregels gelden voor nieuwe meetintervallen.

## Wat nodig is voor nauwkeurigheid

Om werkelijk batterijrendement en bron-toerekening vast te stellen, zijn aparte betrouwbare kWh-meters nodig voor acculaden uit net, laden uit PV, ontladen naar woning/net en liefst SOC aan begin/einde van de meetperiode. Om per kwartier te rekenen zijn kwartierdata nodig; met alleen lifetime totalen kan de integratie prijs en energie niet achteraf exact koppelen. De startversie toont die uitkomsten daarom als schattingen.

De automatische check in deze versie controleert of de vereiste meetinput beschikbaar is. Zij leest geen automation YAML of trace en beoordeelt dus nog niet of een automation efficiënt is ingericht. Voor die functie is eerst nodig om te bepalen welke automation(s) bij de accu horen en welke acties/voorwaarden ze gebruiken. Er wordt nooit een automation aangepast.

## Installatie

Werk een bestaande Jackery Savings Analyser-installatie bij via Marketplace of HACS. Battery Payback gebruikt dezelfde integratie, sensoren en meetgeschiedenis.

1. Open [Battery Payback in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=PsychoMnts&repository=battery-payback&category=integration). Hiermee open je de repository in Marketplace (Home Assistant 2026.11 en nieuwer) of HACS.
2. Selecteer de gewenste versie en installeer de integratie. Herstart Home Assistant als daarom wordt gevraagd.
3. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen** en zoek op **Battery Payback**. Kies je energiesensoren.
4. Open **Battery Payback** in de zijbalk en stel onder **Contract** je stroomtarieven in. Zie [Dashboard openen](#dashboard-openen) als je het paneel niet ziet.

Handmatig installeren kan ook. Download de broncode bij de [release](https://github.com/PsychoMnts/battery-payback/releases/latest), kopieer de volledige map `custom_components/jackery_savings` naar `<config>/custom_components/jackery_savings` en herstart Home Assistant. Volg daarna stap 3.

De integratie is nog niet gevalideerd tegen een draaiende Home Assistant-installatie.
