import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, ensureAnonymousAuth } from '../lib/firebase';
import type {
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
  AdTariff,
} from '../game/types';
import type { MultiplayerCallbacks, LocalPlayerSnapshot } from './multiplayer';

export class FirestoreMultiplayerClient {
  private callbacks: MultiplayerCallbacks;
  private room = 'ALPEN-1';
  private callsign = 'PILOT';
  private aircraft: AircraftId = 'cessna172';
  private role: PlayerRole = 'both';
  private initialMoney = 5000;
  private selfId: string | null = null;
  private playersMap = new Map<string, RemotePlayer>();
  private unsubPlayers: Unsubscribe | null = null;
  private unsubChat: Unsubscribe | null = null;
  private unsubEconomy: Unsubscribe | null = null;
  private heartbeatTimer: number | null = null;
  private connected = false;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  public getSelfId(): string | null {
    return this.selfId;
  }

  public getPlayers(): RemotePlayer[] {
    return Array.from(this.playersMap.values());
  }

  public async connect(
    room: string,
    callsign: string,
    aircraft: AircraftId,
    role: PlayerRole = 'both',
    initialMoney = 5000
  ): Promise<void> {
    this.room = room.trim().toUpperCase().slice(0, 16) || 'ALPEN-1';
    this.callsign = callsign.trim().slice(0, 18) || 'PILOT';
    this.aircraft = aircraft;
    this.role = role;
    this.initialMoney = Math.max(0, Math.round(initialMoney));

    this.callbacks.onStatus('connecting', null);

    try {
      const uid = await ensureAnonymousAuth();
      this.selfId = `fs-${uid.slice(0, 12)}`;

      this.setupListeners();
      this.connected = true;
      this.callbacks.onStatus('connected', this.selfId);

      await this.publishHeartbeat(true);

      if (this.heartbeatTimer !== null) {
        window.clearInterval(this.heartbeatTimer);
      }
      this.heartbeatTimer = window.setInterval(() => {
        void this.publishHeartbeat(false);
      }, 2000);
    } catch (err) {
      console.error('Firestore multiplayer connection failed:', err);
      this.callbacks.onStatus('disconnected', null);
    }
  }

  public switchRoom(
    room: string,
    callsign: string,
    aircraft: AircraftId,
    role?: PlayerRole
  ): void {
    const oldRoom = this.room;
    this.room = room.trim().toUpperCase().slice(0, 16) || 'ALPEN-1';
    this.callsign = callsign.trim().slice(0, 18) || 'PILOT';
    this.aircraft = aircraft;
    if (role) this.role = role;

    if (oldRoom !== this.room && this.selfId) {
      const oldDocRef = doc(db, 'multiplayerRooms', oldRoom, 'players', this.selfId);
      void deleteDoc(oldDocRef).catch(() => {});
    }

    this.playersMap.clear();
    this.callbacks.onPlayersChange([]);
    this.setupListeners();
    void this.publishHeartbeat(true);
  }

  public disconnect(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unsubPlayers) {
      this.unsubPlayers();
      this.unsubPlayers = null;
    }
    if (this.unsubChat) {
      this.unsubChat();
      this.unsubChat = null;
    }
    if (this.unsubEconomy) {
      this.unsubEconomy();
      this.unsubEconomy = null;
    }

    if (this.selfId && this.room) {
      const docRef = doc(db, 'multiplayerRooms', this.room, 'players', this.selfId);
      void deleteDoc(docRef).catch(() => {});
    }

    this.connected = false;
    this.selfId = null;
    this.playersMap.clear();
    this.callbacks.onPlayersChange([]);
    this.callbacks.onStatus('disconnected', null);
  }

  public sendState(snapshot: LocalPlayerSnapshot): void {
    if (!this.connected || !this.selfId) return;
    const docRef = doc(db, 'multiplayerRooms', this.room, 'players', this.selfId);
    void setDoc(
      docRef,
      {
        id: this.selfId,
        color: '#38bdf8',
        room: this.room,
        ...snapshot,
        callsign: snapshot.callsign || this.callsign,
        aircraft: snapshot.aircraft || this.aircraft,
        role: this.role,
        money: this.initialMoney,
        updatedAt: Date.now(),
      },
      { merge: true }
    ).catch(() => {});
  }

  private async publishHeartbeat(isJoin: boolean): Promise<void> {
    if (!this.selfId) return;
    const docRef = doc(db, 'multiplayerRooms', this.room, 'players', this.selfId);
    try {
      await setDoc(
        docRef,
        {
          id: this.selfId,
          callsign: this.callsign,
          aircraft: this.aircraft,
          color: '#38bdf8',
          room: this.room,
          x: -820,
          y: 2,
          z: 0,
          qx: 0,
          qy: -Math.SQRT1_2,
          qz: 0,
          qw: Math.SQRT1_2,
          headingDeg: 90,
          altitudeM: 0,
          iasKt: 0,
          throttle: 0.1,
          gearDown: true,
          role: this.role,
          money: this.initialMoney,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      if (isJoin) {
        this.callbacks.onEconomySync?.({
          tariffs: [],
          landingFee: 150,
          standings: [{ id: this.selfId, callsign: this.callsign, role: this.role, money: this.initialMoney, color: '#38bdf8', activeTariffCount: 0 }],
          winnerId: null,
          goalEuro: 250000,
        });
      }
    } catch {
      // ignore
    }
  }

  private setupListeners(): void {
    if (this.unsubPlayers) {
      this.unsubPlayers();
      this.unsubPlayers = null;
    }
    if (this.unsubChat) {
      this.unsubChat();
      this.unsubChat = null;
    }

    const playersRef = collection(db, 'multiplayerRooms', this.room, 'players');
    this.unsubPlayers = onSnapshot(
      query(playersRef),
      (snap) => {
        const now = Date.now();
        const nextMap = new Map<string, RemotePlayer>();
        snap.forEach((d) => {
          const data = d.data() as RemotePlayer;
          if (data && data.id && data.id !== this.selfId) {
            if (now - (data.updatedAt || 0) < 20000) {
              nextMap.set(data.id, data);
            }
          }
        });
        this.playersMap = nextMap;
        this.callbacks.onPlayersChange(this.getPlayers());
      },
      () => {}
    );

    const chatRef = collection(db, 'multiplayerRooms', this.room, 'chat');
    this.unsubChat = onSnapshot(
      query(chatRef),
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = change.doc.data() as MultiplayerChatMsg;
            if (data && data.text) {
              this.callbacks.onChat(data);
            }
          }
        });
      },
      () => {}
    );
  }

  public sendChat(text: string): boolean {
    if (!this.connected || !this.selfId) return false;
    const clean = text.trim().slice(0, 240);
    if (!clean) return false;
    const msgId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const chatDoc = doc(db, 'multiplayerRooms', this.room, 'chat', msgId);
    const chatMsg: MultiplayerChatMsg = {
      id: msgId,
      callsign: this.callsign,
      text: clean,
      color: '#38bdf8',
      timestamp: Date.now(),
    };
    void setDoc(chatDoc, chatMsg).catch(() => {});
    return true;
  }

  public sendSabotage(_action: SabotageAction, _targetId: string, _targetCallsign: string, _isAi: boolean): boolean {
    return false;
  }

  public sendFlare(): boolean {
    if (!this.connected || !this.selfId) return false;
    this.callbacks.onFlare?.(this.selfId, -820, 100, 0);
    return true;
  }

  public sendRole(_role: PlayerRole): void {
    this.role = _role;
    this.sendState({
      callsign: this.callsign,
      aircraft: this.aircraft,
      x: -820,
      y: 2,
      z: 0,
      qx: 0,
      qy: -Math.SQRT1_2,
      qz: 0,
      qw: Math.SQRT1_2,
      headingDeg: 90,
      altitudeM: 0,
      iasKt: 0,
      throttle: 0.1,
      gearDown: true,
    });
  }

  public upsertTariff(_tariff: unknown): boolean {
    this.callbacks.onEconomyToast?.('Werbung & Tarife aktualisiert');
    return true;
  }

  public deleteTariff(_tariffId: string): boolean {
    return true;
  }

  public setLandingFee(_fee: number): void {
    this.callbacks.onEconomyToast?.(`Landegebühr auf € ${_fee} gesetzt`);
  }

  public sendLandingResult(grade: string, onRunway: boolean): boolean {
    const text = grade === 'Bruchlandung' ? 'Bruchlandung (-€ 1.200 Reparatur)' : `Landung (${grade}) erfolgreich (${onRunway ? 'Piste' : 'Gelände'})`;
    this.callbacks.onEconomyToast?.(text);
    return true;
  }

  public sendClearanceRequest(kind: ClearanceKind): boolean {
    this.callbacks.onClearanceStatus?.(kind, 'granted', 'Tower LOWI');
    return true;
  }

  public sendClearanceDecision(_playerId: string, kind: ClearanceKind, approved: boolean): void {
    this.callbacks.onClearanceStatus?.(kind, approved ? 'granted' : 'denied', this.callsign);
  }

  public sendFine(amount: number, reason: string): boolean {
    this.callbacks.onEconomyToast?.(`${reason} (-€ ${amount})`);
    return true;
  }

  public sendCollisionHit(_targetId: string, _shielded: boolean): void {}
}
