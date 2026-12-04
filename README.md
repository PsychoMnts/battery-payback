# Jackery Savings Analyser voor Home Assistant

<img src="docs/images/jackery-analyser-logo.svg" alt="Logo van Jackery Analyser, een batterij met een stijgende meetlijn" width="104">

Custom integration die **alleen meet en analyseert**. De integratie stuurt de Jackery niet aan en wijzigt geen automation.

## Dashboard

![Jackery Analyser met periodeknoppen, accurrendement en een grafiek van de geschatte besparing per dag](docs/images/jackery-dashboard-maandoverzicht-v0.3.png)

*Maandoverzicht met fictieve meetgegevens, RTE in procenten en de besparingsgrafiek per dag.*

Na het instellen van de integratie verschijnt **Jackery Analyser** automatisch in de zijbalk van Home Assistant. Het dashboard toont aparte kaarten voor de accu, zonnepanelen, het stroomnet en meetkwaliteit. Bij de waardes staat aangegeven welke bedragen schattingen zijn. Kies **Dag**, **Maand**, **Jaar** of **Sinds begin meting**. De grafiek toont de geschatte besparing per uur, dag of maand. In de stand **Sinds begin meting** zie je maximaal 24 maanden in de grafiek en kun je via een waarde de bijbehorende entiteit in Home Assistant openen. De huidige dag, maand en het jaar lopen tot de laatste meting.

Het dashboard toont RTE uit metingen als ontladen kWh gedeeld door geladen kWh. Dit percentage kan boven 100% uitkomen als de accu aan het einde van de periode minder vol is. Zonder gemeten laadenergie blijft het veld leeg. Het ingestelde modelrendement staat er apart bij.

Het dashboard is een custom panel met JavaScript. Het bestand staat in de integratiemap en wordt lokaal door Home Assistant geladen. De integratie koppelt de meetwaarden automatisch, ook bij gewijzigde namen van de dashboardentiteiten.

### Dashboard openen

1. Installeer de repository via Marketplace of HACS en herstart Home Assistant als daarom wordt gevraagd.
2. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen**. Kies **Jackery Savings Analyser**, selecteer je sensoren en rond de configuratie af. Alleen het installeren van de repository voltooit deze stap nog niet.
3. Open **Jackery Analyser** in de linkerzijbalk. Je kunt ook rechtstreeks naar `/jackery-savings` op je eigen Home Assistant-adres gaan.

Het dashboard wordt als eigen paneel meegeleverd. Je hoeft geen Lovelace-dashboard, kaart of YAML toe te voegen. Staat het paneel na het instellen niet in de zijbalk? Herlaad de pagina en probeer het directe pad. Opent ook dat niet, controleer dan bij **Apparaten & diensten** of de integratie geladen is. Kijk bij een fout in **Instellingen → Systeem → Logboeken** en zoek op `jackery_savings`.

## Sensoren kiezen

Voeg **Jackery Savings Analyser** toe in **Instellingen → Apparaten & diensten**. Gebruik voor energiestromen oplopende tellers in Wh of kWh. Gebruik bij een sensor in W een [Home Assistant-integratiehelper](https://www.home-assistant.io/docs/energy/faq/#using-a-power-sensor-or-a-flow-rate-sensor) om er een energieteller van te maken.

| Veld | Sensor |
| --- | --- |
| Tibber stroomprijs | **Electricity price** van de officiële Tibber-integratie, in EUR/kWh inclusief belastingen. |
| Netafname | Tibber Pulse **Last meter consumption**. |
| Teruglevering | Tibber Pulse **Last meter production**. |
| Zonne-opwek | De totale energieteller van je omvormer of Jackery. Gebruik het totaal van jouw PV-installatie, zonder dezelfde opwek dubbel mee te tellen. |
| Accu laden uit net / AC | De Jackery-teller voor laden via de gebruikte AC-aansluiting. |
| Accu ontladen naar woning / AC | De Jackery-teller voor ontladen naar de AC-uitgang of huis. |
| Zonnepanelen naar accu | Optioneel. Voeg de aparte teller toe als je zonnepanelen rechtstreeks op de Jackery zijn aangesloten. |
| Accu naar net | Optioneel. Gebruik de aparte Jackery-teller voor export uit de accu als deze stroom ook op de Pulse-teruglevermeter terechtkomt. |
| Eigen netto terugleverprijs | Optioneel. Laat leeg bij één Tibber-prijssensor. |

De Pulse meet wat de meterkast passeert. De teruglevermeter bevat daarom alleen stroom die daadwerkelijk het net op gaat. Voor totale opwek heb je de meter van je omvormer nodig. **Load** was het veld voor het huishoudelijk stroomverbruik. Het werd niet gebruikt in de berekening en is uit het formulier gehaald.

De analyser controleert elke vijf minuten de verschillen tussen opeenvolgende meterstanden. De Tibber-toepassing geeft hiermee een schatting. Voor een exacte vergelijking met de factuur moeten prijs en energie aan hetzelfde kwartier worden gekoppeld, met de meetwaarden die Tibber voor de afrekening gebruikt.

## Uitkomsten

- Accu netto: geschatte waarde van ontladen energie minus geschatte laadkosten per interval. Als zonne-laadenergie en netontlading afzonderlijk zijn gekoppeld, gebruikt de berekening daarvoor de terugleverprijs. Slimme sturing en het tegenfeitelijke jaarresultaat vragen nog aanvullende gegevens.
- Zonnepanelen: geschatte directe zonne-energie (opwek min zonne-export min gemeten directe zonne-lading per interval, begrensd op nul) tegen de inkoopprijs plus teruglevering tegen de ingestelde of afgeleide terugleverprijs. Dit wordt op het moment van de vijfminutenmeting geboekt.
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

De automatische check in deze versie controleert of de vereiste meetinput beschikbaar is. Zij leest geen automation YAML of trace en beoordeelt dus nog niet of een automation efficiënt is ingericht. Voor die functie is eerst nodig om te bepalen welke automation(s) bij de Jackery horen en welke acties/voorwaarden ze gebruiken. Er wordt nooit een automation aangepast.

## Installatie

1. Open [Jackery Savings Analyser in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=PsychoMnts&repository=jackery-analyser&category=integration). Hiermee open je de repository in Marketplace (Home Assistant 2026.11 en nieuwer) of HACS.
2. Installeer versie **0.4.0**. Herstart Home Assistant als daarom wordt gevraagd.
3. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen** en zoek op **Jackery Savings Analyser**. Kies je energiesensoren en Tibber-prijsentiteit.
4. Open **Jackery Analyser** in de zijbalk. Zie [Dashboard openen](#dashboard-openen) als je het paneel niet ziet.

Handmatig installeren kan ook. Download de broncode bij de [release](https://github.com/PsychoMnts/jackery-analyser/releases/tag/v0.4.0), kopieer de volledige map `custom_components/jackery_savings` naar `<config>/custom_components/jackery_savings` en herstart Home Assistant. Volg daarna stap 3.

De integratie is nog niet gevalideerd tegen een draaiende Home Assistant-installatie.
