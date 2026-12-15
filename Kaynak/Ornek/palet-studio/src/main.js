import { panoyaYaz } from "./utils/pano.js";

// Gün batımından ilham alan renkler
const palet = [
  { ad: "Lavanta", kod: "#A78BFA" },
  { ad: "Okyanus", kod: "#60A5FA" },
  { ad: "Nane",    kod: "#34D399" },
  { ad: "Kayısı",  kod: "#FFB86B" },
  { ad: "Mercan",  kod: "#FB7185" },
];

function kartOlustur({ ad, kod }) {
  const kart = document.createElement("button");
  kart.className = "renk-karti";
  kart.style.setProperty("--renk", kod);
  kart.textContent = `${ad} · ${kod}`;

  kart.addEventListener("click", async () => {
    const kopyalandi = await panoyaYaz(kod);
    mesajGoster(kopyalandi ? "Kopyalandı!" : kod);
  });

  return kart;
}

function mesajGoster(metin) {
  const durum = document.querySelector("#durum");
  durum.textContent = metin;
}

function paletGoster(renkler) {
  const alan = document.querySelector("#palet");
  const kartlar = renkler.map(kartOlustur);
  alan.replaceChildren(...kartlar);
}

paletGoster(palet);
