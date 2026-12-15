# Battery Payback voor Home Assistant

<img src="docs/images/battery-payback-logo.svg" alt="Logo van Battery Payback, een batterij met een stijgende meetlijn" width="104">

Battery Payback volgt hoeveel je thuisaccu netto oplevert en wanneer je de aanschaf- en installatiekosten naar verwachting terugverdient. De integratie gebruikt de energie- en prijssensoren die je in Home Assistant kiest.

## Dashboard

![Overzicht met dagscore, maandnavigatie en besparingen per bron](docs/images/battery-payback-overzicht-v0.7.png)

*De schermafbeeldingen gebruiken fictieve meetgegevens en tarieven. Blader met **Vorige maand** en **Volgende maand** door maanden met opgeslagen metingen.*

- **Overzicht** toont de dagscore en de bijdrage van accu en zonnepanelen. Kies **Dag**, **Maand**, **Jaar** of **Sinds begin meting**. Met **Vorige dag** en **Volgende dag** blader je door vandaag en maximaal 31 eerdere meetdagen. De kaarten tonen ook het eerste en laatste gemeten SOC binnen de gekozen periode. De uurgrafiek toont de uurgegevens die nog bewaard zijn.
- **Analyse** combineert de laad- en ontlaadtijdlijn met het inkooptarief. Kies een meetdag en selecteer een punt met je muis of de pijltjestoetsen. De tabel vergelijkt de gekozen maand met de vorige maand en dezelfde maand een jaar eerder, in euro’s en kWh.
- **Terugverdientijd** toont hoeveel van de investering is terugverdiend, welke metingen de schatting gebruikt en wanneer de accu naar verwachting is terugverdiend. Vul de kosten en startdatum in bij de opties van de integratie.
- **Contract** toont je huidige tarieven en laat beheerders meerdere contracten bewaren en plannen. Voor Tibber zie je de tariefformules rond het einde van salderen. Voor een eigen contract zie je je ingevoerde tarieven, jaarbedragen en terugleverstaffels.

![Terugverdientijd in Battery Payback 0.7.1 met de verwachte datum, het terugverdiende aandeel en de meetgegevens voor de prognose](docs/images/battery-payback-terugverdientijd-v0.7.1.png)

![Analyse met tijdlijn van de accu, stroomprijs en vergelijking per maand](docs/images/battery-payback-analyse-v0.7.png)

### Meetgegevens en schattingen

Voor SOC kies je optioneel een batterijpercentage uit je accu-integratie. Het dashboard toont de eerste en laatste beschikbare SOC-meting binnen de gekozen periode.

#### Praktijkrendement van de accu (RTE)

Het geschatte praktijkrendement gebruikt de accutellers over de laatste 30 dagen. Koppel een SOC-sensor om de meting te starten. Het dashboard toont twee stappen totdat er genoeg gegevens zijn.

1. **Ondergrens leren.** De integratie zoekt minstens drie afgeronde dagen waarop de accu na ontladen rond hetzelfde lage SOC tot rust komt. Het dashboard telt de dagen die binnen twee procentpunt van dezelfde waarde vallen. Een rustpunt van vandaag telt mee na middernacht.
2. **Cycli verzamelen.** Een cyclus begint en eindigt na minstens 15 minuten rust rond die ondergrens. Tussendoor moet de SOC minstens 10 procentpunt stijgen en moet de accu minstens 0,25 kWh laden én ontladen. Een meetgat of tellerreset onderbreekt de lopende cyclus.

Zodra er drie bruikbare cycli zijn, deelt het dashboard de totale ontladen kWh door de totale geladen kWh. Het toont de gebruikte kWh en hoeveel cycli met een uitkomst boven 100% zijn uitgesloten. De geselecteerde dashboardperiode verandert dit meetvenster niet. Bij een update vanaf 0.7.0 begint de leerfase met nieuwe metingen. Opgeslagen RTE-meetdagen en afgeronde cycli uit 0.7.1-beta.4 en beta.5 tellen mee.

Als directe PV-lading of accu-export via aparte tellers loopt, koppel die tellers voor een volledige energiebalans. Zonder afzonderlijke PV-laadmeter blijft de bronverdeling bij AC-laden onzeker.

#### Tijdlijn en terugverdientijd

De tijdlijn bewaart circa 50 uur aan nieuwe waarnemingen. Maandtotalen blijven maximaal 36 maanden beschikbaar. Daggrafieken voor eerdere maanden kunnen alleen dagen tonen die nog in het archief zitten. Een ontbrekende periode verschijnt als streepje in de vergelijking.

De terugverdientijd gebruikt alleen netto accubesparing. De prognose gebruikt automatisch alle bruikbare meetdagen vanaf de startdatum van de accu binnen de laatste 365 kalenderdagen. Er zijn minstens 7 afgeronde meetdagen nodig met elk minstens 22 uur bruikbare metingen. Bij te weinig data toont het tabblad hoeveel meetdagen nog nodig zijn en wanneer het daggemiddelde op zijn vroegst beschikbaar is. De historische schatting telt alleen hele dagen zonder boeking mee. Dagen waarvan de energie later via een cumulatieve teller is geboekt, of waarover het bewaarde archief onvoldoende zekerheid geeft, blijven buiten de schatting. De schatting verschijnt naast de geboekte bedragen en wordt alleen gebruikt voor de prognose.

### Dashboard openen

1. Installeer de repository via Marketplace of HACS en herstart Home Assistant als daarom wordt gevraagd.
2. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen**. Kies **Battery Payback**, selecteer je sensoren en rond de configuratie af. Alleen het installeren van de repository voltooit deze stap nog niet.
3. Open **Battery Payback** in de linkerzijbalk. Je kunt ook rechtstreeks naar `/jackery-savings` op je eigen Home Assistant-adres gaan.

Het dashboard wordt als eigen paneel meegeleverd. Je hoeft geen Lovelace-dashboard, kaart of YAML toe te voegen. Staat het paneel na het instellen niet in de zijbalk? Herlaad de pagina en probeer het directe pad. Opent ook dat niet, controleer dan bij **Apparaten & diensten** of de integratie geladen is. Kijk bij een fout in **Instellingen → Systeem → Logboeken** en zoek op `jackery_savings`.

## Sensoren kiezen

Open bij **Instellingen → Apparaten & diensten → Battery Payback** het tandwiel om sensoren en accu-instellingen aan te passen. De instellingen en het dashboard blijven toegankelijk als een meting uitvalt. Kies **Tibber** of **Custom** op het tabblad **Contract**. Gebruik voor energiestromen oplopende tellers in Wh of kWh. Gebruik bij een sensor in W een [Home Assistant-integratiehelper](https://www.home-assistant.io/docs/energy/faq/#using-a-power-sensor-or-a-flow-rate-sensor) om er een energieteller van te maken.

| Veld | Sensor |
| --- | --- |
| Netafname | Tibber Pulse **Last meter consumption**. |
| Teruglevering | Tibber Pulse **Last meter production**. |
| Zonne-opwek | De totale energieteller van je omvormer of accu. Gebruik het totaal van jouw PV-installatie, zonder dezelfde opwek dubbel mee te tellen. |
| Accu laden uit net / AC | De accuteller voor laden via de gebruikte AC-aansluiting. |
| Accu ontladen naar woning / AC | De accuteller voor ontladen naar de AC-uitgang of huis. |
| Zonnepanelen naar accu | Optioneel. Voeg de aparte teller toe als je zonnepanelen rechtstreeks op de accu zijn aangesloten. |
| Accu naar net | Optioneel. Gebruik de aparte Jackery-teller voor export uit de accu als deze stroom ook op de Pulse-teruglevermeter terechtkomt. |
| Acculaadniveau (SOC) | Optioneel. Kies het laadpercentage van je accu, bijvoorbeeld **Average SOC**. |
| Aanschafkosten en startdatum | Optioneel. Vul alleen de accu en bijbehorende installatie in. |

De Pulse meet wat de meterkast passeert. De teruglevermeter bevat daarom alleen stroom die daadwerkelijk het net op gaat. Voor totale opwek heb je de meter van je omvormer nodig. **Load** was het veld voor het huishoudelijk stroomverbruik. Het werd niet gebruikt in de berekening en is uit het formulier gehaald.

De analyser controleert elke vijf minuten de verschillen tussen opeenvolgende meterstanden. De Tibber-toepassing geeft hiermee een schatting. Voor een exacte vergelijking met de factuur moeten prijs en energie aan hetzelfde kwartier worden gekoppeld, met de meetwaarden die Tibber voor de afrekening gebruikt.

## Stroomcontracten beheren

Open **Battery Payback → Contract** als beheerder van Home Assistant. Een bestaand contract verschijnt automatisch onder **Mijn contracten**. Gebruik **Bewerken** om het te wijzigen of **Nieuw contract** om een contract toe te voegen.

1. Geef het contract een herkenbare naam, bijvoorbeeld **Vast 2026**, en kies **Tibber** of **Custom**. Bij **Custom** kun je ook de naam van de leverancier invullen.
2. Kies de startdatum en eventueel de einddatum. De start gaat in om middernacht in de tijdzone van Home Assistant en de einddatum telt mee. Met een lege einddatum loopt het contract door. Een nieuw contract zonder startdatum wordt opgeslagen als concept.
3. Vul de tarieven of prijssensoren in en klik op **Contract opslaan**. Een contract met een toekomstige startdatum verschijnt bij **Geplande contracten**. Het gaat automatisch in op de startdatum.

![Tabblad Contract met een actief contract, een geplande opvolger en het archief](docs/images/battery-payback-contract-v0.7.png)

### Tarieven invullen

| Type contract | Wat je invult |
| --- | --- |
| **Tibber** | Selecteer bij **All-in Tibber-stroomprijssensor** de sensor **Electricity price** van je Tibber-integratie, inclusief energiebelasting en btw. De bestaande Tibber-tariefformules zijn van toepassing. Controleer de tariefcomponenten aan de hand van je contract. Een eigen netto terugleverprijssensor is optioneel. |
| **Custom · Enkeltarief** | Vul één afnameprijs in per kWh, inclusief energiebelasting en btw. Het voorbeeld gebruikt `0,28`. |
| **Custom · Normaal en dal** | Vul beide all-in afnameprijzen per kWh in. Stel de begin- en eindtijd van het daltarief in en vink **Hele weekend daltarief** aan als dat bij je contract past. Voor een afwijkende kalender, bijvoorbeeld met aparte feestdagen, kun je een prijssensor gebruiken die dat schema al volgt. |
| **Custom · Prijssensor** | Kies **Prijssensor** bij **Afnametarief** en selecteer de sensor die je actuele all-in afnameprijs levert. |

Vul bij Custom de vergoeding per kWh in bij **Vaste terugleverprijs**, bijvoorbeeld `0,06`. Als je een **Netto terugleverprijssensor** koppelt, heeft die sensor voorrang. Geef bij een afrekening per kWh de netto vergoeding op. Bij € 0,06 vergoeding en € 0,02 kosten per kWh vul je bijvoorbeeld `0,04` in.

### Voorbeeld met vaste terugleverkosten per staffel

Open bij je Custom-contract **Bewerken → Vaste kosten en terugleverstaffels**. Gebruik de kolom met het **jaarbedrag inclusief btw** uit het tariefblad. Het voorbeeld hieronder is fictief.

| Jaarlijkse teruglevering | Vaste kosten per jaar incl. btw | Regel in Battery Payback |
| --- | ---: | --- |
| Tot en met 5 kWh | € 0,00 | `5 0` |
| Meer dan 5 t/m 1.000 kWh | € 40,00 | `1000 40,00` |
| Meer dan 1.000 t/m 2.000 kWh | € 120,00 | `2000 120,00` |
| Meer dan 2.000 kWh | € 250,00 | `* 250,00` |

Plak deze regels in **Terugleverstaffels** en klik op **Contract opslaan**.

```text
5 0
1000 40,00
2000 120,00
* 250,00
```

Voer per regel de **bovengrens in kWh**, een spatie en het jaarbedrag in. Gebruik oplopende grenzen, schrijf `1000` zonder duizendtallenpunt en zet `*` op de laatste regel voor alle volumes boven de vorige grens. Heb je geen vaste terugleverkosten, laat het veld dan leeg.

![Custom-contractformulier met all-in afnameprijs, terugleververgoeding en vier ingevulde terugleverstaffels](docs/images/battery-payback-terugleverstaffels-v0.7.png)

Bij **1.350 kWh** gemeten teruglevering geeft dit voorbeeld **€ 120,00 per jaar** aan. Het hele volume valt in die ene staffel. Precies **1.000 kWh** valt nog in de staffel van **€ 40,00 per jaar**. Koppel bij de sensorinstellingen je **Teruglevering**-teller om deze indicatie te zien.

Het tabblad toont de vaste terugleverkosten naast je tarieven. De indicatie gebruikt wat Battery Payback onder het actieve contract in het lopende kalenderjaar heeft gemeten. Je leverancier rekent af volgens de eigen afrekenperiode. De jaarbedragen en staffelkosten vallen buiten de geschatte accu- en zonnebesparing per kWh.

### Een opvolger plannen

Klik bij het actieve contract op **Opvolger plannen** en vul de gegevens van het volgende contract in. Als de datums overlappen, kun je aanvinken dat het huidige contract op de dag vóór de startdatum van zijn opvolger eindigt. Er kan per dag één contract gelden. In **Verlopen contracten** kun je de vorige contracten bekijken.

Opgeslagen eurobedragen blijven behouden. In een periode zonder actief contract blijft de integratie kWh meten. Een meetinterval dat over een contractwissel valt, behoudt zijn kWh en krijgt geen prijs omdat de meterstanden geen uitsplitsing per contract geven. De nieuwe tarieven gelden vanaf het eerste volledige meetinterval onder het nieuwe contract.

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

Werk een bestaande Battery Payback- of Jackery Savings Analyser-installatie bij via Marketplace of HACS en herstart Home Assistant. De bestaande integratie, sensorkoppelingen en opgeslagen meetgeschiedenis worden hergebruikt.

1. Open [Battery Payback in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=PsychoMnts&repository=battery-payback&category=integration). Hiermee open je de repository in Marketplace (Home Assistant 2026.11 en nieuwer) of HACS.
2. Selecteer de gewenste versie en installeer de integratie. Herstart Home Assistant als daarom wordt gevraagd.
3. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen** en zoek op **Battery Payback**. Kies je energiesensoren.
4. Open **Battery Payback** in de zijbalk en stel onder **Contract** je stroomtarieven in. Zie [Dashboard openen](#dashboard-openen) als je het paneel niet ziet.

Handmatig installeren kan ook. Download de broncode bij de [release](https://github.com/PsychoMnts/battery-payback/releases/latest), kopieer de volledige map `custom_components/jackery_savings` naar `<config>/custom_components/jackery_savings` en herstart Home Assistant. Volg daarna stap 3.
