export type SupportedLanguage = 'en' | 'hi';

export function detectLanguage(text: string): SupportedLanguage {
  // Devanagari Unicode block: \u0900-\u097F
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi';
  }
  // Common Romanized Hindi markers when clearly Hindi phrasing
  const romanHindiPattern =
    /\b(kya|kab|kaise|kahan|kitna|kitne|mera|meri|mere|khula|band|dukaan|dukan|samay|bhav|kimat|daam|batao|bataiye|madad|dhanyavad|shukriya|chahiye)\b/i;
  if (romanHindiPattern.test(text)) {
    return 'hi';
  }
  return 'en';
}

export function isOrderQuestion(text: string): boolean {
  const lower = text.toLowerCase();

  // Explicit policy questions should be answered from knowledge, not treated as an order lookup
  const policyIndicators = /\b(return policy|refund policy|exchange policy|shipping policy|warranty policy|how to order|delivery charges|delivery fee)\b/i;
  if (policyIndicators.test(lower) && !/\b(my order|order id|order number|order #|ord-|dec-)\b/i.test(lower)) {
    return false;
  }

  const orderPatterns = [
    /\b(my order|order status|track(?:ing)? (?:my )?order|where is my order|order number|order id|order #)\b/i,
    /\b(cancel(?:lation)? (?:of )?my order|modify my order|dispatch(?:ed)?|shipment status|delivery status)\b/i,
    /(मेरा ऑर्डर|ऑर्डर नंबर|ऑर्डर स्टेटस|डिलीवरी कब|मेरा आर्डर)/
  ];

  return orderPatterns.some((re) => re.test(text));
}

export function extractOrderNumber(text: string): string | null {
  // Match explicit prefixes like ORD-12345, DEC-2026-01, #123456, "order number is ABC1234"
  const explicitMatch = text.match(
    /(?:order\s*(?:no\.?|number|id|#)?\s*[:=\-#]?\s*|#)([A-Z0-9][A-Z0-9\-_]{3,24})/i
  );
  if (explicitMatch && /\d/.test(explicitMatch[1])) {
    return explicitMatch[1].toUpperCase();
  }

  // Match standalone alphanumeric order codes containing at least one digit (e.g. ORD-9876, 12345678, DEC12345)
  const tokens = text.trim().split(/[\s,;]+/);
  for (const rawToken of tokens) {
    const token = rawToken.replace(/^[#([{'"`]+|[)\]}'",.?!]+$/g, '');
    if (
      token.length >= 4 &&
      token.length <= 32 &&
      /^[A-Za-z0-9\-_]+$/.test(token) &&
      /\d/.test(token) &&
      !/^(19|20)\d{2}$/.test(token) // avoid bare years
    ) {
      return token.toUpperCase();
    }
  }

  return null;
}

export function isMedicalOrInjuryQuestion(text: string): boolean {
  const medicalPattern =
    /\b(diagnos[ei]|medicine|medication|tablet|painkiller|dosage|prescription|fracture|sprain treatment|torn ligament|ACL tear|treat my injury|doctor|medical advice|physiotherapy plan|swelling treatment|first aid for)\b/i;
  const hindiMedical = /(चोट का इलाज|दवाई|दवा|डॉक्टर|दर्द की गोली|फ्रैक्चर|मोच का इलाज)/;
  return medicalPattern.test(text) || hindiMedical.test(text);
}
