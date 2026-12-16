import { Router } from "express";
import QRCode from "qrcode";

export function createQrRouter() {
  const router = Router();
  router.get("/qr", async (req, res) => {
  const text = typeof req.query.text === "string"
    ? req.query.text.slice(0, 300)
    : `${req.protocol}://${req.get("host")}/`;
  try {
    const url = await QRCode.toDataURL(text, {
      errorCorrectionLevel: "H", margin: 1, width: 720,
      color: { dark: "#140d24", light: "#ffffff" },
    });
    res.json({ url, text });
  } catch (e) { res.status(500).json({ error: "QR üretilemedi" }); }
  });

  return router;
}
