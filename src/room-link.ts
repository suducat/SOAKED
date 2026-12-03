import { RoomLink as PeerRoomLink } from "./peer-room-link.ts";
import { RelayRoomLink } from "./relay-room-link.ts";

export const roomAvailable = import.meta.env.MODE !== "offline";
export type RoomLink = RelayRoomLink | PeerRoomLink;
// Static-only Pages installations can keep their original transport.
export const RoomLink = import.meta.env.MODE === "pages" && !import.meta.env.VITE_ROOM_URL
  ? PeerRoomLink : RelayRoomLink;
