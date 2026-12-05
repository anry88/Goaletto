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
const openCalendar = document.querySelector("#open-calendar");
const calendarPanel = document.querySelector("#calendar-panel");
const calendarBack = document.querySelector("#calendar-back");
const calendarPrev = document.querySelector("#calendar-prev");
const calendarNext = document.querySelector("#calendar-next");
const openMatch = document.querySelector("#open-match");
const homeLive = document.querySelector("#home-live");
const openLive = document.querySelector("#open-live");
const matchPanel = document.querySelector("#match-panel");
const matchBack = document.querySelector("#match-back");
const matchCalendar = document.querySelector("#match-calendar");

const sectionPanel = document.querySelector("#section-panel");
const sectionNav = document.querySelector("#club-sections");
const sectionBack = document.querySelector("#section-back");
const sectionActions = document.querySelector("#section-actions");
const sectionNote = document.querySelector("#section-note");
const sectionDetails = document.querySelector("#section-details");
const connectionNotice = document.querySelector("#connection-notice");
const entryHelp = document.querySelector("#entry-help");
const entryStars = document.querySelector("#entry-stars");
const feedbackComment = document.querySelector("#feedback-comment");
const feedbackText = document.querySelector("#feedback-text");
const hasSection = (view) => Object.prototype.hasOwnProperty.call(sectionTitles, view);

const languages = {
  ru: {
    title: "Мой клуб",
    refresh: "Обновить",
    loading: "Загружаем клуб…",
    outsideTelegram: "Откройте Goaletto из меню бота в Telegram.",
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
    calendar: "Календарь",
    previous: "← Предыдущие дни",
    following: "Следующие дни →",
    nextMatch: "Ближайший матч",
    noMatch: "В ближайшие дни матчей нет.",
    matchPending: "Время уточняется",
    lineupUntil: "Состав можно изменить до",
    lineupLocked: "Состав зафиксирован",
    venues: {home: "Дома", away: "В гостях", neutral: "Нейтральное поле"},
    noEvents: "Событий нет",
    unknownOpponent: "Соперник не определён",
    competitions: {league: "Лига", cup: "Кубок", champions: "Кубок чемпионов", friendly: "Товарищеский матч", training: "Тренировка"},
    statuses: {finished: "Завершён", applied: "Проведена", cancelled: "Отменена", live: "Идёт", paused: "Приостановлен"},
    aggregate: "Общий счёт",
    penalties: "Пенальти",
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
    outsideTelegram: "Open Goaletto from the bot menu in Telegram.",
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
    calendar: "Calendar",
    previous: "← Previous days",
    following: "Next days →",
    nextMatch: "Next match",
    noMatch: "No matches are coming up in the next few days.",
    matchPending: "Kickoff to be confirmed",
    lineupUntil: "Edit the lineup until",
    lineupLocked: "Lineup locked",
    venues: {home: "Home", away: "Away", neutral: "Neutral ground"},
    noEvents: "No events",
    unknownOpponent: "Opponent to be confirmed",
    competitions: {league: "League", cup: "Cup", champions: "Champions Cup", friendly: "Friendly", training: "Training"},
    statuses: {finished: "Finished", applied: "Completed", cancelled: "Cancelled", live: "Live", paused: "Paused"},
    aggregate: "Aggregate",
    penalties: "Penalties",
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
let calendarPage = 1;
let ownerId = null;
let route = {view: "home"};
let retryRead = null;
let offerRequestNeeded = false;
let feedbackId = null;
let feedbackDraft = null;
let returnRoute = null;
let developmentTrail = [];
let retryIsWrite = false;
let currentLiveMatch = null;

function validRoute(value) {
  if (!value || typeof value.view !== "string") return null;
  if (value.view === "live-match") return isLiveRoute(value) ? {view:value.view,arg:value.arg} : null;
  if (isDevelopmentView(value.view)) return validDevelopmentRoute(value);
  if (isFinanceView(value.view)) return validFinanceRoute(value);
  if (isFacilityView(value.view)) return validFacilityRoute(value);
  if (isMarketView(value.view)) return validMarketRoute(value);
  if (isTournamentView(value.view)) return validTournamentRoute(value);
  if (isSettingsView(value.view)) return validSettingsRoute(value);
  if (isStaffView(value.view)) return validStaffRoute(value);
  if (value.view === "player") {
    return typeof value.arg === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.arg)
      ? {view: "player", arg: value.arg} : null;
  }
  if (value.view === "calendar") {
    return {view: "calendar", arg: [1, 2, 3].includes(value.arg) ? value.arg : 1};
  }
  if (value.view === "training") {
    return typeof value.arg === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.arg)
      ? {view: "training", arg: value.arg} : {view: "training"};
  }
  if (["home", "squad", "match"].includes(value.view) || hasSection(value.view)) {
    return {view: value.view};
  }
  return null;
}

function remember() {
  try {
    if (ownerId) {
      localStorage.setItem(`goaletto:view:${ownerId}`, JSON.stringify({
        route, back: returnRoute, developmentTrail,
      }));
    }
  } catch {
    // Telegram may block storage; the current WebView can still navigate.
  }
}

function rememberedView() {
  try {
    if (!ownerId) return null;
    const stored = JSON.parse(localStorage.getItem(`goaletto:view:${ownerId}`));
    returnRoute = validRoute(stored?.back);
    developmentTrail = Array.isArray(stored?.developmentTrail)
      ? stored.developmentTrail.slice(-12).map(validRoute).filter(Boolean) : [];
    return validRoute(stored?.route);
  } catch {
    return null;
  }
}

function asLink(label, action, screen) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "offer";
  button.textContent = label;
  if (screen) button.dataset.screen = screen;
  button.addEventListener("click", action);
  return button;
}

function setRoute(view, arg, params = {}) {
  route = arg === undefined ? {view, ...params} : {view, arg, ...params};
  remember();
  if (view === "home") telegram?.BackButton?.hide();
  else telegram?.BackButton?.show();
}

function goBack() {
  if (pickerDialog.open) {
    closePicker();
    return;
  }
  if (busy) return;
  if (liveCommandConfirm.open) {
    liveCommandConfirm.close();
  } else if (managementConfirm.open) {
    managementConfirm.close();
  } else if (marketConfirm.open) {
    marketConfirm.close();
  } else if (facilityConfirm.open) {
    facilityConfirm.close();
  } else if (lineupPicker.open) {
    lineupPicker.close();
  } else if (developmentTrail.length) {
    goTo(developmentTrail.pop());
  } else if (returnRoute && route.view !== "player") {
    const target = returnRoute;
    returnRoute = null;
    goTo(target);
  } else if (route.view === "player") loadSquad();
  else if (!selection.hidden && selected) loadOffers(page);
  else loadHome();
}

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
  for (const id of ["squad-lineup", "match-edit-lineup"]) {
    document.querySelector(`#${id}`).textContent = sectionTitle("lineup", locale);
  }
  document.querySelector("#development-back").textContent = developmentWords[locale].back;
  openCalendar.textContent = words.calendar;
  calendarBack.textContent = words.clubBack;
  calendarPrev.textContent = words.previous;
  calendarNext.textContent = words.following;
  openMatch.textContent = words.nextMatch;
  openLive.textContent = liveWords[locale].view;
  matchBack.textContent = words.clubBack;
  matchCalendar.textContent = words.calendar;
  sectionBack.textContent = words.clubBack;
  entryHelp.textContent = sectionTitle("help", locale);
  sectionNav.setAttribute("aria-label", navMessages[locale].sections);
  sectionNav.replaceChildren(
    ...mainSections.map((view) => asLink(sectionTitle(view, locale), () => goTo({view}), view)),
  );
}

function showPanel(panel) {
  if (panel !== liveMatchPanel) stopLiveMatch();
  if (panel !== facilitiesPanel && facilityConfirm.open) facilityConfirm.close();
  if (panel !== marketPanel && marketConfirm.open) marketConfirm.close();
  if (panel !== managementPanel && managementConfirm.open) managementConfirm.close();
  for (const section of [
    clubPanel, notice, selection, squadPanel, playerPanel, calendarPanel, matchPanel,
    sectionPanel, developmentPanel, lineupPanel, trainingPanel, financePanel, facilitiesPanel,
    marketPanel, managementPanel, liveMatchPanel,
  ]) {
    section.hidden = section !== panel;
  }
}

function renderHomeLive(liveMatch) {
  currentLiveMatch = liveMatch ?? null;
  homeLive.hidden = !currentLiveMatch;
  if (!currentLiveMatch) {
    homeLive.removeAttribute("data-status");
    return;
  }
  const words = languages[locale];
  homeLive.dataset.status = currentLiveMatch.status;
  document.querySelector("#home-live-badge").textContent = "LIVE";
  document.querySelector("#home-live-meta").textContent = [
    words.competitions[currentLiveMatch.competition],
    words.statuses[currentLiveMatch.status],
  ].filter(Boolean).join(" · ");
  document.querySelector("#home-live-match").textContent = matchEventLabel(currentLiveMatch);
}

function showNotice(key) {
  renderHomeLive(null);
  showPanel(notice);
  choose.hidden = key !== "noClub" && key !== "taken";
  entryHelp.hidden = !launch || key === "loading";
  entryStars.hidden = !launch || key !== "noClub";
  entryStars.textContent = sectionTitle("stars", locale);
  if (!ownerId) telegram?.BackButton?.hide();
  statusLine.textContent = languages[locale][key];
}

function showClub(club, liveMatch = null) {
  const numbers = new Intl.NumberFormat(locale);
  document.querySelector("#club-name").textContent = [club.flag, club.name].filter(Boolean).join(" ");
  setPortrait(document.querySelector("#club-kit"), club.kit_png, 72);
  document.querySelector("#tier").textContent = languages[locale].tier(club.tier);
  document.querySelector("#budget").textContent = numbers.format(BigInt(club.budget));
  document.querySelector("#supporters").textContent = numbers.format(club.supporters);
  document.querySelector("#capacity").textContent = numbers.format(club.stadium_capacity);
  document.querySelector("#vip").hidden = !club.vip;
  renderHomeLive(liveMatch);
  selected = null;
  showPanel(clubPanel);
}

function connectionError(message) {
  connectionNotice.textContent = message;
  connectionNotice.hidden = !message;
}

async function request(path, render, payload, reject) {
  if (!launch || busy) return;
  busy = true;
  if (!payload) retryRead = () => request(path, render, undefined, reject);
  connectionError("");
  retryIsWrite = Boolean(payload);
  const buttons = Array.from(document.querySelectorAll("main button:not(:disabled)"));
  buttons.forEach((button) => { button.disabled = true; });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), payload ? 20000 : 9000);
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
    if (reject && payload && response.status === 403) {
      const detail = await response.clone().json().catch(() => null);
      if (detail?.error === "command_denied") {
        reject(response.status, detail);
        return;
      }
    }
    if (response.status === 401 || response.status === 403) {
      refresh.hidden = true;
      showNotice(response.status === 401 ? "expired" : "denied");
      return;
    }
    if (response.status === 409 && path.endsWith("/clubs/claim")) {
      selected = null;
      showNotice("taken");
      return;
    }
    if (!response.ok) {
      if (reject && response.status < 500) {
        reject(response.status, await response.json().catch(() => null));
        return;
      }
      throw new Error("Request failed");
    }
    render(await response.json());
  } catch {
    if (notice.hidden === false && path === "/api/v1/home") showNotice("unavailable");
    const words = navMessages[locale];
    connectionError(navigator.onLine === false ? words.offline : payload ? words.writeError : words.error);
  } finally {
    clearTimeout(timeout);
    buttons.forEach((button) => { button.disabled = false; });
    busy = false;
  }
}

function renderHome(data) {
  setLocale(data.locale);
  ownerId = data.club?.ownership_id ?? null;
  if (data.club) showClub(data.club, data.live_match ?? null);
  else showNotice("noClub");
  returnRoute = null;
  developmentTrail = [];
  setRoute("home");
}

let launchRecorded = false;

function recordLaunch() {
  if (!launch || document.hidden || launchRecorded) return;
  launchRecorded = true;
  fetch("/api/v1/entry/open", {
    method: "POST",
    headers: {Authorization: `Telegram ${launch}`},
    credentials: "omit",
    mode: "same-origin",
    cache: "no-store",
  }).then(response => {
    if (!response.ok) launchRecorded = false;
  }).catch(() => { launchRecorded = false; });
}

async function loadHome(options = {}) {
  if (busy) return;
  const previous = route;
  const oldOwner = ownerId;
  const activeSelection = !selection.hidden;
  const continuingFeedback = previous.view === "feedback" && Boolean(feedbackId || feedbackDraft);
  let follow = null;
  if (!options.keep && clubPanel.hidden && selection.hidden) showNotice("loading");
  await request("/api/v1/home", (data) => {
    setLocale(data.locale);
    ownerId = data.club?.ownership_id ?? null;
    if (options.boot) {
      recordLaunch();
      follow = launchView() ?? rememberedView();
    } else if (options.keep && oldOwner === ownerId && previous.view !== "home") {
      follow = previous;
    }
    if (options.keep && !data.club && activeSelection) return;
    if (options.keep && follow?.view === "feedback" && continuingFeedback) return;
    if (!follow || follow.view === "home" || (!data.club && !["help", "feedback", "stars"].includes(follow.view))) {
      follow = null;
      renderHome(data);
    }
  });
  retryRead = () => loadHome(options);
  if (follow && !(options.keep && follow.view === "feedback" && continuingFeedback)) goTo(follow);
}

function launchView() {
  const query = new URLSearchParams(location.search);
  const start = telegram?.initDataUnsafe?.start_param || query.get("tgWebAppStartParam") || "";
  return validRoute({view: query.get("view") ?? start.replace(/^app_/, "")});
}

function goTo(destination) {
  const target = validRoute(destination);
  if (!target) return loadHome();
  if (target.view === "home") return loadHome();
  if (target.view === "squad") return loadSquad();
  if (target.view === "calendar") return loadCalendar(target.arg);
  if (target.view === "match") return loadMatch();
  if (target.view === "live-match") return loadLiveMatch(target.arg);
  if (target.view === "player") return loadPlayer(target.arg);
  if (target.view === "lineup") return loadLineup();
  if (target.view === "training") return loadTraining(target.arg);
  if (isFinanceView(target.view)) return loadFinance(target);
  if (isFacilityView(target.view)) return loadFacility(target);
  if (isMarketView(target.view)) return loadMarket(target);
  if (isTournamentView(target.view)) return loadTournament(target);
  if (isSettingsView(target.view)) return loadSettings(target);
  if (isStaffView(target.view)) return loadStaff(target);
  if (isDevelopmentView(target.view)) return loadDevelopment(target);
  return loadSection(target.view);
}

function showSelection() {
  showPanel(selection);
  telegram?.BackButton?.show();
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
    offerRequestNeeded = number === 1 && !data.blocked_until && data.offers.length === 0;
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

async function chooseClub() {
  offerRequestNeeded = false;
  await loadOffers(1);
  if (offerRequestNeeded && !selection.hidden) {
    request("/api/v1/clubs/prepare", (data) => {
      if (data.status === "preparing") {
        selectionNote.hidden = false;
        selectionNote.textContent = navMessages[locale].preparing;
      } else if (data.status === "owned") {
        setTimeout(loadHome, 0);
      } else if (data.status === "available") {
        setTimeout(() => loadOffers(1), 0);
      }
    }, {});
  }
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

function setPortrait(target, png, size = 96) {
  target.replaceChildren();
  target.hidden = !png;
  if (!png) return;
  const image = document.createElement("img");
  image.alt = "";
  image.width = size;
  image.height = size;
  image.src = `data:image/png;base64,${png}`;
  target.append(image);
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
      button.className = "offer squad-member";
      button.dataset.screen = "player";
      const avatar = document.createElement("span");
      avatar.className = "squad-avatar";
      avatar.setAttribute("aria-hidden", "true");
      if (member.thumbnail_webp) {
        const image = document.createElement("img");
        image.alt = "";
        image.width = 44;
        image.height = 44;
        image.loading = "lazy";
        image.decoding = "async";
        image.src = `data:image/webp;base64,${member.thumbnail_webp}`;
        avatar.append(image);
      }
      const details = document.createElement("span");
      const name = document.createElement("strong");
      name.textContent = member.name;
      const info = document.createElement("span");
      info.className = "player-meta";
      const position = member.slot_position && member.slot_position !== member.position
        ? `${member.slot_position} (${member.position})` : member.position;
      info.textContent = [
        position, `${words.age} ${member.age}`, `${words.form} ${member.form}/10`,
        `${words.energy} ${percent(member.energy)}`,
        ...(member.suspensions ?? []).map((ban) => suspensionLabel(ban)),
        member.injured ? words.injured : "", member.status === "last_season" ? words.lastSeason : "",
      ].filter(Boolean).join(" · ");
      details.append(name, info);
      button.append(avatar, details);
      button.addEventListener("click", () => loadPlayer(member.id));
      item.append(button);
      list.append(item);
    }
    target.append(title, list);
  }
  currentPlayer = null;
  showPanel(squadPanel);
  setRoute("squad");
}

function loadSquad() {
  return request("/api/v1/squad", renderSquad);
}

function renderPlayer(player) {
  const words = languages[locale];
  document.querySelector("#player-name").textContent = player.name;
  document.querySelector("#player-caption").textContent = `${player.positions.join(" / ")} · ${words.age} ${player.age}`;
  setPortrait(document.querySelector("#player-portrait"), player.portrait_png);
  const condition = player.form == null ? [] : [
    [words.form, `${player.form}/10`], [words.energy, percent(player.energy)],
  ];
  if (player.salary !== null) {
    condition.push([words.salary, new Intl.NumberFormat(locale).format(BigInt(player.salary))]);
  }
  if (player.injured_until) {
    const until = new Date(player.injured_until).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
    condition.push([words.injuries[player.injury] ?? words.injured, until]);
  }
  if (player.status === "last_season") condition.push([words.lastSeason, ""]);
  if (player.status === "retired") condition.push([developmentWords[locale].retired, ""]);
  for (const ban of player.suspensions ?? []) condition.push([suspensionLabel(ban), ban.matches]);
  renderDetails("#player-condition", condition);
  document.querySelector("#skills-title").textContent = words.skills;
  renderDetails("#player-skills", Object.entries(player.skills).map(([key, value]) => [words.skillNames[key], value]));
  document.querySelector("#experience-title").textContent = words.experience;
  renderDetails("#player-experience", Object.entries(player.experience).map(([key, value]) => [key, percent(value, 4)]));
  showPanel(playerPanel);
  setRoute("player", currentPlayer);
  renderPlayerActions(player);
}

function loadPlayer(id) {
  return request(`/api/v1/squad/${id}`, (data) => {
    currentPlayer = id;
    renderPlayer(data);
  });
}

function renderCalendar(data) {
  const words = languages[locale];
  calendarPage = data.page;
  document.querySelector("#calendar-title").textContent = words.calendar;
  document.querySelector("#calendar-tournaments").replaceChildren(tournamentNavigation("calendar"));
  const target = document.querySelector("#calendar-days");
  target.replaceChildren();
  const dates = new Intl.DateTimeFormat(locale, {
    weekday: "short", day: "numeric", month: "long", timeZone: "UTC",
  });
  for (const day of data.days) {
    const group = document.createElement("section");
    group.className = "calendar-day";
    const date = document.createElement("h2");
    date.textContent = dates.format(new Date(day.day));
    group.append(date);
    if (!day.events.length) {
      const empty = document.createElement("p");
      empty.className = "player-meta";
      empty.textContent = words.noEvents;
      group.append(empty);
    }
    for (const event of day.events) {
      const item = document.createElement("article");
      item.className = "calendar-event";
      const label = document.createElement("p");
      label.className = "player-meta";
      label.textContent = [words.competitions[event.competition], words.statuses[event.status]]
        .filter(Boolean).join(" · ");
      const heading = document.createElement("strong");
      const home = event.home ?? words.unknownOpponent;
      const away = event.away ?? words.unknownOpponent;
      heading.textContent = event.competition === "training"
        ? [words.competitions.training, event.focus && trainingCaption(event)].filter(Boolean).join(" · ")
        : `${home} ${event.score ? event.score.join(":") : "—"} ${away}`;
      if (event.competition === "training") {
        label.textContent = words.statuses[event.status] ?? "";
      }
      const meta = document.createElement("p");
      meta.className = "player-meta";
      meta.textContent = [
        event.kickoff,
        event.aggregate ? `${words.aggregate} ${event.aggregate.join(":")}` : "",
        event.penalties ? `${words.penalties} ${event.penalties.join(":")}` : "",
      ].filter(Boolean).join(" · ");
      if (label.textContent) item.append(label);
      item.append(heading);
      if (meta.textContent) item.append(meta);
      if (event.competition === "training" && ["applied", "cancelled"].includes(event.status)) {
        item.append(asLink(developmentWords[locale].report,
          () => openDevelopment({view:"training-report", arg:event.id})));
      }
      const action = matchEventAction(event);
      if (action) item.append(action);
      if (event.competition === "training" && event.status === "scheduled") {
        item.append(asLink(trainingWords[locale].open, () => openDevelopment({view: "training", arg: day.day})));
      }
      group.append(item);
    }
    target.append(group);
  }
  calendarPrev.hidden = data.page <= 1;
  calendarNext.hidden = data.page >= data.pages;
  showPanel(calendarPanel);
  setRoute("calendar", data.page);
}

function loadCalendar(page) {
  return request(`/api/v1/calendar?page=${page}`, renderCalendar);
}

function renderMatch(data) {
  const words = languages[locale];
  document.querySelector("#match-title").textContent = words.nextMatch;
  const card = document.querySelector("#match-card");
  const active = ["live", "paused"].includes(data.match?.status);
  document.querySelector("#match-edit-lineup").hidden = !data.match || active;
  const watch = document.querySelector("#match-watch");
  watch.hidden = !data.match?.kickoff || !data.match.own;
  watch.textContent = liveWords[locale].view;
  watch.onclick = () => openDevelopment({view:"live-match",arg:data.match.id});
  const empty = document.querySelector("#match-empty");
  const match = data.match;
  card.hidden = !match;
  empty.hidden = Boolean(match);
  if (match) {
    document.querySelector("#match-competition").textContent = [
      words.competitions[match.competition], words.venues[match.venue], words.statuses[match.status],
    ].filter(Boolean).join(" · ");
    const teams = document.querySelector("#match-teams");
    teams.replaceChildren();
    for (const team of [match.home, match.away]) {
      const name = document.createElement("strong");
      name.textContent = team ?? words.unknownOpponent;
      teams.append(name);
    }
    const date = new Intl.DateTimeFormat(locale, {
      day: "numeric", month: "long", timeZone: "UTC",
    }).format(new Date(match.day));
    document.querySelector("#match-kickoff").textContent = match.kickoff ?? `${date} · ${words.matchPending}`;
    const lineup = document.querySelector("#match-lineup");
    lineup.hidden = match.lineup_lock === null;
    lineup.textContent = match.locked ? words.lineupLocked : `${words.lineupUntil} ${match.lineup_lock}`;
  } else {
    empty.textContent = words.noMatch;
  }
  showPanel(matchPanel);
  setRoute("match");
}

function loadMatch() {
  return request("/api/v1/match/next", renderMatch);
}

function sectionFrame(view) {
  document.querySelector("#section-title").textContent = sectionTitle(view, locale);
  sectionNote.textContent = "";
  sectionDetails.hidden = true;
  sectionActions.replaceChildren();
  feedbackComment.hidden = true;
  showPanel(sectionPanel);
  setRoute(view);
}

function renderOverview(view, data, unavailable = false) {
  sectionFrame(view);
  const nav = navMessages[locale];
  const rows = unavailable ? [] : overviewRows(view, data, locale).filter(([, value]) => value != null);
  renderDetails("#section-details", rows);
  sectionDetails.hidden = !rows.length;
  sectionNote.textContent = unavailable ? nav.error : rows.length ? "" : nav.empty;
  for (const target of relatedSections[view] ?? []) {
    sectionActions.append(asLink(sectionTitle(target, locale), () => {
      returnRoute = route;
      goTo({view: target});
    }, target));
  }
  if (view === "seasons" && !unavailable) {
    sectionDetails.hidden = true;
    for (const season of data.entries ?? []) {
      const label = `${nav.season} ${season.number} · ${sectionTitle("history", locale)}`;
      const tier = `${nav.level} ${season.tier}`;
      sectionActions.append(reportLink(label, tier, {view: "history", arg: season.season_id}));
    }
  }

}

function loadSection(view) {
  if (!hasSection(view)) return;
  if (view === "help") {
    sectionFrame(view);
    sectionNote.textContent = navMessages[locale].help;
    sectionActions.append(asLink(sectionTitle("feedback", locale), () => {
      returnRoute = route;
      loadSection("feedback");
    }));
    return;
  }
  if (view === "feedback") {
    sectionFrame(view);
    sectionNote.textContent = navMessages[locale].feedbackIntro;
    sectionActions.append(asLink(sectionTitle("feedback", locale), openFeedback));
    return;
  }
  return request(
    `/api/v1/game/${view}`, (data) => renderOverview(view, data), undefined,
    () => renderOverview(view, {}, true),
  );
}

function sendCommand(kind, params, ownershipId, done, rejected) {
  const signature = JSON.stringify([kind, params, ownershipId]);
  if (feedbackDraft?.signature !== signature) {
    feedbackDraft = {signature, id: crypto.randomUUID()};
  }
  return request("/api/v1/commands", (data) => {
    feedbackDraft = null;
    done(data.result);
  }, {
    kind, params, ownership_id: ownershipId, operation_id: feedbackDraft.id,
  }, rejected);
}

function openFeedback() {
  sendCommand("feedback.open", {}, null, (result) => {
    feedbackId = result.response_id;
    if (result.status === "answered") {
      showFeedbackComment();
      return;
    }
    sectionActions.replaceChildren();
    feedbackReasons.forEach((reason, index) => {
      sectionActions.append(asLink(navMessages[locale].reasons[index], () =>
        sendCommand("feedback.answer", {response_id: feedbackId, reason_code: reason}, null, showFeedbackComment)));
    });
    sectionActions.append(
      asLink(navMessages[locale].skip, () =>
        sendCommand("feedback.skip", {response_id: feedbackId}, null, finishFeedback)),
      asLink(navMessages[locale].feedbackOptOut, () =>
        sendCommand("feedback.opt_out", {response_id: feedbackId}, null, () => finishFeedback("feedbackOptedOut"))),
    );
  }, () => {
    feedbackDraft = null;
    sectionNote.textContent = navMessages[locale].feedbackUnavailable;
  });
}

function showFeedbackComment() {
  sectionActions.replaceChildren();
  sectionNote.textContent = navMessages[locale].feedbackNext;
  document.querySelector("#feedback-label").textContent = navMessages[locale].feedbackComment;
  document.querySelector("#feedback-send").textContent = navMessages[locale].send;
  document.querySelector("#feedback-skip").textContent = navMessages[locale].skip;
  feedbackComment.hidden = false;
}

function finishFeedback(key = "feedbackDone") {
  const message = typeof key === "string" ? key : "feedbackDone";
  feedbackComment.hidden = true;
  feedbackText.value = "";
  feedbackId = null;
  sectionActions.replaceChildren();
  sectionNote.textContent = navMessages[locale][message];
}

setLocale(locale);
if (launch) {
  const paper = document.querySelector('meta[name="theme-color"]').content;
  if (telegram.isVersionAtLeast?.("6.1")) telegram.setBackgroundColor(paper);
  if (telegram.isVersionAtLeast?.("6.9")) telegram.setHeaderColor(paper);
  telegram.ready();
  telegram.expand();
  for (const [button, screen] of [
    [openSquad, "squad"], [openMatch, "match"], [openLive, "live-match"], [openCalendar, "calendar"],
    [matchCalendar, "calendar"], [choose, "choose-club"],
    [entryHelp, "help"], [entryStars, "stars"],
    [document.querySelector("#squad-lineup"), "lineup"],
    [document.querySelector("#match-edit-lineup"), "lineup"],
    [document.querySelector("#match-watch"), "live-match"],
  ]) {
    button.dataset.screen = screen;
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("button[data-screen]:not(:disabled)");
    if (!event.isTrusted || !button) return;
    fetch("/api/v1/navigation", {
      method: "POST",
      headers: {Authorization: `Telegram ${launch}`, "Content-Type": "application/json"},
      credentials: "omit",
      mode: "same-origin",
      keepalive: true,
      body: JSON.stringify({screen: button.dataset.screen, operation_id: crypto.randomUUID()}),
    }).catch(() => {});
  }, true);
  refresh.hidden = false;
  refresh.addEventListener("click", () => {
    if (!connectionNotice.hidden && retryRead && !retryIsWrite) {
      retryRead();
      return;
    }
    if (!playerPanel.hidden && currentPlayer) loadPlayer(currentPlayer);
    else if (!developmentPanel.hidden) loadDevelopment(route);
    else if (!lineupPanel.hidden) loadLineup();
    else if (!trainingPanel.hidden) loadTraining(route.arg);
    else if (!financePanel.hidden) loadFinance(route);
    else if (!facilitiesPanel.hidden) loadFacility(route);
    else if (!marketPanel.hidden) loadMarket(route);
    else if (!managementPanel.hidden || !liveMatchPanel.hidden) goTo(route);
    else if (!squadPanel.hidden) loadSquad();
    else if (!calendarPanel.hidden) loadCalendar(calendarPage);
    else if (!matchPanel.hidden) loadMatch();
    else if (!selection.hidden) loadOffers(page);
    else if (!sectionPanel.hidden) {
      if (route.view !== "feedback" || feedbackComment.hidden) loadSection(route.view);
    } else loadHome();
  });
  openSquad.addEventListener("click", loadSquad);
  for (const id of ["squad-lineup", "match-edit-lineup"]) {
    document.querySelector(`#${id}`).addEventListener("click", () => openDevelopment({view: "lineup"}));
  }
  openMatch.addEventListener("click", loadMatch);
  openLive.addEventListener("click", () => {
    if (currentLiveMatch) openDevelopment({view: "live-match", arg: currentLiveMatch.id});
  });
  matchBack.addEventListener("click", goBack);
  matchCalendar.addEventListener("click", () => {
    returnRoute = {view: "match"};
    loadCalendar(1);
  });
  openCalendar.addEventListener("click", () => loadCalendar(1));
  calendarBack.addEventListener("click", goBack);
  calendarPrev.addEventListener("click", () => loadCalendar(calendarPage - 1));
  calendarNext.addEventListener("click", () => loadCalendar(calendarPage + 1));
  squadBack.addEventListener("click", loadHome);
  playerBack.addEventListener("click", goBack);
  document.querySelector("#development-back").addEventListener("click", goBack);
  document.querySelector("#lineup-back").addEventListener("click", goBack);
  document.querySelector("#training-back").addEventListener("click", goBack);
  document.querySelector("#finance-back").addEventListener("click", goBack);
  document.querySelector("#facilities-back").addEventListener("click", goBack);
  document.querySelector("#market-back").addEventListener("click", goBack);
  choose.addEventListener("click", chooseClub);
  sectionBack.addEventListener("click", goBack);
  entryHelp.addEventListener("click", () => loadSection("help"));
  entryStars.addEventListener("click", () => goTo({view:"stars"}));
  telegram.BackButton?.onClick(goBack);
  document.querySelector("#feedback-send").addEventListener("click", () => {
    if (feedbackId && feedbackText.value.trim()) {
      sendCommand("feedback.comment", {response_id: feedbackId, text: feedbackText.value.trim()}, null, finishFeedback);
    }
  });
  document.querySelector("#feedback-skip").addEventListener("click", () => {
    if (feedbackId) sendCommand("feedback.comment.skip", {response_id: feedbackId}, null, finishFeedback);
  });
  back.addEventListener("click", () => loadOffers(selected ? page : page - 1));
  next.addEventListener("click", () => loadOffers(page + 1));
  confirm.addEventListener("click", () => {
    if (selected) request("/api/v1/clubs/claim", renderHome, selected);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      recordLaunch();
      loadHome({keep: true});
    }
  });
  loadHome({boot: true});
} else {
  showNotice("outsideTelegram");
}
