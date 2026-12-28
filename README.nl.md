<div align="center">

<img src="assets/logo.svg" width="96" alt="Logo van AstroNav Mission Control">

# AstroNav Mission Control

Stel je AstroNav Nano in, importeer vluchtlogs en speel je missies opnieuw af.

<img src="assets/flags/gb.svg" height="11" alt=""> <a href="README.md">English</a> &nbsp;|&nbsp; <img src="assets/flags/nl.svg" height="11" alt=""> <b>Nederlands</b>

<br>

<a href="https://github.com/YoupSpace/astronav-mc/releases/latest"><img src="assets/download.nl.svg" height="60" alt="Download voor Windows en Linux"></a>

<a href="https://github.com/YoupSpace/astronav-mc/releases/latest"><img src="https://img.shields.io/github/v/release/YoupSpace/astronav-mc?style=flat&labelColor=071018&color=1b8f83&logo=github&label=Versie" alt="Versie"></a>
<a href="https://github.com/YoupSpace/astronav-mc/releases"><img src="https://img.shields.io/github/downloads/YoupSpace/astronav-mc/total?style=flat&labelColor=071018&color=1b8f83&label=Downloads" alt="Downloads"></a>
<img src="https://img.shields.io/badge/Windows-10%20%7C%2011-1b8f83?style=flat&labelColor=071018" alt="Windows 10 en 11">
<img src="https://img.shields.io/badge/Linux-x86__64-1b8f83?style=flat&labelColor=071018" alt="Linux x86_64">
<a href="LICENSE"><img src="https://img.shields.io/badge/Licentie-GPL--3.0-1b8f83?style=flat&labelColor=071018" alt="Licentie: GPL-3.0"></a>

</div>

<p align="center">
  <img src="assets/screenshots/overview.png" alt="Overzichtspagina van AstroNav Mission Control">
</p>

AstroNav Mission Control (AstroNav MC) is de gratis, open-source desktopapp voor de **[AstroNav Nano](https://github.com/YoupSpace/AstroNav-Nano)**, een flightcontroller en datalogger voor modelraketten van [YoupSpace](https://youpspace.com). De app draait op Windows en Linux, en je vluchten blijven op je computer.

## Functies

- **Automatische detectie.** Vindt je AstroNav Nano via USB, ook als er meer dan één is aangesloten, en toont identiteit, gezondheid en laatste vlucht.
- **Veilig instellen.** Wijzig vluchtschatting, lanceerdetectie, recovery en de status-LEDs met validatie, een lokale herstelkopie en controle door terug te lezen. Toon alles in metrische of imperiale eenheden.
- **Vluchtschatting.** Schat apogeum en topsnelheid op basis van je raket en motor, en vergelijk ze met de echte vlucht.
- **Vlucht terugkijken.** Speel vluchten af met gesynchroniseerde grafieken voor hoogte, snelheid, versnelling, rol/pitch, temperatuur en luchtdruk, plus een 3D-weergave van de stand van de raket.
- **Firmware-updates.** Installeer nieuwe AstroNav Nano-firmware vanuit de app. De firmware wordt gedownload en gecontroleerd voordat je Nano wordt aangeraakt.
- **Video-overlay.** Zet je telemetrie over je lanceervideo en exporteer het resultaat als MP4.
- **Lokale bibliotheek.** Importeer vluchtlogs, zodat ze ook zonder apparaat beschikbaar blijven, en exporteer ze als CSV.

| Speel een vlucht af | Vergelijk je vluchten | Stel je Nano in |
|---|---|---|
| <img src="assets/screenshots/replay.png" alt="Een vlucht met grafieken, een 3D-raket en de cijfers van de vlucht"> | <img src="assets/screenshots/flights.png" alt="Tabel met vluchten en hun hoogtecurves"> | <img src="assets/screenshots/settings.png" alt="Instellingen van de AstroNav Nano naast een tekening van de volgende vlucht"> |

AstroNav MC leest en schrijft bestanden op een Nano in USB-opslagmodus. De app toont geen live telemetrie.

## Snel aan de slag

1. **Installeren.** Download AstroNav MC uit de [nieuwste release](https://github.com/YoupSpace/astronav-mc/releases/latest).
   - **Windows:** voer het installatieprogramma (`*-setup.exe`) uit. Je hebt geen beheerdersrechten nodig.
   - **Linux:** download de `*.AppImage`, maak hem uitvoerbaar (`chmod +x`) en start hem. De AppImage werkt zichzelf bij. Op Debian of Ubuntu kun je ook het `*.deb`-pakket installeren, en op Fedora of openSUSE het `*.rpm`-pakket.
2. **Aansluiten.** Voed je AstroNav Nano via USB en zet hem in USB-opslagmodus. AstroNav MC vindt hem automatisch.
3. **Vliegen en terugkijken.** Stel je Nano in onder **Settings** en open of importeer daarna je vluchtlogs onder **Flights** om de missie af te spelen.

De [handleiding van AstroNav MC](https://wiki.youpspace.com/software/astronav-mc/) beschrijft elk scherm in detail.

> [!WARNING]
> De AstroNav Nano kan ontstekings- en bergingshardware aansturen. Lees de [veiligheidsdocumentatie](https://wiki.youpspace.com/) voordat je een batterij, E-match of andere pyrohardware aansluit. Laat **Fire apogee pyro** uitgeschakeld, tenzij je bergingssysteem is aangesloten en voor die uitgang is ingesteld.

## Meer informatie

<details>
<summary><b>Systeemvereisten</b></summary>

- **Windows:** Windows 10 of 11 (64-bit), met Microsoft Edge WebView2 (zit standaard in actuele Windows-versies)
- **Linux:** een 64-bit (x86_64) distributie uit 2022 of nieuwer, zoals Ubuntu 22.04, Debian 12 of Fedora 36, met WebKitGTK 4.1. Installeer eerst `libfuse2t64` om de AppImage op Ubuntu 24.04 of nieuwer te starten.
- Een AstroNav Nano met USB-kabel, om het apparaat in te stellen of nieuwe logs te lezen. Geïmporteerde vluchten werken zonder apparaat.
- Voor de export met video-overlay: FFmpeg. Installeer het op Windows met `winget install Gyan.FFmpeg` en op Linux met het pakket `ffmpeg`.

</details>

<details>
<summary><b>Updates</b></summary>

AstroNav MC controleert deze repository op nieuwe versies en toont een melding als er een update is. Updates zijn ondertekend en worden vóór installatie gecontroleerd. Het Windows-installatieprogramma en de Linux-AppImage werken zichzelf bij. Heb je het `.deb`- of `.rpm`-pakket geïnstalleerd, download dan het nieuwe pakket uit de nieuwste release en installeer het over het oude heen. Je kunt automatische updatecontroles uitzetten via **Settings → Application**.

</details>

<details>
<summary><b>Privacy</b></summary>

AstroNav MC neemt alleen contact op met GitHub, voor twee dingen: om deze repository op app-updates te controleren (uit te zetten via **Settings → Application**) en, zolang er een Nano is aangesloten, om op nieuwe AstroNav Nano-firmware te controleren. Firmware wordt pas gedownload als je dat bevestigt. Je vluchtlogs, instellingen en herstelkopieën worden alleen op je computer opgeslagen.

Discord-activiteit staat standaard uit. Zet je hem aan, dan praat de app alleen met de Discord-app op je computer. Discord toont dan het AstroNav-logo, dat het van GitHub laadt, en een link naar deze pagina.

</details>

<details>
<summary><b>Veelgestelde vragen</b></summary>

**Mijn Nano wordt niet gevonden.**
Controleer of de Nano in USB-opslagmodus staat en of je computer hem heeft gekoppeld. Open op Linux de schijf één keer in je bestandsbeheerder als je bureaublad USB-schijven niet automatisch koppelt. De [probleemoplossing](https://wiki.youpspace.com/) beschrijft meer stappen.

**Kan ik AstroNav MC zonder Nano gebruiken?**
Ja. Vluchten die je eerder hebt geïmporteerd, blijven beschikbaar in de lokale bibliotheek.

</details>

## Zelf bouwen

Je hebt Node.js 24 of nieuwer, Rust stable en de [vereisten van Tauri 2](https://v2.tauri.app/start/prerequisites/) nodig.

```sh
git clone https://github.com/YoupSpace/astronav-mc.git
cd astronav-mc
npm install
npm run tauri dev
```

De [ontwikkelhandleiding](docs/development.md) (Engelstalig) beschrijft de Linux-pakketten, werken zonder Nano, de controles en de architectuur.

## Bijdragen

Meld bugs en ideeën bij de [issues](https://github.com/YoupSpace/astronav-mc/issues). Lees [CONTRIBUTING.md](CONTRIBUTING.md) (Engelstalig) voordat je een pull request opent. Meld beveiligingsproblemen privé, volgens het [beveiligingsbeleid](SECURITY.md) (Engelstalig).

## Ondersteuning

Lees eerst de [probleemoplossing](https://wiki.youpspace.com/). Voor andere vragen mail je naar [youpspace@outlook.com](mailto:youpspace@outlook.com) of gebruik je de [supportpagina](https://youpspace.com/support/).

## Licentie

AstroNav Mission Control valt onder de [GNU General Public License v3.0](LICENSE) (Engelstalig). Je mag de app gebruiken, aanpassen en delen. Verspreid je een aangepaste versie, dan moet je de broncode daarvan onder dezelfde licentie publiceren. De app komt zonder enige garantie.

De licentie geldt niet voor de namen "YoupSpace" en "AstroNav" en hun logo's. Geef een aangepaste versie een eigen naam en logo, en presenteer die niet als officieel YoupSpace-product.

[THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt) noemt de meegeleverde open-sourceonderdelen en hun licenties. Versies vóór v0.6.0 houden de licentie waaronder ze zijn uitgebracht.

<br>

<div align="center">

[Website](https://youpspace.com) · [Wiki](https://wiki.youpspace.com/) · [Handleiding](https://wiki.youpspace.com/software/astronav-mc/) · [AstroNav Nano](https://youpspace.com/astronav-nano/) · [Shop](https://youpspace.com/shop/) · [Contact](https://youpspace.com/contact/)

Copyright © 2026 [YoupSpace](https://youpspace.com)

</div>
