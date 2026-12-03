import { validLoadout } from "./network-validation.ts";
import { nicknameValue, type Lobby, type Member, type RoomMessage, type RoomSetup } from "./room-protocol.ts";
import { DIFFICULTY } from "./season.ts";
type StoredMember = Member & { loaded: boolean };
type Room = Omit<Lobby, "members" | "capacity"> & { members: StoredMember[]; setup?: RoomSetup };
export class HostRoom {
  private room: Room = {host: "", mode: "team", difficulty: "competitive", phase: "lobby", members: []};
  private readonly deliver: (id: string, message: RoomMessage) => void;
  constructor(deliver: (id: string, message: RoomMessage) => void) { this.deliver = deliver; }
  private send(id: string, message: RoomMessage) { this.deliver(id, message); }
  private broadcast(message: RoomMessage) { for (const p of this.room.members) if (p.connected) this.send(p.id, message); }
  private socket(id: string) { return { close: (..._args: unknown[]) => { this.send(id, {type: "ended", reason: "你已被移出房间。"}); this.disconnect(id); } }; }
  private lobby() {
    const {host, mode, difficulty, phase} = this.room;
    this.broadcast({type: "lobby", lobby: {host, mode, difficulty, phase, capacity: mode === "duel" ? 2 : 8,
      members: this.room.members.map(({loaded, ...p}) => ({...p, loadout: {...p.loadout}}))}});
  }
  private openSlot(team: number) {
    for (let slot = 0; slot < (this.room.mode === "duel" ? 1 : 4); slot++)
      if (!this.room.members.some(p => p.team === team && p.slot === slot)) return slot;
    return -1;
  }
  join(id: string, nickname: unknown) {
    const room = this.room, name = nicknameValue(nickname);
    if (!name || room.phase !== "lobby" || room.members.some(p => p.id === id) || room.members.length >= (room.mode === "duel" ? 2 : 8)) return false;
    const team = this.openSlot(0) >= 0 ? 0 : 1, slot = this.openSlot(team);
    if (slot < 0) return false;
    room.members.push({id, nickname: name, team, slot, ready: false, connected: true, loaded: false, loadout: {crew: "steam", weapon: "manual"}});
    room.host ||= id;
    this.lobby(); return true;
  }
  command(id: string, data: any) {
    const room = this.room, member = room.members.find(p => p.id === id && p.connected);
    if (!member || !data || typeof data !== "object") return;
    const host = id === room.host, ws = id;
    if (data.type === "loaded" && data.game === room.setup?.game) {
      member.loaded = true;
      if (room.phase === "loading") this.maybeStart();
      else if (room.phase === "playing" || room.phase === "finished") this.send(ws, { type: "start", game: data.game });
    } else if (host && data.type === "finish" && room.phase === "playing" && data.game === room.setup?.game) {
      room.phase = "finished";
      this.lobby();
    } else if (data.type === "rematch" && room.phase === "finished") {
      this.resetLobby();
    } else if (room.phase === "lobby") {
      if (data.type === "profile") {
        const name = nicknameValue(data.nickname);
        if (name) member.nickname = name;
        if (validLoadout(data.loadout)) member.loadout = { crew: data.loadout.crew, weapon: data.loadout.weapon };
        if ((data.team === 0 || data.team === 1) && Number.isInteger(data.slot) &&
          data.slot >= 0 && data.slot < (room.mode === "duel" ? 1 : 4) &&
          !room.members.some(p => p.team === data.team && p.slot === data.slot)) {
          member.team = data.team;
          member.slot = data.slot;
        }
        member.ready = false;
      } else if (data.type === "ready" && typeof data.ready === "boolean") member.ready = data.ready;
      else if (host && data.type === "settings") {
        if (typeof data.difficulty === "string" && Object.hasOwn(DIFFICULTY, data.difficulty)) room.difficulty = data.difficulty as Lobby["difficulty"];
        if (data.mode === "team") room.mode = "team";
        if (data.mode === "duel" && room.members.length <= 2) {
          room.mode = "duel";
          for (const p of room.members) {
            if (p !== member && p.team === member.team) p.team = member.team === 0 ? 1 : 0;
            p.slot = 0;
          }
        }
        for (const p of room.members) p.ready = false;
      } else if (host && data.type === "kick" && typeof data.id === "string" && data.id !== member.id) {
        room.members = room.members.filter(p => p.id !== data.id);
        this.socket(data.id)?.close(4011, "Removed from room");
      } else if (host && data.type === "start" && room.members.every(p => p.connected && p.ready) &&
        (room.mode === "team" || room.members.length === 2)) {
        room.phase = "loading";
        room.setup = { game: crypto.randomUUID(), mode: room.mode, difficulty: room.difficulty,
          players: room.members.map(p => ({ id: room.mode === "duel" ? p.team : p.team * 4 + p.slot, team: p.team,
            loadout: p.loadout, nickname: p.nickname, member: p.id })) };
        for (const p of room.members) p.loaded = false;
        this.lobby();
        this.broadcast({ type: "prepare", setup: room.setup });
        
        return;
      } else return;
      this.lobby();
    }
  }
  private maybeStart() {
    const room = this.room!;
    if (room.phase === "loading" && room.members.every(p => p.loaded || !p.connected)) {
      room.phase = "playing";
      this.lobby();
      this.broadcast({ type: "start", game: room.setup!.game });
    }
  }

  private resetLobby() {
    const room = this.room!;
    room.phase = "lobby";
    delete room.setup;
    room.members = room.members.filter(p => p.connected);
    for (const p of room.members) p.ready = false;
    this.lobby();
  }

  disconnect(id: string) {
    const p = this.room.members.find(p => p.id === id); if (!p) return;
    p.connected = p.ready = false;
    if (this.room.phase === "lobby") this.room.members = this.room.members.filter(m => m.id !== id);
    this.lobby(); this.maybeStart();
  }
}
