# Boodschappenlijst van VoorraadThuis in Home Assistant

VoorraadThuis heeft een eindpunt `/api/shopping/ha` dat de actuele boodschappenlijst
teruggeeft in een vorm die Home Assistant direct kan verwerken. Hieronder staat precies
wat je in HA moet zetten — ook voor iemand die HA net kent.

---

## Stap 1 — Zoek het IP-adres van de VoorraadThuis-container

De app draait als een LXC-container op de Proxmox-host (192.168.1.81 standaard). Open
Proxmox, klik op de container en kijk naar het IP-adres. In de meeste installaties is
dat een van deze:

```
http://192.168.1.81      (als dat de container zelf is)
http://192.168.1.X       (het IP van de container)
```

Je kunt het ook nakijken met:
```bash
pct exec <CTID> -- ip addr show eth0
```

Controleer dat de URL bereikbaar is vanuit HA door in de browser te openen:
```
http://<IP-ADRES>/api/shopping/ha
```
Je ziet dan een JSON-antwoord met de huidige boodschappenlijst.

---

## Stap 2 — REST-sensor toevoegen aan `configuration.yaml`

Voeg dit toe aan `configuration.yaml` van Home Assistant. Vervang `192.168.1.X` door het
echte IP-adres van de VoorraadThuis-container.

```yaml
sensor:
  - platform: rest
    name: Boodschappenlijst
    unique_id: voorraadthuis_boodschappenlijst
    resource: http://192.168.1.X/api/shopping/ha
    method: GET
    value_template: "{{ value_json.count }}"
    unit_of_measurement: "producten"
    json_attributes:
      - items
      - text
      - empty
      - updated
    scan_interval: 60   # elke minuut verversen
```

Daarna: **Instellingen → Systeem → Configuratie opnieuw laden** (of herstart HA).
Na maximaal een minuut verschijnt de sensor `sensor.boodschappenlijst`.

---

## Stap 3 — Kaart toevoegen aan het dashboard

### Optie A — Markdown-kaart (aanbevolen, makkelijkst)

Voeg in het Lovelace-dashboard een **Markdown**-kaart toe. Klik op de drie puntjes
rechtsboven → Bewerk dashboard → + Kaart toevoegen → Markdown.

Plak als inhoud:

```yaml
type: markdown
title: "\U0001F6D2 Boodschappenlijst"
content: >
  {% set lijst = state_attr('sensor.boodschappenlijst', 'text') %}
  {% set leeg = state_attr('sensor.boodschappenlijst', 'empty') %}
  {% if leeg %}
  _Niets op de boodschappenlijst._
  {% else %}
  {{ lijst }}
  {% endif %}
```

### Optie B — Entiteiten-kaart

Als je liever een eenvoudige kaart met alleen het aantal wilt:

```yaml
type: entities
title: Boodschappenlijst
entities:
  - entity: sensor.boodschappenlijst
    name: Producten op de lijst
    icon: mdi:cart
```

### Optie C — Sensor als trigger voor een melding

Stuur een HA-notificatie als de lijst niet leeg is (bijv. 's morgens):

```yaml
automation:
  - alias: "Boodschappenherinnering elke ochtend"
    trigger:
      - platform: time
        at: "08:00:00"
    condition:
      - condition: template
        value_template: >
          {{ state_attr('sensor.boodschappenlijst', 'empty') == false }}
    action:
      - service: notify.mobile_app_<jouw_telefoon>
        data:
          title: "Boodschappen"
          message: >
            {{ state_attr('sensor.boodschappenlijst', 'text') | replace('\n', ' — ') }}
```

---

## Wat de sensor teruggeeft

| Veld | Type | Inhoud |
| --- | --- | --- |
| `state` | getal | Aantal producten op de lijst |
| `items` | lijst | Elk product met `naam` en `hoeveelheid` |
| `text` | tekst | De lijst als markdown (`- 2 pakken Halfvolle melk\n…`) |
| `empty` | ja/nee | `true` als de lijst leeg is |
| `updated` | tijdstip | Wanneer dit antwoord werd gemaakt (ISO 8601, UTC) |

Voorbeeld van `items`:
```json
[
  {"id": 1, "naam": "Halfvolle melk", "hoeveelheid": "2 pakken"},
  {"id": 2, "naam": "Volkorenbrood", "hoeveelheid": "1 stuks"}
]
```

Je bereikt de boodschappen dus in Jinja2 zo:
```jinja2
{% for item in state_attr('sensor.boodschappenlijst', 'items') %}
  - {{ item.hoeveelheid }} {{ item.naam }}
{% endfor %}
```

---

## Checklist voor ICT

- [ ] IP-adres van de VoorraadThuis-container opgezocht
- [ ] `http://<IP>/api/shopping/ha` werkt in de browser
- [ ] REST-sensor toegevoegd aan `configuration.yaml`
- [ ] HA herladen (Instellingen → Systeem → Configuratie opnieuw laden)
- [ ] Sensor `sensor.boodschappenlijst` verschijnt in Ontwikkelaarstools → Staten
- [ ] Kaart toegevoegd aan het dashboard
- [ ] Optioneel: automatisering voor ochtendherinnering

---

## Problemen oplossen

**Sensor blijft op "unavailable"**
- Controleer of de URL bereikbaar is vanaf de HA-host (zet in de browser van de machine
  waarop HA draait)
- Controleer in de HA-logboek (Instellingen → Systeem → Logboek) op foutmeldingen van
  de `rest` sensor

**De lijst wordt niet ververst**
- De sensor ververst elke 60 seconden (zie `scan_interval`)
- Je kunt dit terugzetten naar bijv. 30 seconden als je snellere updates wilt

**HA draait op HTTPS maar de container op HTTP**
- Als HA zelf op HTTPS draait, kan het een HTTP-eindpunt aanroepen (zolang de URL
  een lokaal LAN-adres is)
- Als de VoorraadThuis-container ook HTTPS heeft (via nginx of de ingebouwde TLS),
  gebruik dan `https://` in de resource-URL

**Verbinding geweigerd**
- Controleer dat poort 80 (of 443) van de container bereikbaar is vanuit de HA-host
- Op Proxmox: controleer de firewall-instellingen van de container en de host
