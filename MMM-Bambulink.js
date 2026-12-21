/* MagicMirror²
 * Module : MMM-Bambulink (front-end)
 */

// Le cœur charge ce fichier comme un script classique : tout ce qui est
// déclaré au premier niveau serait global et pourrait entrer en conflit avec
// un autre module (même nom de constante = le module ne se charge plus).
// D'où cette fonction englobante.
(function () {
"use strict";

// Nombre maximal de points conservés pour le graphe des températures.
const MAX_GRAPH_POINTS = 720;

// Options d'affichage traduites en variables CSS.
// [option de display, variable CSS, minimum accepté, unité]
const DISPLAY_CSS_OPTIONS = [
  ["scale", "--bambu-scale", 0.1, ""],
  ["width", "--bambu-width", 50, "px"],
  ["borderRadius", "--bambu-radius", 0, "px"],
  ["contentGap", "--bambu-gap", 0, "px"],
  ["sectionGap", "--bambu-section-gap", 0, "px"],
  ["graphHeight", "--bambu-graph-height", 20, "px"]
];

// [option de display.fontSizes, variable CSS] ; minimum 6 px.
const FONT_CSS_OPTIONS = [
  ["base", "--bambu-font-size"],
  ["label", "--bambu-label-size"],
  ["progress", "--bambu-progress-size"],
  ["temperatureValue", "--bambu-temp-size"],
  ["temperatureTarget", "--bambu-temp-target-size"],
  ["graphLabel", "--bambu-graph-label-size"]
];

// [option de temperatureColors, variable CSS]
const COLOR_CSS_OPTIONS = [
  ["nozzle", "--bambu-nozzle-color"],
  ["bed", "--bambu-bed-color"],
  ["chamber", "--bambu-chamber-color"]
];

// États pendant lesquels la vidéo de la caméra est affichée (même liste que le helper).
const PRINTING_STATES = ["PREPARE", "RUNNING", "PAUSE", "SLICING"];
// États de fin : la dernière image de la caméra reste affichée.
const FINISHED_STATES = ["FINISH", "FAILED"];

// Clés de traduction de l'état de l'imprimante (gcode_state).
const STATE_KEYS = ["IDLE", "INIT", "PREPARE", "SLICING", "RUNNING", "PAUSE", "FINISH", "FAILED", "OFFLINE", "UNKNOWN"];

// Clés de traduction du niveau de vitesse (spd_lvl).
const SPEED_KEYS = { 1: "SPEED_SILENT", 2: "SPEED_STANDARD", 3: "SPEED_SPORT", 4: "SPEED_LUDICROUS" };

Module.register("MMM-Bambulink", {
  // Le node_helper lit la config côté serveur (global.configRedacted), qui
  // n'existe que depuis MagicMirror² 2.37.0.
  requiresVersion: "2.37.0",

  // Configuration par défaut
  defaults: {
    ip: "",
    accessCode: "",
    serial: "",
    printerModel: "Bambu Lab",
    mqttPort: 8883,
    useTLS: true,
    // Vérification de l'état de connexion auprès du node_helper (ms).
    // Les données de l'imprimante arrivent d'elles-mêmes via MQTT.
    updateInterval: 5000, // ms
    // Délai sans données après lequel l'imprimante est considérée hors ligne (ms)
    offlineTimeout: 60000,
    // Demande périodique d'un état complet ("pushall") à l'imprimante (ms).
    // Minimum 60000 (forcé par le node_helper), 0 = désactivé.
    pushallInterval: 300000,

    // Mode d'affichage des températures :
    // "tiles" = affiche Buse / Lit / Chambre
    // "graph" = affiche uniquement le graphique
    temperatureDisplayMode: "tiles",

    // Bloc « Têtes » des imprimantes à plusieurs têtes (H3C…) :
    // "auto" = affiché dès que l'imprimante annonce plus d'une tête,
    // "on" = toujours affiché, "off" = jamais (bloc AMS classique).
    headsDisplay: "auto",

    // "full" = module complet ; "compact" = titre, vidéo, progression,
    // ligne AMS / Séchoir, tête utilisée, Lit et Chambre (2e page de MMM-pages…).
    view: "full",
    // Vidéo de la caméra pendant l'impression (X1 / H2 / H3 avec « LAN Mode
    // Liveview » activé ; ffmpeg doit être installé sur le Pi).
    camera: false,
    // Images par seconde : 1 = images clés seulement (très léger), jusqu'à 30.
    cameraFps: 15,
    // Largeur de l'image en px (vue condensée : largeur du module).
    cameraWidth: 480,

    // Configuration UX/UI uniquement. Une option écrite dans config.js
    // l'emporte sur custom.css ; sinon custom.css peut la changer avec la
    // variable --bambu-… correspondante (voir README).
    display: {
      scale: 1,
      width: 320,
      graphHeight: 100,
      graphMinutes: 30,
      graphLineWidth: 2,
      graphShowFill: true,
      graphShowLegend: true,
      graphShowGrid: true,
      graphShowDots: false,
      borderRadius: 0,
      contentGap: 8,
      sectionGap: 10,
      fontSizes: {
        base: 16,
        label: 13,
        progress: 32,
        temperatureValue: 16,
        temperatureTarget: 13,
        graphLabel: 12
      }
    },

    // Couleur de chaque élément de température
    temperatureColors: {
      nozzle: "#ff4d4f",
      bed: "#ff9f1a",
      chamber: "#4da3ff"
    }
  },

  // L'anglais est cité en premier : c'est la langue de secours du cœur quand
  // "language" n'a pas de fichier de traduction.
  getTranslations: function () {
    return {
      en: "translations/en.json",
      fr: "translations/fr.json"
    };
  },

  start: function () {
    // MagicMirror ne fusionne que le premier niveau de "config" avec "defaults"
    // (sauf si "configDeepMerge: true" est mis dans config.js, pas ici) :
    // sans cela, "display: { width: 400 }" ferait perdre toutes les autres
    // options d'affichage. On complète donc les sous-options nous-mêmes.
    this.config.display = this.mergeOptions(this.defaults.display, this.config.display);
    this.config.temperatureColors = this.mergeOptions(this.defaults.temperatureColors, this.config.temperatureColors);

    // Styles en ligne : seulement les options écrites dans config.js.
    // Les autres restent libres pour custom.css.
    this.inlineStyles = this.buildInlineStyles();

    this.printerStatus = null;
    this.loaded = false;
    this.connectionState = "connecting";
    this.connectionReason = null;
    this.lastMessageAt = null;

    // Empreinte des valeurs affichées : on ne redessine que si elle change.
    this.renderKey = null;
    // Données reçues pendant que le module était masqué : à redessiner au resume().
    this.pendingRedraw = false;

    this.lastKnownTemps = {
      nozzle: null,
      bed: null,
      chamber: null
    };

    // Historique local des températures pour le graphe
    this.temperatureHistory = [];

    // Identifiant unique par instance du module
    this.instanceId = "bambulink-" + this.identifier;

    // Le node_helper est partagé entre toutes les instances (une par imprimante) :
    // chaque message porte l'identifiant de l'instance.
    // On envoie la config telle qu'écrite dans config.js (this.data.config, avant
    // fusion avec defaults) : le helper s'en sert seulement pour retrouver
    // l'entrée de config.js côté serveur, et prend l'IP, le code d'accès et le
    // numéro de série dans config.js, jamais dans ce message.
    this.sendSocketNotification("BAMBULINK_CONFIG", {
      identifier: this.identifier,
      config: this.data.config
    });

    // Caméra : état envoyé par le helper, image MJPEG gardée d'un dessin à
    // l'autre (sinon chaque mise à jour relancerait la connexion au flux).
    this.cameraState = null;
    this.cameraImg = null;
    this.cameraVisibleSent = null;
    this.sendCameraVisibility(true);

    this.statusTimer = null;
    this.startStatusTimer();
  },

  // Fusion récursive : les clés absentes de "custom" prennent la valeur de
  // "defaults" (ex. display.fontSizes). Retourne un nouvel objet.
  mergeOptions: function (defaults, custom) {
    const isObject = function (v) { return v !== null && typeof v === "object" && !Array.isArray(v); };
    const result = Object.assign({}, defaults);
    if (!isObject(custom)) {
      return result;
    }
    const self = this;
    Object.keys(custom).forEach(function (key) {
      result[key] = (isObject(defaults[key]) && isObject(custom[key]))
        ? self.mergeOptions(defaults[key], custom[key])
        : custom[key];
    });
    return result;
  },

  // Lit une option numérique. "valeur || défaut" refusait 0 (ex. borderRadius: 0) :
  // ici 0 est accepté dès que le minimum le permet. Une valeur absente,
  // illisible ou trop petite donne la valeur par défaut.
  numberOption: function (value, fallback, min) {
    if (value === undefined || value === null || value === "") {
      return fallback;
    }
    const n = Number(value);
    if (!isFinite(n) || n < min) {
      return fallback;
    }
    return n;
  },

  // Liste des variables CSS à poser en ligne : uniquement les options que
  // l'utilisateur a écrites dans config.js (this.data.config = config brute,
  // avant fusion avec defaults). Un style en ligne bat toujours custom.css :
  // les valeurs par défaut restent donc dans le CSS du module.
  buildInlineStyles: function () {
    const isObject = function (v) { return v !== null && typeof v === "object" && !Array.isArray(v); };
    const raw = (this.data && isObject(this.data.config)) ? this.data.config : {};
    const rawDisplay = isObject(raw.display) ? raw.display : {};
    const rawFonts = isObject(rawDisplay.fontSizes) ? rawDisplay.fontSizes : {};
    const rawColors = isObject(raw.temperatureColors) ? raw.temperatureColors : {};
    const styles = [];

    DISPLAY_CSS_OPTIONS.forEach((option) => {
      const value = this.numberOption(rawDisplay[option[0]], null, option[2]);
      if (value !== null) {
        styles.push([option[1], `${value}${option[3]}`]);
      }
    });

    FONT_CSS_OPTIONS.forEach((option) => {
      const value = this.numberOption(rawFonts[option[0]], null, 6);
      if (value !== null) {
        styles.push([option[1], `${value}px`]);
      }
    });

    COLOR_CSS_OPTIONS.forEach((option) => {
      const value = rawColors[option[0]];
      if (typeof value === "string" && value.trim() !== "") {
        styles.push([option[1], value.trim()]);
      }
    });

    const cameraWidth = this.numberOption(raw.cameraWidth, null, 160);
    if (cameraWidth !== null) {
      styles.push(["--bambu-camera-width", `${cameraWidth}px`]);
    }

    return styles;
  },

  // Vérifie régulièrement l'état de connexion auprès du node_helper.
  startStatusTimer: function () {
    this.stopStatusTimer();
    const self = this;
    if (this.config.updateInterval > 0) {
      this.statusTimer = setInterval(function () {
        self.sendSocketNotification("BAMBULINK_REQUEST_STATUS", { identifier: self.identifier });
      }, this.config.updateInterval);
    }
  },

  stopStatusTimer: function () {
    if (this.statusTimer) {
      clearInterval(this.statusTimer);
      this.statusTimer = null;
    }
  },

  // Module masqué : on arrête les timers et on demande au helper
  // de ne plus solliciter l'imprimante (la connexion MQTT reste ouverte).
  suspend: function () {
    this.stopStatusTimer();
    this.sendSocketNotification("BAMBULINK_SUSPEND", { identifier: this.identifier });
    // Page masquée : la vidéo s'arrête (ffmpeg aussi, côté helper).
    this.sendCameraVisibility(false);
    this.syncCameraSource();
  },

  // Module réaffiché : relance des timers et demande d'un état complet.
  resume: function () {
    this.sendSocketNotification("BAMBULINK_RESUME", { identifier: this.identifier });
    this.sendSocketNotification("BAMBULINK_REQUEST_STATUS", { identifier: this.identifier });
    this.sendCameraVisibility(true);
    this.startStatusTimer();
    if (this.pendingRedraw) {
      this.pendingRedraw = false;
      this.updateDom();
    }
  },

  getStyles: function () {
    return [this.file("css/MMM-Bambulink.css")];
  },

  // Convertit des minutes en "2 h 14 min" ou "1 j 3 h" (selon la langue)
  formatRemainingMinutes: function (minutes) {
    const total = parseInt(minutes, 10);
    if (isNaN(total) || total < 0) {
      return "N/A";
    }

    const days = Math.floor(total / (24 * 60));
    const hours = Math.floor((total % (24 * 60)) / 60);
    const mins = total % 60;

    if (days > 0) {
      return this.translate("TIME_DAYS_HOURS", { days: days, hours: hours });
    }
    if (hours > 0) {
      return this.translate("TIME_HOURS_MINUTES", { hours: hours, minutes: mins });
    }
    return this.translate("TIME_MINUTES", { minutes: mins });
  },

  // Libellé du niveau de vitesse (spd_lvl), ou null s'il est inconnu
  speedLevelLabel: function (level) {
    const key = SPEED_KEYS[parseInt(level, 10)];
    return key ? this.translate(key) : null;
  },

  // État lisible. Un état inconnu garde seulement sa première lettre en majuscule.
  stateLabel: function (state) {
    if (state === undefined || state === null || state === "") {
      return this.translate("STATE_UNKNOWN");
    }
    const key = String(state).toUpperCase();
    if (STATE_KEYS.indexOf(key) !== -1) {
      return this.translate(`STATE_${key}`);
    }
    const lower = String(state).toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  },

  // Convertit une valeur en nombre exploitable ou null
  toNumberOrNull: function (value) {
    if (value === undefined || value === null || value === "" || isNaN(value)) {
      return null;
    }
    return Number(value);
  },

  // Formate une température arrondie au degré : "220°"
  formatTemp: function (value) {
    const n = this.toNumberOrNull(value);
    return (n !== null) ? `${Math.round(n)}°` : "N/A";
  },

  // Nettoie / normalise une couleur de tray Bambu
  normalizeTrayColor: function (color) {
    if (!color) {
      return null;
    }

    const raw = String(color).replace("#", "").trim();
    if (!raw) {
      return null;
    }

    const hex = raw.substring(0, 6);
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) {
      return null;
    }

    return `#${hex}`;
  },

  // Crée un élément avec une classe et un texte
  createText: function (tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  },

  // Crée la carte d'un emplacement AMS (couleur, nom, type de filament)
  createAmsSlot: function (slot) {
    const slotCard = document.createElement("div");
    slotCard.className = "bambu-ams-slot";
    if (slot.active) {
      slotCard.classList.add("is-active");
    }
    // Le node_helper envoie tray_type: null pour un emplacement sans bobine.
    const isEmpty = !slot.tray_type;
    if (isEmpty) {
      slotCard.classList.add("is-empty");
    }

    const slotHeader = document.createElement("div");
    slotHeader.className = "bambu-ams-slot-header";

    // La couleur réelle de la bobine est une donnée : elle reste en ligne.
    const colorBox = document.createElement("span");
    colorBox.className = "bambu-ams-slot-color";
    const normalizedColor = this.normalizeTrayColor(slot.tray_color);
    if (normalizedColor && !isEmpty) {
      colorBox.style.backgroundColor = normalizedColor;
    }

    slotHeader.appendChild(colorBox);
    slotHeader.appendChild(this.createText("div", "bambu-ams-slot-name bambu-label", slot.label || `Slot ${Number(slot.id) + 1}`));

    slotCard.appendChild(slotHeader);
    slotCard.appendChild(this.createText("div", "bambu-ams-slot-type bambu-value", isEmpty ? this.translate("EMPTY") : slot.tray_type));
    return slotCard;
  },

  // Le bloc « Têtes » remplace-t-il le bloc AMS ? (option headsDisplay)
  // "auto" : seulement si l'imprimante annonce plus d'une tête, ce qui laisse
  // les imprimantes à une tête (H2S, P1, X1, A1…) exactement comme avant.
  useHeadsDisplay: function (status) {
    const heads = (status && Array.isArray(status.heads)) ? status.heads : [];
    const mode = String(this.config.headsDisplay || "auto").toLowerCase();
    if (mode === "off") {
      return false;
    }
    if (mode === "on") {
      return heads.length > 0;
    }
    return heads.length > 1;
  },

  // Température de la buse pour le graphe : en mode « Têtes », une seule
  // ligne qui suit la tête montée (pas une ligne par tête) ; sinon
  // nozzle_temper comme avant. Sur la H3C, nozzle_temper ne suit pas
  // toujours la tête montée (vu pendant un changement de filament).
  getNozzleReading: function (status) {
    if (this.useHeadsDisplay(status) && status.active_head) {
      return { temp: status.active_head.temp, target: status.active_head.target };
    }
    return { temp: status.nozzle_temp, target: status.nozzle_target };
  },

  // Tuile d'une tête : couleur et n° de tête, filament (type · reste),
  // température (avec la consigne sur la tête montée quand elle chauffe).
  createHeadTile: function (head) {
    const tile = document.createElement("div");
    tile.className = "bambu-ams-slot bambu-head";
    if (head.active) {
      tile.classList.add("is-active");
    }
    const filament = head.filament || null;
    if (!filament) {
      tile.classList.add("is-empty");
    }

    const header = document.createElement("div");
    header.className = "bambu-ams-slot-header";
    const colorBox = document.createElement("span");
    colorBox.className = "bambu-ams-slot-color";
    const color = filament ? this.normalizeTrayColor(filament.color) : null;
    if (color) {
      colorBox.style.backgroundColor = color;
    }
    header.appendChild(colorBox);
    // Les têtes du séchoir sont nommées sur la ligne « Séchoir (T6-T8) ».
    header.appendChild(this.createText("div", "bambu-ams-slot-name bambu-label", this.translate("HEAD_LABEL", { number: head.number })));

    // Température sur la ligne du n° de tête : la tuile garde la hauteur
    // d'un emplacement AMS (2 lignes).
    const temp = document.createElement("div");
    temp.className = "bambu-head-temp";
    temp.appendChild(this.createText("span", "bambu-head-temp-value", this.formatTemp(head.temp)));
    // Consigne seulement pendant la chauffe (écart d'au moins 3°), en format
    // court « 150°/220° » : la tuile ne fait qu'environ 100 px de large.
    const target = this.toNumberOrNull(head.target);
    const current = this.toNumberOrNull(head.temp);
    if (head.active && target !== null && target > 0 && (current === null || Math.abs(target - current) >= 3)) {
      temp.appendChild(this.createText("span", "bambu-temp-target", `/${this.formatTemp(target)}`));
    }
    header.appendChild(temp);
    tile.appendChild(header);

    let filamentText = this.translate("EMPTY");
    if (filament) {
      filamentText = filament.type || "—";
      if (this.toNumberOrNull(filament.remain) !== null) {
        filamentText += ` · ${Math.round(filament.remain)} %`;
      }
    }
    tile.appendChild(this.createText("div", "bambu-ams-slot-type bambu-value", filamentText));
    return tile;
  },

  // Valeur présente (ni undefined, ni null, ni "")
  hasValue: function (value) {
    return value !== undefined && value !== null && value !== "";
  },

  // "31.2 °C · 37 %" : température puis humidité (texte), pour la ligne
  // AMS / Séchoir du bloc « Têtes ».
  formatAmsClimate: function (humidity, temp) {
    const parts = [];
    if (this.hasValue(temp)) {
      parts.push(`${temp} °C`);
    }
    if (this.hasValue(humidity)) {
      parts.push(`${humidity} %`);
    }
    return parts.join("  ·  ");
  },

  // Petit logo de chauffe (trois ondes), à gauche de « Séchoir » pendant un
  // séchage. SVG dessiné ici : ni Font Awesome ni internet.
  createDryerIcon: function () {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "bambu-dryer-icon");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("aria-hidden", "true");
    [2.5, 6, 9.5].forEach(function (x) {
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", `M${x} 11c-1.4-1.4 1.4-2.8 0-4.2S${x + 1.4} 4 ${x} 2.6`);
      svg.appendChild(path);
    });
    return svg;
  },

  // Groupe « mot en blanc + valeurs » (ex. « AMS 31.2 °C · 37 % »),
  // ou null s'il n'y a aucune valeur. withHeatIcon : logo de chauffe devant.
  createClimateGroup: function (className, label, values, withHeatIcon) {
    if (!values) {
      return null;
    }
    const group = document.createElement("div");
    group.className = `bambu-ams-meta ${className}`;
    if (withHeatIcon) {
      group.appendChild(this.createDryerIcon());
    }
    group.appendChild(this.createText("span", "bambu-heads-ams-label", label));
    group.appendChild(document.createTextNode(`  ${values}`));
    return group;
  },

  // Ligne « AMS 31.2 °C · 37 % » à gauche (zone normale de l'AMS, ou tout
  // l'AMS s'il n'a pas de zones) et, pour un AMS avec séchoir (H3C),
  // « Séchoir (T6-T8) 29.9 °C · 40 % » à droite, avec un logo de chauffe
  // rouge pendant un séchage. Imprimante à une tête : un groupe par AMS.
  // Retourne null s'il n'y a aucune valeur.
  createClimateLine: function (status, useHeads) {
    const climateLine = document.createElement("div");
    climateLine.className = "bambu-ams-head bambu-heads-climate-line";
    const units = Array.isArray(status.ams_units) ? status.ams_units : [];

    if (!useHeads) {
      units.forEach((u) => {
        const group = this.createClimateGroup("bambu-heads-ams", (units.length > 1) ? u.label : "AMS", this.formatAmsClimate(u.humidity, u.temp));
        if (group) {
          climateLine.appendChild(group);
        }
      });
      return (climateLine.childNodes.length > 0) ? climateLine : null;
    }

    const unit = (Array.isArray(status.ams_units) && status.ams_units.length > 0) ? status.ams_units[0] : null;
    const zones = (unit && Array.isArray(unit.zones)) ? unit.zones : [];
    const normalZones = zones.filter(function (z) { return !z.dryer; });
    // Zones séchoir : seulement si l'AMS a aussi une zone normale.
    const dryerZones = (normalZones.length > 0) ? zones.filter(function (z) { return z.dryer; }) : [];

    let climate = "";
    if (dryerZones.length > 0) {
      const humidity = normalZones.map((z) => z.humidity).filter((v) => this.hasValue(v)).join(" / ");
      const temp = normalZones.map((z) => z.temp).filter((v) => this.hasValue(v)).join(" / ");
      climate = this.formatAmsClimate(humidity, temp);
    } else if (unit) {
      climate = this.formatAmsClimate(unit.humidity, unit.temp);
    }

    const amsGroup = this.createClimateGroup("bambu-heads-ams", "AMS", climate);
    if (amsGroup) {
      climateLine.appendChild(amsGroup);
    }
    dryerZones.forEach((zone) => {
      // « Séchoir (T6-T8) » : rappelle les têtes dont la bobine est dans le séchoir.
      const numbers = status.heads.filter((h) => h.dryer_zone === zone.id).map((h) => this.translate("HEAD_LABEL", { number: h.number }));
      const label = this.translate("DRYER") + (numbers.length > 0 ? ` (${numbers.join("-")})` : "");
      const group = this.createClimateGroup(zone.drying ? "bambu-heads-dryer is-drying" : "bambu-heads-dryer",
        label, this.formatAmsClimate(zone.humidity, zone.temp), Boolean(zone.drying));
      if (group) {
        climateLine.appendChild(group);
      }
    });
    return (climateLine.childNodes.length > 0) ? climateLine : null;
  },

  // Bloc « Têtes » : remplace le bloc AMS (chaque tête a sa bobine).
  // Ligne AMS / Séchoir, puis un filet, le titre « Têtes » et les tuiles.
  createHeadsPanel: function (status) {
    const panel = document.createElement("div");
    panel.className = "bambu-ams-line bambu-heads-line bambu-panel";

    const climateLine = this.createClimateLine(status, true);
    const hasClimate = climateLine !== null;
    if (hasClimate) {
      panel.appendChild(climateLine);
    }

    // Filet puis titre « Têtes »
    const titleLine = document.createElement("div");
    titleLine.className = "bambu-ams-head bambu-heads-title-line" + (hasClimate ? " is-separated" : "");
    titleLine.appendChild(this.createText("div", "bambu-ams-title", this.translate("HEADS")));
    panel.appendChild(titleLine);

    // 2, 3 ou 4 colonnes : 9 têtes => 3 × 3.
    const count = status.heads.length;
    const columns = (count <= 4) ? count : ((count % 3 === 0) ? 3 : 4);
    const grid = document.createElement("div");
    grid.className = `bambu-ams-slots-grid bambu-heads-grid is-cols-${columns}`;
    status.heads.forEach((h) => {
      grid.appendChild(this.createHeadTile(h));
    });
    panel.appendChild(grid);
    return panel;
  },

  // Normalise le mode d'affichage des températures
  getTemperatureDisplayMode: function () {
    const mode = String(this.config.temperatureDisplayMode || "tiles").toLowerCase();
    return (mode === "graph") ? "graph" : "tiles";
  },

  // Crée une cellule de synthèse : libellé au-dessus, valeur dessous
  createSummaryCell: function (label, value) {
    const cell = document.createElement("div");
    cell.className = "bambu-summary-cell";
    cell.appendChild(this.createText("div", "bambu-summary-label bambu-label", label));
    cell.appendChild(this.createText("div", "bambu-summary-value bambu-value", value));
    return cell;
  },

  // Crée un élément de légende pour le graphe (couleur portée par la classe)
  createLegendItem: function (label, key) {
    const item = document.createElement("div");
    item.className = `bambu-legend-item is-${key}`;

    const swatch = document.createElement("span");
    swatch.className = "bambu-swatch";

    item.appendChild(swatch);
    item.appendChild(this.createText("span", "bambu-legend-text", label));
    return item;
  },

  // Crée une colonne température : repère couleur + libellé, valeur, consigne
  createTemperatureCard: function (label, key, currentValue, targetValue) {
    const card = document.createElement("div");
    card.className = `bambu-temp-card is-${key}`;

    const top = document.createElement("div");
    top.className = "bambu-temp-label bambu-label";

    const swatch = document.createElement("span");
    swatch.className = "bambu-swatch";
    top.appendChild(swatch);
    top.appendChild(document.createTextNode(label));

    const value = document.createElement("div");
    value.className = "bambu-value";
    value.appendChild(this.createText("span", "bambu-temp-value", this.formatTemp(currentValue)));

    if (this.toNumberOrNull(targetValue) !== null) {
      value.appendChild(this.createText("span", "bambu-temp-target", ` / ${this.formatTemp(targetValue)}`));
    }

    card.appendChild(top);
    card.appendChild(value);
    return card;
  },

  // Durée de la fenêtre du graphe en ms.
  getGraphWindowMs: function () {
    const display = this.config.display || {};
    return this.numberOption(display.graphMinutes, 30, 1) * 60 * 1000;
  },

  // Ajoute un point dans l'historique local. Retourne true si un point a été
  // ajouté (le graphe doit alors être redessiné).
  // Les imprimantes envoient jusqu'à un message par seconde : on espace les
  // points pour que les MAX_GRAPH_POINTS couvrent toute la fenêtre du graphe.
  addTemperatureSnapshot: function (status) {
    const now = Date.now();

    const nozzleValue = this.toNumberOrNull(this.getNozzleReading(status).temp);
    const bedValue = this.toNumberOrNull(status.bed_temp);
    const chamberValue = this.toNumberOrNull(status.chamber_temp);

    if (nozzleValue !== null) {
      this.lastKnownTemps.nozzle = nozzleValue;
    }
    if (bedValue !== null) {
      this.lastKnownTemps.bed = bedValue;
    }
    if (chamberValue !== null) {
      this.lastKnownTemps.chamber = chamberValue;
    }

    const minSpacing = this.getGraphWindowMs() / MAX_GRAPH_POINTS;
    const last = this.temperatureHistory[this.temperatureHistory.length - 1];
    if (last && now - last.ts < minSpacing) {
      return false;
    }

    this.temperatureHistory.push({
      ts: now,
      nozzle: this.lastKnownTemps.nozzle,
      bed: this.lastKnownTemps.bed,
      chamber: this.lastKnownTemps.chamber
    });

    this.pruneTemperatureHistory();
    return true;
  },

  // Garde uniquement les X dernières minutes
  pruneTemperatureHistory: function () {
    const cutoff = Date.now() - this.getGraphWindowMs();

    this.temperatureHistory = this.temperatureHistory.filter(function (point) {
      return point.ts >= cutoff;
    });

    if (this.temperatureHistory.length > MAX_GRAPH_POINTS) {
      this.temperatureHistory = this.temperatureHistory.slice(-MAX_GRAPH_POINTS);
    }
  },

  // Dessine le graphe des températures sur les X dernières minutes.
  // Police et couleurs viennent du CSS calculé du module : le graphe suit
  // donc --font-primary, --color-text-dimmed et les variables --bambu-….
  drawTemperatureGraph: function (canvas) {
    if (!canvas) {
      return;
    }

    const history = this.temperatureHistory || [];
    const display = this.config.display || {};
    const colors = this.config.temperatureColors || {};
    const fontSizes = display.fontSizes || {};

    const computed = window.getComputedStyle(canvas);
    const readVar = function (name) { return computed.getPropertyValue(name).trim(); };

    const width = canvas.clientWidth || this.numberOption(display.width, 320, 50);
    const height = canvas.clientHeight || this.numberOption(display.graphHeight, 100, 20);

    // Netteté sur les écrans à forte densité de pixels
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const labelSize = parseFloat(readVar("--bambu-graph-label-size")) || this.numberOption(fontSizes.graphLabel, 12, 6);
    const font = `${labelSize}px ${computed.fontFamily || "sans-serif"}`;
    const textColor = readVar("--bambu-text-dimmed") || readVar("--color-text-dimmed") || "#666";
    const gridColor = readVar("--bambu-graph-grid-color") || "rgba(255, 255, 255, 0.08)";

    // Marges mesurées avec la police réelle : les graduations restent entières
    ctx.font = font;
    const padding = {
      top: Math.ceil(labelSize / 2) + 2,
      right: Math.ceil(ctx.measureText("0m").width / 2) + 2,
      bottom: labelSize + 6,
      left: Math.ceil(ctx.measureText("000°").width) + 6
    };

    const graphWidth = width - padding.left - padding.right;
    const graphHeight = height - padding.top - padding.bottom;

    if (graphWidth <= 0 || graphHeight <= 0) {
      return;
    }

    const now = Date.now();
    const maxMinutes = this.numberOption(display.graphMinutes, 30, 1);
    const minTs = now - (maxMinutes * 60 * 1000);

    const series = ["nozzle", "bed", "chamber"].map(function (key) {
      return {
        key: key,
        color: readVar(`--bambu-${key}-color`) || colors[key],
        values: history.filter(function (p) { return p[key] !== null; }).map(function (p) {
          return { ts: p.ts, value: p[key] };
        })
      };
    });

    const allValues = [];
    series.forEach(function (serie) {
      serie.values.forEach(function (point) {
        if (point.ts >= minTs) {
          allValues.push(point.value);
        }
      });
    });

    if (!allValues.length) {
      ctx.save();
      ctx.fillStyle = textColor;
      ctx.font = font;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.translate("NO_DATA"), width / 2, height / 2);
      ctx.restore();
      return;
    }

    let minValue = Math.min.apply(null, allValues);
    let maxValue = Math.max.apply(null, allValues);

    minValue = Math.max(0, Math.floor(minValue - 5));
    maxValue = Math.ceil(maxValue + 5);

    if (maxValue <= minValue) {
      maxValue = minValue + 10;
    }

    const xFromTs = (ts) => {
      const r = (ts - minTs) / (maxMinutes * 60 * 1000);
      return padding.left + (Math.max(0, Math.min(1, r)) * graphWidth);
    };

    const yFromValue = (value) => {
      const r = (value - minValue) / (maxValue - minValue);
      return padding.top + graphHeight - (r * graphHeight);
    };

    const xStep = maxMinutes >= 20 ? 5 : 2;

    if (display.graphShowGrid !== false) {
      ctx.save();
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;

      for (let i = 0; i <= 4; i++) {
        const y = Math.round(padding.top + (graphHeight / 4) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(padding.left, y);
        ctx.lineTo(width - padding.right, y);
        ctx.stroke();
      }

      for (let i = 0; i <= maxMinutes; i += xStep) {
        const x = Math.round(padding.left + (graphWidth * (i / maxMinutes))) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, padding.top);
        ctx.lineTo(x, padding.top + graphHeight);
        ctx.stroke();
      }

      ctx.restore();
    }

    // Graduations : températures à gauche, minutes en bas
    ctx.save();
    ctx.fillStyle = textColor;
    ctx.font = font;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= 4; i++) {
      const value = minValue + ((maxValue - minValue) * (4 - i) / 4);
      const y = padding.top + (graphHeight / 4) * i;
      ctx.fillText(`${Math.round(value)}°`, padding.left - 5, y);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    for (let i = 0; i <= maxMinutes; i += xStep) {
      const x = padding.left + (graphWidth * (i / maxMinutes));
      ctx.fillText(`${maxMinutes - i}m`, x, padding.top + graphHeight + 4);
    }

    ctx.restore();

    const lineWidth = this.numberOption(display.graphLineWidth, 2, 0.5);
    const showFill = display.graphShowFill !== false;
    const showDots = display.graphShowDots === true;

    series.forEach((serie) => {
      const visibleValues = serie.values.filter(function (point) {
        return point.ts >= minTs;
      });

      if (!visibleValues.length) {
        return;
      }

      const tracePath = () => {
        ctx.beginPath();
        visibleValues.forEach((point, index) => {
          const x = xFromTs(point.ts);
          const y = yFromValue(point.value);
          if (index === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        });
      };

      ctx.save();

      // Remplissage uni et léger sous la courbe (pas de dégradé)
      if (showFill && visibleValues.length > 1) {
        tracePath();
        ctx.lineTo(xFromTs(visibleValues[visibleValues.length - 1].ts), padding.top + graphHeight);
        ctx.lineTo(xFromTs(visibleValues[0].ts), padding.top + graphHeight);
        ctx.closePath();
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = serie.color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = serie.color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      tracePath();
      ctx.stroke();

      if (showDots) {
        ctx.fillStyle = serie.color;
        visibleValues.forEach((point) => {
          ctx.beginPath();
          ctx.arc(xFromTs(point.ts), yFromValue(point.value), 2.5, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      ctx.restore();
    });
  },

  // Redessine le graphe après insertion DOM
  renderGraphLater: function () {
    const self = this;
    setTimeout(function () {
      const canvas = document.getElementById(`${self.instanceId}-graph`);
      if (canvas) {
        self.drawTemperatureGraph(canvas);
      }
    }, 60);
  },

  // Message simple (connexion, hors ligne, configuration incomplète)
  createMessage: function (wrapper, text) {
    wrapper.appendChild(this.createText("div", "bambu-message", text));
    return wrapper;
  },

  getDom: function () {
    const wrapper = document.createElement("div");
    wrapper.className = "mmm-bambulink";

    // Seulement les options écrites dans config.js (voir buildInlineStyles)
    (this.inlineStyles || []).forEach(function (style) {
      wrapper.style.setProperty(style[0], style[1]);
    });

    const display = this.config.display || {};
    const temperatureDisplayMode = this.getTemperatureDisplayMode();

    if (!this.config.ip || !this.config.accessCode || !this.config.serial ||
        this.connectionReason === "CONFIG_INCOMPLETE") {
      return this.createMessage(wrapper, this.translate("CONFIG_INCOMPLETE"));
    }

    // Le helper n'a trouvé aucune entrée de config.js correspondant à cet affichage.
    if (this.connectionReason === "CONFIG_NOT_FOUND") {
      return this.createMessage(wrapper, this.translate("CONFIG_NOT_FOUND"));
    }

    if (this.connectionState === "offline") {
      this.createMessage(wrapper, this.translate("OFFLINE"));
      if (this.lastMessageAt) {
        const last = new Date(this.lastMessageAt);
        const hh = String(last.getHours()).padStart(2, "0");
        const mm = String(last.getMinutes()).padStart(2, "0");
        wrapper.appendChild(this.createText("div", "bambu-offline-meta", this.translate("LAST_DATA", { time: `${hh}:${mm}` })));
      }
      return wrapper;
    }

    if (!this.loaded || !this.printerStatus) {
      return this.createMessage(wrapper, this.translate("CONNECTING"));
    }

    const s = this.printerStatus;
    if (this.isCompactView()) {
      return this.getCompactDom(wrapper, s);
    }

    const container = document.createElement("div");
    container.className = "bambu-container";

    // =========================
    // Synthèse
    // Titre : modèle (masqué si printerModel est vide)
    // Ligne 1 : État | Job | Restant
    // Ligne 2 : Couche | Vitesse | WiFi
    // Ligne 3 : Progression
    // =========================
    const summaryCard = document.createElement("div");
    summaryCard.className = "bambu-summary-card bambu-panel";

    if (this.config.printerModel) {
      summaryCard.appendChild(this.createText("div", "bambu-summary-title", this.config.printerModel));
    }

    // Vidéo pendant l'impression (option camera), sous le titre.
    const cameraBlock = this.createCameraBlock(s);
    if (cameraBlock) {
      summaryCard.appendChild(cameraBlock);
    }

    const layerValue = (s.layer_num !== undefined && s.total_layer_num !== undefined)
      ? `${s.layer_num}/${s.total_layer_num}`
      : "N/A";

    // Niveau de vitesse ("Standard") ; à défaut le pourcentage
    let speedValue = this.speedLevelLabel(s.speed_level);
    if (!speedValue) {
      speedValue = (this.toNumberOrNull(s.speed_mag) !== null) ? `${s.speed_mag} %` : "N/A";
    }

    const row1 = document.createElement("div");
    row1.className = "bambu-summary-grid bambu-summary-row-1";
    row1.appendChild(this.createSummaryCell(this.translate("LABEL_STATE"), this.stateLabel(s.state)));
    row1.appendChild(this.createSummaryCell(this.translate("LABEL_JOB"), s.subtask_name || "—"));
    row1.appendChild(this.createSummaryCell(this.translate("LABEL_REMAINING"), this.formatRemainingMinutes(s.remaining_time)));

    const row2 = document.createElement("div");
    row2.className = "bambu-summary-grid bambu-summary-row-2";
    row2.appendChild(this.createSummaryCell(this.translate("LABEL_LAYER"), layerValue));
    row2.appendChild(this.createSummaryCell(this.translate("LABEL_SPEED"), speedValue));
    row2.appendChild(this.createSummaryCell(this.translate("LABEL_WIFI"), s.wifi_signal || "N/A"));

    const row3 = this.createProgressBlock(s);

    summaryCard.appendChild(row1);
    summaryCard.appendChild(row2);
    summaryCard.appendChild(row3);
    container.appendChild(summaryCard);

    const hasChamber = this.toNumberOrNull(s.chamber_temp) !== null;
    const useHeads = this.useHeadsDisplay(s);

    // =========================
    // Températures : un seul mode à la fois
    // =========================
    // Plusieurs têtes : bloc « Têtes » à la place des blocs AMS, placé
    // au-dessus des tuiles Lit / Chambre.
    if (useHeads) {
      container.appendChild(this.createHeadsPanel(s));
    }

    if (temperatureDisplayMode === "tiles") {
      const temperatureSection = document.createElement("div");
      temperatureSection.className = "bambu-temperature-section bambu-panel";

      // Mode « Têtes » : pas de tuile Buse, chaque tête affiche sa température.
      if (!useHeads) {
        temperatureSection.appendChild(this.createTemperatureCard(this.translate("NOZZLE"), "nozzle", s.nozzle_temp, s.nozzle_target));
      }
      temperatureSection.appendChild(this.createTemperatureCard(this.translate("BED"), "bed", s.bed_temp, s.bed_target));
      if (hasChamber) {
        temperatureSection.appendChild(this.createTemperatureCard(this.translate("CHAMBER"), "chamber", s.chamber_temp, null));
      }

      container.appendChild(temperatureSection);
    }

    // AMS : un bloc par AMS connecté (AMS 1, AMS 2…, AMS HT)
    const amsUnits = (!useHeads && Array.isArray(s.ams_units)) ? s.ams_units : [];
    amsUnits.forEach((unit) => {
      const amsPanel = document.createElement("div");
      amsPanel.className = "bambu-ams-line bambu-panel";

      // Titre et mesures de l'AMS sur une seule ligne
      const amsHead = document.createElement("div");
      amsHead.className = "bambu-ams-head";
      // Un seul AMS : titre court "AMS".
      amsHead.appendChild(this.createText("div", "bambu-ams-title", (amsUnits.length > 1) ? unit.label : "AMS"));

      const meta = [];
      if (unit.humidity !== undefined && unit.humidity !== null && unit.humidity !== "") {
        meta.push(`${unit.humidity} %`);
      }
      if (unit.temp !== undefined && unit.temp !== null && unit.temp !== "") {
        meta.push(`${unit.temp} °C`);
      }
      if (meta.length > 0) {
        amsHead.appendChild(this.createText("div", "bambu-ams-meta", meta.join("  ·  ")));
      }
      amsPanel.appendChild(amsHead);

      if (Array.isArray(unit.slots) && unit.slots.length > 0) {
        const slotsGrid = document.createElement("div");
        slotsGrid.className = "bambu-ams-slots-grid";
        if (unit.slots.length === 1) {
          // AMS HT : un seul emplacement
          slotsGrid.classList.add("is-single");
        }
        unit.slots.forEach((slot) => {
          slotsGrid.appendChild(this.createAmsSlot(slot));
        });
        amsPanel.appendChild(slotsGrid);
      }

      container.appendChild(amsPanel);
    });

    // Graphe uniquement si le mode demandé est "graph"
    if (temperatureDisplayMode === "graph") {
      const graphPanel = document.createElement("div");
      graphPanel.className = "bambu-graph-panel bambu-panel";

      if (display.graphShowLegend !== false) {
        const legend = document.createElement("div");
        legend.className = "bambu-graph-legend";
        legend.appendChild(this.createLegendItem(this.translate("NOZZLE"), "nozzle"));
        legend.appendChild(this.createLegendItem(this.translate("BED"), "bed"));
        if (hasChamber) {
          legend.appendChild(this.createLegendItem(this.translate("CHAMBER"), "chamber"));
        }
        graphPanel.appendChild(legend);
      }

      const graphCanvas = document.createElement("canvas");
      graphCanvas.id = `${this.instanceId}-graph`;
      graphCanvas.className = "bambu-graph-canvas";

      graphPanel.appendChild(graphCanvas);
      container.appendChild(graphPanel);
    }

    wrapper.appendChild(container);

    if (temperatureDisplayMode === "graph") {
      this.renderGraphLater();
    }

    return wrapper;
  },

  isCompactView: function () {
    return String(this.config.view || "full").toLowerCase() === "compact";
  },

  isPrinting: function (status) {
    return Boolean(status) && PRINTING_STATES.indexOf(String(status.state || "").toUpperCase()) !== -1;
  },

  isFinished: function (status) {
    return Boolean(status) && FINISHED_STATES.indexOf(String(status.state || "").toUpperCase()) !== -1;
  },

  // Impression finie (ou en échec) avec une dernière image gardée par le helper.
  showLastFrame: function (status) {
    return this.config.camera === true && this.isFinished(status) && Boolean(this.cameraState && this.cameraState.hasLastFrame);
  },

  // Gros pourcentage et barre de progression
  createProgressBlock: function (s) {
    const progressRaw = this.toNumberOrNull(s.progress);
    const progressNumber = (progressRaw !== null) ? Math.max(0, Math.min(100, progressRaw)) : 0;
    const block = document.createElement("div");
    block.className = "bambu-summary-progress-block";
    block.appendChild(this.createText("div", "bambu-summary-progress-big", (progressRaw !== null) ? `${Math.round(progressNumber)} %` : "N/A"));
    const progressBar = document.createElement("div");
    progressBar.className = "bambu-progress-bar";
    const progressBarFill = document.createElement("div");
    progressBarFill.className = "bambu-progress-bar-fill";
    progressBarFill.style.width = `${progressNumber}%`;
    progressBar.appendChild(progressBarFill);
    block.appendChild(progressBar);
    return block;
  },

  // ---------------------------------------------------------------------------
  // Caméra
  // ---------------------------------------------------------------------------

  // Dit au helper si cet affichage montre la caméra (visible) ou non :
  // ffmpeg ne tourne que pour un affichage visible, pendant l'impression.
  sendCameraVisibility: function (visible) {
    if (this.config.camera !== true || this.cameraVisibleSent === visible) {
      return;
    }
    this.cameraVisibleSent = visible;
    this.sendSocketNotification("BAMBULINK_CAMERA", { identifier: this.identifier, visible: visible });
  },

  getCameraImage: function () {
    if (!this.cameraImg) {
      this.cameraImg = document.createElement("img");
      this.cameraImg.className = "bambu-camera-img";
      this.cameraImg.alt = "";
    }
    return this.cameraImg;
  },

  // Branche ou coupe le flux MJPEG de l'image. Une nouvelle « génération »
  // (ffmpeg relancé) force une nouvelle connexion. Impression finie : la
  // dernière image (JPEG fixe).
  syncCameraSource: function () {
    const img = this.cameraImg;
    if (!img) {
      return;
    }
    const state = this.cameraState;
    // cameraVisibleSent suit suspend() / resume() (this.hidden change plus tard).
    const wanted = this.config.camera === true && this.cameraVisibleSent === true && this.isPrinting(this.printerStatus) &&
      state && state.streaming && !state.reason;
    let src = wanted ? `${state.url}?g=${state.generation}` : null;
    if (!src && this.showLastFrame(this.printerStatus)) {
      src = `${state.url}/last.jpg?g=${state.generation}`;
    }
    if (src && img.getAttribute("src") !== src) {
      img.setAttribute("src", src);
    } else if (!src && img.hasAttribute("src")) {
      img.removeAttribute("src");
    }
  },

  // Bloc vidéo (option camera, seulement pendant l'impression), ou un
  // message court si la vidéo locale est impossible. null sinon.
  createCameraBlock: function (s) {
    if (this.config.camera !== true) {
      return null;
    }
    if (this.showLastFrame(s)) {
      const still = document.createElement("div");
      still.className = "bambu-camera is-last-frame";
      still.appendChild(this.getCameraImage());
      this.syncCameraSource();
      return still;
    }
    if (!this.isPrinting(s)) {
      return null;
    }
    const block = document.createElement("div");
    block.className = "bambu-camera";
    let message = null;
    if (s.camera_available !== true) {
      message = this.translate("CAMERA_UNAVAILABLE");
    } else if (this.cameraState && this.cameraState.reason === "FFMPEG_MISSING") {
      message = this.translate("CAMERA_FFMPEG_MISSING");
    }
    if (message) {
      block.classList.add("is-message");
      block.appendChild(this.createText("div", "bambu-camera-message", message));
      return block;
    }
    block.appendChild(this.getCameraImage());
    this.syncCameraSource();
    return block;
  },

  // Tuile de la tête utilisée : « T3 · PLA » à la couleur du filament, sans
  // température (plusieurs têtes) ; « Buse » avec sa température sur une
  // imprimante à une tête. Pendant un changement de tête (aucune tête
  // montée), la dernière tête utilisée reste affichée. null si aucune.
  createActiveHeadCard: function (s) {
    if (!this.useHeadsDisplay(s)) {
      const reading = this.getNozzleReading(s);
      return this.createTemperatureCard(this.translate("NOZZLE"), "nozzle", reading.temp, reading.target);
    }
    const heads = Array.isArray(s.heads) ? s.heads : [];
    let head = heads.find(function (h) { return h.active; }) || null;
    if (head) {
      this.lastActiveHead = head.number;
    } else if (this.lastActiveHead !== undefined) {
      head = heads.find((h) => h.number === this.lastActiveHead) || null;
    }
    if (!head) {
      return null;
    }
    const filament = head.filament || null;
    let label = this.translate("HEAD_LABEL", { number: head.number });
    if (filament && filament.type) {
      label += ` · ${filament.type}`;
    }
    const card = document.createElement("div");
    card.className = "bambu-temp-card is-nozzle is-head";
    const top = document.createElement("div");
    top.className = "bambu-temp-label bambu-label";
    const swatch = document.createElement("span");
    swatch.className = "bambu-swatch";
    top.appendChild(swatch);
    top.appendChild(document.createTextNode(label));
    card.appendChild(top);
    const color = filament ? this.normalizeTrayColor(filament.color) : null;
    if (color) {
      swatch.style.backgroundColor = color;
    }
    return card;
  },

  // Vue condensée : titre, vidéo (ou état hors impression), progression,
  // ligne AMS / Séchoir, puis tête utilisée, Lit et Chambre.
  getCompactDom: function (wrapper, s) {
    wrapper.classList.add("is-compact");
    if (this.config.camera === true) {
      wrapper.classList.add("is-camera");
    }
    const container = document.createElement("div");
    container.className = "bambu-container";

    const summaryCard = document.createElement("div");
    summaryCard.className = "bambu-summary-card bambu-panel";
    if (this.config.printerModel) {
      summaryCard.appendChild(this.createText("div", "bambu-summary-title", this.config.printerModel));
    }
    const cameraBlock = this.createCameraBlock(s);
    if (cameraBlock) {
      summaryCard.appendChild(cameraBlock);
    } else {
      // Hors impression (et sans dernière image) : l'état à la place de la vidéo.
      summaryCard.appendChild(this.createSummaryCell(this.translate("LABEL_STATE"), this.stateLabel(s.state)));
    }
    summaryCard.appendChild(this.createProgressBlock(s));
    container.appendChild(summaryCard);

    const useHeads = this.useHeadsDisplay(s);
    const climateLine = this.createClimateLine(s, useHeads);
    if (climateLine) {
      const climatePanel = document.createElement("div");
      climatePanel.className = "bambu-ams-line bambu-panel bambu-compact-climate";
      climatePanel.appendChild(climateLine);
      container.appendChild(climatePanel);
    }

    const temperatureSection = document.createElement("div");
    temperatureSection.className = "bambu-temperature-section bambu-panel";
    const headCard = this.createActiveHeadCard(s);
    if (headCard) {
      temperatureSection.appendChild(headCard);
    }
    temperatureSection.appendChild(this.createTemperatureCard(this.translate("BED"), "bed", s.bed_temp, s.bed_target));
    if (this.toNumberOrNull(s.chamber_temp) !== null) {
      temperatureSection.appendChild(this.createTemperatureCard(this.translate("CHAMBER"), "chamber", s.chamber_temp, null));
    }
    container.appendChild(temperatureSection);

    wrapper.appendChild(container);
    return wrapper;
  },

  // Empreinte de ce que le module affiche : nombres arrondis comme à l'écran
  // (températures au degré, progression au pour cent).
  computeRenderKey: function (status) {
    try {
      return JSON.stringify(status, function (key, value) {
        return (typeof value === "number") ? Math.round(value) : value;
      });
    } catch (e) {
      return null;
    }
  },

  // Le message concerne-t-il cette instance ?
  isForMe: function (payload) {
    if (!payload) {
      return false;
    }
    if (Array.isArray(payload.identifiers)) {
      return payload.identifiers.indexOf(this.identifier) !== -1;
    }
    return payload.identifier === this.identifier;
  },

  socketNotificationReceived: function (notification, payload) {
    // Le node_helper répond à toutes les instances : on ne garde que nos messages.
    if (!this.isForMe(payload)) {
      return;
    }

    if (notification === "BAMBULINK_STATUS") {
      const status = Object.assign({}, payload);
      delete status.identifiers;

      this.loaded = true;
      const wasOnline = (this.connectionState === "online");
      this.connectionState = "online";
      this.connectionReason = null;
      this.lastMessageAt = Date.now();
      this.printerStatus = status;

      // Historise les températures pour alimenter le graphe
      const pointAdded = this.addTemperatureSnapshot(status);

      // Les imprimantes envoient jusqu'à un message par seconde : on ne
      // redessine que si une valeur affichée change ou si le graphe gagne un
      // point, et jamais quand le module est masqué (économie pour le Pi).
      const key = this.computeRenderKey(status);
      const graphChanged = pointAdded && this.getTemperatureDisplayMode() === "graph";
      if (!wasOnline || key === null || key !== this.renderKey || graphChanged) {
        this.renderKey = key;
        if (this.hidden) {
          this.pendingRedraw = true;
        } else {
          // Pas d'animation : un fondu à chaque message ferait clignoter le module.
          this.updateDom();
        }
      }
    } else if (notification === "BAMBULINK_CAMERA_STATE") {
      const previous = this.cameraState;
      this.cameraState = {
        url: String(payload.url || ""),
        streaming: payload.streaming === true,
        hasLastFrame: payload.hasLastFrame === true,
        generation: Number(payload.generation) || 0,
        reason: payload.reason || null
      };
      this.syncCameraSource();
      // Redessin seulement si un message change (ffmpeg absent) ou si la
      // dernière image apparaît / disparaît.
      if (!previous || previous.reason !== this.cameraState.reason || previous.hasLastFrame !== this.cameraState.hasLastFrame) {
        if (this.hidden) {
          this.pendingRedraw = true;
        } else if (this.loaded) {
          this.updateDom();
        }
      }
    } else if (notification === "BAMBULINK_CONNECTION") {
      const state = payload.state || "connecting";
      const reason = payload.reason || null;
      if (payload.lastMessageAt) {
        this.lastMessageAt = payload.lastMessageAt;
      }
      if (state !== this.connectionState || reason !== this.connectionReason) {
        this.connectionState = state;
        this.connectionReason = reason;
        if (this.hidden) {
          this.pendingRedraw = true;
        } else {
          // Sans fondu : un updateDom animé pose son contenu après le fondu.
          // Si un statut arrive pendant ce temps, l'ancien contenu (« connexion
          // en cours… ») remplacerait le nouveau, et comme on ne redessine plus
          // à chaque message, il resterait affiché.
          this.updateDom();
        }
      }
    }
  }
});
})();
