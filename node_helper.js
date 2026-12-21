/* MagicMirror²
 * Module : MMM-Bambulink (node_helper : connexion MQTT aux imprimantes)
 */

"use strict";

const NodeHelper = require("node_helper");
const Log = require("logger");
const mqtt = require("mqtt");

// Intervalle minimal entre deux demandes d'état complet ("pushall").
// Les imprimantes (surtout les P1) ralentissent si on les sollicite trop souvent.
const MIN_PUSHALL_INTERVAL = 60 * 1000;
const DEFAULT_PUSHALL_INTERVAL = 5 * 60 * 1000;

// Valeurs spéciales de "tray_now" dans le rapport AMS.
const TRAY_EXTERNAL = 254; // bobine externe
const TRAY_NONE = 255;     // aucun filament chargé

// Nombre maximal d'identifiants d'affichage rattachés à une même imprimante.
// En usage normal il y en a un (l'identifiant est le même sur tous les écrans) :
// la limite empêche un client de gonfler la liste avec de faux identifiants.
const MAX_SUBSCRIBERS = 20;

// Codes envoyés au navigateur à la place du texte brut des erreurs : le détail
// (adresse, port, message système) reste dans les logs du Pi. Sinon, un appareil
// du réseau pourrait se servir des messages d'erreur pour sonder le réseau.
const REASONS = {
  CONFIG_NOT_FOUND: "CONFIG_NOT_FOUND",
  CONFIG_INCOMPLETE: "CONFIG_INCOMPLETE",
  AUTH_FAILED: "AUTH_FAILED",
  UNREACHABLE: "UNREACHABLE",
  CLOSED: "CLOSED",
  NO_DATA: "NO_DATA",
  ERROR: "ERROR"
};

module.exports = NodeHelper.create({
  // global.config et global.configRedacted (lus plus bas) existent dans le cœur
  // depuis la v2.37.0, et le socket n'y est filtré par ipWhitelist que depuis
  // cette version.
  requiresVersion: "2.37.0",

  start: function () {
    // Un seul node_helper est partagé par toutes les instances du module.
    // Une "session" = une imprimante déclarée dans config.js, indexée par la
    // position de son entrée dans config.modules. Tous les écrans qui
    // affichent cette imprimante partagent la même connexion MQTT.
    this.sessions = {};
    this.log("info", "helper démarré");
  },

  // Le logger du cœur ajoute déjà "[MMM-Bambulink]" : pas de nom de module ici.
  // Seuls les 4 derniers caractères du numéro de série sont écrits (secret).
  log: function (level, msg, session) {
    const write = (typeof Log[level] === "function") ? Log[level] : Log.log;
    if (session) {
      const serial = String(session.config.serial || "");
      write(`[imprimante …${serial.slice(-4)}] ${msg}`);
    } else {
      write(msg);
    }
  },

  stop: function () {
    const self = this;
    Object.keys(this.sessions).forEach(function (key) {
      self.closeSession(self.sessions[key]);
    });
    this.sessions = {};
  },

  socketNotificationReceived: function (notification, payload) {
    // Une exception non attrapée ici ferait tomber tout le serveur MagicMirror.
    try {
      const identifier = payload && payload.identifier;
      if (!this.isValidIdentifier(identifier)) {
        this.log("warn", `Notification ${notification} sans identifiant valide ignorée`);
        return;
      }

      if (notification === "BAMBULINK_CONFIG") {
        this.attach(identifier, payload.config);
        return;
      }

      const session = this.findSessionOf(identifier);
      if (!session) {
        return;
      }

      if (notification === "BAMBULINK_REQUEST_STATUS") {
        // L'imprimante envoie ses statuts en continu via MQTT ; on renvoie
        // simplement l'état de connexion courant (utile après un rechargement du front).
        this.sendConnectionState(session, [identifier]);
      } else if (notification === "BAMBULINK_SUSPEND") {
        // Module masqué : on garde la connexion (le graphe continue de se remplir)
        // mais on arrête de solliciter l'imprimante, si plus aucun affichage ne la montre.
        session.suspendedBy.add(identifier);
        this.updateSuspended(session);
      } else if (notification === "BAMBULINK_RESUME") {
        session.suspendedBy.delete(identifier);
        this.updateSuspended(session);
      }
    } catch (e) {
      this.log("error", "Erreur inattendue (" + notification + "): " + (e && e.stack ? e.stack : e));
    }
  },

  // ---------------------------------------------------------------------------
  // Configuration lue côté serveur
  // ---------------------------------------------------------------------------

  // Identifiant donné par le cœur : "module_<n>_MMM-Bambulink" (le nom peut
  // être précédé d'un sous-dossier).
  isValidIdentifier: function (identifier) {
    if (typeof identifier !== "string" || identifier.length > 200) {
      return false;
    }
    const match = /^module_\d+_(.+)$/.exec(identifier);
    return Boolean(match) && this.isOwnModule(match[1]);
  },

  isOwnModule: function (moduleName) {
    return typeof moduleName === "string" && moduleName.split("/").pop() === this.name;
  },

  // Forme comparable d'une config (même ordre de clés des deux côtés, puisque
  // les deux viennent du même config.js).
  canonical: function (value) {
    try {
      return JSON.stringify((value === undefined || value === null) ? {} : value);
    } catch (e) {
      return null;
    }
  },

  // Retrouve l'entrée de config.js qui correspond à la config envoyée par le
  // navigateur. Le navigateur envoie sa config telle qu'écrite dans config.js
  // (version masquée : "**SECRET_…**" à la place des secrets). Le cœur remet
  // les vrais secrets dans ce que reçoit le helper, sauf avec cors: "allowAll" :
  // on compare donc avec la config complète et avec la version masquée.
  // L'IP, le code et le numéro de série utilisés viennent toujours de
  // config.js côté serveur, jamais du navigateur : une config modifiée par un
  // appareil du réseau (autre IP, par exemple) ne correspond à aucune entrée.
  findPrinterEntry: function (rawConfig) {
    const full = (global.config && Array.isArray(global.config.modules)) ? global.config.modules : [];
    const redacted = (global.configRedacted && Array.isArray(global.configRedacted.modules)) ? global.configRedacted.modules : [];
    const wanted = this.canonical(rawConfig);
    if (wanted === null) {
      return null;
    }

    for (let i = 0; i < full.length; i++) {
      const entry = full[i];
      if (!entry || entry.disabled === true || !this.isOwnModule(entry.module)) {
        continue;
      }
      const masked = redacted[i] && this.isOwnModule(redacted[i].module) ? redacted[i].config : undefined;
      if (this.canonical(entry.config) === wanted || (masked !== undefined && this.canonical(masked) === wanted)) {
        return { key: `printer_${i}`, config: entry.config || {} };
      }
    }
    return null;
  },

  // ---------------------------------------------------------------------------
  // Sessions (une par imprimante déclarée dans config.js)
  // ---------------------------------------------------------------------------

  findSessionOf: function (identifier) {
    const keys = Object.keys(this.sessions);
    for (let i = 0; i < keys.length; i++) {
      if (this.sessions[keys[i]].subscribers.has(identifier)) {
        return this.sessions[keys[i]];
      }
    }
    return null;
  },

  // Rattache un affichage (identifiant) à l'imprimante qui correspond à sa config.
  attach: function (identifier, rawConfig) {
    const entry = this.findPrinterEntry(rawConfig);
    if (!entry) {
      this.log("warn", `Aucune entrée de config.js ne correspond à ${identifier} : connexion refusée. Après une modification de config.js, redémarre MagicMirror.`);
      this.sendRefusal(identifier, REASONS.CONFIG_NOT_FOUND);
      return;
    }

    const config = entry.config;
    if (!config.ip || !config.accessCode || !config.serial) {
      this.log("warn", "Configuration incomplète pour MQTT (ip / accessCode / serial)");
      this.sendRefusal(identifier, REASONS.CONFIG_INCOMPLETE);
      return;
    }

    // Un affichage ne suit qu'une imprimante à la fois.
    const previous = this.findSessionOf(identifier);
    if (previous && previous.key !== entry.key) {
      previous.subscribers.delete(identifier);
      previous.suspendedBy.delete(identifier);
      if (previous.subscribers.size === 0) {
        this.closeSession(previous);
        delete this.sessions[previous.key];
      } else {
        this.updateSuspended(previous);
      }
    }

    let session = this.sessions[entry.key];
    if (!session) {
      session = this.createSession(entry.key, config);
      this.sessions[entry.key] = session;
    }

    if (!session.subscribers.has(identifier)) {
      if (session.subscribers.size >= MAX_SUBSCRIBERS) {
        this.log("warn", "Trop d'affichages pour cette imprimante : demande ignorée", session);
        return;
      }
      session.subscribers.add(identifier);
    }
    // Un affichage qui (re)demande sa config est visible.
    session.suspendedBy.delete(identifier);

    if (!session.client) {
      this.connectMqtt(session);
    } else {
      // Écran ouvert ou rechargé : la connexion existe déjà, on ne la relance
      // pas (avant la v0.5.0, chaque écran redémarrait la connexion MQTT).
      this.updateSuspended(session);
      this.sendConnectionState(session, [identifier]);
      if (session.lastStatus) {
        this.sendStatus(session, [identifier]);
      }
    }
  },

  createSession: function (key, config) {
    return {
      key: key,
      config: config,
      subscribers: new Set(),
      // Affichages qui ont masqué le module (suspend) : l'imprimante n'est
      // plus sollicitée quand tous les affichages l'ont masquée.
      suspendedBy: new Set(),
      client: null,
      connectionState: "connecting",
      lastReason: null,
      lastMessageAt: null,
      watchdog: null,
      pushallTimer: null,
      suspended: false,
      // Dernière erreur MQTT écrite dans les logs : une imprimante éteinte
      // renvoie la même erreur à chaque tentative, on ne l'écrit qu'une fois.
      lastErrorLogged: null,
      // Copie cumulée du bloc "print" : les P1 / A1 n'envoient que les champs
      // modifiés, l'état complet n'arrive qu'en réponse à un "pushall".
      printCache: {},
      // Dernier statut envoyé, renvoyé tel quel à un écran qui s'ouvre.
      lastStatus: null
    };
  },

  closeSession: function (session) {
    this.stopWatchdog(session);
    this.stopPushallTimer(session);
    if (session.client) {
      try {
        session.client.end(true);
      } catch (e) {
        this.log("warn", "Erreur à la fermeture MQTT: " + e, session);
      }
      session.client = null;
    }
  },

  // Suspend ou relance les demandes "pushall" selon les affichages visibles.
  updateSuspended: function (session) {
    let allHidden = session.subscribers.size > 0;
    session.subscribers.forEach(function (id) {
      if (!session.suspendedBy.has(id)) {
        allHidden = false;
      }
    });

    if (allHidden && !session.suspended) {
      session.suspended = true;
      this.stopPushallTimer(session);
    } else if (!allHidden && session.suspended) {
      session.suspended = false;
      this.requestFullStatus(session);
      this.startPushallTimer(session);
    }
  },

  // ---------------------------------------------------------------------------
  // Envois au navigateur
  // ---------------------------------------------------------------------------

  // Le helper répond à toutes les instances : chaque message liste les
  // identifiants concernés, et chaque instance ne garde que les siens.
  sendRefusal: function (identifier, reason) {
    this.sendSocketNotification("BAMBULINK_CONNECTION", {
      identifiers: [identifier],
      state: "offline",
      reason: reason,
      lastMessageAt: null
    });
  },

  sendConnectionState: function (session, identifiers) {
    this.sendSocketNotification("BAMBULINK_CONNECTION", {
      identifiers: identifiers || Array.from(session.subscribers),
      state: session.connectionState,
      reason: session.lastReason,
      lastMessageAt: session.lastMessageAt
    });
  },

  sendStatus: function (session, identifiers) {
    const payload = Object.assign({}, session.lastStatus, {
      identifiers: identifiers || Array.from(session.subscribers)
    });
    this.sendSocketNotification("BAMBULINK_STATUS", payload);
  },

  // ---------------------------------------------------------------------------
  // État de connexion : "connecting" | "online" | "offline"
  // ---------------------------------------------------------------------------

  setConnectionState: function (session, state, reason) {
    const changed = (session.connectionState !== state);
    session.connectionState = state;
    session.lastReason = reason || null;
    if (changed) {
      this.log("info", `Etat connexion: ${state}${reason ? " (" + reason + ")" : ""}`, session);
    }
    this.sendConnectionState(session);
  },

  // Traduit une erreur MQTT ou réseau en code pour le navigateur.
  reasonFromError: function (err) {
    const code = err && err.code;
    const text = String((err && err.message) || err || "");
    if (code === 4 || code === 5 || code === 134 || code === 135 || /not authori[sz]ed|bad user ?name or password/i.test(text)) {
      return REASONS.AUTH_FAILED;
    }
    if (["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN"].indexOf(code) !== -1 ||
        /timeout|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/i.test(text)) {
      return REASONS.UNREACHABLE;
    }
    return REASONS.ERROR;
  },

  // Une imprimante éteinte ne ferme pas toujours proprement la connexion TCP :
  // si aucun message n'arrive pendant offlineTimeout, on la considère hors ligne.
  startWatchdog: function (session) {
    this.stopWatchdog(session);
    const self = this;
    const timeout = Number(session.config.offlineTimeout) || 60000;
    session.watchdog = setInterval(function () {
      try {
        if (session.connectionState === "online" && session.lastMessageAt &&
            Date.now() - session.lastMessageAt > timeout) {
          self.setConnectionState(session, "offline", REASONS.NO_DATA);
          // Force une reconnexion propre.
          self.connectMqtt(session, true);
        }
      } catch (e) {
        self.log("error", "Erreur watchdog: " + e, session);
      }
    }, 5000);
  },

  stopWatchdog: function (session) {
    if (session.watchdog) {
      clearInterval(session.watchdog);
      session.watchdog = null;
    }
  },

  // ---------------------------------------------------------------------------
  // Demande d'état complet ("pushall")
  // ---------------------------------------------------------------------------

  // Retourne l'intervalle en ms, ou 0 si désactivé.
  getPushallInterval: function (session) {
    const raw = session.config.pushallInterval;
    if (raw === undefined || raw === null || raw === "") {
      return DEFAULT_PUSHALL_INTERVAL;
    }
    const value = Number(raw);
    if (isNaN(value) || value <= 0) {
      return 0;
    }
    return Math.max(value, MIN_PUSHALL_INTERVAL);
  },

  startPushallTimer: function (session) {
    this.stopPushallTimer(session);
    const interval = this.getPushallInterval(session);
    if (!interval || session.suspended) {
      return;
    }
    const self = this;
    session.pushallTimer = setInterval(function () {
      self.requestFullStatus(session);
    }, interval);
  },

  stopPushallTimer: function (session) {
    if (session.pushallTimer) {
      clearInterval(session.pushallTimer);
      session.pushallTimer = null;
    }
  },

  requestFullStatus: function (session) {
    if (!session.client || !session.client.connected) return;
    try {
      const topic = `device/${session.config.serial}/request`;
      const payload = JSON.stringify({
        pushing: { sequence_id: String(Date.now()), command: "pushall" }
      });
      session.client.publish(topic, payload);
    } catch (e) {
      this.log("warn", "Erreur envoi pushall: " + e, session);
    }
  },

  // ---------------------------------------------------------------------------
  // Connexion MQTT
  // ---------------------------------------------------------------------------

  connectMqtt: function (session, keepState) {
    const config = session.config;

    if (session.client) {
      try {
        session.client.end(true);
      } catch (e) {
        this.log("warn", "Erreur à la fermeture MQTT: " + e, session);
      }
      session.client = null;
    }

    const host = config.ip;
    const port = Number(config.mqttPort) || 8883;
    const useTLS = (config.useTLS !== false);

    const url = useTLS
      ? `mqtts://${host}:${port}`
      : `mqtt://${host}:${port}`;

    const options = {
      username: "bblp",
      password: config.accessCode,
      // Les imprimantes Bambu utilisent un certificat signé par l'autorité
      // Bambu, que le module ne vérifie pas (choix documenté dans le README,
      // section "Security") : un appareil qui se fait passer pour l'imprimante
      // sur le réseau local pourrait recevoir le code d'accès.
      rejectUnauthorized: false,
      keepalive: 30,          // détecte plus vite une imprimante éteinte
      connectTimeout: 10000,  // échec de connexion après 10 s
      reconnectPeriod: 10000  // nouvelle tentative toutes les 10 s
    };

    this.log("info", `Connexion MQTT à ${url}`, session);
    if (!keepState) {
      this.setConnectionState(session, "connecting");
    }

    let client;
    try {
      client = mqtt.connect(url, options);
    } catch (e) {
      this.log("error", "Connexion impossible: " + (e && e.message ? e.message : e), session);
      this.setConnectionState(session, "offline", this.reasonFromError(e));
      return;
    }
    session.client = client;

    const self = this;
    // Ignore les événements d'un ancien client remplacé par une reconnexion
    // ou d'une session fermée.
    const isCurrent = function () {
      return session.client === client && self.sessions[session.key] === session;
    };
    this.startWatchdog(session);
    this.startPushallTimer(session);

    client.on("connect", function () {
      if (!isCurrent()) return;
      self.log("info", "Connecté au broker MQTT Bambu", session);
      session.lastMessageAt = Date.now();
      session.lastErrorLogged = null;

      const topic = `device/${config.serial}/report`;
      client.subscribe(topic, function (err) {
        if (!isCurrent()) return;
        if (err) {
          self.log("error", "Erreur abonnement topic: " + err, session);
        } else {
          // Le topic contient le numéro de série complet : ne pas l'écrire.
          self.log("info", "Abonné au topic des rapports", session);
          // Demande un état complet pour ne pas attendre le prochain rapport.
          self.requestFullStatus(session);
        }
      });
    });

    client.on("error", function (err) {
      if (!isCurrent()) return;
      const text = String(err);
      if (text !== session.lastErrorLogged) {
        session.lastErrorLogged = text;
        self.log("warn", "Erreur MQTT: " + text, session);
      }
      self.setConnectionState(session, "offline", self.reasonFromError(err));
    });

    client.on("close", function () {
      if (!isCurrent()) return;
      // Imprimante éteinte : chaque tentative échouée se termine par "close".
      // On n'écrit la fermeture que si la connexion était établie, et on garde
      // la raison d'une erreur déjà reçue (code refusé, injoignable…).
      if (session.connectionState === "online") {
        self.log("info", "Connexion MQTT fermée", session);
        self.setConnectionState(session, "offline", REASONS.CLOSED);
      } else {
        self.setConnectionState(session, "offline", session.lastReason || REASONS.CLOSED);
      }
    });

    client.on("offline", function () {
      if (!isCurrent()) return;
      self.setConnectionState(session, "offline", session.lastReason || REASONS.UNREACHABLE);
    });

    client.on("message", function (topic, message) {
      if (!isCurrent()) return;
      try {
        let json;
        try {
          json = JSON.parse(message.toString());
        } catch (e) {
          self.log("warn", "JSON invalide reçu: " + e, session);
          return;
        }

        session.lastMessageAt = Date.now();
        if (session.connectionState !== "online") {
          self.setConnectionState(session, "online");
        }

        // Certains messages (réponses aux commandes, info…) ne contiennent pas de bloc "print".
        if (!json || !json.print) {
          return;
        }

        // Rapports incrémentaux : on fusionne le message dans l'état connu
        // pour ne pas perdre les champs absents (AMS, couche, températures…).
        self.mergeDeep(session.printCache, json.print);
        session.lastStatus = self.extractStatus({ print: session.printCache });
        self.sendStatus(session);
      } catch (e) {
        self.log("error", "Erreur traitement message: " + (e && e.stack ? e.stack : e), session);
      }
    });
  },

  // ---------------------------------------------------------------------------
  // Fusion des rapports incrémentaux
  // ---------------------------------------------------------------------------

  isPlainObject: function (value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  },

  // Fusionne récursivement "source" dans "target" (modifié en place).
  // Les objets sont fusionnés clé par clé ; les tableaux d'objets portant un
  // "id" (ams.ams, tray…) sont fusionnés élément par élément selon cet id ;
  // les autres valeurs (y compris les autres tableaux) remplacent l'ancienne.
  mergeDeep: function (target, source) {
    if (!this.isPlainObject(target) || !this.isPlainObject(source)) {
      return source;
    }
    const self = this;
    Object.keys(source).forEach(function (key) {
      // Protection contre la pollution de prototype.
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        return;
      }
      const incoming = source[key];
      const current = target[key];
      if (Array.isArray(incoming)) {
        target[key] = self.mergeArrayById(current, incoming);
      } else if (self.isPlainObject(incoming) && self.isPlainObject(current)) {
        self.mergeDeep(current, incoming);
      } else {
        target[key] = incoming;
      }
    });
    return target;
  },

  // Fusionne deux tableaux d'objets selon leur clé : "addr_id" s'il existe,
  // sinon "id". Les têtes de la H3C (device.nozzle.info) changent d'id
  // quand elles sont montées (la tête montée prend l'id 0) : seule leur
  // position addr_id est stable. Sans cela, l'ancienne entrée restait en
  // cache et une tête apparaissait deux fois.
  // Si le nouveau tableau ne contient pas que des objets avec une clé
  // (ou s'il est vide), il remplace simplement l'ancien.
  mergeArrayById: function (current, incoming) {
    const self = this;
    const keyOf = function (item) {
      if (!self.isPlainObject(item)) {
        return null;
      }
      if (self.isFilled(item.addr_id)) {
        return "addr:" + String(item.addr_id);
      }
      return self.isFilled(item.id) ? "id:" + String(item.id) : null;
    };
    const hasId = function (item) {
      return keyOf(item) !== null;
    };
    if (!Array.isArray(current) || incoming.length === 0 || !incoming.every(hasId)) {
      return incoming;
    }

    const result = current.slice();
    incoming.forEach(function (item) {
      const index = result.findIndex(function (old) {
        return keyOf(old) === keyOf(item);
      });
      // Un élément réduit à son id (ex. emplacement AMS vidé) remplace l'ancien
      // au lieu d'en conserver les anciennes valeurs (type, couleur…).
      const onlyId = Object.keys(item).length === 1;
      if (index === -1) {
        result.push(item);
      } else if (onlyId || !self.isPlainObject(result[index])) {
        result[index] = item;
      } else {
        self.mergeDeep(result[index], item);
      }
    });
    return result;
  },

  // ---------------------------------------------------------------------------
  // Traduction du JSON Bambu
  // ---------------------------------------------------------------------------

  isFilled: function (value) {
    return value !== undefined && value !== null && value !== "";
  },

  // Nom d'un AMS : "AMS 1", "AMS 2"… ou "AMS HT 1" pour les AMS HT (id >= 128).
  amsLabel: function (amsId) {
    return (amsId >= 128) ? `AMS HT ${amsId - 127}` : `AMS ${amsId + 1}`;
  },

  // Nom d'un emplacement, comme dans Bambu Studio : A1…A4, B1…B4, HT1…
  slotLabel: function (amsId, trayId) {
    if (amsId >= 128) {
      return `HT${amsId - 127}`;
    }
    const letter = String.fromCharCode(65 + (amsId % 26));
    return `${letter}${trayId + 1}`;
  },

  // Numéro global d'un emplacement tel qu'utilisé par "tray_now" :
  // AMS standard => n° AMS × 4 + n° emplacement ; AMS HT => son propre id.
  globalTrayIndex: function (amsId, trayId) {
    return (amsId >= 128) ? amsId : amsId * 4 + trayId;
  },

  // Liste de tous les AMS avec leurs emplacements.
  extractAmsUnits: function (amsBlock) {
    const self = this;
    if (!amsBlock || !Array.isArray(amsBlock.ams)) {
      return { units: [], trayNow: null };
    }

    let trayNow = null;
    if (this.isFilled(amsBlock.tray_now)) {
      const n = Number(amsBlock.tray_now);
      if (!isNaN(n) && n !== TRAY_NONE && n !== TRAY_EXTERNAL) {
        trayNow = n;
      }
    }

    const isObject = function (v) { return v !== null && typeof v === "object"; };

    const units = amsBlock.ams.filter(isObject).map(function (ams, index) {
      const amsId = self.isFilled(ams.id) && !isNaN(Number(ams.id)) ? Number(ams.id) : index;
      const trays = Array.isArray(ams.tray) ? ams.tray.filter(isObject) : [];

      const slots = trays.map(function (tray, trayIndex) {
        const trayId = self.isFilled(tray.id) && !isNaN(Number(tray.id)) ? Number(tray.id) : trayIndex;
        const globalId = self.globalTrayIndex(amsId, trayId);
        return {
          id: trayId,
          global_id: globalId,
          label: self.slotLabel(amsId, trayId),
          // null = emplacement vide (le texte affiché est traduit côté navigateur)
          tray_type: self.isFilled(tray.tray_type) ? tray.tray_type : null,
          tray_color: self.isFilled(tray.tray_color) ? tray.tray_color : null,
          // Reste de filament en % (-1 ou absent = inconnu)
          remain: self.percentOrNull(tray.remain),
          active: (trayNow !== null && globalId === trayNow)
        };
      });

      return {
        id: amsId,
        label: self.amsLabel(amsId),
        humidity: self.isFilled(ams.humidity_raw) ? ams.humidity_raw : self.joinZoneValues(ams.zone_info, "humidity_raw"),
        temp: self.isFilled(ams.temp) ? ams.temp : self.joinZoneValues(ams.zone_info, "temp"),
        zones: self.extractZones(ams.zone_info),
        slots: slots
      };
    });

    return { units: units, trayNow: trayNow };
  },

  // Pourcentage entre 0 et 100, sinon null.
  percentOrNull: function (value) {
    if (!this.isFilled(value)) {
      return null;
    }
    const n = Number(value);
    return (isFinite(n) && n >= 0 && n <= 100) ? n : null;
  },

  // AMS à zones (H3C) : humidité et température par zone, sans valeur
  // globale. On les joint ("38 / 35") ; undefined s'il n'y en a pas.
  joinZoneValues: function (zones, key) {
    if (!Array.isArray(zones)) {
      return undefined;
    }
    const self = this;
    const values = zones.filter(function (zone) {
      return zone && self.isFilled(zone[key]);
    }).map(function (zone) {
      return String(zone[key]);
    });
    return values.length > 0 ? values.join(" / ") : undefined;
  },

  // Zones d'un AMS à zones (H3C) : zone normale et zone séchoir.
  // - zone_dry_info "1" = zone séchoir ; zone_slots = n° d'emplacements (0…).
  // - Séchage en cours : dry_setting.dry_temperature > 0 (sinon -1) ;
  //   dry_time = minutes restantes, dry_filament = filament choisi.
  extractZones: function (zones) {
    const self = this;
    if (!Array.isArray(zones)) {
      return [];
    }
    return zones.filter(function (z) { return self.isPlainObject(z); }).map(function (z, index) {
      const setting = self.isPlainObject(z.dry_setting) ? z.dry_setting : {};
      const dryTemp = Number(setting.dry_temperature);
      const remaining = Number(z.dry_time);
      return {
        id: (self.isFilled(z.zone_id) && isFinite(Number(z.zone_id))) ? Number(z.zone_id) : index,
        dryer: String(z.zone_dry_info) === "1",
        slots: Array.isArray(z.zone_slots) ? z.zone_slots.map(Number).filter(isFinite) : [],
        humidity: self.isFilled(z.humidity_raw) ? String(z.humidity_raw) : undefined,
        temp: self.isFilled(z.temp) ? String(z.temp) : undefined,
        drying: (isFinite(dryTemp) && dryTemp > 0) ? {
          temperature: dryTemp,
          filament: self.isFilled(setting.dry_filament) ? String(setting.dry_filament) : null,
          remaining: (isFinite(remaining) && remaining >= 0) ? remaining : null
        } : null
      };
    });
  },

  // ---------------------------------------------------------------------------
  // Têtes d'impression (imprimantes à plusieurs têtes : H3C, H2D…)
  // ---------------------------------------------------------------------------

  // Température d'une tête dans device.nozzle.info / device.extruder.info :
  // au-delà de 65535, les 16 bits bas donnent la température actuelle et les
  // 16 bits hauts la consigne ; sinon la valeur est la température actuelle.
  decodeHeadTemp: function (value) {
    const n = Number(value);
    if (!this.isFilled(value) || !isFinite(n) || n < 0) {
      return { temp: null, target: null };
    }
    if (n > 0xFFFF) {
      return { temp: n & 0xFFFF, target: Math.floor(n / 0x10000) & 0xFFFF };
    }
    return { temp: n, target: null };
  },

  // Couleur Bambu "RRGGBBAA" sans couleur réelle ("00000000") => null.
  headColor: function (color) {
    if (!this.isFilled(color) || /^0+$/.test(String(color))) {
      return null;
    }
    return String(color);
  },

  // Liste des têtes avec leur température et leur filament.
  // - Position : addr_id (0 = tête 1). La tête montée porte l'id de
  //   l'extrudeur ; les têtes rangées (H3C) portent les id 16 et plus.
  // - Extrudeur courant : bits 4 à 7 de device.extruder.state.
  // - Filament : "snow" = n° AMS × 256 + n° d'emplacement ; si l'emplacement
  //   est introuvable, on garde la couleur écrite sur la tête (color_m).
  // - dryer_zone : zone séchoir de l'AMS qui contient l'emplacement de la tête.
  extractHeads: function (p, amsUnits) {
    const self = this;
    const device = (p && this.isPlainObject(p.device)) ? p.device : {};
    const nozzle = this.isPlainObject(device.nozzle) ? device.nozzle : {};
    const info = Array.isArray(nozzle.info) ? nozzle.info.filter(function (n) { return self.isPlainObject(n); }) : [];
    if (info.length === 0) {
      return { heads: [], active: null };
    }

    const extruder = this.isPlainObject(device.extruder) ? device.extruder : {};
    const state = Number(extruder.state);
    const currentId = isFinite(state) ? (Math.floor(state / 16) & 0xF) : 0;

    // Emplacement AMS d'une tête : par "snow" ; sinon (tête sans bobine), un
    // seul AMS avec autant d'emplacements que de têtes (H3C) => emplacement
    // n° de la tête.
    const findTray = function (snow, position) {
      const n = Number(snow);
      if (self.isFilled(snow) && isFinite(n) && n >= 0 && n <= 0xFFFF) {
        const amsId = Math.floor(n / 256);
        const trayId = n % 256;
        const unit = amsUnits.find(function (u) { return u.id === amsId; });
        const slot = unit ? unit.slots.find(function (s) { return s.id === trayId; }) : null;
        if (slot) {
          return { unit: unit, slot: slot, trayId: trayId };
        }
      }
      if (amsUnits.length === 1 && amsUnits[0].slots.length === info.length) {
        return { unit: amsUnits[0], slot: null, trayId: position };
      }
      return null;
    };

    // Zone séchoir (id) qui contient l'emplacement de la tête, sinon null.
    const dryerZone = function (tray) {
      if (!tray || !Array.isArray(tray.unit.zones)) {
        return null;
      }
      const zone = tray.unit.zones.find(function (z) { return z.dryer && z.slots.indexOf(tray.trayId) !== -1; });
      return zone ? zone.id : null;
    };

    const heads = info.map(function (head, index) {
      const position = (self.isFilled(head.addr_id) && isFinite(Number(head.addr_id))) ? Number(head.addr_id) : index;
      const temps = self.decodeHeadTemp(head.temp);
      const tray = findTray(head.snow, position);
      const slot = tray ? tray.slot : null;
      let filament = null;
      if (slot && slot.tray_type) {
        filament = { type: slot.tray_type, color: slot.tray_color, remain: slot.remain };
      } else if (self.headColor(head.color_m)) {
        // Filament connu par la tête seulement : couleur sans type.
        filament = { type: null, color: self.headColor(head.color_m), remain: null };
      }
      return {
        number: position + 1,
        mounted: Number(head.id) === currentId,
        temp: temps.temp,
        target: temps.target,
        filament: filament,
        // id de la zone séchoir de l'AMS (H3C), null hors séchoir
        dryer_zone: dryerZone(tray)
      };
    }).sort(function (a, b) { return a.number - b.number; });

    let active = heads.find(function (h) { return h.mounted; }) || null;
    // Consigne de la tête montée : device.extruder.info la donne aussi.
    if (active && active.target === null && Array.isArray(extruder.info)) {
      const ext = extruder.info.find(function (e) { return self.isPlainObject(e) && Number(e.id) === currentId; });
      if (ext) {
        const temps = self.decodeHeadTemp(ext.temp);
        if (temps.target !== null) {
          active.target = temps.target;
        }
      }
    }
    heads.forEach(function (h) {
      h.active = (h === active);
      delete h.mounted;
    });

    return { heads: heads, active: active ? { number: active.number, temp: active.temp, target: active.target } : null };
  },

  // Mappe le JSON Bambu vers un objet simple pour le front.
  extractStatus: function (data) {
    const p = data.print || {};

    const status = {
      // État / job
      state: p.gcode_state,
      job_state: p.job && p.job.job_state,
      subtask_name: p.subtask_name,
      job_id: p.job_id,

      // Progression
      progress: (p.percent !== undefined) ? p.percent : p.mc_percent,
      layer_num: p.layer_num,
      total_layer_num: p.total_layer_num,

      // Temps restant (en minutes, conversion en j/h/min côté front)
      remaining_time: (p.remain_time !== undefined)
        ? p.remain_time
        : p.mc_remaining_time,

      // Températures buse / lit
      nozzle_temp: p.nozzle_temper,
      nozzle_target: p.nozzle_target_temper,
      bed_temp: p.bed_temper,
      bed_target: p.bed_target_temper,

      // Vitesse
      speed_level: p.spd_lvl,
      speed_mag: p.spd_mag,

      // AMS : tous les AMS connectés, chacun avec ses emplacements
      ams_units: [],
      ams_tray_now: undefined,
      ams_tray_type: undefined,
      ams_tray_color: undefined,

      // Têtes d'impression (une seule sur la H2S, 9 sur la H3C) et tête montée
      heads: [],
      active_head: null,

      // Température chambre
      chamber_temp: undefined,

      // Réseau
      wifi_signal: p.wifi_signal
    };

    if (p.ams) {
      const ams = this.extractAmsUnits(p.ams);
      status.ams_units = ams.units;

      if (ams.trayNow !== null) {
        status.ams_tray_now = ams.trayNow;
        ams.units.forEach(function (unit) {
          unit.slots.forEach(function (slot) {
            if (slot.active) {
              status.ams_tray_type = slot.tray_type;
              status.ams_tray_color = slot.tray_color;
            }
          });
        });
      }
    }

    const heads = this.extractHeads(p, status.ams_units);
    status.heads = heads.heads;
    status.active_head = heads.active;

    // Température chambre : info.temp ou device.ctc.info.temp suivant le firmware
    if (p.info && typeof p.info.temp !== "undefined") {
      status.chamber_temp = p.info.temp;
    } else if (p.device && p.device.ctc && p.device.ctc.info && typeof p.device.ctc.info.temp !== "undefined") {
      status.chamber_temp = p.device.ctc.info.temp;
    }

    if (!status.state && typeof p.state !== "undefined") {
      status.state = p.state;
    }

    if (!status.state) {
      status.state = "Unknown";
    }

    return status;
  }
});
