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
const openSquad = document.querySelector("#open-squad");
const squadPanel = document.querySelector("#squad-panel");
const playerPanel = document.querySelector("#player-panel");
const squadBack = document.querySelector("#squad-back");
const playerBack = document.querySelector("#player-back");

const languages = {
  ru: {
    title: "Мой клуб",
    refresh: "Обновить",
    loading: "Загружаем клуб…",
    outsideTelegram: "Откройте Goaletto через тестового бота в Telegram.",
    expired: "Закройте приложение и откройте его снова из Telegram.",
    denied: "Этот аккаунт не входит в закрытый тест.",
    unavailable: "Не удалось загрузить клуб. Попробуйте обновить страницу.",
    noClub: "Выберите клуб.",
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
    squad: "Состав",
    clubBack: "← Клуб",
    squadBack: "← Состав",
    formation: "Схема",
    starters: "Основной состав",
    bench: "Запас",
    outside: "Вне заявки",
    form: "Форма",
    energy: "Энергия",
    age: "Возраст",
    salary: "Зарплата за цикл",
    experience: "Опыт по позициям",
    injuries: {light: "Лёгкая травма", moderate: "Средняя травма", severe: "Тяжёлая травма"},
    injured: "Травма",
    lastSeason: "Последний сезон",
    skills: "Навыки",
    skillNames: {
      goalkeeping: "Вратарское мастерство", defending: "Защита", playmaking: "Плеймейкинг",
      winger: "Фланговая игра", attacking: "Атака", set_pieces: "Стандарты",
      stamina: "Выносливость", pace: "Скорость", leadership: "Лидерство", loyalty: "Лояльность",
    },
  },
  en: {
    title: "My club",
    refresh: "Refresh",
    loading: "Loading your club…",
    outsideTelegram: "Open Goaletto from the test bot in Telegram.",
    expired: "Close the app and reopen it from Telegram.",
    denied: "This account does not have access to the closed test.",
    unavailable: "Couldn't load your club. Try refreshing.",
    noClub: "Choose a club.",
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
    squad: "Squad",
    clubBack: "← Club",
    squadBack: "← Squad",
    formation: "Formation",
    starters: "Starting XI",
    bench: "Bench",
    outside: "Outside the lineup",
    form: "Form",
    energy: "Energy",
    age: "Age",
    salary: "Wage per cycle",
    experience: "Positional experience",
    injuries: {light: "Light injury", moderate: "Moderate injury", severe: "Severe injury"},
    injured: "Injury",
    lastSeason: "Last season",
    skills: "Skills",
    skillNames: {
      goalkeeping: "Goalkeeping", defending: "Defending", playmaking: "Playmaking",
      winger: "Wing play", attacking: "Attacking", set_pieces: "Set pieces",
      stamina: "Stamina", pace: "Pace", leadership: "Leadership", loyalty: "Loyalty",
    },
  },
};

let locale = navigator.language.startsWith("ru") ? "ru" : "en";
let busy = false;
let page = 1;
let selected = null;
let currentPlayer = null;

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
  openSquad.textContent = words.squad;
  squadBack.textContent = words.clubBack;
  playerBack.textContent = words.squadBack;
}

function showPanel(panel) {
  for (const section of [clubPanel, notice, selection, squadPanel, playerPanel]) {
    section.hidden = section !== panel;
  }
}

function showNotice(key) {
  showPanel(notice);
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
  selected = null;
  showPanel(clubPanel);
}

async function request(path, render, payload) {
  if (!launch || busy) return;
  busy = true;
  const buttons = Array.from(document.querySelectorAll("main button"));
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
  showPanel(selection);
}

function showConfirm(club) {
  selected = { club_id: club.id, operation_id: crypto.randomUUID() };
  selectionTitle.textContent = club.name;
  const balance = new Intl.NumberFormat(locale).format(BigInt(club.budget));
  selectionNote.hidden = false;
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
      : data.offers.length ? "" : words.noOffers;
    selectionNote.hidden = !selectionNote.textContent;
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

function renderDetails(selector, rows) {
  const target = document.querySelector(selector);
  target.replaceChildren();
  for (const [name, value] of rows) {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const content = document.createElement("dd");
    label.textContent = name;
    content.textContent = value;
    row.append(label, content);
    target.append(row);
  }
}

function percent(value, precision = 1) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: precision }).format(value) + "%";
}

function renderSquad(data) {
  const words = languages[locale];
  document.querySelector("#squad-title").textContent = words.squad;
  const formation = document.querySelector("#formation");
  formation.textContent = data.formation ? `${words.formation} · ${data.formation}` : "";
  formation.hidden = !data.formation;
  const target = document.querySelector("#squad-players");
  target.replaceChildren();
  const groups = [
    [words.starters, data.players.filter((player) => player.slot !== null && player.slot <= 11)],
    [words.bench, data.players.filter((player) => player.slot !== null && player.slot > 11)],
    [words.outside, data.players.filter((player) => player.slot === null)],
  ];
  for (const [group, members] of groups) {
    if (!members.length) continue;
    const title = document.createElement("h2");
    title.textContent = group;
    const list = document.createElement("ul");
    list.className = "offers";
    for (const member of members) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "offer";
      const name = document.createElement("strong");
      name.textContent = member.name;
      const info = document.createElement("span");
      info.className = "player-meta";
      const position = member.slot_position && member.slot_position !== member.position
        ? `${member.slot_position} (${member.position})` : member.position;
      info.textContent = [
        position, `${words.age} ${member.age}`, `${words.form} ${member.form}/10`,
        `${words.energy} ${percent(member.energy)}`,
        member.injured ? words.injured : "", member.status === "last_season" ? words.lastSeason : "",
      ].filter(Boolean).join(" · ");
      button.append(name, info);
      button.addEventListener("click", () => loadPlayer(member.id));
      item.append(button);
      list.append(item);
    }
    target.append(title, list);
  }
  currentPlayer = null;
  showPanel(squadPanel);
}

function loadSquad() {
  return request("/api/v1/squad", renderSquad);
}

function renderPlayer(player) {
  const words = languages[locale];
  document.querySelector("#player-name").textContent = player.name;
  document.querySelector("#player-caption").textContent = `${player.positions.join(" / ")} · ${words.age} ${player.age}`;
  const portrait = document.querySelector("#player-portrait");
  portrait.hidden = !player.portrait_png;
  if (player.portrait_png) portrait.src = `data:image/png;base64,${player.portrait_png}`;
  else portrait.removeAttribute("src");
  const condition = [[words.form, `${player.form}/10`], [words.energy, percent(player.energy)]];
  if (player.salary !== null) {
    condition.push([words.salary, new Intl.NumberFormat(locale).format(BigInt(player.salary))]);
  }
  if (player.injured_until) {
    const until = new Date(player.injured_until).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
    condition.push([words.injuries[player.injury] ?? words.injured, until]);
  }
  if (player.status === "last_season") condition.push([words.lastSeason, ""]);
  renderDetails("#player-condition", condition);
  document.querySelector("#skills-title").textContent = words.skills;
  renderDetails("#player-skills", Object.entries(player.skills).map(([key, value]) => [words.skillNames[key], value]));
  document.querySelector("#experience-title").textContent = words.experience;
  renderDetails("#player-experience", Object.entries(player.experience).map(([key, value]) => [key, percent(value, 4)]));
  showPanel(playerPanel);
}

function loadPlayer(id) {
  return request(`/api/v1/squad/${id}`, (data) => {
    currentPlayer = id;
    renderPlayer(data);
  });
}

setLocale(locale);
if (launch) {
  telegram.ready();
  telegram.expand();
  refresh.hidden = false;
  refresh.addEventListener("click", () => {
    if (!playerPanel.hidden && currentPlayer) loadPlayer(currentPlayer);
    else if (!squadPanel.hidden) loadSquad();
    else if (!selection.hidden) loadOffers(page);
    else loadHome();
  });
  openSquad.addEventListener("click", loadSquad);
  squadBack.addEventListener("click", loadHome);
  playerBack.addEventListener("click", loadSquad);
  choose.addEventListener("click", () => loadOffers(1));
  back.addEventListener("click", () => loadOffers(selected ? page : page - 1));
  next.addEventListener("click", () => loadOffers(page + 1));
  confirm.addEventListener("click", () => {
    if (selected) request("/api/v1/clubs/claim", renderHome, selected);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && selection.hidden && squadPanel.hidden && playerPanel.hidden) {
      loadHome();
    }
  });
  loadHome();
} else {
  showNotice("outsideTelegram");
}
