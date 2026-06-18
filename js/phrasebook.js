/* Phrasebook — offline, point-to-show language cards, tuned to wherever you're
   going. Pure render from a static table (no network), so it works on the plane
   and behind a firewall. Tap any phrase to blow it up full-screen and hand your
   phone to a local. Lives on the More tab.

   Any-traveller design: the languages shown are derived from the ACTIVE TRIP's
   countries (city.cc → language), so a Europe trip opens to French/Italian, a
   Japan trip to Japanese — not a fixed Asia list. "More" reveals the full set.
   A trip can also force languages with  trip.languages = ["fr","it"].
   Romanization is a pronunciation guide, not a transcription. */
import { activeTrip, whereNow, esc, onRender } from "./core.js";

/* country (city.cc) → language key. Broad coverage so any route gets something. */
const CC_LANG = {
  // East Asia
  Japan: "ja",
  China: "zh", Hunan: "zh", Taiwan: "zh",
  "Hong Kong": "yue", SAR: "yue", Macau: "yue",
  "South Korea": "ko", Korea: "ko",
  // Southeast Asia
  Thailand: "th", Vietnam: "vi", Indonesia: "id", Bali: "id",
  // Europe & the Americas
  France: "fr", Belgium: "fr", Monaco: "fr",
  Spain: "es", Mexico: "es", Argentina: "es", Chile: "es", Peru: "es", Colombia: "es",
  Germany: "de", Austria: "de", Switzerland: "de",
  Italy: "it", "San Marino": "it",
  Portugal: "pt", Brazil: "pt",
};

/* each phrase = [English, native script, romanization] */
const PB = {
  ja: { label: "日本語", en: "Japanese", flag: "🇯🇵", cats: [
    { h: "Essentials", rows: [
      ["Hello", "こんにちは", "konnichiwa"],
      ["Thank you", "ありがとうございます", "arigatō gozaimasu"],
      ["Yes / No", "はい / いいえ", "hai / iie"],
      ["Excuse me / Sorry", "すみません", "sumimasen"],
      ["Please", "お願いします", "onegai shimasu"],
      ["Do you speak English?", "英語を話せますか？", "eigo o hanasemasu ka?"],
      ["I don't understand", "わかりません", "wakarimasen"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "…はどこですか？", "… wa doko desu ka?"],
      ["Please take me to this address", "この住所までお願いします", "kono jūsho made onegai shimasu"],
      ["Train station", "駅", "eki"],
      ["Toilet", "トイレ", "toire"],
      ["How much is it?", "いくらですか？", "ikura desu ka?"],
    ]},
    { h: "Eating", rows: [
      ["Menu, please", "メニューをお願いします", "menyū o onegai shimasu"],
      ["The bill, please", "お会計をお願いします", "o-kaikei o onegai shimasu"],
      ["Water", "お水", "o-mizu"],
      ["I'm vegetarian", "ベジタリアンです", "bejitarian desu"],
      ["Delicious!", "おいしい！", "oishii!"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "助けて！", "tasukete!"],
      ["I'm lost", "道に迷いました", "michi ni mayoimashita"],
      ["Call the police", "警察を呼んでください", "keisatsu o yonde kudasai"],
      ["I need a doctor", "医者が必要です", "isha ga hitsuyō desu"],
    ]},
  ]},
  zh: { label: "中文", en: "Mandarin", flag: "🇨🇳", cats: [
    { h: "Essentials", rows: [
      ["Hello", "你好", "nǐ hǎo"],
      ["Thank you", "谢谢", "xièxie"],
      ["Yes / No", "对 / 不是", "duì / bù shì"],
      ["Excuse me / Sorry", "不好意思", "bù hǎoyìsi"],
      ["Please", "请", "qǐng"],
      ["Do you speak English?", "你会说英语吗？", "nǐ huì shuō yīngyǔ ma?"],
      ["I don't understand", "我听不懂", "wǒ tīng bù dǒng"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "…在哪里？", "… zài nǎlǐ?"],
      ["Please take me to this address", "请带我去这个地址", "qǐng dài wǒ qù zhège dìzhǐ"],
      ["Train station", "火车站", "huǒchē zhàn"],
      ["Toilet", "洗手间", "xǐshǒujiān"],
      ["How much?", "多少钱？", "duōshǎo qián?"],
    ]},
    { h: "Eating", rows: [
      ["Menu", "菜单", "càidān"],
      ["The bill", "买单", "mǎidān"],
      ["Water", "水", "shuǐ"],
      ["Not spicy, please", "不要辣", "bùyào là"],
      ["I'm vegetarian", "我吃素", "wǒ chī sù"],
      ["Delicious!", "好吃！", "hǎochī!"],
    ]},
    { h: "Money & pay", rows: [
      ["Can I pay by phone? (Alipay/WeChat)", "可以用支付宝或微信吗？", "kěyǐ yòng zhīfùbǎo huò wēixìn ma?"],
      ["Too expensive", "太贵了", "tài guì le"],
      ["Cash", "现金", "xiànjīn"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "救命！", "jiùmìng!"],
      ["I'm lost", "我迷路了", "wǒ mílù le"],
      ["Call the police", "请叫警察", "qǐng jiào jǐngchá"],
      ["I need a doctor", "我需要看医生", "wǒ xūyào kàn yīshēng"],
    ]},
  ]},
  yue: { label: "廣東話", en: "Cantonese (Hong Kong)", flag: "🇭🇰", cats: [
    { h: "Essentials", rows: [
      ["Hello", "你好", "néih hóu"],
      ["Thank you (for help)", "唔該", "m̀h gōi"],
      ["Thank you (for a gift)", "多謝", "dō jeh"],
      ["Yes / No", "係 / 唔係", "haih / m̀h haih"],
      ["Excuse me / Sorry", "唔好意思", "m̀h hóu yi si"],
      ["Do you speak English?", "你識唔識講英文？", "néih sīk m̀h sīk góng yīng màhn?"],
    ]},
    { h: "Out & about", rows: [
      ["How much?", "幾多錢？", "géi dō chín?"],
      ["Toilet", "洗手間", "sái sáu gāan"],
      ["The bill", "埋單", "màaih dāan"],
      ["Octopus card", "八達通", "baat daat tūng"],
      ["Help!", "救命！", "gau mehng!"],
    ]},
  ]},
  ko: { label: "한국어", en: "Korean", flag: "🇰🇷", cats: [
    { h: "Essentials", rows: [
      ["Hello", "안녕하세요", "annyeong-haseyo"],
      ["Thank you", "감사합니다", "gamsa-hamnida"],
      ["Yes / No", "네 / 아니요", "ne / aniyo"],
      ["Excuse me / Sorry", "실례합니다 / 죄송합니다", "sillye-hamnida / joesong-hamnida"],
      ["Please (give me)", "주세요", "juseyo"],
      ["Do you speak English?", "영어 하세요?", "yeong-eo haseyo?"],
      ["I don't understand", "이해 못 해요", "ihae mot haeyo"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "…어디예요?", "… eodi-yeyo?"],
      ["Train station", "기차역", "gicha-yeok"],
      ["Toilet", "화장실", "hwajang-sil"],
      ["How much?", "얼마예요?", "eolma-yeyo?"],
    ]},
    { h: "Eating", rows: [
      ["Menu", "메뉴", "menyu"],
      ["The bill", "계산서", "gyesan-seo"],
      ["Water", "물", "mul"],
      ["Not spicy, please", "안 맵게 해주세요", "an maepge haejuseyo"],
      ["Delicious!", "맛있어요!", "masisseoyo!"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "도와주세요!", "dowa-juseyo!"],
      ["I'm lost", "길을 잃었어요", "gireul ireosseoyo"],
      ["Call the police", "경찰을 불러주세요", "gyeongchal-eul bulleo-juseyo"],
      ["I need a doctor", "의사가 필요해요", "uisaga piryo-haeyo"],
    ]},
  ]},
  th: { label: "ไทย", en: "Thai", flag: "🇹🇭", cats: [
    { h: "Essentials", rows: [
      ["Hello", "สวัสดี", "sà-wàt-dee"],
      ["Thank you", "ขอบคุณ", "khàwp-khun"],
      ["Yes / No", "ใช่ / ไม่", "châi / mâi"],
      ["How much?", "เท่าไหร่", "thâo-rài"],
      ["Toilet", "ห้องน้ำ", "hâwng-náam"],
      ["Not spicy", "ไม่เผ็ด", "mâi phèt"],
      ["Delicious", "อร่อย", "à-ròi"],
      ["I don't understand", "ไม่เข้าใจ", "mâi khâo-jai"],
      ["Help!", "ช่วยด้วย", "chûay-dûay"],
    ]},
  ]},
  vi: { label: "Tiếng Việt", en: "Vietnamese", flag: "🇻🇳", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Xin chào", "sin chow"],
      ["Thank you", "Cảm ơn", "gahm uhn"],
      ["Yes / No", "Vâng / Không", "vung / khohm"],
      ["How much?", "Bao nhiêu tiền?", "bow nyew tien?"],
      ["Toilet", "Nhà vệ sinh", "nya ve sing"],
      ["Delicious", "Ngon", "ngon"],
      ["I don't understand", "Tôi không hiểu", "toy khohm hyew"],
      ["Help!", "Cứu với!", "kuu vuh-y!"],
    ]},
  ]},
  id: { label: "Indonesia", en: "Indonesian", flag: "🇮🇩", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Halo", "ha-lo"],
      ["Thank you", "Terima kasih", "te-ree-ma ka-see"],
      ["Yes / No", "Ya / Tidak", "ya / tee-dak"],
      ["How much?", "Berapa harganya?", "be-ra-pa har-ga-nya?"],
      ["Toilet", "Toilet / Kamar kecil", "toy-let / ka-mar ke-cheel"],
      ["Delicious", "Enak", "e-nak"],
      ["I don't understand", "Saya tidak mengerti", "sa-ya tee-dak meng-er-tee"],
      ["Help!", "Tolong!", "to-long!"],
    ]},
  ]},
  fr: { label: "Français", en: "French", flag: "🇫🇷", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Bonjour", "bon-zhoor"],
      ["Thank you", "Merci", "mair-see"],
      ["Yes / No", "Oui / Non", "wee / non"],
      ["Excuse me / Sorry", "Excusez-moi / Pardon", "ek-skü-zay mwah / par-don"],
      ["Please", "S'il vous plaît", "seel voo pleh"],
      ["Do you speak English?", "Parlez-vous anglais ?", "par-lay voo on-gleh"],
      ["I don't understand", "Je ne comprends pas", "zhuh nuh kom-pron pah"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "Où est… ?", "oo eh"],
      ["Train station", "La gare", "lah gar"],
      ["Toilet", "Les toilettes", "lay twah-let"],
      ["How much?", "C'est combien ?", "say kom-bee-en"],
    ]},
    { h: "Eating", rows: [
      ["The menu, please", "La carte, s'il vous plaît", "lah kart, seel voo pleh"],
      ["The bill, please", "L'addition, s'il vous plaît", "lah-dee-see-on, seel voo pleh"],
      ["Water", "De l'eau", "duh loh"],
      ["I'm vegetarian", "Je suis végétarien", "zhuh swee vay-zhay-tar-yen"],
      ["Delicious!", "Délicieux !", "day-lee-syuh"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "Au secours !", "oh suh-koor"],
      ["I'm lost", "Je suis perdu", "zhuh swee pair-dü"],
      ["Call the police", "Appelez la police", "ap-lay lah po-lees"],
      ["I need a doctor", "J'ai besoin d'un médecin", "zhay buh-zwan dun mayd-san"],
    ]},
  ]},
  es: { label: "Español", en: "Spanish", flag: "🇪🇸", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Hola", "OH-lah"],
      ["Thank you", "Gracias", "GRAH-syas"],
      ["Yes / No", "Sí / No", "see / no"],
      ["Excuse me / Sorry", "Perdón / Disculpe", "pair-DON / dees-KOOL-peh"],
      ["Please", "Por favor", "por fah-VOR"],
      ["Do you speak English?", "¿Habla inglés?", "AH-blah een-GLES"],
      ["I don't understand", "No entiendo", "no en-TYEN-do"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "¿Dónde está…?", "DON-deh es-TAH"],
      ["Train station", "La estación de tren", "lah es-tah-SYON deh tren"],
      ["Toilet", "El baño", "el BAH-nyo"],
      ["How much?", "¿Cuánto cuesta?", "KWAN-toh KWES-tah"],
    ]},
    { h: "Eating", rows: [
      ["The menu, please", "La carta, por favor", "lah KAR-tah, por fah-VOR"],
      ["The bill, please", "La cuenta, por favor", "lah KWEN-tah, por fah-VOR"],
      ["Water", "Agua", "AH-gwah"],
      ["I'm vegetarian", "Soy vegetariano", "soy veh-heh-tah-RYAH-no"],
      ["Delicious!", "¡Delicioso!", "deh-lee-SYOH-so"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "¡Ayuda! / ¡Socorro!", "ah-YOO-dah / so-KOR-ro"],
      ["I'm lost", "Estoy perdido", "es-TOY pair-DEE-do"],
      ["Call the police", "Llame a la policía", "YAH-meh ah lah po-lee-SEE-ah"],
      ["I need a doctor", "Necesito un médico", "neh-seh-SEE-toh oon MEH-dee-ko"],
    ]},
  ]},
  de: { label: "Deutsch", en: "German", flag: "🇩🇪", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Hallo", "HAH-lo"],
      ["Thank you", "Danke", "DAHN-kuh"],
      ["Yes / No", "Ja / Nein", "yah / nine"],
      ["Excuse me / Sorry", "Entschuldigung", "ent-SHOOL-dee-goong"],
      ["Please", "Bitte", "BIT-tuh"],
      ["Do you speak English?", "Sprechen Sie Englisch?", "SHPREH-khen zee ENG-lish"],
      ["I don't understand", "Ich verstehe nicht", "ikh fair-SHTAY-uh nikht"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "Wo ist…?", "vo ist"],
      ["Train station", "Der Bahnhof", "dair BAHN-hofe"],
      ["Toilet", "Die Toilette", "dee twah-LET-tuh"],
      ["How much?", "Wie viel kostet das?", "vee feel KOS-tet dahs"],
    ]},
    { h: "Eating", rows: [
      ["The menu, please", "Die Speisekarte, bitte", "dee SHPY-zuh-kar-tuh, BIT-tuh"],
      ["The bill, please", "Die Rechnung, bitte", "dee REKH-noong, BIT-tuh"],
      ["Water", "Wasser", "VAH-ser"],
      ["I'm vegetarian", "Ich bin Vegetarier", "ikh bin veh-geh-TAH-ree-er"],
      ["Delicious!", "Lecker!", "LEK-er"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "Hilfe!", "HIL-fuh"],
      ["I'm lost", "Ich habe mich verlaufen", "ikh HAH-buh mikh fair-LOW-fen"],
      ["Call the police", "Rufen Sie die Polizei", "ROO-fen zee dee po-lee-TSY"],
      ["I need a doctor", "Ich brauche einen Arzt", "ikh BROW-khuh eye-nen artst"],
    ]},
  ]},
  it: { label: "Italiano", en: "Italian", flag: "🇮🇹", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Ciao / Buongiorno", "chow / bwon-JOR-no"],
      ["Thank you", "Grazie", "GRAH-tsyeh"],
      ["Yes / No", "Sì / No", "see / no"],
      ["Excuse me / Sorry", "Scusi", "SKOO-zee"],
      ["Please", "Per favore", "pair fah-VOH-reh"],
      ["Do you speak English?", "Parla inglese?", "PAR-lah een-GLEH-zeh"],
      ["I don't understand", "Non capisco", "non kah-PEES-ko"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "Dov'è…?", "doh-VEH"],
      ["Train station", "La stazione", "lah stah-TSYOH-neh"],
      ["Toilet", "Il bagno", "eel BAH-nyo"],
      ["How much?", "Quanto costa?", "KWAN-toh KOS-tah"],
    ]},
    { h: "Eating", rows: [
      ["The menu, please", "Il menù, per favore", "eel meh-NOO, pair fah-VOH-reh"],
      ["The bill, please", "Il conto, per favore", "eel KON-toh, pair fah-VOH-reh"],
      ["Water", "Acqua", "AH-kwah"],
      ["I'm vegetarian", "Sono vegetariano", "SOH-no veh-jeh-tah-RYAH-no"],
      ["Delicious!", "Delizioso!", "deh-lee-TSYOH-zo"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "Aiuto!", "ah-YOO-toh"],
      ["I'm lost", "Mi sono perso", "mee SOH-no PAIR-so"],
      ["Call the police", "Chiami la polizia", "kee-AH-mee lah po-lee-TSEE-ah"],
      ["I need a doctor", "Ho bisogno di un medico", "oh bee-ZOH-nyo dee oon MEH-dee-ko"],
    ]},
  ]},
  pt: { label: "Português", en: "Portuguese", flag: "🇵🇹", cats: [
    { h: "Essentials", rows: [
      ["Hello", "Olá", "oh-LAH"],
      ["Thank you", "Obrigado / Obrigada", "oh-bree-GAH-doo / -dah"],
      ["Yes / No", "Sim / Não", "seeng / nowng"],
      ["Excuse me / Sorry", "Desculpe", "desh-KOOL-peh"],
      ["Please", "Por favor", "poor fah-VOR"],
      ["Do you speak English?", "Fala inglês?", "FAH-lah een-GLESH"],
      ["I don't understand", "Não compreendo", "nowng kom-pree-EN-doo"],
    ]},
    { h: "Getting around", rows: [
      ["Where is…?", "Onde fica…?", "ON-deh FEE-kah"],
      ["Train station", "A estação", "ah esh-tah-SOWNG"],
      ["Toilet", "A casa de banho", "ah KAH-zah deh BAH-nyo"],
      ["How much?", "Quanto custa?", "KWAN-too KOOSH-tah"],
    ]},
    { h: "Eating", rows: [
      ["The menu, please", "A ementa, por favor", "ah eh-MEN-tah, poor fah-VOR"],
      ["The bill, please", "A conta, por favor", "ah KON-tah, poor fah-VOR"],
      ["Water", "Água", "AH-gwah"],
      ["I'm vegetarian", "Sou vegetariano", "soh veh-zheh-tah-RYAH-noo"],
      ["Delicious!", "Delicioso!", "deh-lee-SYOH-zoo"],
    ]},
    { h: "If something's wrong", rows: [
      ["Help!", "Socorro!", "soo-KOR-roo"],
      ["I'm lost", "Estou perdido", "esh-TOH per-DEE-doo"],
      ["Call the police", "Chame a polícia", "SHAH-meh ah poo-LEE-syah"],
      ["I need a doctor", "Preciso de um médico", "preh-SEE-zoo deh oong MEH-dee-koo"],
    ]},
  ]},
};

const ALL_LANGS = Object.keys(PB);
let cur = null;        // active language key (set on first open from where you are)
let showAll = false;   // reveal every language, not just the trip's

/* Languages relevant to the active trip: from its cities' countries, plus any
   explicit trip.languages override. Empty → caller falls back to the full set. */
function langsForTrip() {
  const t = activeTrip();
  const out = [];
  (t.cities || []).forEach(c => { const k = CC_LANG[c.cc]; if (k && PB[k] && !out.includes(k)) out.push(k); });
  (t.languages || []).forEach(k => { if (PB[k] && !out.includes(k)) out.push(k); });
  return out;
}
/* which language keys the selector shows right now */
function shownLangs() {
  const rel = langsForTrip();
  return (showAll || !rel.length) ? ALL_LANGS : rel;
}

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-phrasebook"); if (!el) return;
  const rel = langsForTrip();
  const n = rel.length || ALL_LANGS.length;
  const sub = rel.length
    ? `Point-to-show cards · ${n} language${n > 1 ? "s" : ""} for this trip · offline`
    : `Point-to-show cards · ${ALL_LANGS.length} languages · works offline`;
  el.innerHTML = `<button class="toolCard pb" id="openPhrase" type="button">
    <div class="toolIcon">🗣️</div>
    <div class="toolTxt"><div class="toolT">Language phrasebook</div>
      <div class="toolD">${esc(sub)}</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "phraseSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Phrasebook");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onSheetClick);
  return sheet;
}
function defaultLang() {
  const here = whereNow(activeTrip());
  if (here && CC_LANG[here.cc] && PB[CC_LANG[here.cc]]) return CC_LANG[here.cc];
  const rel = langsForTrip();
  return rel[0] || ALL_LANGS[0];
}
function row(r) {
  return `<div class="pbRow" role="button" tabindex="0" aria-label="Show ${esc(r[0])}" data-n="${esc(r[1])}" data-r="${esc(r[2])}" data-e="${esc(r[0])}">
    <div class="pbMain"><div class="pbEn">${esc(r[0])}</div><div class="pbNative">${esc(r[1])}</div><div class="pbRom">${esc(r[2])}</div></div>
    <div class="pbShow">⤢</div></div>`;
}
function langBtn(k) {
  return `<button class="pbLang${k === cur ? " on" : ""}" data-lang="${k}"><span class="pbFlag">${PB[k].flag}</span>${esc(PB[k].label)}</button>`;
}
function bodyHTML() {
  const keys = shownLangs();
  if (!keys.includes(cur)) cur = keys[0];
  const L = PB[cur];
  const rel = langsForTrip();
  const moreBtn = (!showAll && rel.length && rel.length < ALL_LANGS.length)
    ? `<button class="pbLang pbMore" data-more="1">＋ More languages</button>` : "";
  return `<div class="sheet-bar"><div class="ttl">🗣️ Phrasebook</div><button id="pbClose">Done</button></div>
    <div class="svBody" id="pbBody">
      <div class="pbLangs">${keys.map(langBtn).join("")}${moreBtn}</div>
      <div class="pbHint">Tap a phrase to show it big — then hand your phone to anyone.</div>
      ${L.cats.map(c => `<div class="grouphdr">${esc(c.h)}</div><div class="group pbGroup">${c.rows.map(row).join("")}</div>`).join("")}
      <div class="svFoot">${esc(L.en)} · everyday travel phrases. Romanization is a pronunciation guide. Works offline.</div>
    </div>`;
}
function onSheetClick(e) {
  if (e.target.id === "pbClose") { sheet.classList.remove("open"); return; }
  if (e.target.closest("[data-more]")) { showAll = true; sheet.innerHTML = bodyHTML(); return; }
  const lc = e.target.closest("[data-lang]");
  if (lc) { cur = lc.dataset.lang; sheet.innerHTML = bodyHTML(); const b = sheet.querySelector("#pbBody"); if (b) b.scrollTop = 0; return; }
  const r = e.target.closest(".pbRow");
  if (r) showBig(r.dataset.n, r.dataset.r, r.dataset.e);
}
export function openPhrasebook() {
  cur = cur || defaultLang();
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openPhrasebook = openPhrasebook;

/* switching trips re-tunes the phrasebook to the new destination */
window.addEventListener("buddy:tripchange", () => { cur = null; showAll = false; });

/* ---- point-to-show: full-screen native text to hand to a local ---- */
let pts;
function showBig(native, rom, en) {
  if (!pts) {
    pts = document.createElement("div"); pts.className = "ptsOverlay"; pts.id = "ptsOverlay";
    pts.setAttribute("role", "dialog"); pts.setAttribute("aria-modal", "true"); pts.setAttribute("aria-label", "Phrase to show");
    document.body.appendChild(pts);
    pts.addEventListener("click", () => pts.classList.remove("on"));
    document.addEventListener("keydown", e => { if (e.key === "Escape" && pts.classList.contains("on")) pts.classList.remove("on"); });
  }
  pts.innerHTML = `<div class="ptsInner"><div class="ptsEn">${esc(en)}</div><div class="ptsNative">${esc(native)}</div><div class="ptsRom">${esc(rom)}</div><div class="ptsTap">tap anywhere or press Esc to close</div></div>`;
  pts.classList.add("on");
}

document.addEventListener("click", e => { if (e.target.closest("#openPhrase")) openPhrasebook(); });
