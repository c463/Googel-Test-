import type {
  AdTariff,
  AircraftId,
  ClearanceKind,
  ClearanceRequest,
  ClearanceStatus,
  EconomySyncPayload,
  MultiplayerChatMsg,
  PlayerRole,
  RemotePlayer,
  SabotageAction,
  SabotageEvent,
} from '../game/types';

export interface LocalPlayerSnapshot {
  callsign: string;
  aircraft: AircraftId;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  headingDeg: number;
  altitudeM: number;
  iasKt: number;
  throttle: number;
  gearDown: boolean;
}

export interface MultiplayerCallbacks {
  onStatus: (status: 'connecting' | 'connected' | 'disconnected', selfId: string | null) => void;
  onPlayersChange: (players: RemotePlayer[]) => void;
  onChat: (msg: MultiplayerChatMsg) => void;
  onSabotage?: (event: SabotageEvent) => void;
  onSabotageRejected?: (reason: string, retryAfterMs: number) => void;
  onFlare?: (playerId: string, x: number, y: number, z: number) => void;
  onEconomySync?: (payload: EconomySyncPayload) => void;
  onEconomyToast?: (text: string) => void;
  onClearanceStatus?: (kind: ClearanceKind, status: ClearanceStatus, by: string) => void;
  onClearanceQueue?: (requests: ClearanceRequest[]) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private room = 'ALPEN-1';
  private callsign = 'PILOT';
  private aircraft: AircraftId = 'cessna172';
  private role: PlayerRole = 'both';
  private initialMoney = 5000;
  private selfId: string | null = null;
  private players = new Map<string, RemotePlayer>();
  private callbacks: MultiplayerCallbacks;
  private closedManually = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  public getPlayers(): RemotePlayer[] {
    return Array.from(this.players.values());
  }

  public connect(
    room: string,
    callsign: string,
    aircraft: AircraftId,
    role: PlayerRole = 'both',
    initialMoney = 5000
  ): void {
    this.room = room.trim().toUpperCase().slice(0, 16) || 'ALPEN-1';
    this.callsign = callsign.trim().slice(0, 18) || 'PILOT';
    this.aircraft = aircraft;
    this.role = role;
    this.initialMoney = Math.max(0, Math.round(initialMoney));
    this.closedManually = false;
    this.openSocket();
  }

  public switchRoom(
    room: string,
    callsign: string,
    aircraft: AircraftId,
    role?: PlayerRole,
    initialMoney?: number
  ): void {
    this.room = room.trim().toUpperCase().slice(0, 16) || 'ALPEN-1';
    this.callsign = callsign.trim().slice(0, 18) || 'PILOT';
    this.aircraft = aircraft;
    if (role) this.role = role;
    if (initialMoney !== undefined && Number.isFinite(initialMoney)) {
      this.initialMoney = Math.max(0, Math.round(initialMoney));
    }
    this.players.clear();
    this.callbacks.onPlayersChange([]);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({
        type: 'join',
        room: this.room,
        callsign: this.callsign,
        aircraft: this.aircraft,
        role: this.role,
        money: this.initialMoney,
      }));
    } else {
      this.openSocket();
    }
  }

  public sendState(snapshot: LocalPlayerSnapshot): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({
      type: 'state',
      ...snapshot,
    }));
  }

  public sendChat(text: string): void {
    const clean = text.trim().slice(0, 240);
    if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'chat', text: clean }));
  }

  public sendSabotage(
    action: SabotageAction,
    targetId: string,
    targetCallsign: string,
    isAi: boolean
  ): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({
      type: 'sabotage',
      action,
      targetId,
      targetCallsign,
      isAi,
    }));
    return true;
  }

  public sendFlare(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'flare' }));
  }

  public sendRole(role: PlayerRole): void {
    this.role = role;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'role:set', role }));
  }

  public upsertTariff(tariff: Partial<AdTariff>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'tariff:upsert', tariff }));
    return true;
  }

  public deleteTariff(tariffId: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'tariff:delete', tariffId }));
    return true;
  }

  public setLandingFee(landingFee: number): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'landing_fee:set', landingFee }));
    return true;
  }

  public sendLandingResult(
    grade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung',
    onRunway: boolean
  ): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'economy:landing', grade, onRunway }));
    return true;
  }

  public sendClearanceRequest(kind: ClearanceKind): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'clearance:request', kind }));
    return true;
  }

  public sendClearanceDecision(
    playerId: string,
    kind: ClearanceKind,
    approved: boolean
  ): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'clearance:decide', playerId, kind, approved }));
    return true;
  }

  public sendFine(amount: number, reason: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'economy:fine', amount, reason }));
    return true;
  }

  public sendCollisionHit(targetId: string, shielded: boolean): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'collide:hit', targetId, shielded }));
    return true;
  }

  public sendMissionReward(reward: number, label: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'economy:mission', reward, label }));
    return true;
  }

  public sendGroundService(cost: number, label: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ type: 'economy:service', cost, label }));
    return true;
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onclose = null;
      sock.onmessage = null;
      sock.onerror = null;
      if (sock.readyState === WebSocket.CONNECTING) {
        sock.onopen = () => sock.close();
      } else if (sock.readyState === WebSocket.OPEN) {
        sock.close();
      }
    }
    this.selfId = null;
    this.players.clear();
    this.callbacks.onPlayersChange([]);
    this.callbacks.onStatus('disconnected', null);
  }

  private openSocket(): void {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
    this.callbacks.onStatus('connecting', this.selfId);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        ws.send(JSON.stringify({
          type: 'join',
          room: this.room,
          callsign: this.callsign,
          aircraft: this.aircraft,
          role: this.role,
          money: this.initialMoney,
        }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data));
          this.handleMessage(msg);
        } catch {
          // ignore malformed payload
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.callbacks.onStatus('disconnected', null);
        if (!this.closedManually) {
          const delay = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempt));
          this.reconnectAttempt += 1;
          this.reconnectTimer = window.setTimeout(() => this.openSocket(), delay);
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect
      };
    } catch {
      this.callbacks.onStatus('disconnected', null);
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = msg.type;
    if (type === 'init') {
      const id = String(msg.selfId || '');
      this.selfId = id;
      this.players.clear();
      const list = Array.isArray(msg.players) ? msg.players : [];
      for (const p of list) {
        const rp = p as RemotePlayer;
        if (rp && rp.id && rp.id !== id) {
          this.players.set(rp.id, rp);
        }
      }
      this.callbacks.onStatus('connected', id);
      this.callbacks.onPlayersChange(this.getPlayers());
      return;
    }

    if (type === 'player:joined') {
      const rp = msg.player as RemotePlayer | undefined;
      if (rp && rp.id && rp.id !== this.selfId) {
        this.players.set(rp.id, rp);
        this.callbacks.onPlayersChange(this.getPlayers());
      }
      return;
    }

    if (type === 'player:state') {
      const rp = msg.player as RemotePlayer | undefined;
      if (rp && rp.id && rp.id !== this.selfId) {
        this.players.set(rp.id, rp);
        this.callbacks.onPlayersChange(this.getPlayers());
      }
      return;
    }

    if (type === 'player:left') {
      const id = String(msg.id || '');
      if (id && this.players.delete(id)) {
        this.callbacks.onPlayersChange(this.getPlayers());
      }
      return;
    }

    if (type === 'chat') {
      const chat = msg.message as MultiplayerChatMsg | undefined;
      if (chat && chat.id && chat.text) {
        this.callbacks.onChat(chat);
      }
      return;
    }

    if (type === 'sabotage:event') {
      const evt: SabotageEvent = {
        id: String(msg.id || ''),
        action: String(msg.action || 'emp') as SabotageAction,
        fromId: String(msg.fromId || ''),
        fromCallsign: String(msg.fromCallsign || 'UNBEKANNT'),
        targetId: String(msg.targetId || ''),
        targetCallsign: String(msg.targetCallsign || 'ZIEL'),
        isAi: Boolean(msg.isAi),
        durationSec: Number(msg.durationSec || 8),
        timestamp: Number(msg.timestamp || Date.now()),
      };
      if (evt.id && evt.targetId) {
        this.callbacks.onSabotage?.(evt);
      }
      return;
    }

    if (type === 'sabotage:rejected') {
      this.callbacks.onSabotageRejected?.(
        String(msg.reason || 'Aktion blockiert.'),
        Number(msg.retryAfterMs || 0)
      );
      return;
    }

    if (type === 'flare:event') {
      this.callbacks.onFlare?.(
        String(msg.playerId || ''),
        Number(msg.x || 0),
        Number(msg.y || 0),
        Number(msg.z || 0)
      );
      return;
    }

    if (type === 'economy:sync') {
      const standings = Array.isArray(msg.standings) ? (msg.standings as EconomySyncPayload['standings']) : [];
      if (this.selfId) {
        const me = standings.find((s) => s.id === this.selfId);
        if (me && Number.isFinite(me.money)) {
          this.initialMoney = Math.max(0, Math.round(me.money));
        }
      }
      this.callbacks.onEconomySync?.({
        tariffs: Array.isArray(msg.tariffs) ? (msg.tariffs as AdTariff[]) : [],
        landingFee: Number(msg.landingFee ?? 250),
        standings,
        winnerId: msg.winnerId ? String(msg.winnerId) : null,
        goalEuro: Number(msg.goalEuro ?? 50000),
      });
      return;
    }

    if (type === 'economy:toast') {
      const text = String(msg.text || '').trim();
      if (text) this.callbacks.onEconomyToast?.(text);
      return;
    }

    if (type === 'clearance:status') {
      const kind: ClearanceKind = msg.kind === 'landing' ? 'landing' : 'takeoff';
      const stRaw = String(msg.status || 'none');
      const status: ClearanceStatus =
        stRaw === 'pending' || stRaw === 'granted' || stRaw === 'denied' ? stRaw : 'none';
      this.callbacks.onClearanceStatus?.(kind, status, String(msg.by || 'Tower'));
      return;
    }

    if (type === 'clearance:queue') {
      const reqs = Array.isArray(msg.requests) ? (msg.requests as ClearanceRequest[]) : [];
      this.callbacks.onClearanceQueue?.(reqs);
    }
  }
}
