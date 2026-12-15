// Panoya erişim yoksa renk kodu ekranda gösterilir.
export async function panoyaYaz(metin) {
  try {
    await navigator.clipboard.writeText(metin);
    return true;
  } catch {
    return false;
  }
}
