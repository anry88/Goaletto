const facilitiesPanel = document.querySelector("#facilities-panel");
const facilityConfirm = document.querySelector("#facilities-confirm");
const facilityContent = document.querySelector("#facilities-content");
const facilityNotice = document.querySelector("#facilities-notice");
const facilityViews = ["academy", "academy-history", "academy-cohort", "stadium"];
const facilityWords = {
  ru: {
    back: "← Назад", level: "Уровень", upkeep: "Содержание за 4 дня", funds: "Доступно",
    debt: "Долг", cost: "Стоимость", nextLevel: "Новый уровень", size: "Состав",
    confirm: "Подтвердить", cancel: "Отмена", max: "Достигнут максимальный уровень.",
    fundsMissing: "Нужны свободные деньги и погашенный долг.",
    rejected: "Условия изменились или операция недоступна. Обнови экран.",
    prospects: "Перспективные игроки", intake: "Текущий выпуск", history: "Выпуски академии",
    season: "Сезон", signed: "Подписан", expired: "Вышел из академии", quota: "Лимит подписаний",
    signedCount: "Подписано", opens: "Подписание откроется после сезона", closes: "Подписание до",
    sign: "Подписать бесплатно", addToTeam: "Подписать игрока", signNote: "После подписания клуб платит обычную зарплату.",
    signDone: "Игрок подписан.", signFull: "Лимит подписаний или состав заполнен.",
    upgrade: "Улучшить академию", upgraded: "Академия улучшена.",
    upgradeEffect: "Улучшение развивает неподписанных воспитанников и может увеличить выпуск и лимит.",
    potential: "Высокий потенциал", room: "Есть запас для роста", free: "Бесплатно",
    seats: "Вместимость", supporters: "Болельщики", recent: "Недавний прирост",
    home: "Ближайший домашний матч", expected: "Ожидаемые зрители", locked: "Зрители зафиксированы",
    tickets: "Доход от билетов", expand: "Расширить стадион", expanded: "Расширение заказано.",
    build: "Идёт расширение", ready: "Готовность", duration: "Срок строительства",
    days: "дн.", toSeats: "Вместимость после работ", extensions: "История расширений", paid: "Оплачено",
    buildNote: "До завершения работ доступны нынешние трибуны.",
    attendanceNote: "Использование текущей вместимости определяется спросом на матч.",
    previous: "← Предыдущая", next: "Следующая →",
    stages: {qualification:"Отбор", round_of_64:"1/32 финала", round_of_32:"1/16 финала",
      round_of_16:"1/8 финала", quarterfinal:"Четвертьфинал", semifinal:"Полуфинал", final:"Финал"},
  },
  en: {
    back: "← Back", level: "Level", upkeep: "Four-day upkeep", funds: "Available",
    debt: "Debt", cost: "Cost", nextLevel: "New level", size: "Squad size",
    confirm: "Confirm", cancel: "Cancel", max: "Maximum level reached.",
    fundsMissing: "Free funds and cleared debt are required.",
    rejected: "Terms changed or the action became unavailable. Refresh the screen.",
    prospects: "Academy prospects", intake: "Current intake", history: "Academy intakes",
    season: "Season", signed: "Signed", expired: "Left the academy", quota: "Signing limit",
    signedCount: "Signed", opens: "Signing opens after the season", closes: "Sign by",
    sign: "Sign for free", addToTeam: "Sign player", signNote: "The club pays a standard wage after signing.",
    signDone: "Player signed.", signFull: "Signing limit or squad capacity reached.",
    upgrade: "Upgrade academy", upgraded: "Academy upgraded.",
    upgradeEffect: "An upgrade develops unsigned prospects and can increase the intake and signing limit.",
    potential: "High potential", room: "Room to develop", free: "Free",
    seats: "Capacity", supporters: "Supporters", recent: "Recent growth",
    home: "Next home match", expected: "Expected attendance", locked: "Attendance locked",
    tickets: "Ticket income", expand: "Expand stadium", expanded: "Expansion ordered.",
    build: "Expansion in progress", ready: "Ready by", duration: "Construction time",
    days: "days", toSeats: "Capacity after expansion", extensions: "Expansion history", paid: "Paid",
    buildNote: "Current stands stay open until the work is complete.",
    attendanceNote: "Match demand determines how much of the stadium fills.",
    previous: "← Previous", next: "Next →",
    stages: {qualification:"Qualifying", round_of_64:"Round of 64", round_of_32:"Round of 32",
      round_of_16:"Round of 16", quarterfinal:"Quarter-final", semifinal:"Semi-final", final:"Final"},
  },
};

function isFacilityView(view) {
  return facilityViews.includes(view);
}

function validFacilityRoute({view, page, arg}) {
  if (view === "academy-cohort") {
    return typeof arg === "string" && developmentUuid.test(arg) ? {view, arg} : null;
  }
  return {view, page: Number.isInteger(page) && page >= 0 && page <= 9999 ? page : 0};
}

function facilityDialog(data, title, rows, hint, kind, params, saved) {
  const l = facilityWords[locale];
  document.querySelector("#facilities-confirm-title").textContent = title;
  const body = document.querySelector("#facilities-confirm-content");
  const status = developmentElement("p", "", "player-meta");
  status.setAttribute("role", "status");
  const confirm = asLink(l.confirm, async () => {
    let applied = false;
    await sendCommand(kind, params, data.ownership_id, () => { applied = true; },
      () => { status.textContent = l.rejected; });
    if (applied) {
      facilityConfirm.close();
      await loadFacility(route, saved);
    } else if (!connectionNotice.hidden) {
      status.textContent = connectionNotice.textContent;
    }
  });
  confirm.className = "action";
  const cancel = asLink(l.cancel, () => facilityConfirm.close());
  body.replaceChildren(reportDetails(rows), developmentElement("p", hint, "player-meta"),
    confirm, cancel, status);
  facilityConfirm.showModal();
}

function facilityCandidates(data, allowSigning) {
  const l = facilityWords[locale], t = languages[locale];
  const list = developmentElement("div", null, "facility-candidates");
  if (!data.candidates.length) list.append(developmentElement("p", navMessages[locale].empty));
  for (const candidate of data.candidates) {
    const name = candidate.display_name ?? candidate.name;
    const roles = [candidate.position, ...candidate.alternatives].join(" / ");
    const caption = [roles, `${t.age} ${candidate.age}`,
      candidate.status === "signed" ? l.signed : candidate.status === "expired" ? l.expired : ""]
      .filter(Boolean).join(" · ");
    const rows = Object.entries(candidate.skills).map(([key, value]) => [t.skillNames[key] ?? key, value]);
    const details = financeSection(name, [
      developmentElement("p", caption, "player-meta"),
      developmentElement("p", candidate.high_potential ? l.potential : l.room, "player-meta"),
      reportDetails(rows),
    ]);
    if (allowSigning && candidate.status === "available") {
      details.append(asLink(l.sign, () => facilityDialog(data, l.addToTeam,
        [[name, caption], [l.cost, l.free]], l.signNote, "academy.sign",
        {slot:candidate.slot, season_id:data.season_id}, l.signDone)));
    }
    list.append(details);
  }
  return list;
}

function facilityLinks(...contents) {
  const actions = developmentElement("div", null, "section-grid");
  actions.append(...contents, asLink(sectionTitle("finances", locale), () => openDevelopment({view:"finances"})));
  return actions;
}

function renderAcademy(data) {
  const l = facilityWords[locale], money = formatClubMoney;
  const rows = [
    [l.level, `${data.level}/${data.maximum_level}`], [l.upkeep, money(data.upkeep)],
    [l.funds, money(data.available)], [l.size, `${data.roster_size}/${data.roster_limit}`],
  ];
  if (data.arrears) rows.push([l.debt, money(data.arrears)]);
  rows.push(data.intake_open ? [l.signedCount, `${data.signed}/${data.sign_limit}`] : [l.quota, data.sign_limit]);
  if (data.signing_opens_at) rows.push([l.opens, developmentDate(data.signing_opens_at, true)]);
  if (data.signing_closes_at) rows.push([l.closes, trainingTime(data.signing_closes_at, data.zone)]);
  facilityContent.append(reportDetails(rows));
  if (data.next_upgrade_cost == null) {
    facilityContent.append(developmentElement("p", l.max, "player-meta"));
  } else {
    const charge = [[l.nextLevel, data.level + 1], [l.cost, money(data.next_upgrade_cost)],
      [l.upkeep, money(data.next_upkeep)]];
    const upgrade = asLink(`${l.upgrade} · ${money(data.next_upgrade_cost)}`, () => facilityDialog(
      data, l.upgrade, charge, l.upgradeEffect, "academy.upgrade", {expected_level:data.level}, l.upgraded));
    upgrade.disabled = Boolean(data.arrears) || data.available < data.next_upgrade_cost;
    facilityContent.append(upgrade);
    if (upgrade.disabled) facilityContent.append(developmentElement("p", l.fundsMissing, "player-meta"));
  }
  const canSign = data.intake_open && data.signed < data.sign_limit && data.roster_size < data.roster_limit;
  facilityContent.append(developmentElement("h2", data.intake_open ? l.intake : l.prospects),
    facilityCandidates(data, canSign));
  if (data.intake_open && !canSign) facilityContent.append(developmentElement("p", l.signFull, "player-meta"));
  facilityContent.append(facilityLinks(asLink(l.history, () => openDevelopment({view:"academy-history"}))));
}

function renderStadium(data) {
  const l = facilityWords[locale], money = formatClubMoney;
  const rows = [[l.level, `${data.level}/${data.maximum_level}`], [l.seats, money(data.capacity)],
    [l.supporters, money(data.supporters)], [l.upkeep, money(data.upkeep)], [l.funds, money(data.available)]];
  if (data.recent_gain) rows.push([l.recent, money(data.recent_gain, true)]);
  if (data.debt) rows.push([l.debt, money(data.debt)]);
  facilityContent.append(reportDetails(rows));
  const crowd = data.crowd;
  if (crowd && data.next_home_at) {
    const competition = [languages[locale].competitions[data.next_competition], l.stages[data.stage]]
      .filter(Boolean).join(" · ");
    facilityContent.append(developmentElement("h2", l.home),
      developmentElement("p", `${competition} · ${trainingTime(data.next_home_at, data.zone)}`, "player-meta"),
      reportDetails([[crowd.locked ? l.locked : l.expected, `${money(crowd.fans)} / ${money(crowd.capacity)}`],
        [l.tickets, money(crowd.tickets)]]));
  }
  if (data.expansion) {
    const e = data.expansion;
    facilityContent.append(developmentElement("h2", l.build), reportDetails([[l.toSeats, money(e.to_capacity)],
      [l.paid, money(e.cost)], [l.ready, trainingTime(e.due_at, data.zone)]]),
      developmentElement("p", l.buildNote, "player-meta"));
  } else if (data.next_expansion) {
    const q = data.next_expansion;
    const terms = [[l.toSeats, money(q.capacity)], [l.cost, money(q.cost)],
      [l.duration, `${q.days} ${l.days}`], [l.upkeep, money(q.upkeep)]];
    facilityContent.append(developmentElement("h2", l.expand), reportDetails(terms));
    const button = asLink(l.expand, () => facilityDialog(data, l.expand, terms, l.attendanceNote,
      "stadium.expand", {capacity:data.capacity}, l.expanded));
    button.disabled = Boolean(data.debt) || BigInt(data.available) < BigInt(q.cost);
    facilityContent.append(button);
    if (button.disabled) facilityContent.append(developmentElement("p", l.fundsMissing, "player-meta"));
  } else {
    facilityContent.append(developmentElement("p", l.max, "player-meta"));
  }
  if (data.completed_expansions.length) {
    facilityContent.append(financeSection(l.extensions, [reportDetails(data.completed_expansions.map((item) => [
      `${money(item.from_capacity)} → ${money(item.to_capacity)}`,
      `${trainingTime(item.completed_at, data.zone)} · ${money(item.cost)}`,
    ]))]));
  }
  facilityContent.append(facilityLinks());
}

function renderIntakeHistory(data) {
  const l = facilityWords[locale];
  for (const item of data.entries) {
    facilityContent.append(reportLink(`${l.season} ${item.number}`,
      developmentDate(item.starts_at, true), {view:"academy-cohort",arg:item.season_id}));
  }
  if (!data.entries.length) facilityContent.append(developmentElement("p", navMessages[locale].empty));
  const controls = developmentElement("div", null, "calendar-nav");
  if (data.page > 0) controls.append(asLink(l.previous, () => loadFacility({view:"academy-history",page:data.page - 1})));
  if (data.has_next) controls.append(asLink(l.next, () => loadFacility({view:"academy-history",page:data.page + 1})));
  facilityContent.append(controls);
}

function loadFacility({view, arg, page}, note = "") {
  const l = facilityWords[locale];
  const url = `/api/v1/game/${view}?${arg ? `id=${arg}` : `page=${page ?? 0}`}`;
  const title = view.startsWith("academy-") ? l.history : sectionTitle(view, locale);
  const frame = () => {
    document.querySelector("#facilities-title").textContent = title;
    document.querySelector("#facilities-back").textContent = l.back;
    facilityNotice.textContent = note;
    facilityNotice.hidden = !note;
    facilityContent.replaceChildren();
    showPanel(facilitiesPanel);
    setRoute(view, arg, {page});
  };
  return request(url, (data) => {
    frame();
    if (view === "academy") renderAcademy(data);
    else if (view === "stadium") renderStadium(data);
    else if (view === "academy-history") renderIntakeHistory(data);
    else facilityContent.append(developmentElement("h2", `${l.season} ${data.number} · ${developmentDate(data.starts_at, true)}`),
      facilityCandidates(data, false));
  }, undefined, () => {
    frame();
    facilityNotice.textContent = navMessages[locale].error;
    facilityNotice.hidden = false;
  });
}
