# Jackery Savings Analyser voor Home Assistant

<img src="docs/images/jackery-analyser-logo.svg" alt="Logo van Jackery Analyser, een batterij met een stijgende meetlijn" width="104">

Custom integration die **alleen meet en analyseert**. De integratie stuurt de Jackery niet aan en wijzigt geen automation.

## Dashboard

![Jackery Analyser met periodeknoppen, accurrendement en een grafiek van de geschatte besparing per dag](docs/images/jackery-dashboard-maandoverzicht-v0.3.png)

*Maandoverzicht met fictieve meetgegevens, RTE in procenten en de besparingsgrafiek per dag.*

Na het instellen van de integratie verschijnt **Jackery Analyser** automatisch in de zijbalk van Home Assistant. Het dashboard toont aparte kaarten voor de accu, zonnepanelen, het stroomnet en meetkwaliteit. Bij de waardes staat aangegeven welke bedragen schattingen zijn. Kies **Dag**, **Maand**, **Jaar** of **Sinds begin meting**. De grafiek toont de geschatte besparing per uur, dag of maand. In de stand **Sinds begin meting** zie je maximaal 24 maanden in de grafiek en kun je via een waarde de bijbehorende entiteit in Home Assistant openen. De huidige dag, maand en het jaar lopen tot de laatste meting.

Het dashboard toont RTE uit metingen als ontladen kWh gedeeld door geladen kWh. Dit percentage kan boven 100% uitkomen als de accu aan het einde van de periode minder vol is. Zonder gemeten laadenergie blijft het veld leeg. Het ingestelde modelrendement staat er apart bij.

Het dashboard is een custom panel met JavaScript. Het bestand staat in de integratiemap en wordt lokaal door Home Assistant geladen. De integratie koppelt de meetwaarden automatisch, ook bij gewijzigde namen van de dashboardentiteiten.

## Invoer

Voeg `Jackery Savings Analyser` toe via **Instellingen → Apparaten & diensten → Integratie toevoegen**. Selecteer sensoren:

- Accu geladen en accu ontladen: cumulatieve energie in kWh (state_class `total_increasing` aanbevolen).
- Netafname: cumulatieve kWh.
- Tibber stroomprijs: actuele totale inkoopprijs in €/kWh (inclusief relevante belastingen voor jouw factuur).
- Optioneel: zonne-opwek, teruglevering, huishoudelijk verbruik, terugleverprijs.
- Verondersteld round-trip rendement (voor het modelverlies).

De integratie leest de entiteitsstatussen iedere vijf minuten. Ze verwerkt alleen positieve verschillen van de cumulatieve energiemeters en slaat de laatste tellerstanden plus totalen lokaal op. Bij een meterreset wordt een nieuwe basisstand vastgelegd. Tijdelijke unavailable-statussen worden overgeslagen; de volgende positieve delta wordt meegenomen.

## Uitkomsten

- Accu netto: geschatte waarde van ontladen energie tegen de op dat meetmoment geldende prijs minus geschatte laadkosten tegen de prijs toen laden werd waargenomen.
- Zonnepanelen: geschatte directe zonne-energie (opwek min export min accu-lading per interval, begrensd op nul) tegen de inkoopprijs plus teruglevering tegen de ingestelde terugleverprijs of anders de actuele inkoopprijs. Dit wordt op het moment van de vijfminutenmeting geboekt.
- Accuverlies (model): ontlaadenergie gedeeld door ingesteld rendement minus ontlaadenergie.
- Laad-ontlaadverschil: gemeten tellerdelta laden minus ontladen. Dit is **geen** zuiver conversieverlies: verandering in state of charge (SOC), meetgrenzen, laadbron en meetonnauwkeurigheid zitten hierin.
- Gemeten netafname, teruglevering en opwek geven aparte energietotalen.

Het totaal sinds de eerste meting blijft behouden bij een update. De dag-, maand- en jaarhistorie begint zodra de nieuwe versie intervallen opslaat. Oudere totalen bevatten onvoldoende informatie om ze te verdelen. Een interval telt mee op het tijdstip van verwerking, in de tijdzone van Home Assistant. Reset van een teller voorkomt negatieve totalen maar kan energieverlies geven als een meter onverwacht terugloopt. De vijfminutenpolling prijst een energieverschil met de prijs die tijdens de poll zichtbaar is. Bij wisselende kwartierprijzen, offline perioden, ontbrekende meetpunten of sensoren die power (W) in plaats van energie (kWh) leveren, wijkt dit af van de factuur. Gebruik energietellers, geen vermogenstellers.

## Nederlandse saldering en Tibber

- Tot en met 31 december 2026 geldt salderen op jaarbasis. Een eenvoudige actuele €/kWh-prijs vermenigvuldigd met export kan het uiteindelijke jaarbedrag niet exact bepalen: import en export moeten op de factuur/jaarafrekening tegen elkaar worden weggestreept en eventuele overproductie krijgt een afzonderlijke vergoeding. De integratie toont automatisch het toepasselijke kalenderjaarregime. De startversie claimt geen exacte jaarafrekening.
- Vanaf 1 januari 2027 wordt niet meer gesaldeerd. Direct zelfverbruik voorkomt inkoopkosten en belastingen; alle teruglevering krijgt een contractuele vergoeding, mogelijk verrekend met terugleverkosten. Gebruik daarvoor een Tibber terugleverprijs die de netto vergoeding weerspiegelt. De wettelijke minimumvergoeding is tot 2030 gekoppeld aan 50% van het kale leveringstarief; daadwerkelijke contractvoorwaarden blijven bepalend.
- Dynamische Tibber-prijzen, belastingcomponenten en verkoopvergoeding veranderen. Controleer of de gekozen prijsentiteit de prijs representeert die je daadwerkelijk betaalt/ontvangt. Vaste kosten en belastingvermindering zijn niet per kWh aan de accu of zonnepanelen toe te rekenen en worden daarom niet als marginale besparing geboekt.

## Wat nodig is voor nauwkeurigheid

Om werkelijk batterijrendement en bron-toerekening vast te stellen, zijn aparte betrouwbare kWh-meters nodig voor acculaden uit net, laden uit PV, ontladen naar woning/net en liefst SOC aan begin/einde van de meetperiode. Om per kwartier te rekenen zijn kwartierdata nodig; met alleen lifetime totalen kan de integratie prijs en energie niet achteraf exact koppelen. De startversie toont die uitkomsten daarom als schattingen.

De automatische check in deze versie controleert of de vereiste meetinput beschikbaar is. Zij leest geen automation YAML of trace en beoordeelt dus nog niet of een automation efficiënt is ingericht. Voor die functie is eerst nodig om te bepalen welke automation(s) bij de Jackery horen en welke acties/voorwaarden ze gebruiken. Er wordt nooit een automation aangepast.

## Installatie

1. Open [Jackery Savings Analyser in Home Assistant](https://my.home-assistant.io/redirect/hacs_repository/?owner=PsychoMnts&repository=jackery-analyser&category=integration). Hiermee open je de repository in Marketplace (Home Assistant 2026.11 en nieuwer) of HACS.
2. Installeer versie **0.3.0**. Herstart Home Assistant als daarom wordt gevraagd.
3. Ga naar **Instellingen → Apparaten & diensten → Integratie toevoegen** en zoek op **Jackery Savings Analyser**. Kies je energiesensoren en Tibber-prijsentiteit.

Handmatig installeren kan ook. Download de broncode bij de [release](https://github.com/PsychoMnts/jackery-analyser/releases/tag/v0.3.0), kopieer de volledige map `custom_components/jackery_savings` naar `<config>/custom_components/jackery_savings` en herstart Home Assistant. Volg daarna stap 3.

De integratie is nog niet gevalideerd tegen een draaiende Home Assistant-installatie.
