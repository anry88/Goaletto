const telegram = window.Telegram?.WebApp;
const launch = telegram?.initData;
const clubPanel = document.querySelector(".club");
const notice = document.querySelector(".notice");
const statusLine = document.querySelector("#status");
const refresh = document.querySelector("#refresh");
const choose = document.querySelector("#choose");
const selection = document.querySelector(".selection");
const selectionTitle = document.querySelector("#selection-title");
const selectionNote = document.querySelector("#selection-note");
const offers = document.querySelector("#offers");
const back = document.querySelector("#back");
const next = document.querySelector("#next");
const confirm = document.querySelector("#confirm");

const languages = {
  ru: {
    title: "Мой клуб",
    refresh: "Обновить",
    loading: "Загружаем клуб…",
    outsideTelegram: "Откройте Goaletto через тестового бота в Telegram.",
    expired: "Закройте приложение и откройте его снова из Telegram.",
    denied: "Этот аккаунт не входит в закрытый тест.",
    unavailable: "Не удалось загрузить клуб. Попробуйте обновить страницу.",
    noClub: "Выберите свободный клуб пятой лиги.",
    choose: "Выбрать клуб",
    startBudget: "Стартовый бюджет",
    back: "Назад",
    next: "Далее",
    confirm: "Получить клуб",
    noOffers: "Сейчас нет доступных клубов. Обновите список позже.",
    blocked: (date) => `Новый клуб можно получить с ${date}.`,
    taken: "Клуб уже недоступен. Обновите список и выберите другой.",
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
    noClub: "Choose an available tier 5 club.",
    choose: "Choose a club",
    startBudget: "Starting budget",
    back: "Back",
    next: "Next",
    confirm: "Claim club",
    noOffers: "There are no available clubs right now. Refresh the list later.",
    blocked: (date) => `You can claim a club from ${date}.`,
    taken: "This club is unavailable. Refresh the list and choose another.",
    tier: (number) => `League · tier ${number}`,
    budget: "Balance",
    supporters: "Supporters",
    capacity: "Stadium seats",
  },
};

let locale = navigator.language.startsWith("ru") ? "ru" : "en";
let busy = false;
let page = 1;
let selected = null;

function setLocale(language) {
  locale = language;
  document.documentElement.lang = locale;
  const words = languages[locale];
  document.querySelector("#notice-title").textContent = words.title;
  document.querySelector("#budget-label").textContent = words.budget;
  document.querySelector("#supporters-label").textContent = words.supporters;
  document.querySelector("#capacity-label").textContent = words.capacity;
  refresh.textContent = words.refresh;
  choose.textContent = words.choose;
  back.textContent = words.back;
  next.textContent = words.next;
  confirm.textContent = words.confirm;
}

function showNotice(key) {
  clubPanel.hidden = true;
  selection.hidden = true;
  notice.hidden = false;
  choose.hidden = key !== "noClub" && key !== "taken";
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
  selection.hidden = true;
  selected = null;
  clubPanel.hidden = false;
}

async function request(path, render, payload) {
  if (!launch || busy) return;
  busy = true;
  const buttons = [refresh, choose, back, next, confirm, ...offers.querySelectorAll("button")];
  buttons.forEach((button) => { button.disabled = true; });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), payload ? 20000 : 8000);
  try {
    const headers = { Authorization: `Telegram ${launch}` };
    if (payload) headers["Content-Type"] = "application/json";
    const response = await fetch(path, {
      method: payload ? "POST" : "GET",
      headers,
      body: payload ? JSON.stringify(payload) : undefined,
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
    if (response.status === 409) {
      selected = null;
      showNotice("taken");
      return;
    }
    if (!response.ok) throw new Error("Club unavailable");
    render(await response.json());
  } catch {
    if (selected && payload && !selection.hidden) {
      selectionNote.textContent = languages[locale].unavailable;
    } else {
      showNotice("unavailable");
    }
  } finally {
    clearTimeout(timeout);
    buttons.forEach((button) => { button.disabled = false; });
    busy = false;
  }
}

function renderHome(data) {
  setLocale(data.locale);
  if (data.club) showClub(data.club);
  else showNotice("noClub");
}

function loadHome() {
  if (!busy && clubPanel.hidden && selection.hidden) showNotice("loading");
  return request("/api/v1/home", renderHome);
}

function showSelection() {
  clubPanel.hidden = true;
  notice.hidden = true;
  selection.hidden = false;
}

function showConfirm(club) {
  selected = { club_id: club.id, operation_id: crypto.randomUUID() };
  selectionTitle.textContent = club.name;
  const balance = new Intl.NumberFormat(locale).format(BigInt(club.budget));
  selectionNote.textContent = `${languages[locale].startBudget} · ${balance}`;
  offers.replaceChildren();
  back.hidden = false;
  next.hidden = true;
  confirm.hidden = false;
  confirm.focus();
}

function loadOffers(number) {
  return request(`/api/v1/clubs?page=${number}`, (data) => {
    showSelection();
    page = number;
    selected = null;
    const words = languages[locale];
    selectionTitle.textContent = words.choose;
    selectionNote.textContent = data.blocked_until
      ? words.blocked(new Date(data.blocked_until).toLocaleString(locale))
      : data.offers.length ? words.tier(5) : words.noOffers;
    offers.replaceChildren();
    for (const club of data.offers) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "offer";
      button.textContent = club.name;
      button.addEventListener("click", () => showConfirm(club));
      item.append(button);
      offers.append(item);
    }
    back.hidden = page === 1;
    next.hidden = !data.has_next;
    confirm.hidden = true;
  });
}

setLocale(locale);
if (launch) {
  telegram.ready();
  telegram.expand();
  refresh.hidden = false;
  refresh.addEventListener("click", () => {
    if (selection.hidden) loadHome();
    else loadOffers(page);
  });
  choose.addEventListener("click", () => loadOffers(1));
  back.addEventListener("click", () => loadOffers(selected ? page : page - 1));
  next.addEventListener("click", () => loadOffers(page + 1));
  confirm.addEventListener("click", () => {
    if (selected) request("/api/v1/clubs/claim", renderHome, selected);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && selection.hidden) loadHome();
  });
  loadHome();
} else {
  showNotice("outsideTelegram");
}
