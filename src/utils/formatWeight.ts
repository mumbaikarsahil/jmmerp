const normalizeUnitStr = (str?: string | null) =>
    String(str || "").toLowerCase().trim().replace(/\s+/g, " ");
  
  const cleanNum = (n: number) => parseFloat(Number(n || 0).toFixed(3));
  
  const WEIGHT_REGEX =
    /^([\d.]+)\s*(kg|kgs|kilo|g|gm|gms|gram|grams|l|ltr|ltrs|litre|litres|liter|liters|ml|किलो|ग्रॅम|ग्राम|लिटर)$/i;
  
  export const formatCartWeight = (
    rawQty: number,
    unit?: string | null,
    customSize?: string | null,
    itemName?: string | null
  ): string => {
    const qty = Math.abs(Number(rawQty) || 0);
    const u1 = normalizeUnitStr(unit);
    const u2 = normalizeUnitStr(customSize);
    const nameStr = (itemName || "").toLowerCase();
  
    // 1. Nutmeg / Jayfal special rule (always count in नग + optional total weight)
    if (nameStr.includes("जायफळ") || nameStr.includes("jayfal") || nameStr.includes("nutmeg")) {
      let weightSuffix = "";
      if (u2) {
        const match = u2.match(WEIGHT_REGEX);
        if (match) weightSuffix = ` (${cleanNum(qty * Number(match[1]))}${match[2]})`;
        else weightSuffix = ` (${u2})`;
      }
      return `${cleanNum(qty)} नग${weightSuffix}`;
    }
  
    // 2. Packaged product with explicit size (e.g. "45g", "1 ltr", "1 किलो")
    // ALWAYS puts Size/Weight FIRST, then x Quantity
    if (u2 && WEIGHT_REGEX.test(u2)) {
      return qty > 1 ? `${u2} x ${cleanNum(qty)}` : u2;
    }
  
    // 3. Loose raw material added via Quick Weights (e.g. u1 = "250g", qty = 2)
    // ALWAYS puts Weight FIRST, then x Quantity बॅग
    if (u1 && WEIGHT_REGEX.test(u1)) {
      return qty > 1 ? `${u1} x ${cleanNum(qty)} बॅग` : u1;
    }
  
    // 4. Piece / Packet items
    if (["piece", "nug", "pcs", "pc", "m", "nag", "नग"].includes(u1) || !u1) {
      if (u2) return qty > 1 ? `${u2} x ${cleanNum(qty)}` : u2;
      return `${cleanNum(qty)} pc`;
    }
  
    // 5. Manual loose weight / volume conversions
    if (["kg", "kgs", "kilo", "किलो"].includes(u1)) {
      if (qty > 0 && qty < 1) return `${Math.round(qty * 1000)} g`;
      return `${cleanNum(qty)} kg`;
    }
  
    if (["g", "gm", "gms", "gram", "grams", "ग्रॅम", "ग्राम"].includes(u1)) {
      if (qty >= 1000) return `${cleanNum(qty / 1000)} kg`;
      return `${cleanNum(qty)} g`;
    }
  
    if (["l", "ltr", "ltrs", "litre", "litres", "liter", "liters", "लिटर"].includes(u1)) {
      if (qty > 0 && qty < 1) return `${Math.round(qty * 1000)} ml`;
      return `${cleanNum(qty)} ltr`;
    }
  
    if (u1 === "ml") {
      if (qty >= 1000) return `${cleanNum(qty / 1000)} ltr`;
      return `${cleanNum(qty)} ml`;
    }
  
    return `${cleanNum(qty)} ${u1}`;
  };
