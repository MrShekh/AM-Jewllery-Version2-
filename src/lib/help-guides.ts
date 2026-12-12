import {
  normalizeSearchText,
  scoreSearchCandidate,
  smartFilterAndRank,
  WeightedSearchField,
} from "@/lib/smart-search";

export type HelpCategoryId =
  | "ALL"
  | "PROCESS"
  | "SHEETS"
  | "MELT_CANCEL"
  | "BILLING"
  | "STOCK_KARIGAR"
  | "TOOLS";

export type HelpLang = "en" | "hinglish";

export interface HelpGuideItem {
  id: string;
  category: Exclude<HelpCategoryId, "ALL">;
  popular?: boolean;
  routeHref?: string;
  routeLabel?: {
    en: string;
    hinglish: string;
  };
  keywords: string[];
  title: {
    en: string;
    hinglish: string;
  };
  summary: {
    en: string;
    hinglish: string;
  };
  steps: {
    en: string[];
    hinglish: string[];
  };
  importantNote: {
    type: "TIP" | "WARNING";
    en: string;
    hinglish: string;
  };
}

export const HELP_CATEGORIES: Array<{
  id: HelpCategoryId;
  label: { en: string; hinglish: string };
}> = [
  { id: "ALL", label: { en: "All Topics", hinglish: "Sabhi Topics" } },
  { id: "PROCESS", label: { en: "Process Entry", hinglish: "Process Entry" } },
  {
    id: "SHEETS",
    label: { en: "Sheets & Folders", hinglish: "Sheets / Folders" },
  },
  {
    id: "MELT_CANCEL",
    label: { en: "Melt & Cancel", hinglish: "Melt / Cancel" },
  },
  { id: "BILLING", label: { en: "Billing & Advance", hinglish: "Bill / Advance" } },
  {
    id: "STOCK_KARIGAR",
    label: { en: "Stock & Karigar", hinglish: "Stock / Karigar" },
  },
  { id: "TOOLS", label: { en: "App, QR & Print", hinglish: "App / QR / Print" } },
];

export const HELP_GUIDES: HelpGuideItem[] = [
  {
    id: "new-order-give-work",
    category: "PROCESS",
    routeHref: "/orders/new",
    routeLabel: { en: "Open New Order", hinglish: "New Order Kholein" },
    keywords: [
      "new order",
      "create bag",
      "naya order",
      "bag banana",
      "give work",
      "filing in",
      "karigar ko sona dena",
      "initial issue",
      "start order",
    ],
    title: {
      en: "Creating a New Bag & Giving First Gold to Karigar",
      hinglish: "Naya Bag Banana aur Karigar ko Pehla Gold Dena",
    },
    summary: {
      en: "Create the bag first, then issue gold from Admin Stock inside Filing (or the first stage).",
      hinglish:
        "Pehle naya bag banaiye, phir Orders mein jaakar Filing (ya pehli stage) par gold issue kijiye.",
    },
    steps: {
      en: [
        "Click '+ New Order' (or Orders -> New Order), select Customer, Karat/Purity, Order Name, Bag Number, and processes needed (Filing, Free Polish, Setting, Final Polish).",
        "Click 'Create Order' (gold is NOT deducted yet until you issue it in the next step).",
        "Open the Bag in 'Orders' -> Stage 1 (Filing) -> 'Give Work (IN)'.",
        "Choose the Karigar and enter the gold weight given -> click 'Give Work'. Admin Stock updates automatically.",
      ],
      hinglish: [
        "'+ New Order' kholein, Customer, Karat, Order Name, Bag Number aur stages (Filing, Free Polish, Setting, Final Polish) select karke bag banayein.",
        "Bag banne par abhi stock se gold nahi kat-ta.",
        "Ab 'Orders' mein woh Bag kholein -> Stage 1 (Filing) -> 'Give Work (IN)' par click karein.",
        "Karigar choose karein aur diya hua gold weight daal kar 'Give Work' dabaiye — Admin Stock se gold automatically minus ho jayega.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "You can also enter Filing IN and Filing OUT together in 'Receive Work (OUT)' on the first stage — it deducts gold from Admin Stock automatically.",
      hinglish:
        "Pehli stage par agar kaam complete aaya ho toh sidha 'Receive Work (OUT)' mein IN aur OUT dono bhar kar bhi save kar sakte hain.",
    },
  },
  {
    id: "add-extra-gold",
    category: "PROCESS",
    popular: true,
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "extra gold",
      "additional gold",
      "add gold",
      "aur sona dena",
      "lock add",
      "kadi",
      "chain",
      "more gold",
      "add weight",
      "filing add",
    ],
    title: {
      en: "Adding Extra Gold During Filing or Any Other Stage",
      hinglish: "Filing ya Kisi Bhi Stage par Extra Gold Add Karna",
    },
    summary: {
      en: "Use 'More Options' -> 'Add Gold from Admin Stock' so Admin Stock and bag IN weight stay synced.",
      hinglish:
        "'More Options' -> 'Add Gold from Admin Stock' use karein taaki Admin Stock aur bag ka IN weight dono sahi update hon.",
    },
    steps: {
      en: [
        "Open the Bag -> click the stage where extra gold is needed (e.g. Filing or Setting).",
        "Look above the Karigar dropdown on the right side and click 'More Options (Date / Quick-Add / Partial)'.",
        "Click '+ Add Gold from Admin Stock', enter the extra grams added, and save.",
        "The 'Current IN' weight updates immediately on both the Stage card (left) and IN input (right).",
      ],
      hinglish: [
        "Bag khol kar jis stage par aur gold chahiye (jaise Filing ya Setting) uspe click karein.",
        "Upar right side mein 'More Options (Date / Quick-Add / Partial)' par click karein.",
        "'+ Add Gold from Admin Stock' mein extra weight (g) bhar kar save karein.",
        "Left card aur right side ka 'Current IN' weight turant update ho jayega.",
      ],
    },
    importantNote: {
      type: "WARNING",
      en: "Never just overwrite the 'IN (g)' box manually to add gold — always use '+ Add Gold from Admin Stock' so Admin Locker Stock deducts correctly.",
      hinglish:
        "Sirf haath se 'IN (g)' box badal kar gold na badhayein — hamesha '+ Add Gold from Admin Stock' use karein warna Admin Stock galat dikhayega.",
    },
  },
  {
    id: "partial-return",
    category: "PROCESS",
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "partial return",
      "half complete",
      "adhoora",
      "do tukde",
      "baki karigar ke paas",
      "custody",
      "half gold returned",
      "still with karigar",
    ],
    title: {
      en: "Partial Return (Only Some Pieces/Weight Came Back)",
      hinglish: "Partial Return (Aadha Kaam Aaya, Baaki Karigar ke Paas Hai)",
    },
    summary: {
      en: "Use 'Partial Return' inside 'More Options' when part of the gold stays with the karigar.",
      hinglish:
        "Jab karigar aadha piece ya aadha gold wapas de aur baaki uske paas bacha ho toh 'Partial Return' use karein.",
    },
    steps: {
      en: [
        "Open the Bag and click the active stage -> click 'More Options (Date / Quick-Add / Partial)'.",
        "Enable 'Partial Return (Keep Process Open)' — the 'Close & Move Next' toggle turns off automatically.",
        "Enter the returned weight in 'OUT (g)' and the gold still remaining with the karigar in 'Gold Remaining with Karigar (g)'.",
        "Click 'Confirm Return'. Remaining custody stays on the karigar until the final return closes that stage.",
      ],
      hinglish: [
        "Bag mein stage khol kar 'More Options (Date / Quick-Add / Partial)' par click karein.",
        "'Partial Return (Keep Process Open)' tick karein.",
        "Jo weight wapas aaya woh 'OUT (g)' mein aur jo karigar ke paas bacha hai woh 'Gold Remaining with Karigar' mein daalein.",
        "'Confirm Return' dabaiye — bacha hua sona karigar ke custody mein rahega jab tak stage close na ho.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "If you later move the bag to another month folder before closing the remaining part, each visit's loss is tracked in the folder where it was closed.",
      hinglish:
        "Agar aadha kaam is mahine aur baaki agle mahine complete ho toh dono ki loss alag-alag folder mein cleanly track hoti hai.",
    },
  },
  {
    id: "meena-weight",
    category: "PROCESS",
    popular: true,
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "meena",
      "color",
      "enamel",
      "outsource meena",
      "meena added",
      "extra weight meena",
      "billing meena minus",
      "non gold",
    ],
    title: {
      en: "Adding Meena (Color Weight) & Subtracting at Finish/Bill",
      hinglish: "Meena (Color) Weight Add Karna aur Finish / Bill par Minus Karna",
    },
    summary: {
      en: "Meena increases the piece's gross weight without adding gold — tracked in the pink Meena box.",
      hinglish:
        "Meena se item ka wajan badhta hai par sona nahi badhta — iske liye pink 'Meena Added (g)' box use karein.",
    },
    steps: {
      en: [
        "Open the Bag at the stage returning from Meena work (e.g. Filling OUT 4.000g -> Free Polish OUT or next stage 4.500g).",
        "Enter the 'Meena Added (g)' weight in the pink 'Meena Added (g)' box (e.g. 0.500).",
        "Or type the higher 'OUT (g)' directly and tick 'Mark extra +0.500g as Meena (Non-Gold)' when prompted.",
        "At Finish and Billing, AD/KL stones AND Meena weight are automatically subtracted so the customer only pays gold weight for real gold.",
      ],
      hinglish: [
        "Jis stage par Meena lag kar wajan badha ho (jaise 4.000g se 4.500g), wahan pink 'Meena Added (g)' box mein 0.500 daalein.",
        "Ya phir sidha badha hua 'OUT (g)' likh kar niche 'Mark extra as Meena (Non-Gold)' tick rehne dein.",
        "Finish aur Bill banate waqt software AD/KL ke saath Meena weight bhi automatically minus kar dega.",
        "Admin Gold Stock aur karigar loss mein koi double counting nahi hoti.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Inside Billing, you can also adjust/edit Meena weight just like AD/KL Stone weight on any bill line.",
      hinglish:
        "Bill banate time bhi aap AD/KL stone ki tarah Meena weight check ya adjust kar sakte hain.",
    },
  },
  {
    id: "wrong-stone-reset",
    category: "PROCESS",
    popular: true,
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "wrong stone",
      "ad weight wrong",
      "galat stone",
      "patthar galat",
      "resetting",
      "re-setting",
      "removed old stone",
      "repair setting",
      "change stone",
      "613",
    ],
    title: {
      en: "Wrong AD/KL Stone Entered — Re-Setting & Changing Stone Weight",
      hinglish: "Setting mein Galat Stone / AD Weight Pad Gaya — Re-Setting Kaise Karein",
    },
    summary: {
      en: "Send back to Setting, type the taken-out stone in 'Removed Old Stone (g)', and enter new AD/KL.",
      hinglish:
        "Bag ko wapas Setting par bhejein, nikala gaya purana stone 'Removed Old Stone (g)' mein likhein, aur naya stone daalein.",
    },
    steps: {
      en: [
        "If the bag is closed in another stage (e.g. Final Polish), enter its OUT and pick 'Send Next To -> Setting' + tick 'Mark as Repairing' (or use 'Fix / More Actions -> Reopen Stage').",
        "Inside Setting, DO NOT manually edit 'Setting IN (g)' — keep the auto-filled gross weight (it includes old stones already in the piece).",
        "In the red 'Removed Old Stone (g)' box, enter the old stone weight that was removed (e.g. 0.703).",
        "Enter the new stone weight in 'AD weight added (g)' and actual scale weight in 'Setting OUT (g)' -> Confirm Return.",
      ],
      hinglish: [
        "Agar bag Final Polish ya kisi aur stage par hai, toh uska OUT daal kar 'Send Next To -> Setting' select karein aur 'Mark as Repairing' tick karein.",
        "Setting khulne par 'Setting IN (g)' ko haath se mat badlein — jo likha hai woh sahi hai (usme purana stone shamil hai).",
        "Laal wale 'Removed Old Stone (g)' box mein nikala hua purana stone weight likhein (jaise 0.703).",
        "Naya stone 'AD weight added (g)' mein aur tol ka naya weight 'Setting OUT (g)' mein daal kar Confirm karein.",
      ],
    },
    importantNote: {
      type: "WARNING",
      en: "Never change 'Setting IN (g)' back to pre-loss gold weight during re-setting, or the previous month's loss will get counted twice.",
      hinglish:
        "Re-setting ke waqt 'Setting IN (g)' kam mat kijiye, warna purani loss do baar jud jayegi. Software khud net gold nikal leta hai.",
    },
  },
  {
    id: "save-move-sheets",
    category: "SHEETS",
    popular: true,
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "dec 2026",
      "active sheet",
      "folder",
      "sheet",
      "save to folder",
      "move bag",
      "next month",
      "mahina change",
      "naya mahina",
      "dropdown",
    ],
    title: {
      en: "Monthly Folders (Dec 2026 -> Active Sheet) & Moving Bags",
      hinglish: "Mahine ke Folders (Dec 2026 -> Active Sheet) aur Bag Move Karna",
    },
    summary: {
      en: "Save finished months to a folder, and move carry-forward bags to 'Active Sheet' anytime.",
      hinglish:
        "Purane mahine ka kaam folder mein save karein, aur jo bag is mahine chal raha hai use 'Active Sheet' mein move kar dein.",
    },
    steps: {
      en: [
        "In Orders, use the Folder dropdown at the top ('Active Sheet' or 'Dec 2026') to view that folder's bags.",
        "To start a fresh month cleanly: click 'Save to Folder' and give a name (e.g. 'Jan 2027'). Current bags archive into that folder.",
        "To bring any bag from 'Dec 2026' into 'Active Sheet' (for finishing work this month): use the folder dropdown on that bag's row or inside its modal and select 'Active Sheet'.",
        "Moving a bag between folders has ZERO effect on Admin Gold Stock.",
      ],
      hinglish: [
        "Orders page par upar Folder dropdown se 'Active Sheet' ya 'Dec 2026' switch karke bags dekh sakte hain.",
        "Mahina band karne par 'Save to Folder' dabaiye aur naam dein — purane bags us folder mein safe save ho jayenge aur 'Active Sheet' saaf ho jayegi.",
        "Agar Dec 2026 ka koi bag abhi process hona baki hai, toh uske aage wale folder dropdown se 'Active Sheet' select kar lein.",
        "Bag ko folder mein idhar-udhar move karne se Admin Gold Stock par koi asar nahi padta.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Moving a bag to 'Active Sheet' only puts its upcoming new process entries in 'Active Sheet' — already-completed Dec 2026 losses stay locked in 'Dec 2026'.",
      hinglish:
        "Bag ko 'Active Sheet' mein lane se sirf aane wale naye process ki loss Active Sheet mein aayegi — purane process ki loss Dec 2026 mein hi rahegi.",
    },
  },
  {
    id: "split-loss-sheets",
    category: "SHEETS",
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "which sheet",
      "kis folder me loss",
      "split loss",
      "half loss dec",
      "tab 2",
      "wrong folder loss",
      "karigar folder",
      "loss folder change",
    ],
    title: {
      en: "Checking Which Folder Tracked a Loss & Fixing Loss Folder",
      hinglish: "Kis Process ki Loss Kis Folder Mein Gayi — Dekhna aur Change Karna",
    },
    summary: {
      en: "Tab 1 shows folder badges on each stage; Tab 2 lets you move an individual loss record's folder.",
      hinglish:
        "Tab 1 par har stage ke paas folder tag dikhta hai, aur Tab 2 mein kisi bhi ek loss ka folder badla ja sakta hai.",
    },
    steps: {
      en: [
        "Open the Bag -> on '1. Process Entry & Completion', each stage card shows an amber badge ('Dec 2026') or blue badge ('Active Sheet') right next to CLOSED.",
        "If one stage has multiple visits across different months, each Visit chip also shows its own folder badge.",
        "To change the folder of a single past loss (e.g. Setting was mistakenly saved in Active Sheet instead of Dec 2026): open Tab '2. Weight Reconciliation & Ledger'.",
        "In 'Process Loss Records', change the Folder dropdown on that row — Karigar profile and Sheet totals update immediately with zero stock impact.",
      ],
      hinglish: [
        "Bag kholein -> Tab 1 mein har Stage card par 'CLOSED' ke paas badge dikhega ('Dec 2026' ya 'Active Sheet').",
        "Right side mein har 'Visit (Closed)' ke saath bhi uska folder badge dikhta hai.",
        "Agar galti se kisi ek process ki loss galat folder mein save ho gayi ho, toh Tab '2. Weight Reconciliation & Ledger' kholein.",
        "'Process Loss Records' table mein us line ka Folder dropdown badal dein — turant sahi folder mein shift ho jayega.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Always move the bag to the target folder BEFORE posting a process return so the loss lands in the right folder automatically.",
      hinglish:
        "Koshish karein ki naya process entry karne se PEHLE bag ko sahi folder mein move kar lein.",
    },
  },
  {
    id: "melt-to-stock",
    category: "MELT_CANCEL",
    popular: true,
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "melt",
      "galaya",
      "gala diya",
      "melted",
      "cancel and melt",
      "fine stock",
      "479",
      "broken piece",
      "wapas stock",
      "gala kar",
    ],
    title: {
      en: "Order Cancelled & Melted Back to Stock (Fine or Karat)",
      hinglish: "Order Cancel Karke Gala Diya — Stock (Fine ya Karat) Mein Wapas Lena",
    },
    summary: {
      en: "Use 'Melt to Stock' (NOT Delete & Rollback) so remaining gold enters Fine/Karat stock while keeping all Karigar losses intact.",
      hinglish:
        "Kisi order ko cancel karke galane par 'Melt to Stock' dabaiye — bacha sona stock mein aayega aur karigar ki purani loss safe rahegi.",
    },
    steps: {
      en: [
        "Open the Bag in Orders (works for both IN_PROCESS and COMPLETED unbilled bags).",
        "Click the orange 'Melt to Stock' button at the top right of the bag window.",
        "Choose where to add the melted gold: 'Same Karat' (e.g. 9K/22K), 'Fine Gold (Direct 100%)', or 'Other Karat'.",
        "Check/edit 'Actual Melted Weight Returned (g)' (if melting lost a few mg, enter exact scale weight) -> click 'Confirm Melt & Return to Stock'.",
      ],
      hinglish: [
        "Orders mein woh Bag kholein (chahe In Process ho ya Completed, bas unbilled hona chahiye).",
        "Upar orange colour ka 'Melt to Stock' button dabaiye.",
        "Chunein ki sona kisme daalna hai: 'Same Karat' (22K/9K), 'Fine Gold (Direct)', ya 'Other Karat'.",
        "Galane ke baad jo asli tol aaya woh 'Actual Melted Weight' mein likhein (2-5mg kam bhi ho chalega) -> 'Confirm Melt & Return to Stock' dabaiye.",
      ],
    },
    importantNote: {
      type: "WARNING",
      en: "Do NOT click red 'Delete & Rollback Gold' for a melted piece! Delete erases Karigar losses too. Always use orange 'Melt to Stock' when karigars already worked on the bag.",
      hinglish:
        "Galaye hue item par laal wala 'Delete & Rollback Gold' mat dabaiye — woh karigar ki asli loss bhi mita deta hai! Hamesha 'Melt to Stock' use karein.",
    },
  },
  {
    id: "delete-vs-melt",
    category: "MELT_CANCEL",
    routeHref: "/production-register",
    routeLabel: { en: "Open Orders", hinglish: "Orders Kholein" },
    keywords: [
      "delete order",
      "rollback gold",
      "mistake bag",
      "wrong order created",
      "duplicate bag delete",
      "cancel order",
      "difference melt delete",
    ],
    title: {
      en: "Difference Between 'Melt to Stock' and 'Delete & Rollback Gold'",
      hinglish: "'Melt to Stock' aur 'Delete & Rollback Gold' Mein Kya Farak Hai?",
    },
    summary: {
      en: "Use 'Delete & Rollback Gold' ONLY when a bag was created by mistake; use 'Melt to Stock' when real work & loss already happened.",
      hinglish:
        "Galti se bag ban gaya ho toh 'Delete & Rollback'; agar karigar ne kaam kiya aur item galaya gaya toh 'Melt to Stock'.",
    },
    steps: {
      en: [
        "Use 'Delete & Rollback Gold' (Red) ONLY when the bag was entered by mistake/duplicate and no real work should remain — it returns 100% issued gold to Admin Stock and wipes all losses on that bag.",
        "Use 'Melt to Stock' (Orange) when karigars actually worked on the piece (so their process losses must stay on their account), and only the leftover piece was melted back to Fine or Karat stock.",
        "If an order has no gold issued yet and just needs cancellation, go to Tab '2. Weight Reconciliation & Ledger' -> bottom 'Cancel Order'.",
      ],
      hinglish: [
        "Red 'Delete & Rollback Gold' sirf tab use karein jab bag galti se ya duplicate ban gaya ho — isse poora gold Admin Stock mein wapas jata hai aur karigar loss hat jati hai.",
        "Orange 'Melt to Stock' tab use karein jab karigar ka kaam aur loss asli hai, bas order cancel hokar piece gala diya gaya.",
        "Agar bag mein gold issue hi nahi hua hai toh Tab 2 ke niche 'Cancel Order' se cancel kar sakte hain.",
      ],
    },
    importantNote: {
      type: "WARNING",
      en: "Never delete a bag whose karigar losses were already settled in Karigar Recovery — reverse recovery first if deleting by mistake.",
      hinglish:
        "Jis bag ki loss recovery karigar se ho chuki ho, use Delete nahi kar sakte.",
    },
  },
  {
    id: "create-edit-bill",
    category: "BILLING",
    routeHref: "/billing",
    routeLabel: { en: "Open Bills", hinglish: "Bills Kholein" },
    keywords: [
      "bill",
      "invoice",
      "create bill",
      "edit bill",
      "cancel bill",
      "making charge",
      "wastage",
      "ghat",
      "ready to bill",
      "pdf",
      "whatsapp",
    ],
    title: {
      en: "Creating, Editing, Downloading PDF & Cancelling Bills",
      hinglish: "Bill Banana, Edit Karna, PDF Nikalna aur Cancel Karna",
    },
    summary: {
      en: "Mark bags Ready/Complete first, create combined customer bills in Bills, and edit anytime without double counting.",
      hinglish:
        "Bag ko pehle Complete karein, phir Bills mein jaakar bill banayein. Zaroorat padne par Edit ya Cancel bhi kar sakte hain.",
    },
    steps: {
      en: [
        "In Orders, once all stages are closed, click 'Mark Ready / Complete Order' on the left panel (moves piece to Ready to Bill).",
        "Go to 'Bills' -> select the Customer -> tick the ready bag(s) to include -> enter Making % / Stone / Meena adjustments -> click 'Post Bill & Deliver'.",
        "To add/remove a bag or fix making/stone on an already-posted bill: open the bill and click 'Edit Bill' (automatically updates delivery & balance).",
        "To redo a bill completely, click 'Cancel Bill' — the bags become 'Bill Reversed' and ready to bill again cleanly.",
      ],
      hinglish: [
        "Orders mein sab stage close hone ke baad left side se 'Mark Ready / Complete Order' dabaiye.",
        "'Bills' page par Customer chunein -> ready bags tick karein -> Making % / Stone / Meena check karke 'Post Bill & Deliver' dabaiye.",
        "Bane hue bill mein bag add/remove ya correction karna ho toh 'Edit Bill' dabaiye — stock aur balance apne aap sync ho jata hai.",
        "Poora bill galat ho gaya ho toh 'Cancel Bill' karein — bags wapas naye bill ke liye khul jayenge.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Wait until Final Polish is closed and you click 'Mark Ready / Complete Order', or the bag will not show under 'Ready to Bill'.",
      hinglish:
        "Jab tak 'Mark Ready / Complete Order' nahi dabayenge, bag Billing list mein nahi dikhega.",
    },
  },
  {
    id: "customer-gold-advance",
    category: "BILLING",
    routeHref: "/billing",
    routeLabel: { en: "Open Bills", hinglish: "Bills Kholein" },
    keywords: [
      "customer gold",
      "jama",
      "advance",
      "payment",
      "fine received",
      "receipt",
      "baki",
      "hisab",
      "cash receipt",
      "customer balance",
    ],
    title: {
      en: "Receiving Customer Gold (Fine / Karat / Advance) & Cash",
      hinglish: "Customer se Gold Jama Lena (Fine / Karat / Advance) aur Cash Entry",
    },
    summary: {
      en: "Record customer gold or cash receipts in Bills — extra gold automatically becomes Customer Advance until billed.",
      hinglish:
        "Customer ka jama gold ya cash 'Bills' page par dalein. Extra jama gold apne aap Customer Advance mein dikhega.",
    },
    steps: {
      en: [
        "Open 'Bills' -> select the Customer (or use the quick '+ Gold Receipt' / '+ Cash Receipt' buttons).",
        "Enter the gold weight & purity/touch received (e.g. 100% Fine or 22K mixed gold).",
        "If the customer owes unpaid bills, it settles oldest bills first (or chosen bill); any extra stays as 'Customer Advance'.",
        "When posting a new bill later, keep 'Apply Customer Advance' ticked to deduct their advance automatically.",
      ],
      hinglish: [
        "'Bills' mein Customer select karein aur '+ Gold Receipt' (ya Cash Receipt) par click karein.",
        "Customer ne jo sona diya uska wajan aur touch % (jaise 100% Fine ya 92%) daal kar save karein.",
        "Agar purana bill baki hai toh usme jama ho jayega, aur agar zyada sona diya hai toh woh 'Customer Advance' ban jayega.",
        "Agla bill banate waqt 'Apply Advance' tick rakhein — advance apne aap bill se kat jayega.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Customer Advance gold sits physically in your locker (included in 'In Locker' total), and moves into Admin's Own Stock once applied to a posted bill.",
      hinglish:
        "Customer Advance ka sona aapke locker mein rehta hai ('In Locker' mein dikhta hai), aur jab bill banta hai tab woh Admin ka apna stock ban jata hai.",
    },
  },
  {
    id: "admin-stock-cards",
    category: "STOCK_KARIGAR",
    popular: true,
    routeHref: "/stock",
    routeLabel: { en: "Open Gold Stock", hinglish: "Gold Stock Kholein" },
    keywords: [
      "direct fine",
      "admin stock",
      "locker",
      "customer advance",
      "why direct fine low",
      "stock cards",
      "convert fine to karat",
      "sell gold",
      "gold stock",
    ],
    title: {
      en: "Understanding Admin Stock Cards (Locker, Admin Own, Direct Fine & Advance)",
      hinglish: "Gold Stock Samajhna (Locker, Admin Stock, Direct Fine aur Customer Advance)",
    },
    summary: {
      en: "Know the difference between Physical Locker Gold, Admin's Own Stock, Direct Fine Gold, and Customer Advance.",
      hinglish:
        "Locker ka total sona, Admin ka apna sona, Direct Fine Gold aur Customer Advance mein kya farak hai.",
    },
    steps: {
      en: [
        "'In Locker (All Purities, Fine)' = TOTAL gold physically sitting inside your locker (Admin's gold + Customer Advance gold).",
        "'Customer Advance (Fine Gold)' = Unused gold customers gave you before their bills are posted.",
        "'Admin's Own Net Stock' = Locker total MINUS Customer Advances (your own net stock, across Direct Fine + all 22K/18K/9K karats).",
        "'Admin Fine Gold (Direct)' = Only Admin's own un-converted 100% pure fine gold (if customer gave advance fine, it sits in Customer Advance until billed or converted).",
      ],
      hinglish: [
        "'In Locker (All Purities)' = Aapke locker mein abhi physically total kitna sona rakha hai (apna + customer advance milakar).",
        "'Customer Advance' = Customers ka diya hua advance sona jiska bill abhi banna baki hai.",
        "'Admin's Own Net Stock' = Locker mein se Customer Advance ghatane ke baad aapka apna net stock (Fine + saare Karats).",
        "'Admin Fine Gold (Direct)' = Sirf aapka apna 100% Fine gold jo abhi kisi karat mein convert nahi hua hai.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Use 'Convert Fine -> Karat' to turn Fine Gold into 22K/18K/9K before issuing to Filing, and 'Add / Remove Gold' for new purchases or manual adjustments.",
      hinglish:
        "Filing mein 22K/18K sona dene se pehle 'Convert Fine -> Karat' button se Fine ko Karat mein convert kar sakte hain.",
    },
  },
  {
    id: "karigar-recovery",
    category: "STOCK_KARIGAR",
    routeHref: "/karigars",
    routeLabel: { en: "Open Karigars", hinglish: "Karigars Kholein" },
    keywords: [
      "karigar",
      "recovery",
      "settlement",
      "loss balance",
      "write off",
      "settled recovered",
      "gold in hand",
      "making deduction",
      "folder loss karigar",
    ],
    title: {
      en: "Karigar Profile, Folder-Wise Losses & Recovery Settlement",
      hinglish: "Karigar Profile, Folder-Wise Loss aur Gold Recovery Kaise Karein",
    },
    summary: {
      en: "Track each karigar's in-hand gold, folder-wise process losses, and recover fine gold or write off losses.",
      hinglish:
        "Har karigar ke paas bacha sona, mahine-wise loss aur recovery settlement yahan dekhein aur jama lein.",
    },
    steps: {
      en: [
        "Go to 'Karigars' and click any karigar to view their 5 summary cards: Orders Worked, Gold in Hand, Total Order Loss, Settled/Recovered, and Balance to Recover.",
        "Use the Folder dropdown at top-right ('All Folders', 'Active Sheet', 'Dec 2026') to view that karigar's loss for a specific month.",
        "Note: 'Gold in Hand (Custody)' always shows live unreturned gold across ALL folders globally.",
        "When a karigar returns fine gold or you settle/write off loss, click 'Open Recovery & Settlement' to record it.",
      ],
      hinglish: [
        "'Karigars' page par kisi bhi karigar ko kholein — upar 5 card dikhte hain (Gold in Hand, Total Loss, Settled/Recovered, Balance to Recover).",
        "Upar right mein 'Folder' dropdown se aap sirf 'Dec 2026' ya sirf 'Active Sheet' ki loss alag dekh sakte hain.",
        "'Gold in Hand' hamesha karigar ke paas abhi total kitna sona fasa hua hai woh dikhata hai.",
        "Karigar se loss ka sona wapas lena ho ya write-off karna ho toh 'Open Recovery & Settlement' button dabaiye.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "'Settled / Recovered (Fine)' shows losses cleared via gold returned by karigar OR write-off / repairing adjustments.",
      hinglish:
        "'Settled / Recovered' mein karigar ka diya hua recovery gold aur write-off / repairing adjustment dono gina jata hai.",
    },
  },
  {
    id: "cad-dashboard",
    category: "TOOLS",
    routeHref: "/cad-dashboard",
    routeLabel: { en: "Open CAD View", hinglish: "CAD View Kholein" },
    keywords: [
      "cad",
      "designer",
      "ashid",
      "aftab",
      "josim",
      "customer approved",
      "app order",
      "claim order",
      "design done",
      "cad photos",
    ],
    title: {
      en: "CAD Designer Workflow & Converting Customer App Orders into Bags",
      hinglish: "CAD Designer Dashboard aur Customer App Orders se Bag Banana",
    },
    summary: {
      en: "Approved Customer App orders go automatically to CAD designers; after design is done, create the workshop bag in App Orders.",
      hinglish:
        "Customer ke approved orders CAD designers ko dikhte hain; design ready hone par App Orders se unka workshop bag banayein.",
    },
    steps: {
      en: [
        "When a customer approves an estimate/request in the Customer App, it automatically appears in the CAD Designer Dashboard with all photos.",
        "Each CAD designer clicks 'Claim / Take Order' on the orders they are designing (other designers immediately see who claimed it).",
        "When finished, the CAD designer clicks 'Mark Design Done' (no CAD file upload needed).",
        "Managers see the 'Design Done' status in 'More -> App Orders' and click 'Create Bag' to turn it into a workshop Bag Number.",
      ],
      hinglish: [
        "Jab Customer App se order approve hota hai, woh sabhi reference photos ke saath CAD Designer Dashboard par aa jata hai.",
        "CAD designer apne hisab se order par 'Claim Order' dabata hai (baaki designers ko dikh jata hai ki kisne liya).",
        "Design complete hone par designer sirf 'Mark Design Done' dabata hai.",
        "Manager ko 'More -> App Orders' mein 'Design Done' dikhta hai — wahan se ek click mein workshop Bag create ho jata hai.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "Inside an existing Bag in Orders, you can also mark 'Send to CAD Designer' in the top bar to track which designer holds the physical job card.",
      hinglish:
        "Orders mein kisi bag ke upar wale bar se bhi 'Send to CAD Designer' mark kar sakte hain.",
    },
  },
  {
    id: "customer-app-iphone",
    category: "TOOLS",
    routeHref: "/app-orders",
    routeLabel: { en: "Open App & Invites", hinglish: "App & Invites Kholein" },
    keywords: [
      "customer app",
      "invite link",
      "iphone",
      "safari",
      "android",
      "install app",
      "home screen",
      "login link",
      "rutt",
      "staff login",
    ],
    title: {
      en: "Sending Customer App Links & Installing on iPhone / Android",
      hinglish: "Customer ko App Link Bhejna aur iPhone / Android mein Install Karwana",
    },
    summary: {
      en: "Generate private invite links in App & Invites; iPhone users install via Safari Share -> Add to Home Screen.",
      hinglish:
        "App Orders mein link banakar WhatsApp karein; iPhone user Safari se 'Add to Home Screen' karke app bana sakte hain.",
    },
    steps: {
      en: [
        "Go to 'More -> App & Invites' -> search the customer -> click 'Generate / Copy Invite Link' (or '+ Add Staff Login' for their staff) and send on WhatsApp.",
        "For Android customers: opening the link in Chrome shows an 'Install App' banner (or Chrome menu -> 'Add to Home screen').",
        "For iPhone customers: open the link in SAFARI (not inside WhatsApp browser), tap the Share icon (square with up-arrow) -> 'Add to Home Screen' -> 'Add'.",
        "Once added to Home Screen on iPhone, it opens full-screen like a native app without Safari bars.",
      ],
      hinglish: [
        "'More -> App & Invites' mein customer search karein aur 'Generate / Copy Link' dabakar WhatsApp par bhejein.",
        "Customer pehli baar link khol kar apna password set karenge; baad mein phone number / email + password se login kar sakte hain.",
        "Android mein Chrome se 'Install App' ho jata hai. iPhone mein link ko SAFARI mein khol kar Share icon -> 'Add to Home Screen' karwayein.",
        "Ek baar Home Screen par add hone ke baad iPhone par bhi woh poori screen wale asli app ki tarah khulta hai.",
      ],
    },
    importantNote: {
      type: "WARNING",
      en: "Never share your Admin/Manager email & password or save it in browser autofill on a customer's or designer's computer.",
      hinglish:
        "Kisi customer ya designer ke browser mein Owner/Manager ka password save mat karein — har role ka alag login bana hua hai.",
    },
  },
  {
    id: "barcode-print-shortcuts",
    category: "TOOLS",
    routeHref: "/scheduler",
    routeLabel: { en: "Open Scheduler", hinglish: "Scheduler Kholein" },
    keywords: [
      "barcode",
      "scanner",
      "qr",
      "usb gun",
      "print scheduler",
      "urgent",
      "overdue",
      "shortcut",
      "ctrl k",
      "cmd k",
      "mac windows",
    ],
    title: {
      en: "USB Barcode Gun, Scheduler A4 Print & Fast Keyboard Shortcuts",
      hinglish: "USB QR Scanner, Scheduler Print aur Keyboard Shortcuts",
    },
    summary: {
      en: "Scan bags directly from anywhere, print filter-wise A4 schedule sheets, and jump fast with Ctrl+K / Cmd+K.",
      hinglish:
        "QR gun kahin se bhi scan karein, Scheduler se filter-wise A4 print nikalein, aur Ctrl+K / Cmd+K se turant khojein.",
    },
    steps: {
      en: [
        "USB QR Scanner: Just scan any job-card QR on the laptop plugged into that USB dongle — even if your cursor is inside a weight box, it safely opens that exact Bag without ruining the typed weight.",
        "Scheduler Print: Go to 'Scheduler', pick any filter (e.g. Urgent <= 3 Days, Overdue, All Pending), and click 'Print List (A4)' to print photos, customer, weights, and dates cleanly.",
        "Fast Search: Press 'Ctrl+K' (Windows) or 'Cmd+K' (Mac) from any page to jump to any Bag # or Customer immediately (phonetic search matches 'suvam' for 'Subham' too!).",
        "Navigation Chords: Press 'G' then 'O' (Orders), 'B' (Bills), 'K' (Karigars), 'S' (Stock), or '?' to view all shortcuts.",
      ],
      hinglish: [
        "USB QR Gun: Jisme USB receiver laga hai us laptop par bas QR scan karein — cursor kisi weight box mein ho tab bhi weight kharab kiye bina sahi Bag khul jayega.",
        "Scheduler Print: 'Scheduler' mein Urgent / Overdue / Pending filter lagakar 'Print List (A4)' dabaiye — photo aur poori details ke saath A4 print nikal aayega.",
        "Turant Search: Kahin se bhi 'Ctrl+K' (Windows) ya 'Cmd+K' (Mac) dabakar Bag # ya Customer ka naam likh kar turant kholein.",
        "Shortcut list dekhne ke liye keyboard par '?' dabaiye.",
      ],
    },
    importantNote: {
      type: "TIP",
      en: "If using 2 USB barcode guns on 2 laptops, make sure each USB receiver stays plugged into its own laptop so scans open on the right screen.",
      hinglish:
        "2 laptop par 2 QR gun chala rahe hain toh har gun ka USB dongle usi laptop mein laga rakhein jisme use karna hai.",
    },
  },
];

const HELP_STOP_WORDS = new Set([
  "how",
  "to",
  "do",
  "we",
  "i",
  "can",
  "what",
  "is",
  "the",
  "a",
  "an",
  "in",
  "on",
  "of",
  "for",
  "with",
  "when",
  "where",
  "why",
  "and",
  "or",
  "my",
  "this",
  "that",
  "kaise",
  "kare",
  "karen",
  "karna",
  "hai",
  "ho",
  "hota",
  "kya",
  "mein",
  "me",
  "mai",
  "ko",
  "ka",
  "ki",
  "ke",
  "se",
  "par",
  "pe",
  "aur",
  "toh",
  "to",
  "agar",
  "batao",
  "please",
  "ye",
  "woh",
]);

function stripStopWords(rawQuery: string): string {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) return "";
  const tokens = norm.split(" ").filter(Boolean);
  const meaningful = tokens.filter((t) => !HELP_STOP_WORDS.has(t));
  return (meaningful.length > 0 ? meaningful : tokens).join(" ");
}

function getGuideSearchFields(item: HelpGuideItem): WeightedSearchField[] {
  return [
    { text: item.title.en, weight: 3.0 },
    { text: item.title.hinglish, weight: 3.0 },
    { text: item.keywords.join(" "), weight: 2.8 },
    { text: item.summary.en, weight: 1.8 },
    { text: item.summary.hinglish, weight: 1.8 },
    { text: item.steps.en.join(" "), weight: 1.1 },
    { text: item.steps.hinglish.join(" "), weight: 1.1 },
    { text: item.importantNote.en, weight: 1.0 },
    { text: item.importantNote.hinglish, weight: 1.0 },
  ];
}

export function searchHelpGuides(
  query: string,
  category: HelpCategoryId
): HelpGuideItem[] {
  const scoped =
    category === "ALL"
      ? HELP_GUIDES
      : HELP_GUIDES.filter((g) => g.category === category);

  const cleaned = stripStopWords(query);
  if (!cleaned) return scoped;

  // Primary: all meaningful tokens match (ranked by smartFilterAndRank)
  const strictMatches = smartFilterAndRank(scoped, cleaned, getGuideSearchFields);
  if (strictMatches.length > 0) return strictMatches;

  // Fallback for natural multi-word sentences: score each token independently and sum
  const tokens = cleaned.split(" ").filter(Boolean);
  const partialScored: Array<{ item: HelpGuideItem; score: number; idx: number }> =
    [];
  for (let i = 0; i < scoped.length; i++) {
    const item = scoped[i];
    const fields = getGuideSearchFields(item);
    let score = 0;
    let hits = 0;
    for (const tok of tokens) {
      const s = scoreSearchCandidate(tok, fields);
      if (s > 0) {
        score += s;
        hits += 1;
      }
    }
    if (hits > 0) {
      partialScored.push({ item, score: score + hits * 40, idx: i });
    }
  }

  partialScored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return partialScored.map((p) => p.item);
}
