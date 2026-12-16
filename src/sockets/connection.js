import { guard } from "../game/validation.js";
import { registerPlayerHandlers } from "./player-handlers.js";
import { registerHostHandlers } from "./host-handlers.js";

function setRoom(socket, room) {
  for (const r of ["players", "board", "host"]) if (r !== room) socket.leave(r);
  socket.join(room);
}

export function registerConnections(io, game) {
  const { stateFor, tables, broadcast } = game;
  io.on("connection", (socket) => {
    const local = { role: null, myTableId: null, pinFails: 0 };
    socket.emit("state", stateFor("player"));
    registerPlayerHandlers(socket, local, game, io, setRoom);
    socket.on("board:hello", guard("board:hello", () => {
      if (local.role === "player" || local.role === "host") return;
      local.role = "board"; setRoom(socket, "board"); socket.emit("state", stateFor("board"));
    }));

    registerHostHandlers(socket, local, game, io, setRoom);
    socket.on("disconnect", guard("disconnect", () => {
      if (local.role === "player" && local.myTableId) {
        const t = tables.get(local.myTableId);
        if (t) {
          t.sockets.delete(socket.id);
          if (t.sockets.size === 0) t.connected = false;
          broadcast();
        }
      }
    }));
  });
}
