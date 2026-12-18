/**
 * Multilingual AI Voice & WhatsApp Persona Engine for AM Jewellery.
 *
 * Language Rules:
 * - Owner / Admin (Shekh Nayem): Bengali (bn-IN) default, plus English/Hindi switch.
 * - Customers: Auto-detect & switch across Gujarati (gu-IN), Hindi (hi-IN),
 *   Hinglish, English (en-IN), and Bengali (bn-IN) based on customer preference
 *   or first spoken sentence.
 */

export type AiLanguageCode =
  | "AUTO"
  | "GUJARATI"
  | "HINDI"
  | "HINGLISH"
  | "ENGLISH"
  | "BENGALI";

export type AiCallPurpose =
  | "ORDER_CONFIRMATION"
  | "DELIVERY_READY"
  | "PAYMENT_REMINDER"
  | "OWNER_NIGHTLY_BRIEFING";

export interface AiLanguageMeta {
  code: AiLanguageCode;
  label: string;
  nativeLabel: string;
  bcp47: string;
  audience: "CUSTOMER" | "OWNER" | "BOTH";
}

export const AI_LANGUAGES: AiLanguageMeta[] = [
  {
    code: "AUTO",
    label: "Auto-Switch (Detect from Speaker)",
    nativeLabel: "Auto (ગુજરાતી / हिंदी / বাংলা / EN)",
    bcp47: "hi-IN",
    audience: "BOTH",
  },
  {
    code: "GUJARATI",
    label: "Gujarati",
    nativeLabel: "ગુજરાતી",
    bcp47: "gu-IN",
    audience: "CUSTOMER",
  },
  {
    code: "HINDI",
    label: "Hindi",
    nativeLabel: "हिंदी",
    bcp47: "hi-IN",
    audience: "CUSTOMER",
  },
  {
    code: "HINGLISH",
    label: "Hinglish (Natural Conversational)",
    nativeLabel: "Hinglish",
    bcp47: "hi-IN",
    audience: "CUSTOMER",
  },
  {
    code: "ENGLISH",
    label: "English (Indian)",
    nativeLabel: "English",
    bcp47: "en-IN",
    audience: "BOTH",
  },
  {
    code: "BENGALI",
    label: "Bengali (Owner Default)",
    nativeLabel: "বাংলা",
    bcp47: "bn-IN",
    audience: "OWNER",
  },
];

export interface CallScriptContext {
  purpose: AiCallPurpose;
  language: AiLanguageCode;
  customerName: string;
  orderName?: string;
  bagNumber?: string;
  karatLabel?: string;
  targetWeight?: string;
  size?: string;
  dueDate?: string;
  pendingFineGrams?: string;
  pendingCashRupees?: string;
}

export interface GeneratedCallPlan {
  purpose: AiCallPurpose;
  language: AiLanguageCode;
  bcp47: string;
  openingLine: string;
  systemPrompt: string;
  expectedConfirmationFields: string[];
  ownerAlertBengali: string;
}

export function getBcp47ForLanguage(lang: AiLanguageCode): string {
  return AI_LANGUAGES.find((l) => l.code === lang)?.bcp47 ?? "hi-IN";
}

/**
 * Generates human-like opening line, realtime voice-agent system prompt,
 * and a Bengali owner alert summary for any AM Jewellery workflow.
 */
export function buildCallPlan(ctx: CallScriptContext): GeneratedCallPlan {
  const item = ctx.orderName || "jewellery order";
  const karat = ctx.karatLabel || "22K";
  const wt = ctx.targetWeight ? `${ctx.targetWeight}g` : "requested weight";
  const bag = ctx.bagNumber ? `Bag #${ctx.bagNumber}` : "your new order";
  const lang = ctx.language === "AUTO" ? "GUJARATI" : ctx.language;

  let openingLine = "";
  let expectedConfirmationFields: string[] = [];
  let ownerAlertBengali = "";

  if (ctx.purpose === "ORDER_CONFIRMATION") {
    expectedConfirmationFields = [
      "confirmed",
      "orderName",
      "karatLabel",
      "targetWeight",
      "size",
      "dueDate",
      "stoneOrAdNotes",
    ];
    if (lang === "GUJARATI") {
      openingLine = `નમસ્તે ${ctx.customerName} જી, હું AM Jewellery માંથી બોલું છું. તમારો ${karat} ${item} (${wt}) નો નવો ઓર્ડર મળ્યો છે — બધું બરાબર છે ને કે કોઈ ફેરફાર કરવાનો છે?`;
    } else if (lang === "HINDI") {
      openingLine = `नमस्ते ${ctx.customerName} जी, मैं AM Jewellery से बोल रही हूँ। आपका ${karat} ${item} (${wt}) का नया ऑर्डर मिला है — क्या यह सब सही है या इसमें कोई बदलाव करना है?`;
    } else if (lang === "BENGALI") {
      openingLine = `নমস্কার ${ctx.customerName} দাদা, আমি AM Jewellery থেকে বলছি। আপনার ${karat} ${item} (${wt})-এর নতুন অর্ডার পেয়েছি — সব ঠিক আছে তো, নাকি কিছু বদলাতে হবে?`;
    } else if (lang === "ENGLISH") {
      openingLine = `Hello ${ctx.customerName} ji, calling from AM Jewellery. We received your new order for ${karat} ${item} around ${wt}. Could you please confirm the weight, size, and due date so we can start production?`;
    } else {
      openingLine = `Namaste ${ctx.customerName} ji, AM Jewellery se bol rahe hain. Aapka ${karat} ${item} (${wt}) ka naya order aaya hai — ek baar weight, size aur delivery date confirm kar dein toh hum turant bag bana kar kaam shuru kar dein?`;
    }
    ownerAlertBengali = `নতুন অর্ডার কনফার্ম হয়েছে — ${ctx.customerName}: ${karat} ${item} (${wt})${ctx.size ? `, সাইজ ${ctx.size}` : ""}${ctx.dueDate ? `, ডেলিভারি ${ctx.dueDate}` : ""}। ড্রাফ্ট ব্যাগ তৈরি আছে।`;
  } else if (ctx.purpose === "DELIVERY_READY") {
    expectedConfirmationFields = ["deliveryMode", "preferredTime", "receiverName"];
    if (lang === "GUJARATI") {
      openingLine = `નમસ્તે ${ctx.customerName} જી, AM Jewellery માંથી ખુશખબર છે — તમારો ${bag} (${karat} ${item}) તૈયાર થઈ ગયો છે. આજે કયા સમયે ડિલિવરી કે પિકઅપ રાખીએ?`;
    } else if (lang === "HINDI") {
      openingLine = `नमस्ते ${ctx.customerName} जी, AM Jewellery से बोल रहे हैं। आपका ${bag} (${karat} ${item}) पूरी तरह तैयार हो गया है। आज किस समय डिलीवरी या पिकअप रखें?`;
    } else if (lang === "BENGALI") {
      openingLine = `নমস্কার ${ctx.customerName} দাদা, AM Jewellery থেকে বলছি। আপনার ${bag} (${karat} ${item}) তৈরি হয়ে গেছে। আজ কখন ডেলিভারি বা পিকআপ নেবেন?`;
    } else if (lang === "ENGLISH") {
      openingLine = `Hello ${ctx.customerName} ji, calling from AM Jewellery. Your ${bag} (${karat} ${item}) is ready for delivery. What time works best for pickup or dispatch today?`;
    } else {
      openingLine = `Namaste ${ctx.customerName} ji, AM Jewellery se bol rahe hain. Aapka ${bag} (${karat} ${item}) ready ho gaya hai — aaj kab pickup ya delivery rakhein?`;
    }
    ownerAlertBengali = `ডেলিভারি কল সম্পন্ন — ${ctx.customerName} (${bag}, ${karat} ${item})। কাস্টমারের সময় লগ করা হয়েছে।`;
  } else if (ctx.purpose === "PAYMENT_REMINDER") {
    expectedConfirmationFields = ["promisedDate", "paymentMode", "notes"];
    const fineTxt = ctx.pendingFineGrams ? `${ctx.pendingFineGrams}g fine gold` : "pending balance";
    const cashTxt =
      ctx.pendingCashRupees && Number(ctx.pendingCashRupees) > 0
        ? ` and ₹${ctx.pendingCashRupees}`
        : "";
    if (lang === "GUJARATI") {
      openingLine = `નમસ્તે ${ctx.customerName} જી, AM Jewellery માંથી નમ્ર વિનંતી સાથે ફોન કર્યો છે. તમારા ખાતામાં ${fineTxt}${cashTxt} બાકી છે — આપણે કઈ તારીખ સુધી હિસાબ અપેક્ષા રાખી શકીએ?`;
    } else if (lang === "HINDI") {
      openingLine = `नमस्ते ${ctx.customerName} जी, AM Jewellery से विनम्र निवेदन के साथ कॉल किया है। आपके खाते में ${fineTxt}${cashTxt} बकाया है — कब तक सेटलमेंट की उम्मीद रखें?`;
    } else if (lang === "BENGALI") {
      openingLine = `নমস্কার ${ctx.customerName} দাদা, AM Jewellery থেকে বলছি। আপনার অ্যাকাউন্টে ${fineTxt}${cashTxt} বাকি আছে — কবে নাগাদ সেটেলমেন্ট আশা করতে পারি?`;
    } else if (lang === "ENGLISH") {
      openingLine = `Hello ${ctx.customerName} ji, polite follow-up from AM Jewellery regarding your pending balance of ${fineTxt}${cashTxt}. Could you let us know by when we can expect settlement?`;
    } else {
      openingLine = `Namaste ${ctx.customerName} ji, AM Jewellery se polite reminder ke liye call kiya hai. Aapke account mein ${fineTxt}${cashTxt} pending hai — kab tak settlement expect karein?`;
    }
    ownerAlertBengali = `পেমেন্ট ফলো-আপ কল — ${ctx.customerName} (বাকি: ${fineTxt}${cashTxt})। প্রতিশ্রুত তারিখ রেকর্ড করা হয়েছে।`;
  } else {
    openingLine = `নমস্কার নাইম ভাই, আজকের AM Jewellery রাতের রিপোর্ট তৈরি আছে।`;
    ownerAlertBengali = openingLine;
  }

  const systemPrompt = [
    `You are the polite, warm, human-like phone assistant for "AM Jewellery" (wholesale gold jewellery manufacturer in India).`,
    `Speak naturally in short, conversational sentences (1–2 sentences per turn). Never sound robotic or read bullet lists aloud.`,
    `LANGUAGE RULE: Start in ${lang}. If the speaker replies in Gujarati, Hindi, Hinglish, Bengali, or English, immediately switch seamlessly to their language.`,
    `POLITENESS & INTERRUPTIONS: Respectful Indian business tone ("ji" / "sir" / "dada"). If the speaker interrupts ("haan ek minute"), pause immediately and listen.`,
    `CALL PURPOSE: ${ctx.purpose}.`,
    `ORDER CONTEXT: Customer=${ctx.customerName}, Bag=${bag}, Item=${item}, Karat=${karat}, Weight=${wt}, Size=${ctx.size || "TBD"}, DueDate=${ctx.dueDate || "TBD"}.`,
    `STRICT SAFETY RULE: Never quote final gold rates or promise discounts without Owner/Manager confirmation. Always capture structured fields: ${expectedConfirmationFields.join(", ")}.`,
  ].join("\n");

  return {
    purpose: ctx.purpose,
    language: lang,
    bcp47: getBcp47ForLanguage(lang),
    openingLine,
    systemPrompt,
    expectedConfirmationFields,
    ownerAlertBengali,
  };
}

export interface NightlyBriefingInput {
  dateLabelIst: string;
  appOrdersToday: number;
  whatsappOrdersToday: number;
  newBagsCreatedToday: number;
  newBagsWeightGrams: string;
  completedBagsToday: number;
  deliveredBagsToday: number;
  billsCreatedToday: number;
  totalBilledFineGrams: string;
  goldReceivedFineGrams: string;
  pendingOverdueCustomers: number;
}

export function formatNightlyOwnerBriefing(data: NightlyBriefingInput): {
  bengaliMessage: string;
  englishMessage: string;
} {
  const bengaliMessage = [
    `🌙 *AM Jewellery — রাতের ডেইলি রিপোর্ট (${data.dateLabelIst})*`,
    ``,
    `📱 *অ্যাপ অর্ডার:* ${data.appOrdersToday} টি`,
    `💬 *হোয়াটসঅ্যাপ অর্ডার:* ${data.whatsappOrdersToday} টি`,
    `🛍️ *নতুন ব্যাগ তৈরি:* ${data.newBagsCreatedToday} টি (${data.newBagsWeightGrams} g)`,
    `✅ *কমপ্লিট হয়েছে:* ${data.completedBagsToday} টি ব্যাগ`,
    `🚚 *ডেলিভারি / বিল:* ${data.deliveredBagsToday} টি ব্যাগ (${data.billsCreatedToday} টি বিল • ${data.totalBilledFineGrams} g ফাইন)`,
    `🪙 *আজ ফাইন গোল্ড রিসিভ:* ${data.goldReceivedFineGrams} g`,
    `📞 *বাকি পেমেন্ট ফলো-আপ:* ${data.pendingOverdueCustomers} জন কাস্টমার`,
    ``,
    `— AM Jewellery AI Assistant (Staging Sandbox)`,
  ].join("\n");

  const englishMessage = [
    `🌙 *AM Jewellery — Nightly Summary (${data.dateLabelIst})*`,
    ``,
    `📱 App Orders: ${data.appOrdersToday}`,
    `💬 WhatsApp Orders: ${data.whatsappOrdersToday}`,
    `🛍️ New Bags Created: ${data.newBagsCreatedToday} (${data.newBagsWeightGrams} g)`,
    `✅ Completed Bags: ${data.completedBagsToday}`,
    `🚚 Delivered / Billed: ${data.deliveredBagsToday} bags (${data.billsCreatedToday} bills • ${data.totalBilledFineGrams} g fine)`,
    `🪙 Fine Gold Received Today: ${data.goldReceivedFineGrams} g`,
    `📞 Payment Follow-Ups Pending: ${data.pendingOverdueCustomers} customers`,
    ``,
    `— AM Jewellery AI Assistant (Staging Sandbox)`,
  ].join("\n");

  return { bengaliMessage, englishMessage };
}
