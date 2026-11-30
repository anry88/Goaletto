const telegram = window.Telegram?.WebApp;
const launch = telegram?.initData;
const clubPanel = document.querySelector(".club");
const notice = document.querySelector(".notice");
const statusLine = document.querySelector("#status");
const refresh = document.querySelector("#refresh");

const languages = {
  ru: {
    title: "Мой клуб",
    refresh: "Обновить",
    loading: "Загружаем клуб…",
    outsideTelegram: "Откройте Goaletto через тестового бота в Telegram.",
    expired: "Закройте приложение и откройте его снова из Telegram.",
    denied: "Этот аккаунт не входит в закрытый тест.",
    unavailable: "Не удалось загрузить клуб. Попробуйте обновить страницу.",
    noClub: "У этого аккаунта пока нет клуба в тестовом мире.",
    tier: (number) => `Лига · уровень ${number}`,
    budget: "Баланс",
    supporters: "Болельщики",
    capacity: "Места на стадионе",
  },
  en: {
    title: "My club",
    refresh: "Refresh",
    loading: "Loading your club…",
    outsideTelegram: "Open Goaletto from the test bot in Telegram.",
    expired: "Close the app and reopen it from Telegram.",
    denied: "This account does not have access to the closed test.",
    unavailable: "Couldn't load your club. Try refreshing.",
    noClub: "This account has no club in the test world yet.",
    tier: (number) => `League · tier ${number}`,
    budget: "Balance",
    supporters: "Supporters",
    capacity: "Stadium seats",
  },
};

let locale = navigator.language.startsWith("ru") ? "ru" : "en";
let busy = false;

function setLocale(language) {
  locale = language;
  document.documentElement.lang = locale;
  const words = languages[locale];
  document.querySelector("#notice-title").textContent = words.title;
  document.querySelector("#budget-label").textContent = words.budget;
  document.querySelector("#supporters-label").textContent = words.supporters;
  document.querySelector("#capacity-label").textContent = words.capacity;
  refresh.textContent = words.refresh;
}

function showNotice(key) {
  clubPanel.hidden = true;
  notice.hidden = false;
  statusLine.textContent = languages[locale][key];
}

function showClub(club) {
  const numbers = new Intl.NumberFormat(locale);
  document.querySelector("#club-name").textContent = club.name;
  document.querySelector("#tier").textContent = languages[locale].tier(club.tier);
  document.querySelector("#budget").textContent = numbers.format(BigInt(club.budget));
  document.querySelector("#supporters").textContent = numbers.format(club.supporters);
  document.querySelector("#capacity").textContent = numbers.format(club.stadium_capacity);
  document.querySelector("#vip").hidden = !club.vip;
  notice.hidden = true;
  clubPanel.hidden = false;
}

async function loadHome() {
  if (!launch || busy) return;
  busy = true;
  refresh.disabled = true;
  if (clubPanel.hidden) showNotice("loading");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch("/api/v1/home", {
      headers: { Authorization: `Telegram ${launch}` },
      credentials: "omit",
      mode: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      refresh.hidden = true;
      showNotice(response.status === 401 ? "expired" : "denied");
      return;
    }
    if (!response.ok) throw new Error("Club unavailable");
    const data = await response.json();
    setLocale(data.locale);
    if (data.club) showClub(data.club);
    else showNotice("noClub");
  } catch {
    showNotice("unavailable");
  } finally {
    clearTimeout(timeout);
    refresh.disabled = false;
    busy = false;
  }
}

setLocale(locale);
if (launch) {
  telegram.ready();
  telegram.expand();
  refresh.hidden = false;
  refresh.addEventListener("click", loadHome);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadHome();
  });
  loadHome();
} else {
  showNotice("outsideTelegram");
}
