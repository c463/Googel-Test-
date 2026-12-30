(function () {
  'use strict';
  if (window.__ALPENFLUG_EMBEDDED_SERVER__) return;
  window.__ALPENFLUG_EMBEDDED_SERVER__ = true;

  var CHANNEL_NAME = 'alpenflug-standalone-server-v1';
  var STARTING_MONEY_EUR = 5000;
  var DEFAULT_LANDING_FEE_EUR = 250;
  var ECONOMY_GOAL_EUR = 50000;
  var MANAGER_FINE_SHARE = 0.35;
  var SABOTAGE_COOLDOWN_MS = 5500;
  var ECONOMY_TICK_SEC = 4;

  var PILOT_COLORS = [
    '#38bdf8',
    '#f59e0b',
    '#fb7185',
    '#34d399',
    '#a78bfa',
    '#f97316',
    '#22d3ee',
  ];

  var AD_SLOT_META = {
    terminal: { label: 'Terminal-Banner', fairRatePerMin: 650, fairFeePerLanding: 120, demandWeight: 1.0, color: '#38bdf8' },
    runway: { label: 'Pisten-Tafel', fairRatePerMin: 950, fairFeePerLanding: 180, demandWeight: 1.25, color: '#f59e0b' },
    radio: { label: 'Funk-Werbespot', fairRatePerMin: 480, fairFeePerLanding: 90, demandWeight: 0.9, color: '#34d399' },
    sky: { label: 'Alpen-Kampagne', fairRatePerMin: 1350, fairFeePerLanding: 260, demandWeight: 1.45, color: '#a78bfa' },
  };

  var DEFAULT_AD_TARIFFS = [
    { id: 'tariff-alpen', name: 'Nordketten-Banner', sponsor: 'TIROL ALPIN', slot: 'terminal', ratePerMin: 620, feePerLanding: 100, active: true, color: '#38bdf8' },
    { id: 'tariff-piste', name: 'Piste 08 Premium', sponsor: 'ALPINA AIR', slot: 'runway', ratePerMin: 920, feePerLanding: 160, active: true, color: '#f59e0b' },
    { id: 'tariff-funk', name: 'Anflug-Ansage', sponsor: 'INNSBRUCK CITY', slot: 'radio', ratePerMin: 450, feePerLanding: 80, active: false, color: '#34d399' },
  ];

  var SABOTAGE_DURATIONS = {
    emp: 10,
    crosswind: 8,
    engine_cut: 6,
    chaff_smoke: 9,
    fire: 45,
    hydraulics: 25,
    pitot_icing: 25,
    electrical: 25,
    rudder_jam: 25,
    gear_jam: 25,
  };

  function clampNum(val, fallback, min, max) {
    var n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  }

  function sanitizeAircraft(val) {
    if (val === 'extra330' || val === 'alpenjet' || val === 'beaver' || val === 'airliner' || val === 'helicopter') {
      return val;
    }
    return 'cessna172';
  }

  function sanitizeRole(val) {
    if (val === 'manager' || val === 'both') return val;
    return 'pilot';
  }

  function computeDemandFactor(ratePerMin, feePerLanding, slot) {
    var meta = AD_SLOT_META[slot] || AD_SLOT_META.terminal;
    var priceRatio = Math.max(0.1, ratePerMin / meta.fairRatePerMin);
    var feeRatio = Math.max(0, feePerLanding / Math.max(1, meta.fairFeePerLanding));
    var combined = priceRatio * 0.78 + feeRatio * 0.22;
    if (combined <= 0.85) return 1.25;
    if (combined <= 1.1) return 1.25 - ((combined - 0.85) / 0.25) * 0.25;
    return Math.max(0.15, 1.0 - (combined - 1.1) * 0.42);
  }

  function computeAdIncomePerTick(tariffs, dtSec, activeFlightCount) {
    if (dtSec <= 0) return 0;
    var totalPerMin = 0;
    for (var i = 0; i < tariffs.length; i++) {
      var t = tariffs[i];
      if (!t.active) continue;
      var meta = AD_SLOT_META[t.slot] || AD_SLOT_META.terminal;
      var demand = computeDemandFactor(t.ratePerMin, t.feePerLanding, t.slot);
      var boost = 1 + Math.min(8, Math.max(0, activeFlightCount)) * 0.18;
      totalPerMin += Math.round(t.ratePerMin * demand * meta.demandWeight * boost);
    }
    return Math.round((totalPerMin * dtSec) / 60);
  }

  function computeManagerLandingFeeIncome(tariffs, baseLandingFee) {
    var adFees = 0;
    for (var i = 0; i < tariffs.length; i++) {
      var t = tariffs[i];
      if (t.active) {
        adFees += t.feePerLanding * computeDemandFactor(t.ratePerMin, t.feePerLanding, t.slot);
      }
    }
    return Math.max(0, Math.round(baseLandingFee + adFees));
  }

  function computeLandingPayout(grade, onRunway, role, landingFee) {
    var gross = grade === 'Perfekt' ? 3200 : grade === 'Sanft' ? 2000 : grade === 'Hart' ? 900 : -1200;
    if (grade !== 'Bruchlandung' && onRunway) gross += 600;
    var feePaid = grade !== 'Bruchlandung' && role === 'pilot' ? Math.max(0, Math.round(landingFee)) : 0;
    return { gross: gross, feePaid: feePaid, net: gross - feePaid };
  }

  function sanitizeTariff(raw, fallbackId) {
    var slot = raw.slot === 'runway' || raw.slot === 'radio' || raw.slot === 'sky' ? raw.slot : 'terminal';
    var meta = AD_SLOT_META[slot];
    return {
      id: String(raw.id || fallbackId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || fallbackId,
      name: String(raw.name || meta.label).trim().slice(0, 28) || meta.label,
      sponsor: String(raw.sponsor || 'LOWI PARTNER').trim().slice(0, 22).toUpperCase() || 'LOWI',
      slot: slot,
      ratePerMin: Math.max(50, Math.min(5000, Math.round(Number(raw.ratePerMin) || meta.fairRatePerMin))),
      feePerLanding: Math.max(0, Math.min(1500, Math.round(Number(raw.feePerLanding) || 0))),
      active: Boolean(raw.active),
      color: meta.color,
      ownerId: raw.ownerId ? String(raw.ownerId) : undefined,
      ownerCallsign: raw.ownerCallsign ? String(raw.ownerCallsign).slice(0, 18) : undefined,
    };
  }

  function computeStandings(playersList, tariffs) {
    var entries = playersList.map(function (p) {
      return {
        id: p.id,
        callsign: p.callsign,
        role: p.role,
        money: Math.round(p.money),
        color: p.color,
        activeTariffCount: tariffs.filter(function (t) {
          return t.active && (!t.ownerId || t.ownerId === p.id);
        }).length,
      };
    });
    entries.sort(function (a, b) {
      return b.money - a.money;
    });
    var winnerId = entries.length > 0 && entries[0].money > 0 ? entries[0].id : null;
    for (var i = 0; i < entries.length; i++) {
      entries[i].isWinner = i === 0 && entries[i].money > 0;
    }
    return { standings: entries, winnerId: winnerId };
  }

  function createEmbeddedWebSocket(url) {
    var selfId = 'local-' + Math.random().toString(36).slice(2, 8) + '-' + Date.now().toString(36);
    var color = PILOT_COLORS[Math.floor(Math.random() * PILOT_COLORS.length)];
    var currentRoom = 'ALPEN-1';
    var msgSeq = 1;
    var lastSabotageAt = 0;
    var lastLandingAt = 0;
    var readyState = 0; // CONNECTING
    var players = new Map();
    var tariffs = DEFAULT_AD_TARIFFS.map(function (t) {
      return Object.assign({}, t);
    });
    var landingFee = DEFAULT_LANDING_FEE_EUR;
    var clearances = [];
    var bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;

    var sock = {
      url: url,
      CONNECTING: 0,
      OPEN: 1,
      CLOSING: 2,
      CLOSED: 3,
      readyState: 0,
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: handleClientSend,
      close: handleClientClose,
    };

    function emitToClient(payload) {
      if (readyState !== 1) return;
      try {
        sock.onmessage && sock.onmessage({ data: JSON.stringify(payload) });
      } catch (_err) {
        // ignore handler error
      }
    }

    function broadcastPeer(msg) {
      if (!bc) return;
      try {
        bc.postMessage(Object.assign({ senderId: selfId, room: currentRoom }, msg));
      } catch (_err) {
        // ignore clone error
      }
    }

    function emitEconomy() {
      var list = Array.from(players.values());
      var st = computeStandings(list, tariffs);
      emitToClient({
        type: 'economy:sync',
        tariffs: tariffs,
        landingFee: landingFee,
        standings: st.standings,
        winnerId: st.winnerId,
        goalEuro: ECONOMY_GOAL_EUR,
      });
    }

    function removePlayerClearances(playerId) {
      var next = clearances.filter(function (r) {
        return r.playerId !== playerId;
      });
      if (next.length !== clearances.length) {
        clearances = next;
        emitToClient({ type: 'clearance:queue', requests: clearances });
      }
    }

    function onPeerMessage(evt) {
      var data = evt.data;
      if (!data || data.senderId === selfId) return;
      if (data.room !== currentRoom) return;

      if (data.kind === 'join' && data.player) {
        players.set(data.player.id, data.player);
        emitToClient({ type: 'player:joined', player: data.player });
        emitEconomy();
        var me = players.get(selfId);
        if (me) {
          broadcastPeer({
            kind: 'presence',
            player: me,
            tariffs: tariffs,
            landingFee: landingFee,
          });
        }
        return;
      }

      if (data.kind === 'presence' && data.player) {
        players.set(data.player.id, data.player);
        emitToClient({ type: 'player:joined', player: data.player });
        if (Array.isArray(data.tariffs)) tariffs = data.tariffs;
        if (Number.isFinite(data.landingFee)) landingFee = data.landingFee;
        emitEconomy();
        return;
      }

      if (data.kind === 'state' && data.player) {
        players.set(data.player.id, data.player);
        emitToClient({ type: 'player:state', player: data.player });
        return;
      }

      if (data.kind === 'leave' && data.playerId) {
        removePlayerClearances(data.playerId);
        if (players.delete(data.playerId)) {
          emitToClient({ type: 'player:left', id: data.playerId });
          emitEconomy();
        }
        return;
      }

      if (data.kind === 'forward' && data.payload) {
        if (data.payload.type === 'economy:sync') {
          if (Array.isArray(data.payload.tariffs)) tariffs = data.payload.tariffs;
          if (Number.isFinite(data.payload.landingFee)) landingFee = data.payload.landingFee;
        }
        if (data.payload.type === 'clearance:queue' && Array.isArray(data.payload.requests)) {
          clearances = data.payload.requests;
        }
        if (data.payload.type === 'clearance:status' && data.targetId !== selfId) {
          return;
        }
        if (data.payload.type === 'money:delta' && data.payload.playerId === selfId) {
          var selfP = players.get(selfId);
          if (selfP) {
            selfP.money = Math.max(0, Math.min(9999999, selfP.money + Number(data.payload.delta || 0)));
            emitEconomy();
          }
          return;
        }
        emitToClient(data.payload);
      }
    }

    if (bc) {
      bc.onmessage = onPeerMessage;
    }

    // Periodic ad revenue & stale peer reaper
    var tickTimer = window.setInterval(function () {
      if (readyState !== 1) return;
      var now = Date.now();
      var changed = false;

      players.forEach(function (p, pid) {
        if (pid !== selfId && now - (p.updatedAt || 0) > 12000) {
          players.delete(pid);
          removePlayerClearances(pid);
          emitToClient({ type: 'player:left', id: pid });
          changed = true;
        }
      });

      var me = players.get(selfId);
      if (me) {
        me.updatedAt = now;
        if (me.role === 'manager' || me.role === 'both') {
          var list = Array.from(players.values());
          var activeTraffic = 5 + list.filter(function (p) { return p.role !== 'manager'; }).length;
          var applicable = tariffs.filter(function (t) { return t.active && (!t.ownerId || t.ownerId === selfId); });
          var earned = computeAdIncomePerTick(applicable, ECONOMY_TICK_SEC, activeTraffic);
          if (earned > 0) {
            me.money = Math.min(9999999, me.money + earned);
            changed = true;
            broadcastPeer({ kind: 'state', player: me });
          }
        }
      }

      if (changed) emitEconomy();
    }, ECONOMY_TICK_SEC * 1000);

    function onUnload() {
      if (readyState === 1) {
        broadcastPeer({ kind: 'leave', playerId: selfId });
      }
    }
    window.addEventListener('beforeunload', onUnload);

    function handleClientSend(raw) {
      if (readyState !== 1) return;
      var msg;
      try {
        msg = JSON.parse(String(raw));
      } catch (_err) {
        return;
      }

      if (msg.type === 'join') {
        var prevRoom = currentRoom;
        var newRoom = String(msg.room || 'ALPEN-1').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16) || 'ALPEN-1';
        var prevSelf = players.get(selfId);
        if (prevRoom !== newRoom && prevSelf) {
          removePlayerClearances(selfId);
          broadcastPeer({ kind: 'leave', playerId: selfId });
          players.clear();
          tariffs = DEFAULT_AD_TARIFFS.map(function (t) { return Object.assign({}, t); });
          landingFee = DEFAULT_LANDING_FEE_EUR;
          clearances = [];
        }
        currentRoom = newRoom;
        var rec = {
          id: selfId,
          callsign: String(msg.callsign || 'PILOT').trim().slice(0, 18) || 'PILOT',
          aircraft: sanitizeAircraft(msg.aircraft),
          color: color,
          room: currentRoom,
          x: prevSelf ? prevSelf.x : -820,
          y: prevSelf ? prevSelf.y : 2,
          z: prevSelf ? prevSelf.z : 0,
          qx: prevSelf ? prevSelf.qx : 0,
          qy: prevSelf ? prevSelf.qy : -Math.SQRT1_2,
          qz: prevSelf ? prevSelf.qz : 0,
          qw: prevSelf ? prevSelf.qw : Math.SQRT1_2,
          headingDeg: prevSelf ? prevSelf.headingDeg : 90,
          altitudeM: prevSelf ? prevSelf.altitudeM : 0,
          iasKt: prevSelf ? prevSelf.iasKt : 0,
          throttle: prevSelf ? prevSelf.throttle : 0.1,
          gearDown: prevSelf ? prevSelf.gearDown : true,
          role: sanitizeRole(msg.role),
          money: prevSelf ? prevSelf.money : clampNum(msg.money, STARTING_MONEY_EUR, 0, 250000),
          updatedAt: Date.now(),
        };
        players.set(selfId, rec);
        emitToClient({ type: 'init', selfId: selfId, players: Array.from(players.values()) });
        emitEconomy();
        broadcastPeer({ kind: 'join', player: rec });
        return;
      }

      var me = players.get(selfId);
      if (!me) return;

      if (msg.type === 'state') {
        me.callsign = String(msg.callsign || me.callsign).trim().slice(0, 18) || me.callsign;
        me.aircraft = sanitizeAircraft(msg.aircraft !== undefined ? msg.aircraft : me.aircraft);
        me.x = clampNum(msg.x, me.x, -15000, 15000);
        me.y = clampNum(msg.y, me.y, -50, 12000);
        me.z = clampNum(msg.z, me.z, -15000, 15000);
        me.qx = clampNum(msg.qx, me.qx, -1.1, 1.1);
        me.qy = clampNum(msg.qy, me.qy, -1.1, 1.1);
        me.qz = clampNum(msg.qz, me.qz, -1.1, 1.1);
        me.qw = clampNum(msg.qw, me.qw, -1.1, 1.1);
        me.headingDeg = clampNum(msg.headingDeg, me.headingDeg, 0, 360);
        me.altitudeM = clampNum(msg.altitudeM, me.altitudeM, 0, 12000);
        me.iasKt = clampNum(msg.iasKt, me.iasKt, 0, 900);
        me.throttle = clampNum(msg.throttle, me.throttle, 0, 1);
        me.gearDown = Boolean(msg.gearDown);
        me.updatedAt = Date.now();
        broadcastPeer({ kind: 'state', player: me });
        return;
      }

      if (msg.type === 'chat') {
        var text = String(msg.text || '').trim().slice(0, 240);
        if (!text) return;
        var chatMsg = {
          type: 'chat',
          message: {
            id: 'lm' + (msgSeq++) + '-' + Date.now().toString(36),
            callsign: me.callsign,
            text: text,
            color: me.color,
            timestamp: Date.now(),
          },
        };
        emitToClient(chatMsg);
        broadcastPeer({ kind: 'forward', payload: chatMsg });
        return;
      }

      if (msg.type === 'sabotage') {
        var action = String(msg.action || '');
        var dur = SABOTAGE_DURATIONS[action];
        if (!dur) return;
        var now = Date.now();
        if (now - lastSabotageAt < SABOTAGE_COOLDOWN_MS) {
          emitToClient({
            type: 'sabotage:rejected',
            reason: 'System lädt noch auf.',
            retryAfterMs: SABOTAGE_COOLDOWN_MS - (now - lastSabotageAt),
          });
          return;
        }
        var targetId = String(msg.targetId || '').slice(0, 48);
        var isAi = Boolean(msg.isAi);
        if (!targetId) return;
        lastSabotageAt = now;
        var sabEvt = {
          type: 'sabotage:event',
          id: 'lsab-' + (msgSeq++) + '-' + now.toString(36),
          action: action,
          fromId: me.id,
          fromCallsign: me.callsign,
          targetId: targetId,
          targetCallsign: String(msg.targetCallsign || targetId).trim().slice(0, 20) || 'ZIEL',
          isAi: isAi,
          durationSec: dur,
          timestamp: now,
        };
        emitToClient(sabEvt);
        broadcastPeer({ kind: 'forward', payload: sabEvt });
        return;
      }

      if (msg.type === 'flare') {
        var flareEvt = {
          type: 'flare:event',
          playerId: me.id,
          callsign: me.callsign,
          x: me.x,
          y: me.y,
          z: me.z,
          timestamp: Date.now(),
        };
        emitToClient(flareEvt);
        broadcastPeer({ kind: 'forward', payload: flareEvt });
        return;
      }

      if (msg.type === 'role:set') {
        me.role = sanitizeRole(msg.role);
        me.updatedAt = Date.now();
        broadcastPeer({ kind: 'state', player: me });
        emitEconomy();
        return;
      }

      if (msg.type === 'tariff:upsert' && me.role !== 'pilot') {
        var rawTariff = msg.tariff || {};
        var clean = sanitizeTariff(
          Object.assign({}, rawTariff, { ownerId: me.id, ownerCallsign: me.callsign }),
          'lt-' + (msgSeq++) + '-' + Date.now().toString(36)
        );
        var idx = tariffs.findIndex(function (t) { return t.id === clean.id; });
        if (idx >= 0) {
          if (tariffs[idx].ownerId && tariffs[idx].ownerId !== me.id) return;
          tariffs[idx] = Object.assign({}, tariffs[idx], clean, {
            ownerId: tariffs[idx].ownerId || me.id,
            ownerCallsign: tariffs[idx].ownerCallsign || me.callsign,
          });
        } else if (tariffs.length < 8) {
          tariffs.push(clean);
        }
        emitEconomy();
        broadcastPeer({ kind: 'forward', payload: { type: 'economy:sync', tariffs: tariffs, landingFee: landingFee, standings: computeStandings(Array.from(players.values()), tariffs).standings, winnerId: computeStandings(Array.from(players.values()), tariffs).winnerId, goalEuro: ECONOMY_GOAL_EUR } });
        return;
      }

      if (msg.type === 'tariff:delete' && me.role !== 'pilot') {
        var delId = String(msg.tariffId || '');
        var delIdx = tariffs.findIndex(function (t) { return t.id === delId; });
        if (delIdx >= 0) {
          if (tariffs[delIdx].ownerId && tariffs[delIdx].ownerId !== me.id) return;
          tariffs.splice(delIdx, 1);
          emitEconomy();
          var stDel = computeStandings(Array.from(players.values()), tariffs);
          broadcastPeer({ kind: 'forward', payload: { type: 'economy:sync', tariffs: tariffs, landingFee: landingFee, standings: stDel.standings, winnerId: stDel.winnerId, goalEuro: ECONOMY_GOAL_EUR } });
        }
        return;
      }

      if (msg.type === 'landing_fee:set' && me.role !== 'pilot') {
        landingFee = Math.round(clampNum(msg.landingFee, DEFAULT_LANDING_FEE_EUR, 0, 1500));
        emitEconomy();
        var stFee = computeStandings(Array.from(players.values()), tariffs);
        broadcastPeer({ kind: 'forward', payload: { type: 'economy:sync', tariffs: tariffs, landingFee: landingFee, standings: stFee.standings, winnerId: stFee.winnerId, goalEuro: ECONOMY_GOAL_EUR } });
        return;
      }

      if (msg.type === 'economy:landing') {
        var nowL = Date.now();
        if (nowL - lastLandingAt < 6000) return;
        lastLandingAt = nowL;
        var g = msg.grade === 'Perfekt' || msg.grade === 'Hart' || msg.grade === 'Bruchlandung' ? msg.grade : 'Sanft';
        var payout = computeLandingPayout(g, Boolean(msg.onRunway), me.role, landingFee);
        me.money = Math.max(0, Math.min(9999999, me.money + payout.net));
        if (g !== 'Bruchlandung') {
          var managers = Array.from(players.values()).filter(function (m) {
            return m.id !== me.id && (m.role === 'manager' || m.role === 'both');
          });
          if (managers.length > 0) {
            var shared = landingFee / managers.length;
            managers.forEach(function (mgr) {
              var appT = tariffs.filter(function (t) { return t.active && (!t.ownerId || t.ownerId === mgr.id); });
              var gain = computeManagerLandingFeeIncome(appT, shared);
              broadcastPeer({ kind: 'forward', payload: { type: 'money:delta', playerId: mgr.id, delta: gain } });
            });
          }
        }
        var toastL = {
          type: 'economy:toast',
          text: g === 'Bruchlandung'
            ? me.callsign + ': Bruchlandung (-€ 1.200 Reparatur)'
            : me.callsign + ': Landung (' + g + ') · ' + (payout.net >= 0 ? '+' : '') + '€ ' + payout.net,
        };
        broadcastPeer({ kind: 'state', player: me });
        emitToClient(toastL);
        broadcastPeer({ kind: 'forward', payload: toastL });
        emitEconomy();
        return;
      }

      if (msg.type === 'economy:mission') {
        var reward = Math.round(clampNum(msg.reward, 0, 0, 10000));
        var labelM = String(msg.label || 'Mission').trim().slice(0, 64) || 'Mission';
        if (reward > 0) {
          me.money = Math.min(9999999, me.money + reward);
          broadcastPeer({ kind: 'state', player: me });
          var toastM = { type: 'economy:toast', text: me.callsign + ': ' + labelM + ' (+€ ' + reward + ')' };
          emitToClient(toastM);
          broadcastPeer({ kind: 'forward', payload: toastM });
          emitEconomy();
        }
        return;
      }

      if (msg.type === 'economy:service') {
        var cost = Math.round(clampNum(msg.cost, 0, 0, 2000));
        var labelS = String(msg.label || 'Bodenservice').trim().slice(0, 64) || 'Bodenservice';
        if (cost > 0 && me.money >= cost) {
          me.money = Math.max(0, me.money - cost);
          broadcastPeer({ kind: 'state', player: me });
          var toastS = { type: 'economy:toast', text: me.callsign + ': ' + labelS + ' (-€ ' + cost + ')' };
          emitToClient(toastS);
          broadcastPeer({ kind: 'forward', payload: toastS });
          emitEconomy();
        }
        return;
      }

      if (msg.type === 'economy:fine') {
        var fine = Math.round(clampNum(msg.amount, 800, 50, 5000));
        var reason = String(msg.reason || 'Verstoß').trim().slice(0, 64);
        me.money = Math.max(0, me.money - fine);
        var otherMgrs = Array.from(players.values()).filter(function (m) {
          return m.id !== me.id && (m.role === 'manager' || m.role === 'both');
        });
        if (otherMgrs.length > 0) {
          var share = Math.max(1, Math.round((fine * MANAGER_FINE_SHARE) / otherMgrs.length));
          otherMgrs.forEach(function (mgr) {
            broadcastPeer({ kind: 'forward', payload: { type: 'money:delta', playerId: mgr.id, delta: share } });
          });
        }
        broadcastPeer({ kind: 'state', player: me });
        var toastF = { type: 'economy:toast', text: me.callsign + ': ' + reason + ' (-€ ' + fine + ')' };
        emitToClient(toastF);
        broadcastPeer({ kind: 'forward', payload: toastF });
        emitEconomy();
        return;
      }

      if (msg.type === 'clearance:request' && me.role !== 'manager') {
        var kind = msg.kind === 'landing' ? 'landing' : 'takeoff';
        var others = Array.from(players.values()).filter(function (o) {
          return o.id !== me.id && (o.role === 'manager' || o.role === 'both');
        });
        if (others.length === 0) {
          emitToClient({ type: 'clearance:status', kind: kind, status: 'pending', by: 'Tower LOWI' });
          window.setTimeout(function () {
            emitToClient({ type: 'clearance:status', kind: kind, status: 'granted', by: 'Tower LOWI' });
          }, 900);
          return;
        }
        var req = {
          id: 'lclr-' + (msgSeq++) + '-' + Date.now().toString(36),
          playerId: me.id,
          callsign: me.callsign,
          kind: kind,
          requestedAt: Date.now(),
        };
        clearances = clearances.filter(function (r) { return !(r.playerId === me.id && r.kind === kind); });
        clearances.push(req);
        clearances = clearances.slice(-10);
        emitToClient({ type: 'clearance:status', kind: kind, status: 'pending', by: 'Verwalter' });
        broadcastPeer({ kind: 'forward', payload: { type: 'clearance:queue', requests: clearances } });
        return;
      }

      if (msg.type === 'clearance:decide' && me.role !== 'pilot') {
        var tId = String(msg.playerId || '');
        var cKind = msg.kind === 'landing' ? 'landing' : 'takeoff';
        var ok = Boolean(msg.approved);
        clearances = clearances.filter(function (r) { return !(r.playerId === tId && r.kind === cKind); });
        emitToClient({ type: 'clearance:queue', requests: clearances });
        broadcastPeer({ kind: 'forward', payload: { type: 'clearance:queue', requests: clearances } });
        broadcastPeer({
          kind: 'forward',
          targetId: tId,
          payload: { type: 'clearance:status', kind: cKind, status: ok ? 'granted' : 'denied', by: me.callsign },
        });
        return;
      }

      if (msg.type === 'collide:hit') {
        var hitTarget = String(msg.targetId || '');
        if (msg.shielded && hitTarget) {
          broadcastPeer({ kind: 'forward', payload: { type: 'money:delta', playerId: hitTarget, delta: -900 } });
          var colSab = {
            type: 'sabotage:event',
            id: 'lcol-' + (msgSeq++) + '-' + Date.now().toString(36),
            action: 'crosswind',
            fromId: me.id,
            fromCallsign: me.callsign + ' (Schutz)',
            targetId: hitTarget,
            targetCallsign: (players.get(hitTarget) && players.get(hitTarget).callsign) || 'ZIEL',
            isAi: false,
            durationSec: 7,
            timestamp: Date.now(),
          };
          emitToClient(colSab);
          broadcastPeer({ kind: 'forward', payload: colSab });
        }
      }
    }

    function handleClientClose() {
      if (readyState === 3) return;
      broadcastPeer({ kind: 'leave', playerId: selfId });
      readyState = 3;
      sock.readyState = 3;
      window.clearInterval(tickTimer);
      window.removeEventListener('beforeunload', onUnload);
      if (bc) bc.close();
      if (typeof sock.onclose === 'function') sock.onclose({});
    }

    window.setTimeout(function () {
      if (readyState !== 0) return;
      readyState = 1;
      sock.readyState = 1;
      if (typeof sock.onopen === 'function') sock.onopen({});
    }, 0);

    return sock;
  }

  var forceLocalServer =
    window.location.protocol === 'file:' ||
    new URLSearchParams(window.location.search).get('localserver') === '1';

  var useEmbeddedFallback = forceLocalServer;
  var NativeWebSocket = window.WebSocket;

  if (NativeWebSocket) {
    var WrappedWebSocket = function (url, protocols) {
      var strUrl = String(url || '');
      var isLocalWs =
        strUrl.endsWith('/ws') &&
        (forceLocalServer ||
          useEmbeddedFallback ||
          strUrl.indexOf(window.location.host + '/ws') >= 0 ||
          strUrl.indexOf('///ws') >= 0);

      if (!isLocalWs) {
        return protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
      }

      if (useEmbeddedFallback || !window.location.host) {
        return createEmbeddedWebSocket(strUrl);
      }

      // Try real server first; fall back cleanly to embedded multi-tab server if no WS backend exists
      var realWs = protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
      var opened = false;
      var activeWs = realWs;
      var pendingSends = [];

      var proxy = {
        CONNECTING: 0,
        OPEN: 1,
        CLOSING: 2,
        CLOSED: 3,
        get readyState() {
          return activeWs.readyState;
        },
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
        send: function (data) {
          if (activeWs.readyState === 1) {
            activeWs.send(data);
          } else {
            pendingSends.push(data);
          }
        },
        close: function () {
          activeWs.close();
        },
      };

      function switchToEmbedded() {
        if (opened || activeWs !== realWs) return;
        useEmbeddedFallback = true;
        var embedded = createEmbeddedWebSocket(strUrl);
        activeWs = embedded;
        embedded.onopen = function (e) {
          if (proxy.onopen) proxy.onopen(e);
          while (pendingSends.length > 0) {
            embedded.send(pendingSends.shift());
          }
        };
        embedded.onmessage = function (e) {
          if (proxy.onmessage) proxy.onmessage(e);
        };
        embedded.onclose = function (e) {
          if (proxy.onclose) proxy.onclose(e);
        };
        embedded.onerror = function (e) {
          if (proxy.onerror) proxy.onerror(e);
        };
      }

      realWs.onopen = function (e) {
        opened = true;
        if (proxy.onopen) proxy.onopen(e);
      };
      realWs.onmessage = function (e) {
        if (proxy.onmessage) proxy.onmessage(e);
      };
      realWs.onerror = function () {
        if (!opened) switchToEmbedded();
      };
      realWs.onclose = function (e) {
        if (!opened) {
          switchToEmbedded();
          return;
        }
        if (proxy.onclose) proxy.onclose(e);
      };

      return proxy;
    };

    WrappedWebSocket.prototype = NativeWebSocket.prototype;
    WrappedWebSocket.CONNECTING = 0;
    WrappedWebSocket.OPEN = 1;
    WrappedWebSocket.CLOSING = 2;
    WrappedWebSocket.CLOSED = 3;
    window.WebSocket = WrappedWebSocket;
  }

  // Offline / standalone fallback for /api/chat and /api/weather
  function buildLocalAtcReply(body) {
    var persona = body && (body.persona === 'instructor' || body.persona === 'atis') ? body.persona : 'tower';
    var t = (body && body.telemetry) || {};
    var alt = Math.round(Number(t.altitudeFt || 1906));
    var agl = Math.round(Number(t.aglM || 0));
    var ias = Math.round(Number(t.iasKt || 0));
    var hdg = String(Math.round(Number(t.headingDeg || 90))).padStart(3, '0');
    var rwy = String(t.activeRunway || '08');
    var dist = Number(t.distNm || 0).toFixed(1);
    var flaps = Math.round(Number(t.flaps || 0) * 100);
    var gear = t.gearDown ? 'ausgefahren' : 'eingefahren';
    var windKt = Math.round(Number(t.windSpeedMs || 1.8) * 1.94384);
    var windDir = String(Math.round(Number(t.windDirDeg || 250))).padStart(3, '0');
    var ac = String(t.aircraft || 'ALPENFLUG');

    if (persona === 'atis') {
      return (
        'ATIS LOWI (Lokal-Server):\n' +
        '• Piste ' + rwy + ' aktiv · Wind ' + windDir + '° mit ' + windKt + ' kt\n' +
        '• Position: ' + alt + ' ft MSL (' + agl + ' m AGL) · ' + ias + ' kt · HDG ' + hdg + '°\n' +
        '• Konfiguration: Klappen ' + flaps + '%, Fahrwerk ' + gear + ' · Distanz ' + dist + ' NM'
      );
    }

    if (persona === 'instructor') {
      var tip = t.stallWarning
        ? 'Achtung Strömungsabriss! Sofort Nase senken und Vollgas geben.'
        : t.onGround
          ? 'Am Boden: Schub sanft erhöhen, Mittellinie halten und bei Abhebegeschwindigkeit leicht ziehen.'
          : agl < 150 && !t.gearDown
            ? 'Fahrwerk noch eingefahren! Vor dem Aufsetzen unbedingt [G] drücken und Klappen setzen.'
            : 'Sauberer Flugzustand. Halte Geschwindigkeit stabil und orientiere dich an PAPI/Gleitpfad.';
      return 'Fluglehrer (Lokal): ' + ac + ' bei ' + ias + ' kt, ' + alt + ' ft MSL (VS ' + Math.round(Number(t.verticalSpeedFpm || 0)) + ' fpm). ' + tip;
    }

    var clearance = t.onGround
      ? 'Startbereitschaft Piste ' + rwy + ' vermerkt, Wind ' + windDir + '° / ' + windKt + ' kt.'
      : 'Weiter im Anflug Piste ' + rwy + ', Entfernung ' + dist + ' NM, Fahrwerk ' + gear + ' melden.';
    return 'Innsbruck Tower 120.100 (Lokal): ' + ac + ' verstanden auf HDG ' + hdg + '°, ' + alt + ' ft. ' + clearance;
  }

  function jsonResponse(obj, status) {
    return new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (typeof window.fetch === 'function') {
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var reqUrl = typeof input === 'string' ? input : (input && input.url) || '';
      var isChat = reqUrl === '/api/chat' || reqUrl.endsWith('/api/chat');
      var isWeather = reqUrl.indexOf('/api/weather') >= 0;

      if (!isChat && !isWeather) {
        return nativeFetch(input, init);
      }

      if (isChat) {
        var parseBody = function () {
          try {
            return init && init.body ? JSON.parse(String(init.body)) : {};
          } catch (_e) {
            return {};
          }
        };
        if (forceLocalServer || useEmbeddedFallback) {
          var bodyObj = parseBody();
          return Promise.resolve(
            jsonResponse({
              reply: buildLocalAtcReply(bodyObj),
              model: 'local-tower',
              persona: (bodyObj && bodyObj.persona) || 'tower',
            })
          );
        }
        return nativeFetch(input, init).then(
          function (res) {
            if (res.ok) return res;
            var fallbackBody = parseBody();
            return jsonResponse({
              reply: buildLocalAtcReply(fallbackBody),
              model: 'local-tower',
              persona: (fallbackBody && fallbackBody.persona) || 'tower',
            });
          },
          function () {
            var fallbackBody = parseBody();
            return jsonResponse({
              reply: buildLocalAtcReply(fallbackBody),
              model: 'local-tower',
              persona: (fallbackBody && fallbackBody.persona) || 'tower',
            });
          }
        );
      }

      // /api/weather fallback
      var fallbackWeather = {
        windSpeedMs: 3.1,
        windDirDeg: 255,
        temperatureC: 11,
        turbulence: 0.18,
        conditionLabel: 'Alpenwetter (Lokal)',
      };
      if (forceLocalServer || useEmbeddedFallback) {
        return Promise.resolve(jsonResponse(fallbackWeather));
      }
      return nativeFetch(input, init).then(
        function (res) {
          return res.ok ? res : jsonResponse(fallbackWeather);
        },
        function () {
          return jsonResponse(fallbackWeather);
        }
      );
    };
  }
})();
