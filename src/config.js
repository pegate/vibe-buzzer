export const PORT = process.env.PORT || 3000;
export const HOST_PIN = String(process.env.HOST_PIN || "4826");
export const MAX_TABLES = Number(process.env.MAX_TABLES || 60);
export const MAX_ANSWER = 120;   // uzun cevaplara yeter, tasmayi da engeller
export const MAX_NAME = 24;
export const PAGE_SIZE = 6;      // mevcut cevap/buzzer gosterimi icin
export const CHOICE_PAGE_SIZE = 5; // cevap dagilimi da ustte oldugundan 720p icin

// --- PIN deneme sinirlamasi (soket bazli)
export const PIN_MAX_TRIES = 6;        // bu soketten en fazla kac deneme
export const PIN_FAIL_DELAY = 400;     // her hatali denemeden sonra bekletme (ms)
export const MAX_HISTORY = 60;
export const CHOICES = ["A", "B", "C", "D"];
