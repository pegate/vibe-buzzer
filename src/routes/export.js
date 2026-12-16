import { Router } from "express";

export function createExportRouter(game) {
  const router = Router();
  const { hostTokens, history, round } = game;
  // Cevaplarin disa aktarimi — yalnizca gecerli host oturumu indirebilir.
  router.get("/export", (req, res) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!hostTokens.has(token)) return res.status(403).send("Yetki yok");

  // su anki tur henuz arsivlenmediyse onu da ekle
  const all = [...history];
  if (round.entries.length) {
    all.push({
      roundId: round.id, mode: round.mode, at: new Date().toISOString(),
      correctChoice: round.mode === "choice" && round.revealed ? round.correctChoice : null,
      entries: round.entries.map(({ order, name, ms, text, choice, points }) => ({ order, name, ms, text, choice, points })),
    });
  }

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");

  if (req.query.format === "json") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="quiznight-${stamp}.json"`);
    return res.send(JSON.stringify(all, null, 2));
  }

  // CSV: Excel'in Turkce karakterleri dogru okumasi icin BOM + noktali virgul
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = [["tur", "mod", "zaman", "sira", "takim", "cevap", "saniye", "sik", "puan", "dogru_sik"].join(";")];
  for (const r of all) {
    for (const e of r.entries) {
      rows.push([r.roundId, r.mode, r.at, e.order, e.name, e.text ?? "", (e.ms / 1000).toFixed(2), e.choice ?? "", e.points ?? "", r.correctChoice ?? ""]
        .map(esc).join(";"));
    }
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="quiznight-${stamp}.csv"`);
  res.send("\uFEFF" + rows.join("\r\n"));
  });

  return router;
}
